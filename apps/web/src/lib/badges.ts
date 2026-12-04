import type {
  NormalizedContributor,
  NormalizedLanguage,
  NormalizedRelease,
  NormalizedRepository,
} from "@ossintel/github-normalizer";
import type { PackageManifest } from "@ossintel/input-parser";
import { fetchNpmUser, type NormalizedNpmPackage } from "@ossintel/npm";
import type {
  IdentityScores,
  PackageVelocity,
  RepositoryScores,
} from "@ossintel/scoring";
import {
  calculateIdentityScore,
  calculateRepositoryScore,
} from "@ossintel/scoring";
import { fetchStackOverflowUser } from "@ossintel/stackoverflow";
import { Octokit } from "octokit";
import {
  generateOSSIQBadgeSvg,
  getScoreHexColor,
  OSSINTEL_EYE_LOGO_BASE64,
} from "./badge-svg";
import { getInstallationToken } from "./github-app";

export { generateOSSIQBadgeSvg, getScoreHexColor, OSSINTEL_EYE_LOGO_BASE64 };

import {
  fetchUserIdentityMeta,
  type UserIdentityMeta,
} from "./identity-verification";
import {
  getCachedDeveloperData,
  getCachedOrganizationData,
  getCachedRepositoryData,
} from "./server-cache";

export interface ShieldsBadgeData {
  schemaVersion: 1;
  label: string;
  message: string;
  color: string;
  labelColor?: string;
  isError?: boolean;
  namedLogo?: string;
  logoSvg?: string;
  logoColor?: string;
  logoWidth?: number;
  logoPosition?: string;
  style?: "flat" | "flat-square" | "plastic" | "for-the-badge" | "social";
  cacheSeconds?: number;
}

export type RepoMetric =
  | "overall"
  | "velocity"
  | "health"
  | "activity"
  | "community"
  | "impact"
  | "risk";

export type UserMetric = "overall" | "maintainer" | "contributor" | "influence";

export interface BadgeOptions {
  style?: "flat" | "flat-square" | "plastic" | "for-the-badge" | "social";
  label?: string;
  logo?: string;
  cacheSeconds?: number;
}

export const BADGE_CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
} as const;

export const BADGE_CACHE_HEADERS = {
  "Content-Type": "application/json",
  "Access-Control-Allow-Origin": "*",
  "Cache-Control":
    "public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400",
} as const;

export const BADGE_ERROR_RESPONSE: ShieldsBadgeData = {
  schemaVersion: 1,
  label: "OSSIntel",
  message: "unavailable",
  color: "inactive",
  isError: true,
};

export const parseBadgeQueryParams = (requestUrl: string) => {
  const url = new URL(requestUrl);
  return {
    style:
      (url.searchParams.get("style") as BadgeOptions["style"]) || undefined,
    label: url.searchParams.get("label") || undefined,
    logo: url.searchParams.get("logo") || undefined,
    metric: url.searchParams.get("metric") || "overall",
    npm: url.searchParams.get("npm") || undefined,
    so: url.searchParams.get("so") || undefined,
  };
};

export const createShieldsBadge = (
  label: string,
  message: string,
  color: string,
  options: BadgeOptions = {},
): ShieldsBadgeData => {
  const badge: ShieldsBadgeData = {
    schemaVersion: 1,
    label: options.label || label,
    message,
    color,
    namedLogo: options.logo ?? "github",
    cacheSeconds: options.cacheSeconds ?? 3600,
  };

  if (options.style) {
    badge.style = options.style;
  }

  return badge;
};

export interface RepoBadgeOptions extends BadgeOptions {
  metric?: RepoMetric;
}

export interface UserBadgeOptions extends BadgeOptions {
  metric?: UserMetric;
  npm?: string;
  so?: string;
}

/**
 * Score-to-color mapping calibrated to OSSIntel standard tiers:
 * - 85+: brightgreen (#10b981) - Peak ecosystem tier
 * - 70-84: green (#22c55e) - Solid production grade
 * - 50-69: yellow (#eab308) - Moderate activity
 * - 30-49: orange (#f59e0b) - Low/emerging traction
 * - <30: red (#f43f5e) - Stale or minimal adoption
 */
export const getScoreColor = (score: number): string => {
  if (score >= 85) return "brightgreen";
  if (score >= 70) return "green";
  if (score >= 50) return "yellow";
  if (score >= 30) return "orange";
  return "red";
};

/**
 * Risk score color mapping (inverse: lower is safer):
 * - <= 20: brightgreen (Minimal risk)
 * - <= 40: green (Low risk)
 * - <= 60: yellow (Moderate risk)
 * - <= 80: orange (Elevated risk)
 * - > 80: red (High risk)
 */
