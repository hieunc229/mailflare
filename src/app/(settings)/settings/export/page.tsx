"use client";

import { SettingsPage } from "@/components/settings/settings-page";
import { useState } from "react";
import { useLanguage } from "@/components/language-provider";
import { useSelectedMailbox } from "@/components/mailbox-provider";
import { SettingRow } from "@/design-system";
import { Button } from "@/components/ui/button";
import type { ExportState } from "./types";
import { exportMailbox } from "./utils";

export default function SettingsExportPage({ embedded = false }: { embedded?: boolean } = {}) {
	const { t } = useLanguage();
	const { selectedMailbox } = useSelectedMailbox();
	const [exportState, setExportState] = useState<ExportState>({ error: null, loading: false });

	async function onExport() {
		if (!selectedMailbox?.id) return;
		setExportState({ error: null, loading: true });
		try {
			await exportMailbox(selectedMailbox.id, `${selectedMailbox.localPart}.mbox`);
		} catch (error) {
			setExportState({ error: error instanceof Error ? error.message : t("export.failed"), loading: false });
			return;
		}
		setExportState({ error: null, loading: false });
	}

	const body = (
		<SettingRow label={t("export.title")} description={exportState.error ?? t("export.description")}>
			<div className="flex md:justify-end">
				<Button type="button" variant="outline" disabled={!selectedMailbox || exportState.loading} onClick={onExport}>
					{exportState.loading ? t("export.preparing") : t("export.download")}
				</Button>
			</div>
		</SettingRow>
	);
	if (embedded) return body;
	return <SettingsPage crumbs={[{ label: t("settings.nav.export") }]}>{body}</SettingsPage>;
}
