"use client";

import { useLanguage } from "@mailflare/plugin-sdk/host/components/language-provider";
import { Button } from "@mailflare/plugin-sdk/host/components/ui/button";
import { Tooltip } from "@mailflare/plugin-sdk/host/components/ui/tooltip";
import { useMessageListVisibility } from "./message-list-visibility";
import { ArrowLeft02 } from "@mailflare/plugin-sdk/host/components/icons";

/** Back to the list, shown when the reader has the whole width to itself. */
export function MessageReadingHeaderButton() {
	const { t } = useLanguage();
	const { singleColumn, backHref, backLabel } = useMessageListVisibility();
	if (!singleColumn) return null;
	const label = t("message.nav.backTo", { folder: backLabel });

	return (
		<Tooltip label={label} className="inline-flex">
			<Button
				type="button"
				variant="round"
				size="round"
				className="z-10 text-fg"
				onClick={() => window.history.pushState(null, "", backHref)}
				aria-label={label}
			>
				<ArrowLeft02 size={18} />
			</Button>
		</Tooltip>
	);
}