export const getRiskScoreColor = (risk: number): string => {
  if (risk <= 20) return "brightgreen";
  if (risk <= 40) return "green";
  if (risk <= 60) return "yellow";
  if (risk <= 80) return "orange";
  return "red";
};

/**
 * Formats a Shields.io badge object for a repository.
 */
export const formatRepoBadge = (
  scores: RepositoryScores,
  options: RepoBadgeOptions = {},
): ShieldsBadgeData => {
  const metric = options.metric || "overall";
  let defaultLabel = "OSSIQ";
  let message = `${scores.overall}/100`;
  let color = getScoreColor(scores.overall);

  switch (metric) {
    case "velocity":
      defaultLabel = "OSS Velocity";
      message = `${scores.velocity ?? 0}/100`;
      color = getScoreColor(scores.velocity ?? 0);
      break;
    case "health":
      defaultLabel = "OSS Health";
      message = `${scores.health}/100`;
      color = getScoreColor(scores.health);
      break;
    case "activity":
      defaultLabel = "OSS Activity";
      message = `${scores.activity}/100`;
      color = getScoreColor(scores.activity);
      break;
    case "community":
      defaultLabel = "OSS Community";
      message = `${scores.community}/100`;
      color = getScoreColor(scores.community);
      break;
    case "impact":
      defaultLabel = "OSS Impact";
      message = `${scores.impact}/100`;
      color = getScoreColor(scores.impact);
      break;
    case "risk":
      defaultLabel = "OSS Risk";
      message = `${scores.risk}/100`;
      color = getRiskScoreColor(scores.risk);
      break;
    default:
      defaultLabel = "OSSIQ";
      message = `${scores.overall}/100`;
      color = getScoreColor(scores.overall);
      break;
  }

  return createShieldsBadge(defaultLabel, message, color, options);
};

/**
 * Formats a Shields.io badge object for a user or organization.
 */
export const formatUserBadge = (
  scores: IdentityScores,
  options: UserBadgeOptions = {},
): ShieldsBadgeData => {
  const metric = options.metric || "overall";
  let defaultLabel = "OSSIQ";
  let message = `${scores.overall}/100`;
  let color = getScoreColor(scores.overall);

  switch (metric) {
    case "maintainer":
      defaultLabel = "OSS Maintainer";
      message = `${scores.maintainer}/100`;
      color = getScoreColor(scores.maintainer);
      break;
    case "contributor":
      defaultLabel = "OSS Contributor";
      message = `${scores.contributor}/100`;
      color = getScoreColor(scores.contributor);
      break;
    case "influence":
      defaultLabel = "OSS Influence";
      message = `${scores.influence}/100`;
      color = getScoreColor(scores.influence);
      break;
    default:
      defaultLabel = "OSSIQ";
      message = `${scores.overall}/100`;
      color = getScoreColor(scores.overall);
      break;
  }

  return createShieldsBadge(defaultLabel, message, color, options);
};

/**
 * Maps raw API repository data to calculated RepositoryScores.
 */
export const calculateRepoScoreFromRaw = (raw: {
  repository: NormalizedRepository;
  contributors: NormalizedContributor[];
  releases: NormalizedRelease[];
  languages: NormalizedLanguage[];
  packageManifests?: PackageManifest[];
  npmPackages?: NormalizedNpmPackage[];
  packageVelocities?: PackageVelocity[];
}): RepositoryScores => {
  return calculateRepositoryScore({
    repository: raw.repository,
    contributors: raw.contributors,
    releases: raw.releases,
    languages: raw.languages,
    packageManifests: raw.packageManifests,
    npmPackages: raw.npmPackages,
    packageVelocities: raw.packageVelocities,
  });
};

const resolveBadgeReadToken = async (
  login?: string,
): Promise<string | undefined> => {
  if (login) {
    const appToken = await getInstallationToken(login);
    if (appToken) return appToken;
  }
  return (
    process.env.GITHUB_BADGES_SYNC_TOKEN ||
    process.env.GITHUB_TOKEN ||
    process.env.GITHUB_PAT
  );
};

/**
 * Retrieves repository metrics from cache/API and formats as a Shields.io badge.
 */
export const getRepoBadge = async (
  owner: string,
  repo: string,
  options: RepoBadgeOptions = {},
): Promise<ShieldsBadgeData> => {
  const token = await resolveBadgeReadToken(owner);
  const raw = await getCachedRepositoryData(owner, repo, { token });
  const scores = calculateRepoScoreFromRaw(raw);
  return formatRepoBadge(scores, options);
};

