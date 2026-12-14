"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLanguage } from "@/components/language-provider";
import Link from "next/link";
import { useState } from "react";
import { hasAppScreen } from "@/plugins/app-pages";
import { Alert, Badge, Button, Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, List, ListRow, PageHeader, SectionHeading, SkeletonRows } from "@/design-system";
import { ConflictScreen } from "@/components/conflicts/conflict-screen";
import type { SystemItem } from "@/lib/system/types";
import { checkForUpdates, chooseRelease, fetchSystem, loadOlderReleases, KIND_ORDER, STATUS_VARIANT, type ReleaseResult } from "./utils";

type Choosing = { item: SystemItem; release: NonNullable<SystemItem["releases"]>["items"][number] };
const RELEASE_STOPS = ["cancel", "stay", "restore-backup", "update-core-first", "update-dependency-first"];

type ItemRowProps = { item: SystemItem; onChoose: (choice: Choosing) => void; onOlder: (id: string) => void; loadingOlder: string | null };

function ItemRow({ item, onChoose, onOlder, loadingOlder }: ItemRowProps) {
	const { t } = useLanguage();
	const problems = item.checks.filter((check) => check.status !== "ok");
	return (
		<ListRow className="items-start justify-between gap-4">
			<div className="min-w-0 space-y-1">
				<div className="flex flex-wrap items-center gap-2">
					<p className="font-medium text-fg">{item.name}</p>
					<Badge variant={STATUS_VARIANT[item.status]}>{t(`system.status.${item.status}`)}</Badge>
					{!item.inBuild && <Badge variant="outline">{t("system.notInBuild")}</Badge>}
					{item.inBuild && !item.enabled && <Badge variant="outline">{t("system.off")}</Badge>}
				</div>
				{problems.map((check) => (
					<p key={check.id} className="text-sm text-fg-muted">
						<span className="font-medium">{check.title}.</span> {check.message}
						{check.fix && <> {check.fix}</>}
					</p>
				))}
				{item.compatibility.problems.map((problem) => <p key={problem} className="text-sm text-fg-muted">{problem}</p>)}
				{item.rollbackWarning && <Alert tone="warning">{item.rollbackWarning}</Alert>}
				{item.releases && (
					<div className="space-y-1 pt-1">
						<p className="text-xs text-fg-muted">{item.releases.error ?? (item.releases.checkedAt ? t("system.releases", { repository: item.releases.repository }) : t("system.releasesNever", { repository: item.releases.repository }))}</p>
						{item.releases.items.filter((release) => release.direction !== "same").map((release) => (
							<div key={release.version} className="flex flex-wrap items-center gap-2 text-sm">
								<span className="text-fg">{release.version}</span>
								<Badge variant={release.fits ? "success" : "warning"}>{release.fits ? t("system.fits") : t("system.doesNotFit")}</Badge>
								<Button size="sm" variant="outline" onClick={() => onChoose({ item, release })}>{release.direction === "upgrade" ? t("system.upgrade") : t("system.downgrade")}</Button>
							</div>
						))}
						{item.releases.olderAvailable && (
							<Button size="sm" variant="outline" disabled={loadingOlder !== null} onClick={() => onOlder(item.id)}>{t("system.olderVersions")}</Button>
						)}
					</div>
				)}
			</div>
			<div className="shrink-0 text-right text-sm text-fg-muted">
				<p>{t("plugins.version", { version: item.version })}</p>
				{item.kind === "app" && item.inBuild && hasAppScreen(item.id, "settings") && (
					<Button asChild size="sm" variant="outline" className="mt-1">
						<Link href={`/system/${item.id}`}>{t("system.app.settings")}</Link>
					</Button>
				)}
				{item.update?.available && (
					<p className="text-fg">
						{t("system.updateAvailable", { version: item.update.available })}
						{item.update.after.length > 0 && <span className="block text-xs text-fg-muted">{t("system.updateAfter", { items: item.update.after.join(", ") })}</span>}
					</p>
				)}
			</div>
		</ListRow>
	);
}

export default function SystemPage() {
	const { t } = useLanguage();
	const queryClient = useQueryClient();
	const system = useQuery({ queryKey: ["admin-system"], queryFn: fetchSystem });
	const refresh = useMutation({ mutationFn: checkForUpdates, onSuccess: (data) => queryClient.setQueryData(["admin-system"], data) });
	const older = useMutation({ mutationFn: loadOlderReleases, onSuccess: () => queryClient.invalidateQueries({ queryKey: ["admin-system"] }) });
	const olderProps = { onOlder: older.mutate, loadingOlder: older.isPending ? older.variables : null };
	const [choosing, setChoosing] = useState<Choosing | null>(null);
	const [result, setResult] = useState<ReleaseResult | null>(null);
	const [chooseError, setChooseError] = useState<string | null>(null);
	const choose = useMutation({
		mutationFn: chooseRelease,
		onSuccess: (data) => { setResult(data); setChoosing(null); },
		onError: (cause: Error) => setChooseError(cause.message),
	});
	const error = chooseError ?? refresh.error?.message ?? older.error?.message ?? (system.isError ? t("system.loadFailed") : null);
	const groups = KIND_ORDER.map((kind) => ({ kind, items: system.data?.items.filter((item) => item.kind === kind && item.inBuild) ?? [] })).filter((group) => group.items.length > 0);
	const missing = system.data?.items.filter((item) => !item.inBuild) ?? [];

	return (
		<div className="space-y-6">
			<PageHeader title={t("system.title")} description={t("system.description")} />
			<Button variant="outline" size="sm" disabled={refresh.isPending} onClick={() => refresh.mutate()}>{t("system.checkUpdates")}</Button>
			{error && <Alert tone="danger" role="alert">{error}</Alert>}
			{result && <Alert tone="success" role="status">{result.state === "committed" ? t("system.pinned", { version: result.pinned.version }) : `${result.detail ?? ""}`}</Alert>}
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
			{system.isPending && <SkeletonRows />}
			{system.data && (
				<>
					<p className="text-xs text-fg-muted">{system.data.updatesCheckedAt ? t("system.checkedAt", { time: new Date(system.data.updatesCheckedAt).toLocaleString() }) : t("system.neverChecked")}</p>
					<section className="space-y-2">
						<SectionHeading level={2} title={t("system.group.system")} />
						<List><ItemRow item={system.data.system} onChoose={setChoosing} {...olderProps} /></List>
					</section>
					{groups.map((group) => (
						<section key={group.kind} className="space-y-2">
							<SectionHeading level={2} title={t(`system.group.${group.kind}`)} />
							<List>{group.items.map((item) => <ItemRow key={item.id} item={item} onChoose={setChoosing} {...olderProps} />)}</List>
						</section>
					))}
					{missing.length > 0 && (
						<section className="space-y-2">
							<SectionHeading level={2} title={t("system.group.available")} />
							<List>{missing.map((item) => <ItemRow key={item.id} item={item} onChoose={setChoosing} {...olderProps} />)}</List>
						</section>
					)}
				</>
			)}
		</div>
	);
}
