import { NextResponse } from "next/server";
import { getInstallationMap } from "@/lib/github-app";

export const dynamic = "force-dynamic";

export const GET = async (request: Request) => {
  const { searchParams } = new URL(request.url);
  const login = (searchParams.get("login") || "").trim().toLowerCase();
  const orgsParam = searchParams.get("orgs") || "";
  const refresh = searchParams.get("refresh") === "1";

  const isAppConfigured = !!(
    process.env.GITHUB_APP_ID && process.env.GITHUB_APP_PRIVATE_KEY
  );

  if (!isAppConfigured || !login) {
    return NextResponse.json({
      isAppInstalled: false,
      uninstalledOrgs: [],
    });
  }

  const map = await getInstallationMap(refresh);
  const isAppInstalled = map.has(login);
  const orgs = orgsParam
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);
  const uninstalledOrgs = orgs.filter((org) => !map.has(org.toLowerCase()));

  return NextResponse.json({
    isAppInstalled,
    uninstalledOrgs,
  });
};
