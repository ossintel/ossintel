import { NextResponse } from "next/server";
import {
  BADGE_CACHE_HEADERS,
  BADGE_CORS_HEADERS,
  BADGE_ERROR_RESPONSE,
  generateOSSIQBadgeSvg,
  getRepoBadge,
  parseBadgeQueryParams,
  type RepoMetric,
  syncBadgeToGithubAppRepo,
  syncFileToGithubAppRepo,
} from "@/lib/badges";

export const dynamic = "force-dynamic";

export const OPTIONS = async () => {
  return new NextResponse(null, {
    status: 204,
    headers: BADGE_CORS_HEADERS,
  });
};

export const GET = async (
  request: Request,
  context: { params: Promise<{ owner: string; repo: string }> },
) => {
  try {
    const { owner, repo } = await context.params;
    const cleanRepo = repo.endsWith(".json") ? repo.slice(0, -5) : repo;
    const { style, label, logo, metric } = parseBadgeQueryParams(request.url);

    const badgeData = await getRepoBadge(owner, cleanRepo, {
      metric: metric as RepoMetric,
      style,
      label,
      logo,
    });

    // Trigger sync to GitHub App repo if metric is default overall
    if (metric === "overall") {
      try {
        const cleanOwner = owner.toLowerCase();
        const cleanRepoLower = cleanRepo.toLowerCase();
        await syncBadgeToGithubAppRepo({
          filePath: `repo/${cleanOwner}/${cleanRepoLower}.json`,
          badgeData,
        });
        const parsedScore = Number.parseInt(
          badgeData.message.split("/")[0] || "",
          10,
        );
        if (!Number.isNaN(parsedScore)) {
          await Promise.all([
            syncFileToGithubAppRepo({
              filePath: `repo/${cleanOwner}/${cleanRepoLower}.svg`,
              content: generateOSSIQBadgeSvg({
                score: parsedScore,
                theme: "dark",
              }),
            }),
            syncFileToGithubAppRepo({
              filePath: `repo/${cleanOwner}/${cleanRepoLower}-light.svg`,
              content: generateOSSIQBadgeSvg({
                score: parsedScore,
                theme: "light",
              }),
            }),
          ]);
        }
      } catch (err) {
        console.error("[Badges] Repo route badge sync error:", err);
      }
    }

    return NextResponse.json(badgeData, {
      headers: BADGE_CACHE_HEADERS,
    });
  } catch (error) {
    console.error("Failed to generate repo badge", error);
    return NextResponse.json(BADGE_ERROR_RESPONSE, {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Access-Control-Allow-Origin": "*",
      },
    });
  }
};
