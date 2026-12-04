import {
  fetchStackOverflowUser,
  type NormalizedStackOverflowUser,
} from "@ossintel/stackoverflow";
import { useQuery } from "@tanstack/react-query";
import { useRef } from "react";
import { fetchWithCache } from "@/lib/api-client";
import { getCacheItem, setCacheItem } from "@/lib/cache";

export const useStackOverflowUser = (userId: string) => {
  const cleanId = userId?.trim();
  const isRefreshingRef = useRef(false);

  const query = useQuery({
    queryKey: ["stackoverflow-user", cleanId],
    queryFn: async () => {
      const forceRefresh = isRefreshingRef.current;
      const cacheKey = `stackoverflow-user:${cleanId}`;
      try {
        if (!forceRefresh) {
          const cached =
            await getCacheItem<NormalizedStackOverflowUser>(cacheKey);
          if (cached) return cached;
        }
        try {
          const data = await fetchStackOverflowUser(cleanId);
          await setCacheItem(cacheKey, data);
          return data;
        } catch {
          // Fall back to server route if client hits StackExchange rate limit / requires server API key
          return await fetchWithCache<NormalizedStackOverflowUser>(
            cacheKey,
            "/api/stackoverflow/user",
            { query: cleanId },
            forceRefresh,
          );
        }
      } finally {
        isRefreshingRef.current = false;
      }
    },
    enabled: !!cleanId,
    retry: false,
  });

  const refresh = async () => {
    if (!cleanId) return;
    isRefreshingRef.current = true;
    await query.refetch();
  };

  return { ...query, refresh };
};
