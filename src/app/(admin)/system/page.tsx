"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLanguage } from "@/components/language-provider";
import { Alert, Badge, Button, List, ListRow, PageHeader, SectionHeading, SkeletonRows } from "@/design-system";
import type { SystemItem } from "@/lib/system/types";
import { checkForUpdates, fetchSystem, KIND_ORDER, STATUS_VARIANT } from "./utils";

function ItemRow({ item }: { item: SystemItem }) {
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
			</div>
			<div className="shrink-0 text-right text-sm text-fg-muted">
				<p>{t("plugins.version", { version: item.version })}</p>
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
	const error = refresh.error?.message ?? (system.isError ? t("system.loadFailed") : null);
	const groups = KIND_ORDER.map((kind) => ({ kind, items: system.data?.items.filter((item) => item.kind === kind && item.inBuild) ?? [] })).filter((group) => group.items.length > 0);
	const missing = system.data?.items.filter((item) => !item.inBuild) ?? [];

	return (
		<div className="space-y-6">
			<PageHeader title={t("system.title")} description={t("system.description")} />
			<Button variant="outline" size="sm" disabled={refresh.isPending} onClick={() => refresh.mutate()}>{t("system.checkUpdates")}</Button>
			{error && <Alert tone="danger" role="alert">{error}</Alert>}
			{system.isPending && <SkeletonRows />}
			{system.data && (
				<>
					<p className="text-xs text-fg-muted">{system.data.updatesCheckedAt ? t("system.checkedAt", { time: new Date(system.data.updatesCheckedAt).toLocaleString() }) : t("system.neverChecked")}</p>
					<section className="space-y-2">
						<SectionHeading level={2} title={t("system.group.system")} />
						<List><ItemRow item={system.data.system} /></List>
					</section>
					{groups.map((group) => (
						<section key={group.kind} className="space-y-2">
							<SectionHeading level={2} title={t(`system.group.${group.kind}`)} />
							<List>{group.items.map((item) => <ItemRow key={item.id} item={item} />)}</List>
						</section>
					))}
					{missing.length > 0 && (
						<section className="space-y-2">
							<SectionHeading level={2} title={t("system.group.available")} />
							<List>{missing.map((item) => <ItemRow key={item.id} item={item} />)}</List>
						</section>
					)}
				</>
			)}
		</div>
	);
}
