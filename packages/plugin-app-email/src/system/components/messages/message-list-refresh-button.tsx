"use client";

import { useRef, useState } from "react";
import { Refresh01 } from "@mailflare/plugin-sdk/host/components/icons";
import { useLanguage } from "@mailflare/plugin-sdk/host/components/language-provider";
import { Button } from "@mailflare/plugin-sdk/host/components/ui/button";
import { Tooltip } from "@mailflare/plugin-sdk/host/components/ui/tooltip";
import { refreshMessageViews } from "@mailflare/plugin-sdk/host/hooks/message-refresh";

export function MessageListRefreshButton({ disabled = false, onError }: {
	disabled?: boolean;
	onError?: () => void;
}) {
	const { t } = useLanguage();
	const [refreshing, setRefreshing] = useState(false);
	const pending = useRef(false);

	async function refresh() {
		if (pending.current) return;
		pending.current = true;
		setRefreshing(true);
		try {
			await refreshMessageViews();
		} catch {
			onError?.();
		} finally {
			pending.current = false;
			setRefreshing(false);
		}
	}

	const label = refreshing ? t("list.refreshing") : t("list.refresh");
	return (
		<>
			<Tooltip label={label}>
				<Button
					type="button"
					variant="round"
					size="round"
					disabled={disabled || refreshing}
					aria-label={label}
					aria-busy={refreshing}
					onClick={() => void refresh()}
				>
					<Refresh01 size={14} className={refreshing ? "animate-spin" : ""} aria-hidden="true" />
				</Button>
			</Tooltip>
			<span role="status" aria-live="polite" className="sr-only">
				{refreshing ? t("list.refreshing") : ""}
			</span>
		</>
	);
}