/**
 * Retrieves developer metrics from cache/API and formats as a Shields.io badge.
 */
export const getUserBadge = async (
  username: string,
  options: UserBadgeOptions = {},
): Promise<ShieldsBadgeData> => {
  const token = await resolveBadgeReadToken(username);
  const raw = await getCachedDeveloperData(username, 10, { token });

  const meta =
    !options.npm || !options.so ? await fetchUserIdentityMeta(username) : null;

  const configIdentities = (
    raw.config as
      | (typeof raw.config & {
          identities?: { npm?: string; stackoverflow?: string };
        })
      | undefined
  )?.identities;

  const npmHandle =
    options.npm ||
    configIdentities?.npm ||
    (meta?.identities?.npm?.verified ? meta.identities.npm.handle : undefined);
  const soId =
    options.so ||
    configIdentities?.stackoverflow ||
    (meta?.identities?.stackoverflow?.verified
      ? meta.identities.stackoverflow.handle
      : undefined);

  const [npmUser, stackoverflowUser, orgReposList] = await Promise.all([
    npmHandle
      ? fetchNpmUser(npmHandle).catch((err) => {
          console.error(`[Badges] Failed to fetch npm user ${npmHandle}:`, err);
          return null;
        })
      : Promise.resolve(null),
    soId
      ? fetchStackOverflowUser(soId, {
          apiKey: process.env.STACKEXCHANGE_API_KEY,
        }).catch((err) => {
          console.error(`[Badges] Failed to fetch SO user ${soId}:`, err);
          return null;
        })
      : Promise.resolve(null),
    Promise.all(
      (raw.metadata.organizations || []).map(async (org) => {
        const orgToken = await resolveBadgeReadToken(org.login);
        return getCachedOrganizationData(org.login, { token: orgToken })
          .then((d) => d.repositories || [])
          .catch(() => []);
      }),
    ),
  ]);

  const scores = calculateIdentityScore({
    repositories: [...raw.repositories, ...orgReposList.flat()],
    externalContributions: raw.externalContributions,
    organizations: raw.metadata.organizations,
    npmUser,
    stackoverflowUser,
  });

  return formatUserBadge(scores, options);
};

export interface SyncFileOptions {
  repoOwner?: string; // defaults to process.env.GITHUB_BADGES_OWNER || "ossintel"
  repoName?: string; // defaults to process.env.GITHUB_BADGES_REPO || "badges"
  branch?: string; // defaults to process.env.GITHUB_BADGES_BRANCH || undefined (default branch)
  filePath: string;
  content: string;
  commitMessage?: string;
}

export interface SyncBadgeOptions {
  repoOwner?: string; // defaults to process.env.GITHUB_BADGES_OWNER || "ossintel"
  repoName?: string; // defaults to process.env.GITHUB_BADGES_REPO || "badges"
  branch?: string; // defaults to process.env.GITHUB_BADGES_BRANCH || undefined (default branch)
  filePath: string; // e.g. "repo/owner/repo.json"
  badgeData: ShieldsBadgeData;
  commitMessage?: string;
}

/**
 * Writes or updates any file directly in the GitHub App repository.
 * Zero-infrastructure hosting via GitHub Raw CDN.
 */
export const syncFileToGithubAppRepo = async ({
  repoOwner = process.env.GITHUB_BADGES_OWNER || "ossintel",
  repoName = process.env.GITHUB_BADGES_REPO || "badges",
  branch = process.env.GITHUB_BADGES_BRANCH || undefined,
  filePath,
  content,
  commitMessage,
}: SyncFileOptions): Promise<boolean> => {
  const cleanPath = filePath.replace(/^\/+/, "");
  return await syncFilesToGithubAppRepo({
    repoOwner,
    repoName,
    branch,
    files: [{ filePath: cleanPath, content }],
    commitMessage:
      commitMessage || `chore(badges): update ${cleanPath} [skip ci]`,
  });
};

/**
 * Writes or updates the tiny JSON badge file directly in the GitHub App repository.
 * Zero-infrastructure hosting via GitHub Raw CDN.
 */
export const syncBadgeToGithubAppRepo = async ({
  repoOwner,
  repoName,
  branch,
  filePath,
  badgeData,
  commitMessage,
}: SyncBadgeOptions): Promise<boolean> => {
  const jsonContent = `${JSON.stringify(badgeData, null, 2)}\n`;
  return await syncFileToGithubAppRepo({
    repoOwner,
    repoName,
    branch,
    filePath,
    content: jsonContent,
    commitMessage:
      commitMessage ||
      `chore(badges): update ${filePath.replace(/^\/+/, "")} for ${badgeData.label} [skip ci]`,
  });
};

