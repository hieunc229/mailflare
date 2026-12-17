"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLanguage } from "@/components/language-provider";
import { useRouter } from "next/navigation";
import { Check, ChevronDown, Download, Link2, ListFilter, More01, Settings, Puzzle, Server } from "@/components/icons";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { hasAppScreen } from "@/plugins/app-pages";
import { Alert, Badge, Button, Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, EmptyState, IconButton, PageHeader, SectionHeading, SkeletonRows, Tooltip } from "@/design-system";
import { ConflictScreen } from "@/components/conflicts/conflict-screen";
import type { ListedPlugin, SystemItem } from "@/lib/system/types";
import { PluginSlot } from "@/plugins/plugin-slot";
import { useUpdatesSearch } from "@/components/admin-search-scope";
import type { TranslationKey } from "@/lib/i18n/types";
import { UpdatesMenu, isMenuView, type MenuView } from "./updates-menu";
import { usePluginManager, type QueuedChange } from "./plugin-manager";
import { checkForUpdates, chooseRelease, fetchSystem, loadOlderReleases, KIND_ORDER, STATUS_VARIANT, type ReleaseResult } from "./utils";

type Choosing = { item: SystemItem; release: NonNullable<SystemItem["releases"]>["items"][number] };
const RELEASE_STOPS = ["cancel", "stay", "restore-backup", "update-core-first", "update-dependency-first"];

type PluginManager = ReturnType<typeof usePluginManager>;
type CardProps = { item: SystemItem; description: string; author: string | null; onChoose: (choice: Choosing) => void; onOlder: (id: string) => void; loadingOlder: string | null; manager: PluginManager };

const PLACEHOLDER_ICON = { app: More01, feature: Puzzle, provider: Server, database: Server, sending: Server, receiving: Server } as const;

function CardIcon({ icon, kind }: { icon: string | null; kind: SystemItem["kind"] }) {
	if (icon) return <img src={icon} alt="" className="size-12 shrink-0 rounded-xl bg-neutral-100 object-contain p-1.5" />;
	const Placeholder = PLACEHOLDER_ICON[kind] ?? Puzzle;
	return <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-neutral-100 text-neutral-500"><Placeholder className="size-6" /></span>;
}

/** One plugin: icon, name, description; version and source link on the left, "installed" on the right. Actions show on hover. */
function PluginCard({ icon, kind, name, description, version, source, installed, queuedLabel, badges, actions, corner, trailing, updateLabel, author, onOpen, children }: { icon: string | null; kind: SystemItem["kind"]; name: string; description: string; version: string; source: string | null; installed: boolean; queuedLabel?: string | null; badges?: ReactNode; actions?: ReactNode; /** Top right, always visible (settings). */ corner?: ReactNode; /** Right end of the bottom row, never covered by the actions (the on/off switch). */ trailing?: ReactNode; /** New version waiting, shown in the bottom row. */ updateLabel?: string | null; author?: string | null; /** Opens the plugin page. */ onOpen?: () => void; children?: ReactNode }) {
	const { t } = useLanguage();
	return (
		<div
			role={onOpen ? "link" : undefined}
			tabIndex={onOpen ? 0 : undefined}
			onClick={onOpen ? (event) => { if (!(event.target as HTMLElement).closest("a,button,[role=switch]")) onOpen(); } : undefined}
			onKeyDown={onOpen ? (event) => { if (event.key === "Enter" && event.target === event.currentTarget) onOpen(); } : undefined}
			className={cn("group relative flex flex-col gap-3 rounded-2xl bg-white p-4 shadow-md shadow-black/5", onOpen && "cursor-pointer", queuedLabel && "ring-2 ring-blue-200")}
		>
			<div className="flex items-start justify-between gap-2">
				<CardIcon icon={icon} kind={kind} />
				{corner}
			</div>
			<div className="min-w-0 space-y-1">
				<div className="flex flex-wrap items-center gap-2">
					<p className="font-medium text-fg">{name}</p>
					{badges}
					{queuedLabel && <Badge variant="outline">{queuedLabel}</Badge>}
				</div>
				<p className="flex min-w-0 items-center gap-x-1 whitespace-nowrap text-sm text-fg-muted">
					<span className="shrink-0">{version}</span>
					{author && <span className="shrink-0">- {author}</span>}
					{source && <><Tooltip label={source} className="min-w-0"><span className="min-w-0 truncate">- {source}</span></Tooltip><a href={`https://github.com/${source}`} target="_blank" rel="noreferrer" aria-label={source} className="shrink-0 hover:text-fg"><Link2 size={14} /></a></>}
				</p>
				{description && <p className="line-clamp-3 text-sm text-fg-muted">{description}</p>}
			</div>
			{children}
			{/* <div className="mt-auto flex h-9 items-center gap-2 text-fg-muted">
				<div className="relative h-full min-w-0 flex-1 overflow-hidden">
					<div className={cn("flex h-full items-center justify-between gap-2 transition-all duration-200", actions && "group-focus-within:-translate-y-full group-focus-within:opacity-0 group-hover:-translate-y-full group-hover:opacity-0")}>
						<span className="min-w-0">{updateLabel && <span className="font-medium text-blue-600">{updateLabel}</span>}</span>
						{installed && <span className="flex items-center gap-1 text-sm opacity-60"><Check className="size-3.5" />{t("system.installedLabel")}</span>}
					</div>
					{actions && <div className="absolute inset-0 flex translate-y-full items-center justify-start gap-1 opacity-0 transition-all duration-200 group-focus-within:translate-y-0 group-focus-within:opacity-100 group-hover:translate-y-0 group-hover:opacity-100">{actions}</div>}
				</div>
				{trailing}
			</div> */}
		</div>
	);
}

