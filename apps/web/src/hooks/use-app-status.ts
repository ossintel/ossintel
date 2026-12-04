import { useQuery } from "@tanstack/react-query";

export interface AppStatusResponse {
  isAppInstalled: boolean;
  uninstalledOrgs: string[];
}

interface UseAppStatusOptions {
  login: string;
  orgs?: string[];
  enabled?: boolean;
  prevInstalled?: boolean;
  prevUninstalledCount?: number;
  onStatusImproved?: () => void | Promise<void>;
}

export const useAppStatus = ({
  login,
  orgs = [],
  enabled = true,
  prevInstalled = false,
  prevUninstalledCount = 0,
  onStatusImproved,
}: UseAppStatusOptions) => {
  const orgsKey = orgs.join(",");

  return useQuery<AppStatusResponse>({
    queryKey: ["app-status", login.toLowerCase(), orgsKey],
    queryFn: async () => {
      const res = await fetch(
        `/api/github/app-status?login=${encodeURIComponent(login)}&orgs=${encodeURIComponent(orgsKey)}&refresh=1`,
        { cache: "no-store" },
      );
      if (!res.ok) {
        throw new Error("Failed to check GitHub App status");
      }
      const status = (await res.json()) as AppStatusResponse;
      if (
        (status.isAppInstalled && !prevInstalled) ||
        status.uninstalledOrgs.length < prevUninstalledCount
      ) {
        void onStatusImproved?.();
      }
      return status;
    },
    enabled: enabled && !!login,
    refetchOnWindowFocus: true,
    refetchOnMount: false,
    staleTime: 0,
    retry: false,
  });
};