export interface SyncFilesOptions {
  repoOwner?: string;
  repoName?: string;
  branch?: string;
  files: Array<{ filePath: string; content: string }>;
  commitMessage: string;
}

/**
 * Atomically writes or updates multiple files in a single commit via GitHub Git Data API.
 * Avoids 409 conflicts and multiple commits when updating .json, .svg, -light.svg, and meta/.
 */
export const syncFilesToGithubAppRepo = async ({
  repoOwner = process.env.GITHUB_BADGES_OWNER || "ossintel",
  repoName = process.env.GITHUB_BADGES_REPO || "badges",
  branch = process.env.GITHUB_BADGES_BRANCH || undefined,
  files,
  commitMessage,
}: SyncFilesOptions): Promise<boolean> => {
  const token =
    process.env.GITHUB_BADGES_SYNC_TOKEN ||
    process.env.GITHUB_TOKEN ||
    process.env.GITHUB_PAT;

  if (!token) {
    console.warn(
      `[Badges] Skipping GitHub repo batch sync: No sync token found. Set GITHUB_BADGES_SYNC_TOKEN (or GITHUB_TOKEN / GITHUB_PAT).`,
    );
    return false;
  }

  const normalizedFiles = files.map((f) => ({
    filePath: f.filePath.replace(/^\/+/, ""),
    content: f.content,
  }));

  try {
    const octokit = new Octokit({ auth: token });
    let targetBranch = branch;
    if (!targetBranch) {
      const { data: repoData } = await octokit.rest.repos.get({
        owner: repoOwner,
        repo: repoName,
      });
      targetBranch = repoData.default_branch || "main";
    }

    // Idempotency check: inspect existing files in parallel
    const changedFiles: Array<{ filePath: string; content: string }> = [];
    await Promise.all(
      normalizedFiles.map(async (file) => {
        try {
          const { data: existing } = await octokit.rest.repos.getContent({
            owner: repoOwner,
            repo: repoName,
            path: file.filePath,
            ref: targetBranch,
          });
          if (!Array.isArray(existing) && "content" in existing) {
            const currentContent = Buffer.from(
              existing.content,
              "base64",
            ).toString("utf-8");
            if (currentContent.trim() === file.content.trim()) {
              return;
            }
          }
          changedFiles.push(file);
        } catch (err: unknown) {
          const status = (err as { status?: number })?.status;
          if (status !== 404) {
            console.warn(
              `[Badges] Could not inspect ${file.filePath} in ${repoOwner}/${repoName}:`,
              err,
            );
          }
          changedFiles.push(file);
        }
      }),
    );

    if (changedFiles.length === 0) {
      console.log(
        `[Badges] All ${normalizedFiles.length} files already up to date in ${repoOwner}/${repoName}.`,
      );
      return true;
    }

    const { data: refData } = await octokit.rest.git.getRef({
      owner: repoOwner,
      repo: repoName,
      ref: `heads/${targetBranch}`,
    });
    const latestCommitSha = refData.object.sha;

    const { data: commitData } = await octokit.rest.git.getCommit({
      owner: repoOwner,
      repo: repoName,
      commit_sha: latestCommitSha,
    });
    const baseTreeSha = commitData.tree.sha;

    const treeItems = await Promise.all(
      changedFiles.map(async (file) => {
        const { data: blob } = await octokit.rest.git.createBlob({
          owner: repoOwner,
          repo: repoName,
          content: Buffer.from(file.content).toString("base64"),
          encoding: "base64",
        });
        return {
          path: file.filePath,
          mode: "100644" as const,
          type: "blob" as const,
          sha: blob.sha,
        };
      }),
    );

    const { data: newTree } = await octokit.rest.git.createTree({
      owner: repoOwner,
      repo: repoName,
      base_tree: baseTreeSha,
      tree: treeItems,
    });

    const { data: newCommit } = await octokit.rest.git.createCommit({
      owner: repoOwner,
      repo: repoName,
      message: commitMessage,
      tree: newTree.sha,
      parents: [latestCommitSha],
    });

    await octokit.rest.git.updateRef({
      owner: repoOwner,
      repo: repoName,
      ref: `heads/${targetBranch}`,
      sha: newCommit.sha,
    });

    console.log(
      `[Badges] Committed ${changedFiles.length} files in single commit (${newCommit.sha.slice(0, 7)}) to ${repoOwner}/${repoName}@${targetBranch}`,
    );
    return true;
  } catch (error) {
    console.error(
      `[Badges] Failed atomic batch commit to ${repoOwner}/${repoName}:`,
      error,
    );
    return false;
  }
};