const queuedKey = (action: QueuedChange) => `system.queued.${action}` as TranslationKey;

function ItemCard({ item, description, author, onChoose, onOlder, loadingOlder, manager }: CardProps) {
	const { t } = useLanguage();
	const router = useRouter();
	const problems = item.checks.filter((check) => check.status !== "ok");
	const allActions = manager.actionsFor(item.id);
	const toggle = allActions.find((action) => action.id === "toggle");
	const actions = allActions.filter((action) => action.id !== "toggle");
	const settingsLink = item.kind === "app" && item.inBuild && hasAppScreen(item.id, "settings");
	const queued = manager.queue[item.id];
	const updateQueued = queued === "update";
	const updateBlocked = manager.busy || manager.saving || (!!manager.queuedListChange && manager.queuedListChange !== "update");
	const newVersion = item.listUpdate?.version ?? item.update?.available ?? null;
	const hasExtra = !!item.listUpdate || problems.length > 0 || item.compatibility.problems.length > 0 || !!item.rollbackWarning || !!item.update?.available;
	const iconAction = (label: string, icon: ReactNode, onClick: () => void, opts: { active?: boolean; disabled?: boolean; title?: string } = {}) => (
		<Tooltip label={opts.title ?? label}>
			<IconButton aria-label={label} disabled={opts.disabled} onClick={onClick} className={cn("size-9 p-2", opts.active && "bg-blue-100 text-blue-700")}>{icon}</IconButton>
		</Tooltip>
	);
	// Only install stays at the bottom; everything else is in the split button on top.
	const install = allActions.find((action) => action.id === "install");
	const menuActions = actions.filter((action) => action.id !== "install");
	const hoverActions = install ? iconAction(install.label, install.icon, () => void install.onSelect(), { active: install.queued, disabled: install.disabled, title: install.title }) : undefined;
	const hasMore = menuActions.length > 0 || !!item.listUpdate;
	const splitButton = toggle || hasMore ? (
		<div className="inline-flex">
			{toggle && <Button size="sm" variant="outline" disabled={toggle.disabled} title={toggle.title} onClick={() => void toggle.onSelect()} className={cn("text-sm", hasMore && "rounded-r-none", toggle.queued && "bg-blue-100 text-blue-700")}>{toggle.label}</Button>}
			{hasMore && (
				<DropdownMenu>
					<DropdownMenuTrigger asChild><Button size="sm" variant="outline" aria-label={t("common.moreActions")} className={cn("text-sm", toggle ? "-ml-px rounded-l-none px-2" : undefined)}><ChevronDown size={16} /></Button></DropdownMenuTrigger>
					<DropdownMenuContent align="end">
						{item.listUpdate && <DropdownMenuItem icon={<Download size={18} />} disabled={updateBlocked} onSelect={() => manager.queueChange(item.id, "update")}>{t("system.updateTo", { version: item.listUpdate.version })}</DropdownMenuItem>}
						{menuActions.map((action) => <DropdownMenuItem key={action.id} icon={action.icon} destructive={action.destructive} disabled={action.disabled} onSelect={() => void action.onSelect()}>{action.label}</DropdownMenuItem>)}
					</DropdownMenuContent>
				</DropdownMenu>
			)}
		</div>
	) : null;
	return (
		<PluginCard
			icon={item.icon}
			kind={item.kind}
			name={item.name}
			description={description}
			author={author}
			onOpen={() => router.push(`/updates/${item.id}`)}
			version={item.version}
			source={item.source}
			installed={false}
			queuedLabel={queued ? t(queuedKey(queued)) : null}
			badges={
				<>
					{item.status !== "ok" && <Badge variant={STATUS_VARIANT[item.status]}>{t(`system.status.${item.status}`)}</Badge>}
					{item.inBuild && !item.enabled && <Badge variant="outline">{t("system.off")}</Badge>}
				</>
			}
			actions={hoverActions}
			updateLabel={newVersion ? t("system.versionAvailable", { version: newVersion }) : null}
			corner={settingsLink || splitButton ? <div className="flex items-center gap-1">{settingsLink && iconAction(t("system.app.settings"), <Settings size={18} />, () => router.push(`/updates/${item.id}/settings`))}{splitButton}</div> : undefined}
		>
			{(hasExtra || !!manager.details(item.id)) && (
				<div className="space-y-1">
					{item.listUpdate && item.listUpdate.renamed && (
						<p className="text-sm text-fg">
							{t("system.renamedTo", { name: item.listUpdate.name, version: item.listUpdate.version })}
						</p>
					)}
					{item.update?.available && !item.listUpdate && item.update.after.length > 0 && (
						<p className="text-sm text-fg">
							{item.update.after.length > 0 && <span className="block text-xs text-fg-muted">{t("system.updateAfter", { items: item.update.after.join(", ") })}</span>}
						</p>
					)}
					{problems.map((check) => (
						<p key={check.id} className="text-sm text-fg-muted">
							<span className="font-medium">{check.title}.</span> {check.message}
							{check.fix && <> {check.fix}</>}
						</p>
					))}
					{item.compatibility.problems.map((problem) => <p key={problem} className="text-sm text-fg-muted">{problem}</p>)}
					{item.rollbackWarning && <Alert tone="warning">{item.rollbackWarning}</Alert>}
					{manager.details(item.id)}
				</div>
			)}
		</PluginCard>
	);
}

