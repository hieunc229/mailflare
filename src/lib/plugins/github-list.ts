/** Reads and commits the plugin list file in the installation repository. */
const API = "https://api.github.com";
export const LIST_PATH = "mailflare.config.json";
/** The source repository, under its current and former name: an app deployed from it must never commit its own plugin list there. */
const UPSTREAM_REPOSITORIES = ["coworkinc/mailflare", "hieunc229/mailflare"];

export type RepositoryTarget = { token: string; repository: string; ref: string | null };

export function repositoryTarget(env: CloudflareEnv): RepositoryTarget | { reason: string } {
	const token = env.GITHUB_UPDATE_TOKEN?.trim();
	const repository = env.GITHUB_UPDATE_REPO?.trim();
	if (!token || !repository) return { reason: "Set GITHUB_UPDATE_TOKEN and GITHUB_UPDATE_REPO so Mailflare can update the plugin list" };
	if (!/^[\w.-]+\/[\w.-]+$/.test(repository)) return { reason: "GITHUB_UPDATE_REPO must be owner/repository" };
	if (UPSTREAM_REPOSITORIES.includes(repository.toLowerCase())) return { reason: "The plugin list is not committed to the Mailflare source repository" };
	return { token, repository, ref: env.GITHUB_UPDATE_REF?.trim() || null };
}

async function request(target: RepositoryTarget, fetcher: typeof fetch, path: string, init?: RequestInit) {
	return fetcher(`${API}/repos/${target.repository}${path}`, {
		...init,
		signal: AbortSignal.timeout(10_000),
		headers: { Accept: "application/vnd.github+json", Authorization: `Bearer ${target.token}`, "User-Agent": "mailflare", "Content-Type": "application/json", "X-GitHub-Api-Version": "2022-11-28" },
	});
}

async function failure(response: Response): Promise<Error> {
	const body = (await response.json().catch(() => null)) as { message?: string } | null;
	return new Error(`GitHub answered ${response.status}${body?.message ? `: ${body.message}` : ""}`);
}

export async function readListFile(target: RepositoryTarget, fetcher: typeof fetch = fetch): Promise<{ text: string; sha: string } | null> {
	const query = target.ref ? `?ref=${encodeURIComponent(target.ref)}` : "";
	const response = await request(target, fetcher, `/contents/${LIST_PATH}${query}`);
	if (response.status === 404) {
		// 404 also means "no access to the repository", which must not look like a missing file.
		const repository = await request(target, fetcher, "");
		if (!repository.ok) throw await failure(repository);
		return null;
	}
	if (!response.ok) throw await failure(response);
	const body = (await response.json()) as { content: string; sha: string };
	return { text: new TextDecoder().decode(Uint8Array.from(atob(body.content.replace(/\s/g, "")), (char) => char.charCodeAt(0))), sha: body.sha };
}

/** Commits the file; `sha` must be the version being replaced, so a concurrent edit is refused, not overwritten. */
export async function writeListFile(target: RepositoryTarget, text: string, sha: string | null, fetcher: typeof fetch = fetch): Promise<void> {
	const content = btoa(Array.from(new TextEncoder().encode(text), (byte) => String.fromCharCode(byte)).join(""));
	const response = await request(target, fetcher, `/contents/${LIST_PATH}`, {
		method: "PUT",
		body: JSON.stringify({ message: "Update the Mailflare plugin list", content, ...(sha ? { sha } : {}), ...(target.ref ? { branch: target.ref } : {}) }),
	});
	if (!response.ok) throw await failure(response);
}

/** The workflow that changes the plugin list (`.github/workflows/plugin-update.yml`), which arrives with a Mailflare update. */
export const PLUGIN_UPDATE_WORKFLOW = "plugin-update.yml";

export class WorkflowMissingError extends Error {
	constructor() {
		super("This installation's repository does not have the plugin update workflow yet. Update Mailflare first (Admin overview → Update), then try again.");
	}
}

export type WorkflowRun = { id: number; url: string; status: string; conclusion: string | null; createdAt: string };

const toRun = (run: { id: number; html_url: string; status: string; conclusion: string | null; created_at: string }): WorkflowRun => ({ id: run.id, url: run.html_url, status: run.status, conclusion: run.conclusion, createdAt: run.created_at });

/** Starts the plugin update workflow. The inputs travel as workflow inputs, which the workflow only reads through `env`. */
export async function dispatchPluginUpdate(target: RepositoryTarget, inputs: { changes: string; base: string }, fetcher: typeof fetch = fetch): Promise<WorkflowRun | null> {
	let ref = target.ref;
	if (!ref) {
		const repository = await request(target, fetcher, "");
		if (!repository.ok) throw await failure(repository);
		ref = ((await repository.json()) as { default_branch: string }).default_branch;
	}
	const response = await request(target, fetcher, `/actions/workflows/${PLUGIN_UPDATE_WORKFLOW}/dispatches`, { method: "POST", body: JSON.stringify({ ref, inputs }) });
	if (response.status === 404) throw new WorkflowMissingError();
	if (response.status === 422) {
		const body = (await response.json().catch(() => null)) as { message?: string } | null;
		// The file exists but does not know the inputs, or has no `workflow_dispatch`: it is an older copy.
		if (/inputs|workflow_dispatch/i.test(body?.message ?? "")) throw new WorkflowMissingError();
		throw new Error(`GitHub answered 422${body?.message ? `: ${body.message}` : ""}`);
	}
	if (!response.ok) throw await failure(response);
	const body = (await response.json().catch(() => null)) as { workflow_run_id?: number; html_url?: string } | null;
	return body?.workflow_run_id ? { id: body.workflow_run_id, url: body.html_url ?? "", status: "queued", conclusion: null, createdAt: new Date().toISOString() } : null;
}

/** The run with this id, or null when GitHub does not know it. */
export async function readWorkflowRun(target: RepositoryTarget, id: number, fetcher: typeof fetch = fetch): Promise<WorkflowRun | null> {
	const response = await request(target, fetcher, `/actions/runs/${id}`);
	if (response.status === 404) return null;
	if (!response.ok) throw await failure(response);
	return toRun(await response.json());
}

/** The newest plugin update run started at or after `since` (the dispatch gives no run id on every plan). */
export async function findWorkflowRun(target: RepositoryTarget, since: Date, fetcher: typeof fetch = fetch): Promise<WorkflowRun | null> {
	const response = await request(target, fetcher, `/actions/workflows/${PLUGIN_UPDATE_WORKFLOW}/runs?event=workflow_dispatch&per_page=5`);
	if (!response.ok) throw await failure(response);
	const runs = ((await response.json()) as { workflow_runs?: Parameters<typeof toRun>[0][] }).workflow_runs ?? [];
	// A few seconds of slack: the clocks of GitHub and this server differ a little.
	return runs.map(toRun).find((run) => Date.parse(run.createdAt) >= since.getTime() - 15_000) ?? null;
}