export const createBadgeOptionsResponse = () =>
  new Response(null, {
    status: 204,
    headers: BADGE_CORS_HEADERS,
  });

/**
 * Syncs an already-formatted overall badge JSON + dark/light SVGs in one atomic commit.
 */
export const syncOverallBadgeFromData = async (
  targetPath: string,
  badgeData: ShieldsBadgeData,
): Promise<boolean> => {
  const cleanTarget = targetPath.replace(/^\/+/, "").toLowerCase();
  const parsedScore = Number.parseInt(
    badgeData.message.split("/")[0] || "",
    10,
  );
  const files = [
    {
      filePath: `${cleanTarget}.json`,
      content: `${JSON.stringify(badgeData, null, 2)}\n`,
    },
    ...(!Number.isNaN(parsedScore)
      ? [
          {
            filePath: `${cleanTarget}.svg`,
            content: generateOSSIQBadgeSvg({
              score: parsedScore,
              theme: "dark",
            }),
          },
          {
            filePath: `${cleanTarget}-light.svg`,
            content: generateOSSIQBadgeSvg({
              score: parsedScore,
              theme: "light",
            }),
          },
        ]
      : []),
  ];

  return await syncFilesToGithubAppRepo({
    files,
    commitMessage: `chore(badges): update ${cleanTarget} [skip ci]`,
  });
};

/**
 * Sync repo overall badge (JSON, dark SVG, light SVG) to ossintel/badges repo in one atomic commit
 */
export const syncRepoBadgeBackground = async (
  owner: string,
  repo: string,
  scores: RepositoryScores,
): Promise<boolean> => {
  const badgeData = formatRepoBadge(scores, { metric: "overall" });
  const darkSvg = generateOSSIQBadgeSvg({
    score: scores.overall,
    theme: "dark",
  });
  const lightSvg = generateOSSIQBadgeSvg({
    score: scores.overall,
    theme: "light",
  });
  const cleanOwner = owner.toLowerCase();
  const cleanRepo = repo.toLowerCase();

  return await syncFilesToGithubAppRepo({
    files: [
      {
        filePath: `repo/${cleanOwner}/${cleanRepo}.json`,
        content: `${JSON.stringify(badgeData, null, 2)}\n`,
      },
      {
        filePath: `repo/${cleanOwner}/${cleanRepo}.svg`,
        content: darkSvg,
      },
      {
        filePath: `repo/${cleanOwner}/${cleanRepo}-light.svg`,
        content: lightSvg,
      },
    ],
    commitMessage: `chore(badges): update repo/${cleanOwner}/${cleanRepo} (${scores.overall}/100) [skip ci]`,
  });
};

/**
 * Sync user overall badge (JSON, dark SVG, light SVG, plus optional extra files) in one atomic commit
 */
export const syncUserBadgeBackground = async (
  username: string,
  scores: IdentityScores,
  extraFiles: Array<{ filePath: string; content: string }> = [],
): Promise<boolean> => {
  const badgeData = formatUserBadge(scores, { metric: "overall" });
  const darkSvg = generateOSSIQBadgeSvg({
    score: scores.overall,
    theme: "dark",
  });
  const lightSvg = generateOSSIQBadgeSvg({
    score: scores.overall,
    theme: "light",
  });
  const cleanUser = username.toLowerCase();

  return await syncFilesToGithubAppRepo({
    files: [
      {
        filePath: `user/${cleanUser}.json`,
        content: `${JSON.stringify(badgeData, null, 2)}\n`,
      },
      {
        filePath: `user/${cleanUser}.svg`,
        content: darkSvg,
      },
      {
        filePath: `user/${cleanUser}-light.svg`,
        content: lightSvg,
      },
      ...extraFiles,
    ],
    commitMessage: `chore(badges): update user/${cleanUser} (${scores.overall}/100) [skip ci]`,
  });
};

/**
 * Persists verified identity metadata (npm, Stack Overflow, proofs) to `ossintel/badges`.
 */
export const syncUserIdentityMeta = async (
  username: string,
  meta: UserIdentityMeta,
): Promise<boolean> => {
  const cleanUser = username.toLowerCase();
  return await syncFileToGithubAppRepo({
    filePath: `meta/user/${cleanUser}.json`,
    content: `${JSON.stringify(meta, null, 2)}\n`,
    commitMessage: `chore(meta): update verified identities for ${cleanUser} [skip ci]`,
  });
};
