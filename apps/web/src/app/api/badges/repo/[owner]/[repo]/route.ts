import { NextResponse } from "next/server";
import {
  BADGE_CACHE_HEADERS,
  BADGE_ERROR_RESPONSE,
  createBadgeOptionsResponse,
  getRepoBadge,
  parseBadgeQueryParams,
  type RepoMetric,
  syncOverallBadgeFromData,
} from "@/lib/badges";

export const dynamic = "force-dynamic";

export const OPTIONS = async () => createBadgeOptionsResponse();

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
        await syncOverallBadgeFromData(
          `repo/${owner.toLowerCase()}/${cleanRepo.toLowerCase()}`,
          badgeData,
        );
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