type KindFilter = "all" | (typeof KIND_ORDER)[number];
const KIND_FILTERS: KindFilter[] = ["all", "app", "provider", "feature", "database"];

function ListedCard({ entry, manager }: { entry: ListedPlugin; manager: PluginManager }) {
	const { t } = useLanguage();
	const router = useRouter();
	const queued = manager.queue[entry.id];
	const install = manager.actionsFor(entry.id).find((action) => action.id === "install");
	const blocked = manager.busy || manager.saving || (!!manager.queuedListChange && manager.queuedListChange !== "install");
	const actions = entry.installed ? undefined : (
		<Tooltip label={t("plugins.install")}>
			<IconButton aria-label={t("plugins.install")} disabled={blocked} onClick={() => manager.queueChange(entry.id, "install")} className={cn("p-2", queued === "install" && "bg-blue-100 text-blue-700")}>{install?.icon ?? <Download size={18} />}</IconButton>
		</Tooltip>
	);
	return (
		<PluginCard icon={entry.icon} kind={entry.kind} name={entry.name} description={entry.description} author={entry.author} onOpen={() => router.push(`/updates/${entry.id}`)} version={entry.version} source={entry.repository} installed={entry.installed} queuedLabel={queued ? t(queuedKey(queued)) : null} actions={actions}>
			{entry.requires.length > 0 && <p className="truncate text-sm text-fg-muted">{t("plugins.requires")}: {entry.requires.join(", ")}</p>}
		</PluginCard>
	);
}

/** Three cards a row on a large screen. */
function CardGrid({ children }: { children: ReactNode }) {
	return <div className="grid gap-4 md:grid-cols-2">{children}</div>;
}

