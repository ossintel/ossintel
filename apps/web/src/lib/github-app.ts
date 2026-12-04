import { revalidateTag, unstable_cache } from "next/cache";
import { App } from "octokit";
import {
  GITHUB_APP_CACHE_TTL,
  GITHUB_APP_INSTALLATIONS_CACHE_KEY,
  GITHUB_APP_INSTALLATIONS_CACHE_TAG,
  GITHUB_APP_PAGE_SIZE,
} from "./constants-backend";

interface InstallationItem {
  login: string;
  id: number;
}

// 1. Fetch installations list directly from GitHub API
const fetchInstallationsRaw = async (): Promise<InstallationItem[]> => {
  const appId = process.env.GITHUB_APP_ID;
  const privateKey = process.env.GITHUB_APP_PRIVATE_KEY?.replace(/\\n/g, "\n");

  if (!appId || !privateKey) {
    console.warn(
      "[GitHub App] GITHUB_APP_ID or GITHUB_APP_PRIVATE_KEY is missing. App authentication disabled.",
    );
    return [];
  }

  console.log(
    `[GitHub App] Authenticating App ID: ${appId} to retrieve installations...`,
  );
  const app = new App({
    appId,
    privateKey,
  });
  const installations = await app.octokit.paginate("GET /app/installations", {
    per_page: GITHUB_APP_PAGE_SIZE,
  });

  const list: InstallationItem[] = [];
  for (const inst of installations) {
    if (inst.account?.login) {
      list.push({
        login: inst.account.login.toLowerCase(),
        id: inst.id,
      });
    }
  }
  console.log(
    `[GitHub App] Successfully fetched ${list.length} installations.`,
  );
  return list;
};

// 2. Wrap installations retrieval in Next.js unstable_cache
const getCachedInstallationsList = unstable_cache(
  async () => {
    console.log(
      "[GitHub App] Cache miss. Fetching fresh installations from GitHub API...",
    );
    return fetchInstallationsRaw();
  },
  [GITHUB_APP_INSTALLATIONS_CACHE_KEY],
  {
    revalidate: GITHUB_APP_CACHE_TTL,
    tags: [GITHUB_APP_INSTALLATIONS_CACHE_TAG],
  },
);

// 3. Public API
export const refreshInstallationsCache = (): void => {
  revalidateTag(GITHUB_APP_INSTALLATIONS_CACHE_TAG, { expire: 0 });
};

export const getInstallationMap = async (
  forceRefresh = false,
): Promise<Map<string, number>> => {
  try {
    const list = forceRefresh
      ? await fetchInstallationsRaw()
      : await getCachedInstallationsList();
    if (forceRefresh) {
      refreshInstallationsCache();
    }
    const map = new Map<string, number>();
    for (const item of list) {
      map.set(item.login, item.id);
    }
    return map;
  } catch (error) {
    console.error("[GitHub App] Failed to fetch installations list", error);
    return new Map();
  }
};

export const getInstallationId = async (
  login: string,
  forceRefresh = false,
): Promise<number | undefined> => {
  let map = await getInstallationMap(forceRefresh);
  let instId = map.get(login.toLowerCase());
  // On cache miss, perform a single live revalidation in case the app was just installed
  if (!instId && !forceRefresh) {
    map = await getInstallationMap(true);
    instId = map.get(login.toLowerCase());
  }
  console.log(
    `[GitHub App] Installation lookup for '${login}': ${instId ? `Found (${instId})` : "Not Found"}`,
  );
  return instId;
};

export const getInstallationToken = async (
  login: string,
  forceRefresh = false,
): Promise<string | undefined> => {
  const installationId = await getInstallationId(login, forceRefresh);
  if (!installationId) return undefined;

  const appId = process.env.GITHUB_APP_ID;
  const privateKey = process.env.GITHUB_APP_PRIVATE_KEY?.replace(/\\n/g, "\n");

  if (!appId || !privateKey) {
    return undefined;
  }

  try {
    console.log(
      `[GitHub App] Generating temporary installation token for '${login}' (Installation ID: ${installationId})...`,
    );
    const app = new App({
      appId,
      privateKey,
    });
    const response = await app.octokit.request(
      "POST /app/installations/{installation_id}/access_tokens",
      {
        installation_id: installationId,
      },
    );
    console.log(
      `[GitHub App] Successfully generated token for '${login}'. Expires at: ${response.data.expires_at}`,
    );
    return response.data.token;
  } catch (error) {
    console.error(
      `[GitHub App] Failed to generate installation token for login ${login}`,
      error,
    );
    return undefined;
  }
};
