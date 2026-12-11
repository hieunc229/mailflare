"use client";

import { useState } from "react";
import { Alert, Button, Radio } from "@/design-system";
import { useLanguage } from "@/components/language-provider";
import type { ConflictItem, ConflictOption } from "./conflict-types";

/** Options that mean "do not go ahead": choosing one ends the flow without changing anything. */
const DEFAULT_STOPS = ["cancel", "fix-first"];

/**
 * One screen for every conflict (restore, install, uninstall, upgrade): the problem, the options with the
 * recommended one marked, and nothing happens until each conflict has an answer. A conflict with no answer, or answered
 * with an option that stops the flow, keeps the confirm button from running anything.
 */
export function ConflictScreen({ conflicts, confirmLabel, busy, onConfirm, onCancel, stops: stopIds = DEFAULT_STOPS }: {
	conflicts: ConflictItem[];
	confirmLabel: string;
	busy?: boolean;
	onConfirm: (decisions: Record<string, string>) => void;
	onCancel: () => void;
	/** Option ids that end the flow without changing anything. */
	stops?: string[];
}) {
	const { t } = useLanguage();
	const [decisions, setDecisions] = useState<Record<string, string>>({});
	const stops = conflicts.some((conflict) => stopIds.includes(decisions[conflict.id] ?? ""));
	const answered = conflicts.every((conflict) => decisions[conflict.id]);
	return (
		<div className="space-y-4">
			{conflicts.map((conflict) => (
				<fieldset key={conflict.id} className="space-y-2 rounded-xl border border-line p-3">
					<legend className="px-1 text-sm font-medium text-fg">{conflict.message}</legend>
					{conflict.options.map((option: ConflictOption) => (
						<label key={option.id} className="flex items-start gap-2 text-sm text-fg-body">
							<Radio name={conflict.id} className="mt-0.5" checked={decisions[conflict.id] === option.id} onChange={() => setDecisions((current) => ({ ...current, [conflict.id]: option.id }))} />
							<span>
								{option.label}
								{option.recommended ? <span className="ml-2 text-xs text-fg-muted">{t("conflicts.recommended")}</span> : null}
							</span>
						</label>
					))}
				</fieldset>
			))}
			{stops ? <Alert tone="warning">{t("conflicts.nothingChanges")}</Alert> : null}
			<div className="flex justify-end gap-2">
				<Button variant="outline" onClick={onCancel} disabled={busy}>{t("conflicts.cancel")}</Button>
				<Button onClick={() => (stops ? onCancel() : onConfirm(decisions))} disabled={busy || !answered}>{stops ? t("conflicts.close") : confirmLabel}</Button>
			</div>
		</div>
	);
}