export default function SystemPage() {
	const { t } = useLanguage();
	const queryClient = useQueryClient();
	const system = useQuery({ queryKey: ["admin-system"], queryFn: fetchSystem });
	const refresh = useMutation({ mutationFn: checkForUpdates, onSuccess: (data) => queryClient.setQueryData(["admin-system"], data) });
	const older = useMutation({ mutationFn: loadOlderReleases, onSuccess: () => queryClient.invalidateQueries({ queryKey: ["admin-system"] }) });
	const manager = usePluginManager();
	const olderProps = { onOlder: older.mutate, loadingOlder: older.isPending ? older.variables : null, manager };
	const [choosing, setChoosing] = useState<Choosing | null>(null);
	const [result, setResult] = useState<ReleaseResult | null>(null);
	const [chooseError, setChooseError] = useState<string | null>(null);
	const choose = useMutation({
		mutationFn: chooseRelease,
		onSuccess: (data) => { setResult(data); setChoosing(null); },
		onError: (cause: Error) => setChooseError(cause.message),
	});
	const error = chooseError ?? refresh.error?.message ?? older.error?.message ?? (system.isError ? t("system.loadFailed") : null);
	const titleRef = useRef<HTMLDivElement>(null);
	const [titleHeight, setTitleHeight] = useState(0);
	useEffect(() => {
		const node = titleRef.current;
		if (!node) return;
		const observer = new ResizeObserver(() => setTitleHeight(node.offsetHeight));
		observer.observe(node);
		setTitleHeight(node.offsetHeight);
		return () => observer.disconnect();
	}, []);
	const { query, setQuery } = useUpdatesSearch();
	const [view, setView] = useState<MenuView>("installed");
	// Coming back from a plugin page: its menu sends the view and the search along.
	useEffect(() => {
		const params = new URLSearchParams(window.location.search);
		const wanted = params.get("view");
		// eslint-disable-next-line react-hooks/set-state-in-effect -- reads the address once after the first render.
		if (isMenuView(wanted)) setView(wanted);
		const search = params.get("q");
		if (search) setQuery(search);
	}, []);
	const [filter, setFilter] = useState<KindFilter>("all");
	const needle = query.trim().toLowerCase();
	const matchesQuery = (...parts: (string | null)[]) => !needle || parts.some((part) => part?.toLowerCase().includes(needle));
	const authorOf = (id: string) => system.data?.listed.find((entry) => entry.id === id)?.author ?? null;
	const descriptionOf = (id: string) => system.data?.listed.find((entry) => entry.id === id)?.description || system.data?.items.find((item) => item.id === id)?.description || "";
	// Shown when a tab has nothing: a search or filter says so, else the tab's own message.
	const emptyNote = () => (
		<EmptyState className="space-y-1 rounded-xl bg-surface py-12">
			<p className="font-medium text-fg">{t(needle || filter !== "all" ? "system.empty.search" : (`system.empty.${view}` as TranslationKey))}</p>
			<p className="text-sm">{t(needle || filter !== "all" ? "system.empty.searchHint" : (`system.empty.${view}Hint` as TranslationKey))}</p>
		</EmptyState>
	);
	const showItems = (items: SystemItem[], extra?: ReactNode) => {
		const groups = KIND_ORDER.map((kind) => ({ kind, items: items.filter((item) => item.kind === kind && (filter === "all" || filter === kind) && matchesQuery(item.name, item.id, item.source)) })).filter((group) => group.items.length > 0);
		const cards = (list: SystemItem[]) => <CardGrid>{list.map((item) => <ItemCard key={item.id} item={item} description={descriptionOf(item.id)} author={authorOf(item.id)} onChoose={setChoosing} {...olderProps} />)}</CardGrid>;
		if (groups.length === 0 && !(filter === "all" && extra)) return emptyNote();
		if (filter !== "all") return cards(groups.flatMap((group) => group.items));
		return (
			<>
				{groups.map((group) => (
					<section key={group.kind} className="space-y-2">
						<SectionHeading level={2} title={t(`system.group.${group.kind}`)} />
						{cards(group.items)}
					</section>
				))}
				{extra}
			</>
		);
	};
	const isSystemView = view === "system";
	const installed = system.data?.items.filter((item) => item.inBuild) ?? [];
	const allListed = system.data?.listed ?? [];
	// A plugin the build has downloaded but not built is also in the list: shown once, from the list.
	const missing = system.data?.items.filter((item) => !item.inBuild && !allListed.some((entry) => entry.id === item.id)) ?? [];
	const listed = allListed.filter((entry) => (filter === "all" || filter === entry.kind) && matchesQuery(entry.id, entry.name, entry.repository));
	const needUpdates = system.data?.items.filter((item) => item.inBuild && (item.update?.available || item.listUpdate)).concat(system.data?.system.update?.available ? [system.data.system] : []) ?? [];
	const counts: Record<MenuView, number> = { system: 1, available: missing.length + allListed.length, installed: installed.length, updates: needUpdates.length };

	return (
		<div className="flex flex-col gap-6">
		<div className="min-w-0 flex-1 space-y-6" style={{ "--sticky-top": `${titleHeight}px` } as CSSProperties}>
			<div ref={titleRef} className="sticky top-0 z-20 -mt-6 flex flex-wrap items-start justify-between gap-3 bg-background pb-3 pt-6">
				<PageHeader title={isSystemView ? t("system.title") : t(`system.menu.${view}`)} description={isSystemView ? t("system.description") : t(`system.menu.${view}Description`)} />
				{(!isSystemView || manager.queuedCount > 0) && (
					<div className="flex shrink-0 items-center gap-2">
						{manager.queuedCount > 0 && (
							<>
								<Button size="sm" variant="ghost" disabled={manager.busy} onClick={manager.cancelQueue}>{t("system.cancelChanges")}</Button>
								<Button size="sm" disabled={manager.busy || manager.saving} onClick={() => void manager.applyQueue()}>{t("system.applyChanges", { count: manager.queuedCount })}</Button>
							</>
						)}
						{!isSystemView && <DropdownMenu>
							<DropdownMenuTrigger asChild><Button size="sm" variant="ghost" aria-label={t("system.filter.label")}><ListFilter className="size-4" />{t(`system.filter.${filter}`)}</Button></DropdownMenuTrigger>
							<DropdownMenuContent>
								{KIND_FILTERS.map((kind) => <DropdownMenuItem key={kind} icon={kind === filter ? <Check className="h-4 w-4" /> : <span className="h-4 w-4" />} onSelect={() => setFilter(kind)}>{t(`system.filter.${kind}`)}</DropdownMenuItem>)}
							</DropdownMenuContent>
						</DropdownMenu>}
					</div>
				)}
			</div>
			{isSystemView && <Button variant="outline" size="sm" disabled={refresh.isPending} onClick={() => refresh.mutate()}>{t("system.checkUpdates")}</Button>}
			{error && <Alert tone="danger" role="alert">{error}</Alert>}
			{manager.notices}
			{system.data?.listStale && <Alert tone="warning" role="status">{t("system.listStale", { time: system.data.listCheckedAt ? new Date(system.data.listCheckedAt).toLocaleString() : "" })}</Alert>}
			{result && <Alert tone="success" role="status">{result.state === "started" ? t("system.pinned", { version: result.pinned.version }) : `${result.detail ?? ""}`}</Alert>}
			<Dialog open={!!choosing} onOpenChange={(open) => !open && !choose.isPending && setChoosing(null)}>
				<DialogContent>
					<DialogHeader>
						<DialogTitle>{choosing ? t("system.releaseTitle", { name: choosing.item.name, version: choosing.release.version }) : ""}</DialogTitle>
						<DialogDescription>{t("plugins.conflict.description")}</DialogDescription>
					</DialogHeader>
					{choosing && (
						<div className="space-y-3">
							{choosing.release.notes && <p className="whitespace-pre-wrap text-sm text-fg-body">{choosing.release.notes}</p>}
							{choosing.release.problems.map((problem) => <p key={problem} className="text-sm text-fg-muted">{problem}</p>)}
							{choosing.release.warning && <Alert tone="warning">{choosing.release.warning}</Alert>}
							<ConflictScreen
								conflicts={[{ id: "release", message: t("system.releaseChoose", { name: choosing.item.name, version: choosing.release.version }), options: choosing.release.options }]}
								confirmLabel={t("plugins.conflict.go")}
								busy={choose.isPending}
								stops={RELEASE_STOPS}
								onCancel={() => setChoosing(null)}
								onConfirm={(decisions) => { setChooseError(null); choose.mutate({ id: choosing.item.id, version: choosing.release.version, decision: decisions.release }); }}
							/>
						</div>
					)}
				</DialogContent>
			</Dialog>
			{manager.dialog}
			{system.isPending && <SkeletonRows />}
			{system.data && (
				<>
					{isSystemView && <p className="text-xs text-fg-muted">{system.data.updatesCheckedAt ? t("system.checkedAt", { time: new Date(system.data.updatesCheckedAt).toLocaleString() }) : t("system.neverChecked")}</p>}
					{view === "system" && (
						<CardGrid><ItemCard item={system.data.system} description={t("system.description")} author={null} onChoose={setChoosing} {...olderProps} /></CardGrid>
					)}
					{view === "installed" && showItems(installed)}
					{view === "updates" && showItems(needUpdates)}
					{view === "available" && (
						<>
							{missing.length > 0 && showItems(missing)}
							{listed.length > 0 && <CardGrid>{listed.map((entry) => <ListedCard key={entry.id} entry={entry} manager={manager} />)}</CardGrid>}
							{missing.length === 0 && listed.length === 0 && emptyNote()}
						</>
					)}
				</>
			)}
			<PluginSlot name="admin.page" />
		</div>
		<UpdatesMenu view={view} counts={counts} onSelect={setView} />
		</div>
	);
}
