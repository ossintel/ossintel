import { useMutation } from "@tanstack/react-query";
import type { BadgeSyncStatus } from "@/components/dashboard/badge-modal";
import type {
  BacklinkVerificationResult,
  UserIdentityMeta,
} from "@/lib/identity-verification";

export interface SyncUserBadgeInput {
  username: string;
  npm?: string;
  so?: string;
  orgLogins?: string[];
  proofPackageName?: string;
  expectedScore?: number;
  identityMeta?: UserIdentityMeta | null;
  forceSync?: boolean;
}

export interface SyncUserBadgeResult {
  status: BadgeSyncStatus;
  verification?: {
    npm?: BacklinkVerificationResult;
    stackoverflow?: BacklinkVerificationResult;
  };
  cacheKey?: number;
}

const isCdnBadgeUpToDate = async ({
  username,
  expectedScore,
  npm,
  so,
  identityMeta,
}: {
  username: string;
  expectedScore?: number;
  npm?: string;
  so?: string;
  identityMeta?: UserIdentityMeta | null;
}): Promise<boolean> => {
  if (expectedScore === undefined) return false;
  const persistedNpm = identityMeta?.identities?.npm?.verified
    ? identityMeta.identities.npm.handle
    : undefined;
  const persistedSo = identityMeta?.identities?.stackoverflow?.verified
    ? identityMeta.identities.stackoverflow.handle
    : undefined;

  if (
    (npm || undefined) !== persistedNpm ||
    (so || undefined) !== persistedSo
  ) {
    return false;
  }

  try {
    const res = await fetch(
      `https://raw.githubusercontent.com/ossintel/badges/main/user/${username.toLowerCase()}.json`,
      { cache: "no-store" },
    );
    if (!res.ok) return false;
    const badge = (await res.json()) as { message?: string };
    return badge.message === `${expectedScore}/100`;
  } catch {
    return false;
  }
};

export const useSyncUserBadge = () => {
  return useMutation<SyncUserBadgeResult, Error, SyncUserBadgeInput>({
    mutationFn: async ({
      username,
      npm,
      so,
      orgLogins,
      proofPackageName,
      expectedScore,
      identityMeta,
      forceSync,
    }) => {
      if (
        !forceSync &&
        !proofPackageName &&
        (await isCdnBadgeUpToDate({
          username,
          expectedScore,
          npm,
          so,
          identityMeta,
        }))
      ) {
        return { status: "synced" };
      }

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
