import { NextResponse } from "next/server";
import { assertPrimaryAdmin } from "@/lib/auth/admin";
import { requireUser } from "@/lib/auth/cookies";
import { MigrationRequiredError } from "@/lib/auth/unauthorized";
import { getEnv } from "@/lib/cloudflare";
import { isNodeRuntime } from "@/lib/runtime";
import type {
  GitHubReleaseResponse,
  GitHubRepositoryResponse,
  GitHubWorkflowDispatchResponse,
  GitHubCompareResponse,
  UpdateChannel,
  UpdateConfigurationItem,
  UpdateDispatchConfig,
  UpdateStatus,
} from "./types";
import packageMetadata from "../../../../../package.json";

const GITHUB_API_URL = "https://api.github.com";
const GITHUB_API_VERSION = "2026-03-10";
const UPDATE_WORKFLOW = "deploy-update.yml";
const UPDATE_SOURCE_REPOSITORY = "hieunc229/mailflare";

export async function authorizeAdminRequest(request: Request) {
  const env = getEnv();
  let user: Awaited<ReturnType<typeof requireUser>>;

  try {
    user = await requireUser(env, request);
  } catch (error) {
    // A database behind on migrations is not a signed-out admin: let the 409 fallback answer.
    if (error instanceof MigrationRequiredError) throw error;
    return {
      error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
    };
  }

  try {
    assertPrimaryAdmin(user);
  } catch {
    return {
      error: NextResponse.json({ error: "Forbidden" }, { status: 403 }),
    };
  }

  return { env };
}

function getDispatchConfig(env: CloudflareEnv): UpdateDispatchConfig {
  const token = env.GITHUB_UPDATE_TOKEN?.trim();
  const repository = env.GITHUB_UPDATE_REPO?.trim();
  const ref = env.GITHUB_UPDATE_REF?.trim();

  if (!token) {
    throw new Error("GITHUB_UPDATE_TOKEN must be configured");
  }

  if (!repository) {
    throw new Error(
      "GITHUB_UPDATE_REPO must be configured as owner/repository",
    );
  }

  return { token, repository, ref: ref || undefined };
}

function getUpdateConfiguration(env: CloudflareEnv): UpdateConfigurationItem[] {
  return [
    {
      name: "GITHUB_UPDATE_TOKEN",
      configured: !!env.GITHUB_UPDATE_TOKEN?.trim(),
    },
    {
      name: "GITHUB_UPDATE_REPO",
      configured: !!env.GITHUB_UPDATE_REPO?.trim(),
    },
  ];
}

