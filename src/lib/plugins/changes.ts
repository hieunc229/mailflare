import sdkPackage from "../../plugins/sdk/package.json";
import { applyChanges, parseChanges } from "../../../scripts/plugin-changes-utils.mjs";
import { auditPluginChange, PluginChangeError, setPluginEnabled } from "./admin";
import { cleanupPluginData } from "./data";
import { dispatchPluginUpdate, findWorkflowRun, readListFile, readWorkflowRun, repositoryTarget, WorkflowMissingError, type WorkflowRun } from "./github-list";
import { runLifecycleHook } from "./host";
import type { PluginSaveStatus } from "./list-types";
import { canSave, planChanges, type ChangePlan, type ChangeRequest } from "./changes-utils";
import { listKey, PLUGIN_ORGANIZATION } from "./list-utils";
import { readPluginLibrary } from "./plugin-index";
import { savePluginState } from "./state";
import { createPluginStorage } from "./storage";
import { catalog } from "./catalog";
import { detectUsage } from "./usage";
import { isOffWorkers, isVercelRuntime } from "@/lib/runtime";

const SDK_VERSION = (sdkPackage as { version: string }).version;

/**
 * Saving a change to the plugin list. The admin's list is final: one save is one run of the `plugin-update.yml`
 * workflow in the installation repository, which checks the releases, changes `mailflare.config.json` and pushes once.
 * The push deploys. This file plans the change, starts the run, and follows it until the new build is live.
 */

export type SaveRecord = {
	id: string;
	/** `running`: the workflow is working. `deploying`: it pushed, the new build is not live yet. `failed`: it did not push. `manual`: nothing can push from here, the file is shown. */
	state: "running" | "deploying" | "failed" | "manual";
	/** The build that was running when the change was saved: the new build has another id. */
	buildId: string;
	at: string;
	by: string;
	summary: string[];
	setIds: string[];
	removeIds: string[];
	/** Apps to empty once the workflow has pushed ("Delete data" was chosen). */
	deleteData: string[];
	cleaned: boolean;
	runId: number | null;
	runUrl: string | null;
	detail: string | null;
	/** The file to copy by hand, for `manual`. */
	listFile: string | null;
	/** What puts the list back as it was before this change; null when there is nothing to put back. */
	undo: { set: Record<string, string>; remove: string[] } | null;
	/** Lines about data the admin asked to delete that was kept. */
	kept: string[];
	/** This save undoes the one before it: the list goes back to what the running build already has. */
	undoing?: boolean;
};

export type SaveStatus = PluginSaveStatus;

// `$core` cannot be a plugin id, so no plugin can read or forge this record.
const store = (env: CloudflareEnv) => createPluginStorage(env, "$core");
const DEPLOY_WAIT_MS = 3 * 60 * 60 * 1000;
/** A deploy that is not live after this long may be broken: the change can be undone. */
export const UNDO_AFTER_MS = 15 * 60 * 1000;
/** A workflow run that has not ended after this long is treated as stuck. */
const RUN_STUCK_MS = 30 * 60 * 1000;
const NOTICE_MS = 7 * 24 * 60 * 60 * 1000;

export class PluginPlanError extends PluginChangeError {
	constructor(message: string, readonly plan: ChangePlan) {
		super(message, 409);
	}
}

async function planInput(env: CloudflareEnv, request: ChangeRequest) {
	const library = await readPluginLibrary(env);
	return {
		request,
		installed: catalog.available,
		included: catalog.included,
		listed: library?.entries ?? null,
		usage: await detectUsage(env, catalog.available),
		coreVersion: catalog.coreVersion,
		sdkVersion: SDK_VERSION,
		core: catalog.coreAddresses ?? { pages: [], api: [] },
		organization: catalog.organization ?? PLUGIN_ORGANIZATION,
	};
}

/** Judges the whole change at once: what it adds, what else is needed, what does not fit, what is skipped. Changes nothing. */
export async function planPluginChanges(env: CloudflareEnv, request: ChangeRequest): Promise<ChangePlan> {
	return planChanges(await planInput(env, request));
}

