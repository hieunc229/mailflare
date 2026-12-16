"use client";

import { Ban, Folder, Forward, Inbox, Pencil, Plus, ShieldAlert, Trash2 } from "@/components/icons";
import { useLanguage } from "@/components/language-provider";
import { useSelectedMailbox } from "@/components/mailbox-provider";
import { SettingsPage, SettingsSection, type SettingsCrumb } from "@/components/settings/settings-page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, Panel, Table, TableAction } from "@/design-system";
import { useDomainRouting } from "./domain-routing/domain-routing";
import { describeRule, formatLastMatched } from "./domain-routing/utils";
import { useInboxRules } from "./inbox-rules";
import { getRuleFieldLabel, getRuleOperatorLabel } from "./inbox-rules-utils";

type RuleRow = {
	key: string;
	icon: typeof Inbox;
	name: string;
	detail?: string;
	appliesTo: string;
	when: string;
	action: string;
	disabled?: boolean;
	enabled?: boolean;
	onToggle?: () => void;
	onEdit: () => void;
	onDelete: () => void;
};

/**
 * Every rule in one table: domain rules (block, then catch-all and forwarding) and the selected inbox's rules,
 * with a column that says what each one applies to and when it runs.
 */
export function RulesTable({ crumbs }: { crumbs: SettingsCrumb[] }) {
	const { t } = useLanguage();
	const { selectedMailbox } = useSelectedMailbox();
	const domain = useDomainRouting();
	const inbox = useInboxRules();

	const inboxAddress = selectedMailbox ? `${selectedMailbox.localPart}@${selectedMailbox.hostname}` : "";
	const loading = domain.loading || inbox.rules.isLoading;
	const error = domain.remove.error ?? domain.toggle.error ?? (inbox.remove.isError ? inbox.remove.error : null);

	const ICONS = { store: Inbox, forward: Forward, reject: Ban } as const;
	const domainRow = (rule: (typeof domain.blockRules)[number]): RuleRow => {
		const description = describeRule(rule, domain.mailboxes, domain.hostname, t);
		return {
			key: `domain:${rule.id}`,
			icon: ICONS[rule.action],
			name: rule.name || description,
			detail: [rule.name ? description : "", t("routing.activity", { count: rule.matchCount, last: formatLastMatched(rule.lastMatchedAt, t) })].filter(Boolean).join(" · "),
			appliesTo: domain.hostname,
			when: t("rules.whenArrival"),
			action: rule.action === "reject" ? t("routing.action.reject") : rule.action === "forward" ? t("routing.action.forward") : t("routing.action.store"),
			disabled: !rule.enabled,
			enabled: rule.enabled,
			onToggle: () => domain.toggle.mutate({ rule }),
			onEdit: () => domain.openEdit(rule),
			onDelete: () => domain.remove.mutate(rule.id),
		};
	};
	const inboxRow = (rule: (typeof inbox.ruleList)[number]): RuleRow => {
		const condition = rule.matchField === "mail_type"
			? getRuleFieldLabel(rule.matchField, t)
			: `${getRuleFieldLabel(rule.matchField, t)} ${getRuleOperatorLabel(rule.matchOperator, t)} ${rule.matchValue || rule.pattern}`;
		return {
			key: `inbox:${rule.id}`,
			icon: rule.action === "forward" ? Forward : rule.action === "spam" ? ShieldAlert : rule.action === "trash" ? Trash2 : Folder,
			name: condition,
			appliesTo: inboxAddress,
			when: t("rules.whenAfter"),
			action: inbox.getRuleDestinationLabel(rule),
			onEdit: () => inbox.openEditDialog(rule),
			onDelete: () => inbox.remove.mutate(rule.id),
		};
	};

	const rows: RuleRow[] = [
		...(domain.canManage ? [...domain.blockRules, ...domain.fallbackRules].map(domainRow) : []),
		...inbox.ruleList.map(inboxRow),
	];

	const actions = (
			<DropdownMenu>
				<DropdownMenuTrigger asChild>
					<Button type="button" disabled={!domain.domainId && !inbox.mailboxId}>
						<Plus className="h-4 w-4" />
						{t("rules.add")}
					</Button>
				</DropdownMenuTrigger>
				<DropdownMenuContent align="end">
					{domain.canManage && <DropdownMenuItem disabled={!domain.domainId} onSelect={domain.openCreate}>{t("rules.addDomainRule", { host: domain.hostname })}</DropdownMenuItem>}
					<DropdownMenuItem disabled={!inbox.mailboxId} onSelect={inbox.openCreateDialog}>{t("rules.addInboxRule", { address: inboxAddress })}</DropdownMenuItem>
				</DropdownMenuContent>
			</DropdownMenu>
	);

	return (
		<SettingsPage sections crumbs={crumbs} actions={actions}>
		<SettingsSection bare>
		<section className="space-y-4">
			<Panel>
				{error && <p role="alert" className="mb-2 text-sm text-danger">{error.message}</p>}
				{loading ? (
					<Skeleton className="h-14 w-full rounded-xl" />
				) : rows.length === 0 ? (
					<p className="text-sm text-fg-muted">{t("rules.none")}</p>
				) : (
					<Table>
						<thead>
							<tr>
								<th>{t("rules.column.rule")}</th>
								<th>{t("rules.column.appliesTo")}</th>
								<th>{t("rules.column.when")}</th>
								<th>{t("rules.column.action")}</th>
								<th><span className="sr-only">{t("common.actions")}</span></th>
							</tr>
						</thead>
						<tbody>
							{rows.map((row) => {
								const Icon = row.icon;
								return (
									<tr key={row.key}>
										<td>
											<span className="flex items-start gap-2">
												<Icon className="mt-0.5 h-4 w-4 shrink-0 text-fg-muted" aria-hidden="true" />
												<span className="min-w-0">
													<span className="flex flex-wrap items-center gap-2 break-words font-medium text-fg">
														{row.name}
														{row.disabled && <Badge variant="secondary">{t("routing.disabled")}</Badge>}
													</span>
													{row.detail && <span className="block text-xs text-fg-muted">{row.detail}</span>}
												</span>
											</span>
										</td>
										<td className="break-all text-fg-muted">{row.appliesTo}</td>
										<td className="text-fg-muted">{row.when}</td>
										<td className="text-fg-muted">{row.action}</td>
										<td className="whitespace-nowrap text-right">
											<span className="inline-flex items-center gap-1">
												{row.onToggle && <Switch checked={!!row.enabled} onCheckedChange={row.onToggle} aria-label={`${t("routing.enableRule")}: ${row.name}`} />}
												<TableAction label={t("rules.update")} name={row.name} onClick={row.onEdit}><Pencil className="h-4 w-4" /></TableAction>
												<TableAction label={t("rules.delete")} name={row.name} onClick={row.onDelete}><Trash2 className="h-4 w-4" /></TableAction>
											</span>
										</td>
									</tr>
								);
							})}
						</tbody>
					</Table>
				)}
			</Panel>
			{domain.dialogs}
			{inbox.dialogs}
		</section>
		</SettingsSection>
		</SettingsPage>
	);
}
