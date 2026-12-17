"use client";

import type { TranslationKey } from "@/lib/i18n/types";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useParams, useRouter } from "next/navigation";
import { ChevronDown, ChevronRight, Download, Link2, More01, Puzzle, Server, Settings } from "@/components/icons";
import { useLanguage } from "@/components/language-provider";
import { hasAppScreen } from "@/plugins/app-pages";
import { cn } from "@/lib/utils";
import { Button, Table, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, EmptyState, Panel, SkeletonRows, Tooltip } from "@/design-system";
import { PluginMarkdown } from "@/components/plugin-markdown";
import { fetchSystem } from "../utils";
import { fetchPlugins } from "../plugins-api";
import { useUpdatesSearch } from "@/components/admin-search-scope";
import { UpdatesMenu, viewCounts, type MenuView } from "../updates-menu";
import { usePluginManager } from "../plugin-manager";

/** Tighter cells, with a line between rows. */
const DENSE_TABLE = "table-fixed border-spacing-y-0 [&_th:first-child]:w-2/5 [&_th]:!px-3 [&_th]:!py-2 [&_td]:!px-3 [&_td]:!py-1.5 [&_th:first-child]:!pl-0 [&_td:first-child]:!pl-0 [&_th]:border-b [&_td]:border-b [&_th]:border-line [&_td]:border-line [&_th]:!rounded-none [&_td]:!rounded-none [&_tbody_tr:last-child_td]:border-b-0";

const PLACEHOLDER_ICON = { app: More01, feature: Puzzle, provider: Server, database: Server, sending: Server, receiving: Server } as const;

/**
 * One plugin, opened from a card: icon, name, version and author, the short text and the full text. The texts come
 * from the published plugin list; a plugin that is not in it shows what the installation knows (name, version, source).
 */
