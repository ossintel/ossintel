import { useMutation } from "@tanstack/react-query";
import type { BadgeSyncStatus } from "@/components/dashboard/badge-modal";
import type { BacklinkVerificationResult } from "@/lib/identity-verification";

export interface SyncUserBadgeInput {
  username: string;
  npm?: string;
  so?: string;
  orgLogins?: string[];
  proofPackageName?: string;
}

export interface SyncUserBadgeResult {
  status: BadgeSyncStatus;
  verification?: {
    npm?: BacklinkVerificationResult;
    stackoverflow?: BacklinkVerificationResult;
  };
  cacheKey?: number;
}

export const useSyncUserBadge = () => {
  return useMutation<SyncUserBadgeResult, Error, SyncUserBadgeInput>({
    mutationFn: async ({ username, npm, so, orgLogins, proofPackageName }) => {
      const res = await fetch(
        `/api/badges/user/${encodeURIComponent(username)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify({
            npm: npm || undefined,
            so: so || undefined,
            orgLogins,
            proofPackageName,
          }),
        },
      );
      const data = await res.json();
      if (res.status === 401 || res.status === 403) {
        return { status: "unauthorized" };
      }
      if (res.status === 422 || data.synced === false) {
        return {
          status: "unverified",
          verification: data.verification,
        };
      }
      if (!res.ok) {
        return { status: "error" };
      }
      return {
        status: "synced",
        verification: data.verification,
        cacheKey: Date.now(),
      };
    },
  });
};
