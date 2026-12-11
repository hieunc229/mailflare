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
