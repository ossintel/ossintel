import { fetchNpmUser } from "@ossintel/npm";
import { calculateIdentityScore, type IdentityScores } from "@ossintel/scoring";
import { fetchStackOverflowUser } from "@ossintel/stackoverflow";
import { NextResponse } from "next/server";
import {
  BADGE_CACHE_HEADERS,
  BADGE_CORS_HEADERS,
  BADGE_ERROR_RESPONSE,
  generateOSSIQBadgeSvg,
  getUserBadge,
  parseBadgeQueryParams,
  syncFilesToGithubAppRepo,
  syncUserBadgeBackground,
  type UserMetric,
} from "@/lib/badges";
import { resolveInstallationAndUserToken } from "@/lib/cookie-token";
import {
  type BacklinkVerificationResult,
  fetchUserIdentityMeta,
  getAuthenticatedGithubLogin,
  type UserIdentityMeta,
  verifyNpmBacklink,
  verifyStackOverflowBacklink,
} from "@/lib/identity-verification";
import {
  getCachedDeveloperData,
  getCachedOrganizationData,
} from "@/lib/server-cache";

export const dynamic = "force-dynamic";

export const OPTIONS = async () => {
  return new NextResponse(null, {
    status: 204,
    headers: BADGE_CORS_HEADERS,
  });
};

export const GET = async (
  request: Request,
  context: { params: Promise<{ username: string }> },
) => {
  try {
    const { username } = await context.params;
    const cleanUser = username.endsWith(".json")
      ? username.slice(0, -5)
      : username;
    const { style, label, logo, metric, npm, so } = parseBadgeQueryParams(
      request.url,
    );

    const badgeData = await getUserBadge(cleanUser, {
      metric: metric as UserMetric,
      style,
      label,
      logo,
      npm,
      so,
    });

    if (metric === "overall") {
      try {
        const cleanLower = cleanUser.toLowerCase();
        const parsedScore = Number.parseInt(
          badgeData.message.split("/")[0] || "",
          10,
        );
        const files = [
          {
            filePath: `user/${cleanLower}.json`,
            content: `${JSON.stringify(badgeData, null, 2)}\n`,
          },
          ...(!Number.isNaN(parsedScore)
            ? [
                {
                  filePath: `user/${cleanLower}.svg`,
                  content: generateOSSIQBadgeSvg({
                    score: parsedScore,
                    theme: "dark",
                  }),
                },
                {
                  filePath: `user/${cleanLower}-light.svg`,
                  content: generateOSSIQBadgeSvg({
                    score: parsedScore,
                    theme: "light",
                  }),
                },
              ]
            : []),
        ];
        await syncFilesToGithubAppRepo({
          files,
          commitMessage: `chore(badges): update user/${cleanLower} [skip ci]`,
        });
      } catch (err) {
        console.error("[Badges] User route badge sync error:", err);
      }
    }

    return NextResponse.json(badgeData, {
      headers: BADGE_CACHE_HEADERS,
    });
  } catch (error) {
    console.error("Failed to generate user badge", error);
    return NextResponse.json(BADGE_ERROR_RESPONSE, {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Access-Control-Allow-Origin": "*",
      },
    });
  }
};

export const POST = async (
  request: Request,
  context: { params: Promise<{ username: string }> },
) => {
  try {
    const { username } = await context.params;
    const cleanUser = username.toLowerCase();
    const sessionLogin = await getAuthenticatedGithubLogin();
    const isOwner = sessionLogin === cleanUser;

    const body = (await request.json().catch(() => ({}))) as {
      npm?: string;
      so?: string;
      proofPackageName?: string;
      orgLogins?: string[];
    };

    const { token } = await resolveInstallationAndUserToken(
      cleanUser,
      undefined,
      "Badge Sync API",
    );
    const devData = await getCachedDeveloperData(cleanUser, 10, {
      token: token || undefined,
    });

    const orgLoginsToFetch =
      body.orgLogins && body.orgLogins.length > 0
        ? body.orgLogins
        : (devData.metadata?.organizations || []).map(
            (o: { login: string }) => o.login,
          );

    const orgRepos = (
      await Promise.all(
        orgLoginsToFetch.map((org) =>
          getCachedOrganizationData(org, { token: token || undefined })
            .then((d) => d.repositories || [])
            .catch(() => []),
        ),
      )
    ).flat();

    const allowedOrgs = (devData.metadata?.organizations || []).map(
      (o: { login: string }) => o.login,
    );

    const existingMeta = await fetchUserIdentityMeta(cleanUser);
    const nextMeta: UserIdentityMeta = {
      github: cleanUser,
      updatedAt: new Date().toISOString(),
      identities: { ...(existingMeta?.identities || {}) },
    };

    const verification: {
      npm?: BacklinkVerificationResult;
      stackoverflow?: BacklinkVerificationResult;
    } = {};

    let verifiedNpmUser = null;
    if (body.npm) {
      const npmUser = await fetchNpmUser(body.npm);
      const res = verifyNpmBacklink(
        cleanUser,
        npmUser,
        allowedOrgs,
        body.proofPackageName,
      );
      verification.npm = res;
      if (res.verified) {
        verifiedNpmUser = npmUser;
        nextMeta.identities.npm = {
          handle: body.npm,
          verified: true,
          method: res.method || "npm-package-backlink",
          proof: res.proof || "",
          verifiedAt: new Date().toISOString(),
        };
      }
    } else if (isOwner) {
      delete nextMeta.identities.npm;
    }

    let verifiedSoUser = null;
    if (body.so) {
      const soUser = await fetchStackOverflowUser(body.so, {
        apiKey: process.env.STACKEXCHANGE_API_KEY,
      });
      const res = verifyStackOverflowBacklink(cleanUser, soUser, {
        socialLinks: devData.metadata?.socialLinks,
        blog: devData.metadata?.blog,
        readme: devData.metadata?.readme,
      });
      verification.stackoverflow = res;
      if (res.verified) {
        verifiedSoUser = soUser;
        nextMeta.identities.stackoverflow = {
          handle: body.so,
          verified: true,
          method: res.method || "so-profile-backlink",
          proof: res.proof || "",
          verifiedAt: new Date().toISOString(),
        };
      }
    } else if (isOwner) {
      delete nextMeta.identities.stackoverflow;
    }

    const allRequestedVerified =
      (!body.npm || !!verification.npm?.verified) &&
      (!body.so || !!verification.stackoverflow?.verified);

    if (!allRequestedVerified) {
      if (!isOwner && !sessionLogin) {
        return NextResponse.json(
          {
            synced: false,
            error:
              "Sign in as profile owner or provide a verifiable backlink to persist.",
            verification,
          },
          { status: 401 },
        );
      }
      return NextResponse.json(
        {
          synced: false,
          verification,
        },
        { status: 422 },
      );
    }

    const scores: IdentityScores = calculateIdentityScore({
      repositories: [...devData.repositories, ...orgRepos],
      externalContributions: devData.externalContributions,
      organizations: devData.metadata.organizations,
      npmUser: verifiedNpmUser,
      stackoverflowUser: verifiedSoUser,
    });

    await syncUserBadgeBackground(cleanUser, scores, [
      {
        filePath: `meta/user/${cleanUser}.json`,
        content: `${JSON.stringify(nextMeta, null, 2)}\n`,
      },
    ]);

    return NextResponse.json({
      synced: true,
      verification,
      meta: nextMeta,
      scores,
    });
  } catch (error) {
    console.error("Failed to verify and sync user badge", error);
    return NextResponse.json(
      { error: "Failed to verify and sync user badge" },
      { status: 500 },
    );
  }
};