/** The record of the last save, or null. */
export async function readSaveRecord(env: CloudflareEnv): Promise<SaveRecord | null> {
	return (await store(env).get<SaveRecord>("save", "pending").catch(() => null))?.data ?? null;
}

const writeRecord = (env: CloudflareEnv, record: SaveRecord) => store(env).put("save", "pending", record);

/** A save that has not reached a live build: the job must not write the list meanwhile, and no second save may start. */
export function isSaveOpen(record: SaveRecord | null, now: Date = new Date()): record is SaveRecord {
	if (!record || (record.state !== "running" && record.state !== "deploying")) return false;
	return record.buildId === catalog.buildId && now.getTime() - Date.parse(record.at) < DEPLOY_WAIT_MS;
}

/**
 * Whether a new save must wait: while the workflow runs, and for the first minutes after it pushed. After that the
 * admin may save again, or undo the last change (a deploy that does not come may be broken).
 */
export function blocksNewSave(record: SaveRecord | null, now: Date = new Date()): boolean {
	if (!record || record.buildId !== catalog.buildId) return false;
	const age = now.getTime() - Date.parse(record.at);
	return (record.state === "running" && age < RUN_STUCK_MS) || (record.state === "deploying" && age < UNDO_AFTER_MS);
}

const keptNotice = (id: string) => {
	const plugin = catalog.available.find((candidate) => candidate.id === id);
	const files = plugin?.files?.length ? ` Its stored files stay in storage until its data is removed.` : "";
	return `${plugin?.name ?? id}: its data was not deleted, because the new build was live before the deletion ran.${files} Install it again, switch it off and use Remove data to delete it. Until then it stays in the database.`;
};

export function saveStatus(record: SaveRecord | null, now: Date = new Date()): SaveStatus | null {
	if (!record) return null;
	const { state, at, summary, runUrl, detail, listFile, setIds, removeIds } = record;
	const age = now.getTime() - Date.parse(at);
	if (record.buildId !== catalog.buildId) {
		// The change is live. Say so only when data the admin asked to delete was kept, and never call it deleted.
		const kept = record.cleaned ? (record.kept ?? []) : (record.deleteData ?? []).map(keptNotice);
		if (!kept.length || age > NOTICE_MS) return null;
		return { state: "done", at, summary, runUrl, detail: null, listFile: null, setIds, removeIds, undoAvailableAt: null, keptData: kept };
	}
	return { state, at, summary, runUrl, detail, listFile, setIds, removeIds, undoAvailableAt: state === "deploying" && record.undo ? new Date(Date.parse(at) + UNDO_AFTER_MS).toISOString() : null, keptData: [] };
}

type Actor = { userId: string; surface: string; keyId?: string };

/**
 * Sends a planned change to the installation repository. Without `GITHUB_UPDATE_TOKEN` and `GITHUB_UPDATE_REPO`
 * (and on a self-hosted install) it returns the file to copy by hand instead. Refused while a save is still being deployed.
 */
export async function submitPluginChanges(env: CloudflareEnv, actor: Actor, plan: Pick<ChangePlan, "changes" | "set" | "remove">, fetcher: typeof fetch = fetch): Promise<SaveStatus> {
	const changes = parseChanges(JSON.stringify(plan.changes)) as { set: Record<string, string>; remove: string[] };
	const previous = await refreshSave(env, fetcher);
	if (blocksNewSave(previous)) throw new PluginChangeError("The last change is still being saved. Wait until it has been pushed; if the deploy then does not come, you can undo it after 15 minutes.", 409);
	const summary = [...plan.set.map((item) => `${item.renamedFrom ? `${item.renamedFrom} → ` : ""}${item.id} ${item.version}`), ...plan.remove.map((item) => `remove ${item.id}`)];
	return startSave(env, actor, changes, { summary, setIds: plan.set.map((item) => item.id), removeIds: plan.remove.map((item) => item.id), deleteData: plan.remove.filter((item) => item.ownsData && !item.keepData).map((item) => item.id), undo: undoFor(plan) }, fetcher);
}

