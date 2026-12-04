import { fetchNpmUser, type NormalizedNpmUser } from "@ossintel/npm";
import { useQuery } from "@tanstack/react-query";
import { useRef } from "react";
import { getCacheItem, setCacheItem } from "@/lib/cache";

export const useNpmUser = (username: string) => {
  const cleanUsername = username?.trim();
  const isRefreshingRef = useRef(false);

  const query = useQuery({
    queryKey: ["npm-user", cleanUsername?.toLowerCase()],
    queryFn: async () => {
      const forceRefresh = isRefreshingRef.current;
      const cacheKey = `npm-user:${cleanUsername.toLowerCase()}`;
      try {
        if (!forceRefresh) {
          const cached = await getCacheItem<NormalizedNpmUser>(cacheKey);
          if (cached) return cached;
        }
        const data = await fetchNpmUser(cleanUsername);
        await setCacheItem(cacheKey, data);
        return data;
      } finally {
        isRefreshingRef.current = false;
      }
    },
    enabled: !!cleanUsername,
    retry: false,
  });

  const refresh = async () => {
    if (!cleanUsername) return;
    isRefreshingRef.current = true;
    await query.refetch();
  };

  return { ...query, refresh };
};