async function githubRequest<T>(
  path: string,
  init?: RequestInit,
): Promise<{ data?: T; response: Response }> {
  const env = getEnv();

  const response = await fetch(`${GITHUB_API_URL}${path}`, {
    cache: "no-store",
    ...init,
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${env.GITHUB_UPDATE_TOKEN || ""}`,
      "User-Agent": "mailflare",
      "Content-Type": "application/json",
      "X-GitHub-Api-Version": GITHUB_API_VERSION,
      ...init?.headers,
    },
  });

  if (response.statusText === "Forbidden") {
    return {
      response,
      data: { error: response.statusText } as T,
    };
  }

  const data =
    response.status === 204 ? undefined : ((await response.json()) as T);

  return { data, response };
}

async function getDispatchRef(config: UpdateDispatchConfig): Promise<string> {
  if (config.ref) return config.ref;

  const { data, response } = await githubRequest<GitHubRepositoryResponse>(
    `/repos/${config.repository}`,
  );
  if (!response.ok || !data?.default_branch) {
    throw new Error(
      data?.message ?? "Could not determine the repository default branch",
    );
  }

  return data.default_branch;
}

function parseVersion(version: string): number[] {
  const normalized = version.trim().replace(/^v/, "").split("-")[0];
  const parts = normalized.split(".");

  if (
    parts.length < 1 ||
    parts.length > 3 ||
    parts.some((part) => !/^\d+$/.test(part))
  ) {
    throw new Error(`Invalid application version: ${version}`);
  }

  return [0, 1, 2].map((index) => Number(parts[index] ?? 0));
}

function isNewerVersion(
  targetVersion: string,
  currentVersion: string,
): boolean {
  const target = parseVersion(targetVersion);
  const current = parseVersion(currentVersion);

  for (let index = 0; index < target.length; index += 1) {
    if (target[index] !== current[index]) {
      return target[index] > current[index];
    }
  }

  return false;
}

/** The tag of the latest published release, or null while the source repository has none. */
async function getLatestReleaseTag(): Promise<string | null> {
  const { data, response } = await githubRequest<GitHubReleaseResponse>(
    `/repos/${UPDATE_SOURCE_REPOSITORY}/releases/latest`,
  );
  if (response.status === 404) return null;
  if (!response.ok || !data?.tag_name) {
    throw new Error(data?.message ?? "Could not read the latest release");
  }
  return data.tag_name;
}

async function getCommitStatus(env: CloudflareEnv) {
  const config = getDispatchConfig(env);
  const ref = await getDispatchRef(config);
  const owner = config.repository.split("/")[0];
  const { data: upstream } = await githubRequest<GitHubRepositoryResponse>(
    `/repos/${UPDATE_SOURCE_REPOSITORY}`,
  );
  const branch = upstream?.default_branch ?? "main";
  const { data, response } = await githubRequest<GitHubCompareResponse>(
    `/repos/${UPDATE_SOURCE_REPOSITORY}/compare/${branch}...${owner}:${ref}`,
  );
  if (!response.ok || typeof data?.behind_by !== "number") {
    throw new Error(
      data?.message ?? "Could not compare this installation with the upstream repository",
    );
  }
  return { behindBy: data.behind_by, sha: data.base_commit?.sha ?? branch };
}

export async function getUpdateStatus(
  env: CloudflareEnv,
  channel: UpdateChannel = "release",
): Promise<UpdateStatus> {
  const currentVersion = packageMetadata.version;

  if (isNodeRuntime(env)) {
    return { configuration: [], configured: false, currentVersion };
  }

  const configuration = getUpdateConfiguration(env);
  const configured = configuration.every((item) => item.configured);

  if (!configured) {
    return {
      configuration,
      configured,
      currentVersion,
    };
  }

  getDispatchConfig(env);

  if (channel === "commit") {
    const { behindBy, sha } = await getCommitStatus(env);
    return {
      available: behindBy > 0,
      channel,
      commitsBehind: behindBy,
      configuration,
      configured,
      currentVersion,
      repository: UPDATE_SOURCE_REPOSITORY,
      targetVersion: sha.slice(0, 7),
      targetCommit: sha,
    };
  }

  const targetTag = (await getLatestReleaseTag()) ?? undefined;
  const targetVersion = targetTag?.replace(/^v/, "");

  return {
    available: !!targetVersion && isNewerVersion(targetVersion, currentVersion),
    channel,
    configuration,
    configured,
    currentVersion,
    repository: UPDATE_SOURCE_REPOSITORY,
    targetVersion,
    targetTag,
  };
}

/** `target` is the release tag or commit the update was offered for; the workflow installs exactly that. */
export async function dispatchUpdateWorkflow(target?: string) {
  const env = getEnv();

  const config = getDispatchConfig(env);
  const repository = config.repository;
  const ref = await getDispatchRef(config);

  // Dispatch by workflow file name; GitHub accepts it in place of the numeric
  // workflow id, so this does not depend on the workflow's display name.
  const dispatch = (body: object) =>
    githubRequest<GitHubWorkflowDispatchResponse>(
      `/repos/${repository}/actions/workflows/${UPDATE_WORKFLOW}/dispatches`,
      { method: "POST", body: JSON.stringify(body) },
    );
  let { data, response } = await dispatch(target ? { ref, inputs: { target } } : { ref });
  // A workflow installed before the `target` input rejects it; running it once is what installs the new one.
  if (target && response.status === 422 && /unexpected inputs/i.test(data?.message ?? "")) {
    ({ data, response } = await dispatch({ ref }));
  }

  if (!response.ok) {
    throw new Error(
      data?.message ??
        `GitHub returned HTTP ${response.status} dispatching ${UPDATE_WORKFLOW} in ${repository}`,
    );
  }

  return {
    ref,
    repository,
    runUrl: data?.html_url,
    workflowRunId: data?.workflow_run_id,
  };
}