export default function PluginDetailPage() {
	const { t } = useLanguage();
	const router = useRouter();
	const params = useParams();
	const id = typeof params.id === "string" ? params.id : "";
	const system = useQuery({ queryKey: ["admin-system"], queryFn: fetchSystem });
	const manager = usePluginManager();
	const fetchReadme = async () => ((await (await fetch(`/api/admin/plugins/${encodeURIComponent(id)}/readme`)).json().catch(() => null)) as { content?: string } | null)?.content ?? "";
	const { query } = useUpdatesSearch();
	const [tab, setTab] = useState<"overview" | "permissions">("overview");
	const openView = (view: MenuView) => router.push(`/updates?view=${view}${query.trim() ? `&q=${encodeURIComponent(query.trim())}` : ""}`);

	const item = [system.data?.system, ...(system.data?.items ?? [])].find((candidate) => candidate?.id === id) ?? null;
	const listed = system.data?.listed.find((entry) => entry.id === id) ?? null;
	const name = listed?.name ?? item?.name ?? id;
	const version = listed?.version ?? item?.version ?? "";
	const source = listed?.repository ?? item?.source ?? null;
	const icon = listed?.icon ?? item?.icon ?? null;
	const kind = listed?.kind ?? item?.kind ?? "feature";
	const Placeholder = PLACEHOLDER_ICON[kind] ?? Puzzle;
	const description = listed?.description ?? "";
	// The same actions as the card, with their labels; changes wait in the queue until Apply.
	const actions = manager.actionsFor(id);
	const listUpdate = item?.listUpdate ?? null;
	const updateBlocked = manager.busy || manager.saving || (!!manager.queuedListChange && manager.queuedListChange !== "update");
	const settingsLink = item?.kind === "app" && item.inBuild && hasAppScreen(item.id, "settings");
	const install = actions.find((action) => action.id === "install");
	const toggle = actions.find((action) => action.id === "toggle");
	const menuActions = actions.filter((action) => action.id !== "install" && action.id !== "toggle");
	const plugins = useQuery({ queryKey: ["admin-plugins"], queryFn: fetchPlugins, enabled: Boolean(item?.inBuild) });
	const permissions = plugins.data?.plugins.find((plugin) => plugin.id === id)?.capabilities ?? [];
	const plugin = plugins.data?.plugins.find((candidate) => candidate.id === id);
	const requirements = (plugin?.requires ?? []).map((needed) => ({ id: needed, name: system.data?.items.find((candidate) => candidate.id === needed)?.name ?? needed, range: plugin?.requiresRanges?.[needed] ?? "" }));
	const tabs = permissions.length > 0 || requirements.length > 0 ? (["overview", "permissions"] as const) : (["overview"] as const);
	const readme = useQuery({ queryKey: ["plugin-readme", id], queryFn: fetchReadme, enabled: Boolean(listed) });
	// The README starts with the plugin name, which the page already shows.
	const content = (readme.data ?? "").replace(/^\s*# .*\n+/, "").trim();

	return (
		<div className="flex flex-col gap-6">
		<div className="min-w-0 flex-1 space-y-6">
			{manager.notices}
			{system.isPending && <SkeletonRows />}
			{system.data && !item && !listed && <EmptyState>{t("system.pluginNotFound")}</EmptyState>}
			{(item || listed) && (
				<Panel padding="none" className="flex h-[calc(100dvh-6rem)] max-w-3xl flex-col overflow-hidden">
					<nav aria-label="Breadcrumb" className="flex shrink-0 min-w-0 items-center gap-2 border-b border-line px-6 py-3 text-sm">
						<Button variant="ghost" size="icon" className="h-auto shrink-0 rounded-none text-sm font-medium text-fg-muted hover:bg-transparent hover:text-fg" onClick={() => router.push("/updates")}>{t("system.title")}</Button>
						<ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0 text-fg-muted" />
						<span className="truncate font-medium text-fg">{name}</span>
					</nav>
					<div className="min-h-0 flex-1 overflow-y-auto">
					<div className="flex items-start justify-between gap-4 px-6 pb-4 pt-6">
						<div className="flex min-w-0 items-center gap-4">
						{icon ? <img src={icon} alt="" className="size-20 shrink-0 rounded-2xl bg-neutral-100 object-contain p-2" /> : <span className="flex size-20 shrink-0 items-center justify-center rounded-2xl bg-neutral-100 text-neutral-500"><Placeholder className="size-10" /></span>}
						<div className="min-w-0 space-y-1">
							<h1 className="text-2xl font-semibold text-fg">{name}</h1>
							<p className="flex min-w-0 items-center gap-x-1 whitespace-nowrap text-sm text-fg-muted">
								<span className="shrink-0">{version}</span>
								{listed?.author && <span className="shrink-0">- {listed.author}</span>}
								{source && <><Tooltip label={source} className="min-w-0"><span className="min-w-0 truncate">- {source}</span></Tooltip><a href={`https://github.com/${source}`} target="_blank" rel="noreferrer" aria-label={source} className="shrink-0 hover:text-fg"><Link2 size={14} /></a></>}
							</p>
							{description && <p className="text-sm text-fg">{description}</p>}
						</div>
					</div>
						<div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
							{manager.queuedCount > 0 && (
								<>
									<Button size="sm" className="text-sm" variant="ghost" disabled={manager.busy} onClick={manager.cancelQueue}>{t("system.cancelChanges")}</Button>
									<Button size="sm" className="text-sm" disabled={manager.busy || manager.saving} onClick={() => void manager.applyQueue()}>{t("system.applyChanges", { count: manager.queuedCount })}</Button>
								</>
							)}
							{install && <Button size="sm" className="text-sm" disabled={install.disabled} title={install.title} onClick={() => void install.onSelect()}><Download size={16} />{install.label}</Button>}
							{listUpdate && <Button size="sm" className="text-sm" variant="outline" disabled={updateBlocked} onClick={() => manager.queueChange(id, "update")}><Download size={16} />{t("system.updateTo", { version: listUpdate.version })}</Button>}
							{settingsLink && <Button size="sm" className="text-sm" variant="outline" onClick={() => router.push(`/updates/${id}/settings`)}><Settings size={16} />{t("system.app.settings")}</Button>}
							{!install && (toggle || menuActions.length > 0) && (
								<div className="inline-flex">
									{toggle && <Button size="sm" variant="outline" disabled={toggle.disabled} title={toggle.title} onClick={() => void toggle.onSelect()} className={cn("text-sm", menuActions.length > 0 && "rounded-r-none")}>{toggle.label}</Button>}
									{menuActions.length > 0 && (
										<DropdownMenu>
											<DropdownMenuTrigger asChild><Button size="sm" variant="outline" aria-label={t("common.moreActions")} className={cn("text-sm", toggle ? "-ml-px rounded-l-none px-2" : undefined)}><ChevronDown size={16} /></Button></DropdownMenuTrigger>
											<DropdownMenuContent align="end">
												{menuActions.map((action) => <DropdownMenuItem key={action.id} icon={action.icon} destructive={action.destructive} disabled={action.disabled} onSelect={() => void action.onSelect()}>{action.label}</DropdownMenuItem>)}
											</DropdownMenuContent>
										</DropdownMenu>
									)}
								</div>
							)}
						</div>
					</div>
					<div role="tablist" aria-label={t("system.tab.label")} className="flex gap-2 border-b border-line px-6">
						{tabs.map((id) => <button key={id} type="button" role="tab" id={`plugin-tab-${id}`} aria-selected={tab === id} aria-controls={`plugin-panel-${id}`} onClick={() => setTab(id)} className={cn("-mb-px border-b-2 px-3 py-2 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600", tab === id ? "border-fg text-fg" : "border-transparent text-fg-muted hover:text-fg")}>{t(`system.tab.${id}` as TranslationKey)}</button>)}
					</div>
					{tab === "overview" && <div role="tabpanel" id="plugin-panel-overview" aria-labelledby="plugin-tab-overview" className="p-6">{content && <PluginMarkdown content={content} />}</div>}
					{tab === "permissions" && (
						<div role="tabpanel" id="plugin-panel-permissions" aria-labelledby="plugin-tab-permissions" className="space-y-8 p-6">
							{permissions.length > 0 && (
								<Table className={DENSE_TABLE}>
									<thead><tr><th>{t("plugins.permissions")}</th><th>{t("system.permissions.allows")}</th></tr></thead>
									<tbody>{permissions.map((permission) => <tr key={permission}><td className="font-medium text-fg">{permission}</td><td className="text-fg-muted">{t(`system.permission.${permission}` as TranslationKey)}</td></tr>)}</tbody>
								</Table>
							)}
							{requirements.length > 0 && (
								<Table className={DENSE_TABLE}>
									<thead><tr><th>{t("system.requirements")}</th><th>{t("system.requirements.version")}</th></tr></thead>
									<tbody>{requirements.map((requirement) => <tr key={requirement.id}><td className="font-medium text-fg">{requirement.name}</td><td className="text-fg-muted">{requirement.range}</td></tr>)}</tbody>
								</Table>
							)}
						</div>
					)}
					</div>
				</Panel>
			)}
		</div>
		{manager.dialog}
		<UpdatesMenu view={null} counts={viewCounts(system.data)} onSelect={openView} />
		</div>
	);
}
