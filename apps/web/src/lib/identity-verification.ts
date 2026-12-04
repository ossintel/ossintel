import type { NormalizedNpmUser } from "@ossintel/npm";
import type { NormalizedStackOverflowUser } from "@ossintel/stackoverflow";
import { getDecryptedToken } from "./cookie-token";

export interface VerifiedIdentityRecord {
  handle: string;
  verified: boolean;
  method: string;
  proof: string;
  verifiedAt: string;
}

export interface UserIdentityMeta {
  github: string;
  updatedAt: string;
  identities: {
    npm?: VerifiedIdentityRecord;
    stackoverflow?: VerifiedIdentityRecord;
  };
}

export interface BacklinkVerificationResult {
  verified: boolean;
  method?: string;
  proof?: string;
  reason?: string;
}

const extractGithubOwnerFromUrl = (
  url: string | null | undefined,
): string | null => {
  if (!url) return null;
  const match = url.match(/github\.com[/:]([a-zA-Z0-9-]+)(?:\/|$|\?|#)/i);
  return match?.[1]?.toLowerCase() ?? null;
};

/**
 * Verifies that at least one npm package owned/maintained by `npmUser`
 * links back to `githubLogin` (or one of `allowedOrgs`).
 */
export const verifyNpmBacklink = (
  githubLogin: string,
  npmUser: NormalizedNpmUser,
  allowedOrgs: string[] = [],
  proofPackageName?: string,
): BacklinkVerificationResult => {
  const targetOwners = new Set([
    githubLogin.toLowerCase(),
    ...allowedOrgs.map((o) => o.toLowerCase()),
  ]);

  const packages = proofPackageName
    ? npmUser.packages.filter(
        (p) => p.name.toLowerCase() === proofPackageName.toLowerCase(),
      )
    : npmUser.packages;

  for (const pkg of packages) {
    const urls = [pkg.repository, pkg.homepage, pkg.bugs];
    for (const candidateUrl of urls) {
      const owner = extractGithubOwnerFromUrl(candidateUrl);
      if (owner && targetOwners.has(owner)) {
        return {
          verified: true,
          method: "npm-package-backlink",
          proof: `pkg:${pkg.name} -> ${candidateUrl}`,
        };
      }
    }
  }

  return {
    verified: false,
    reason: `No npm package under @${npmUser.username} has a repository, homepage, or bugs URL pointing to github.com/${githubLogin}. Update package.json "repository" on one of your packages and retry.`,
  };
};

type StackOverflowUserWithProfile = NormalizedStackOverflowUser & {
  websiteUrl?: string;
  aboutMe?: string;
};

/**
 * Verifies that the Stack Overflow profile links back to `github.com/<githubLogin>`
 * (or contains `ossintel-verify:<githubLogin>` in websiteUrl or aboutMe).
 */
export const verifyStackOverflowBacklink = (
  githubLogin: string,
  soUser: StackOverflowUserWithProfile,
  githubProfile?: {
    socialLinks?: string[];
    blog?: string | null;
    readme?: string;
  },
): BacklinkVerificationResult => {
  const escapedLogin = githubLogin.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const githubRegex = new RegExp(
    `github\\.com/${escapedLogin}(?:[/?#\\s"']|$)`,
    "i",
  );
  const tokenRegex = new RegExp(`ossintel-verify:${escapedLogin}`, "i");

  const soSources = [soUser.websiteUrl || "", soUser.aboutMe || ""];
  for (const src of soSources) {
    if (githubRegex.test(src) || tokenRegex.test(src)) {
      return {
        verified: true,
        method: "so-profile-backlink",
        proof: `so:${soUser.userId} -> github.com/${githubLogin}`,
      };
    }
  }

  // Also accept a link from the owner's GitHub profile (socialLinks, blog, or profile README)
  const escapedSoId = soUser.userId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const soUrlRegex = new RegExp(
    `stackoverflow\\.com/users/${escapedSoId}(?:[/?#\\s"']|$)`,
    "i",
  );
  const githubSources = [
    ...(githubProfile?.socialLinks || []),
    githubProfile?.blog || "",
    githubProfile?.readme || "",
  ];
  for (const src of githubSources) {
    if (soUrlRegex.test(src)) {
      return {
        verified: true,
        method: "github-profile-link",
        proof: `github.com/${githubLogin} -> stackoverflow.com/users/${soUser.userId}`,
      };
    }
  }

  return {
    verified: false,
    reason: `Stack Overflow profile ${soUser.userId} does not link back to https://github.com/${githubLogin} (nor does your GitHub profile link to stackoverflow.com/users/${soUser.userId}).`,
  };
};

/**
 * Reads persisted verified identity metadata for a GitHub user from `ossintel/badges`.
 */
export const fetchUserIdentityMeta = async (
  username: string,
): Promise<UserIdentityMeta | null> => {
  const repoOwner = process.env.GITHUB_BADGES_OWNER || "ossintel";
  const repoName = process.env.GITHUB_BADGES_REPO || "badges";
  const branch = process.env.GITHUB_BADGES_BRANCH || "main";
  const cleanUser = username.toLowerCase();

  try {
    const res = await fetch(
      `https://raw.githubusercontent.com/${repoOwner}/${repoName}/${branch}/meta/user/${cleanUser}.json`,
      { cache: "no-store", signal: AbortSignal.timeout(3000) },
    );
    if (!res.ok) return null;
    const data = (await res.json()) as UserIdentityMeta;
    if (!data || typeof data !== "object" || !data.identities) return null;
    return data;
  } catch {
    return null;
  }
};

/**
 * Resolves the authenticated GitHub user's login from the OAuth cookie PAT.
 */
export const getAuthenticatedGithubLogin = async (): Promise<string | null> => {
  const token = await getDecryptedToken();
  if (!token) return null;

  try {
    const res = await fetch("https://api.github.com/user", {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { login?: string };
    return data.login ? data.login.toLowerCase() : null;
  } catch {
    return null;
  }
};
