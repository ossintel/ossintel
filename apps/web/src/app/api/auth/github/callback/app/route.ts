import { revalidateTag } from "next/cache";
import { NextResponse } from "next/server";
import { GITHUB_APP_INSTALLATIONS_CACHE_TAG } from "@/lib/constants-backend";

export const dynamic = "force-dynamic";

export const GET = async (request: Request) => {
  revalidateTag(GITHUB_APP_INSTALLATIONS_CACHE_TAG, { expire: 0 });

  // GitHub App installation callback - redirect back home
  const host = request.headers.get("host") || "localhost:3000";
  const protocol = host.includes("localhost") ? "http" : "https";
  const appUrl = `${protocol}://${host}`;

  return NextResponse.redirect(`${appUrl}/`);
};
