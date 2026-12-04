import type {
  LinkedIdentitySuggestions,
  NormalizedContribution,
  NormalizedDeveloper,
  NormalizedOrganization,
  NormalizedRepository,
} from "@ossintel/github-normalizer";
import type { NormalizedOssintelConfig } from "@ossintel/input-parser";
import { useQuery } from "@tanstack/react-query";
import { useRef } from "react";
import { fetchWithCache } from "@/lib/api-client";
import type { UserIdentityMeta } from "@/lib/identity-verification";

export interface UserResponse {
  type: "user" | "org";
  metadata: NormalizedDeveloper & {
    organizations: NormalizedOrganization[];
    suggestions: LinkedIdentitySuggestions;
    readme: string;
    config?: NormalizedOssintelConfig;
  };
  repositories: NormalizedRepository[];
  externalContributions: NormalizedContribution[];
  cachedAt?: number;
  pinnedRepositories?: string[];
  isAppInstalled?: boolean;
  uninstalledOrgs?: string[];
  config?: NormalizedOssintelConfig;
  identityMeta?: UserIdentityMeta | null;
}

export const useGithubUser = (username: string, limit = 10) => {
  const isRefreshingRef = useRef(false);

  const query = useQuery({
    queryKey: ["user", username?.toLowerCase(), limit],
    queryFn: async () => {
      const forceRefresh = isRefreshingRef.current;
      try {
        const data = await fetchWithCache<UserResponse>(
          `user:${username.toLowerCase()}:${limit}`,
          "/api/github/user",
          {
            query: username,
            limit,
          },
          forceRefresh,
        );
        return data;
      } finally {
        isRefreshingRef.current = false;
      }
    },
    enabled: !!username,
    retry: false,
  });

  const refresh = async () => {
    isRefreshingRef.current = true;
    await query.refetch();
  };

  return { ...query, refresh };
};
