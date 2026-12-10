"use client";

import { useCallback, useEffect, useState } from "react";
import { useLanguage } from "@mailflare/plugin-sdk/host/components/language-provider";
import { Button, List, ListRow } from "@mailflare/plugin-sdk/host/design-system";
import { authFetch } from "@mailflare/plugin-sdk/host/lib/auth/client";
import { formatDriveSize } from "@mailflare/plugin-sdk/host/lib/drive/utils";
import type { DrivePendingUpload } from "@mailflare/plugin-sdk/host/lib/drive/types";
import { DRIVE_STORAGE_EVENT } from "./drive-events";

/**
 * Unfinished uploads count against the owner's storage, including those someone with edit access started in a
 * shared folder, so the owner can see and cancel them.
 */
export function DrivePendingUploads({ onChanged }: { onChanged: () => void }) {
	const { t } = useLanguage();
	const [uploads, setUploads] = useState<DrivePendingUpload[]>([]);
	const [cancelling, setCancelling] = useState<string | null>(null);

	const load = useCallback(() => {
		void authFetch("/api/drive/upload")
			.then(async (response) => response.ok ? ((await response.json()) as { uploads: DrivePendingUpload[] }).uploads : [])
			.then(setUploads)
			.catch(() => undefined);
	}, []);
	useEffect(() => {
		load();
		window.addEventListener(DRIVE_STORAGE_EVENT, load);
		return () => window.removeEventListener(DRIVE_STORAGE_EVENT, load);
	}, [load]);

	async function cancel(id: string) {
		setCancelling(id);
		try {
			await authFetch(`/api/drive/upload/${encodeURIComponent(id)}`, { method: "DELETE" });
			load();
			onChanged();
		} finally {
			setCancelling(null);
		}
	}

	if (!uploads.length) return null;
	return (
		<section className="shrink-0 px-5 py-3">
			<h2 className="text-sm font-medium text-fg-muted">{t("drive.pendingUploads")}</h2>
			<List>
				{uploads.map((upload) => (
					<ListRow key={upload.id}>
						<span className="min-w-0 flex-1 truncate text-sm">{upload.folder ? `${upload.folder} / ${upload.name}` : upload.name}</span>
						<span className="shrink-0 text-xs text-fg-muted">{formatDriveSize(upload.size)} · {new Date(upload.createdAt).toLocaleString()}</span>
						<Button type="button" size="sm" variant="outline" disabled={cancelling === upload.id} onClick={() => void cancel(upload.id)}>{t("common.cancel")}</Button>
					</ListRow>
				))}
			</List>
		</section>
	);
}