/** The entries that put the list back as this build has it, for what the plan changes. */
function undoFor(plan: Pick<ChangePlan, "set" | "remove">): SaveRecord["undo"] {
	const organization = catalog.organization ?? PLUGIN_ORGANIZATION;
	const before = (id: string) => catalog.available.find((plugin) => plugin.id === id && catalog.included.includes(id));
	const set: Record<string, string> = {};
	const remove: string[] = [];
	for (const item of plan.set) {
		const old = before(item.renamedFrom ?? item.id);
		if (old) {
			set[listKey(old, organization)] = old.version;
			if (item.renamedFrom) remove.push(item.id);
		} else remove.push(item.id);
	}
	for (const item of plan.remove) {
		const old = before(item.id);
		if (old) set[listKey(old, organization)] = old.version;
	}
	return Object.keys(set).length || remove.length ? { set, remove } : null;
}

type Intent = Pick<SaveRecord, "summary" | "setIds" | "removeIds" | "deleteData" | "undo" | "undoing">;

/** Starts the run (or, with nothing that can push, makes the file to copy) and keeps the record. */
async function startSave(env: CloudflareEnv, actor: Actor, changes: { set: Record<string, string>; remove: string[] }, intent: Intent, fetcher: typeof fetch): Promise<SaveStatus> {
	const base: SaveRecord = { id: crypto.randomUUID(), state: "running", buildId: catalog.buildId, at: new Date().toISOString(), by: actor.userId, ...intent, cleaned: false, runId: null, runUrl: null, detail: null, listFile: null, kept: [] };
	const organization = catalog.organization ?? PLUGIN_ORGANIZATION;
	const target = isOffWorkers(env) && !isVercelRuntime(env) ? { reason: "Self-hosted installs choose plugins when the image is built" } : repositoryTarget(env);
	if ("reason" in target) {
		// Nothing can push: show the file this change makes from what this build has.
		const built = Object.fromEntries(catalog.included.flatMap((id) => (catalog.available.find((plugin) => plugin.id === id) ? [[id, catalog.available.find((plugin) => plugin.id === id)?.version]] : [])));
		const text = applyChanges(JSON.stringify({ ...(catalog.entry ? { entry: catalog.entry } : {}), plugins: built }), changes, organization).text as string;
		const record: SaveRecord = { ...base, state: "manual", detail: `${target.reason}. Replace mailflare.config.json with this and deploy.`, listFile: text };
		await writeRecord(env, record);
		await auditSave(env, actor, record);
		return saveStatus(record) as SaveStatus;
	}
	const file = await readListFile(target, fetcher);
	let run: WorkflowRun | null;
	try {
		run = await dispatchPluginUpdate(target, { changes: JSON.stringify(changes), base: file?.sha ?? "none" }, fetcher);
	} catch (error) {
		if (error instanceof WorkflowMissingError) throw new PluginChangeError(error.message, 409);
		throw new PluginChangeError(error instanceof Error ? error.message : "The change could not be started", 409);
	}
	const record: SaveRecord = { ...base, runId: run?.id ?? null, runUrl: run?.url || null };
	await writeRecord(env, record);
	await auditSave(env, actor, record);
	return saveStatus(record) as SaveStatus;
}

/**
 * Puts the list back as it was before the last change, through the same workflow. Only for a change that pushed and
 * whose build is still not live after 15 minutes. Data that was deleted does not come back.
 */
export async function undoLastSave(env: CloudflareEnv, actor: Actor, fetcher: typeof fetch = fetch): Promise<SaveStatus> {
	const record = await refreshSave(env, fetcher);
	if (!record || record.state !== "deploying" || record.buildId !== catalog.buildId || !record.undo) throw new PluginChangeError("There is no change to undo", 409);
	if (Date.now() - Date.parse(record.at) < UNDO_AFTER_MS) throw new PluginChangeError("A change can be undone when its deploy has not come after 15 minutes", 409);
	const changes = parseChanges(JSON.stringify(record.undo)) as { set: Record<string, string>; remove: string[] };
	return startSave(env, actor, changes, { summary: [`undo: ${record.summary.join(", ")}`], setIds: Object.keys(record.undo.set).map((key) => key.split("/").pop() as string), removeIds: record.undo.remove, deleteData: [], undo: null, undoing: true }, fetcher);
}

async function auditSave(env: CloudflareEnv, actor: Actor, record: SaveRecord) {
	await auditPluginChange(env, actor.userId, "list", { surface: actor.surface, changes: record.summary, state: record.state, ...(actor.keyId ? { keyId: actor.keyId } : {}) }).catch(() => undefined);
}

/** Plan and save in one call, for one change that was asked for (API, assistant, one-plugin version choice). */
export async function savePluginChanges(env: CloudflareEnv, actor: Actor, request: ChangeRequest, fetcher: typeof fetch = fetch): Promise<SaveStatus> {
	const plan = await planPluginChanges(env, request);
	if (!canSave(plan)) throw new PluginPlanError(plan.problems[0] ?? plan.skipped[0]?.reason ?? "There is nothing to change", plan);
	return submitPluginChanges(env, actor, plan, fetcher);
}

/**
 * Follows the last save: asks GitHub how the run went, runs the clean-up the admin asked for once the run has pushed
 * (never before: a failed save must not cost data), and notices when the new build is live. Called by the screen and the job.
 */
export async function refreshSave(env: CloudflareEnv, fetcher: typeof fetch = fetch): Promise<SaveRecord | null> {
	const record = await readSaveRecord(env);
	if (!record || record.state === "failed" || record.state === "manual" || record.buildId !== catalog.buildId) return record;
	if (record.state === "deploying") return record;
	const target = repositoryTarget(env);
	if ("reason" in target) return record;
	let next = record;
	try {
		const run = record.runId ? await readWorkflowRun(target, record.runId, fetcher) : await findWorkflowRun(target, new Date(record.at), fetcher);
		if (!run) return record.runId || Date.now() - Date.parse(record.at) < 120_000 ? record : await fail(env, record, "The run could not be found on GitHub");
		next = { ...record, runId: run.id, runUrl: run.url };
		if (run.status === "completed") {
			if (run.conclusion === "success") next = { ...next, state: "deploying", detail: null };
			else return await fail(env, next, `The plugin list was not changed: the run ${run.conclusion ?? "ended"}. Open the run to see why.`);
		}
	} catch (error) {
		// GitHub could not be asked just now; the next check tries again.
		console.error("Checking the plugin update run failed", error);
		return record;
	}
	// An undo leads back to the running build, whose id does not change, so there is no new build to wait for: it is
	// finished once pushed. A record without this build's id counts as finished everywhere.
	if (next.state === "deploying" && next.undoing) next = { ...next, buildId: "undone", cleaned: true };
	if (next.state === "deploying" && !next.cleaned) next = { ...next, ...(await cleanUp(env, next)) };
	await writeRecord(env, next);
	return next;
}

async function fail(env: CloudflareEnv, record: SaveRecord, detail: string): Promise<SaveRecord> {
	const next = { ...record, state: "failed" as const, detail };
	await writeRecord(env, next);
	return next;
}

/** After the push: the uninstall hooks of what was removed, and the data of apps whose data the admin chose to delete. */
async function cleanUp(env: CloudflareEnv, record: SaveRecord): Promise<Pick<SaveRecord, "cleaned" | "detail" | "kept">> {
	const actor = { userId: record.by, surface: "admin" };
	const problems: string[] = [];
	for (const id of record.removeIds) {
		if (!catalog.included.includes(id)) continue;
		await runLifecycleHook(env, id, "plugin:uninstall").catch(() => undefined);
		await savePluginState(env, id, { installedVersion: null }).catch(() => undefined);
	}
	for (const id of record.deleteData) {
		try {
			// The app must be off for its data to go; an app that is already off stays so.
			await setPluginEnabled(env, actor, id, false).catch(() => undefined);
			// "Remove data" empties large apps in steps and says so; the next step continues.
			for (let step = 0; step < 8; step += 1) {
				try {
					await cleanupPluginData(env, actor, id);
					break;
				} catch (error) {
					if (!(error instanceof PluginChangeError) || !/Not finished/.test(error.message)) throw error;
				}
			}
		} catch (error) {
			problems.push(`${id}: ${error instanceof Error ? error.message : "the data could not be removed"}`);
		}
	}
	return { cleaned: true, kept: problems, detail: problems.length ? `The list was saved, but some data was kept: ${problems.join("; ")}` : null };
}
