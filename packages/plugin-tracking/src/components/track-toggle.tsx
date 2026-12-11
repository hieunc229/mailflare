import { useEffect, useState } from "react";
import { cn, Eye, EyeOff, getCachedComposePreferences, IconButton, loadComposePreferences, Tooltip, type PluginSlotProps } from "@mailflare/plugin-sdk/ui";
import { useStrings } from "./use-strings";

/**
 * Whether this message carries a read-receipt pixel. Starts from the account default (Settings → Inbox →
 * Compose); toggling it only affects this message.
 */
export function TrackOpensToggle({ options, setOption, disabled }: PluginSlotProps["compose.toolbar"]) {
	const { t } = useStrings();
	const [accountDefault, setAccountDefault] = useState(() => getCachedComposePreferences()?.trackOpensDefault ?? null);
	const choice = typeof options.trackOpens === "boolean" ? options.trackOpens : null;
	const enabled = choice ?? accountDefault ?? false;

	useEffect(() => {
		let active = true;
		void loadComposePreferences()
			.then((preferences) => {
				if (active) setAccountDefault(preferences.trackOpensDefault);
			})
			.catch(() => undefined);
		return () => {
			active = false;
		};
	}, []);

	// The default has to travel with the message too.
	useEffect(() => {
		if (choice === null && accountDefault !== null) setOption("trackOpens", accountDefault);
	}, [choice, accountDefault, setOption]);

	return (
		<Tooltip label={enabled ? t("compose.trackOpensOn") : t("compose.trackOpensOff")}>
			<IconButton
				aria-label={t("compose.trackOpens")}
				aria-pressed={enabled}
				onClick={() => setOption("trackOpens", !enabled)}
				disabled={disabled}
				className={cn("rounded-md p-1.5 disabled:pointer-events-none disabled:opacity-50 max-md:px-2", enabled ? "text-accent hover:text-accent-strong" : "text-fg-muted hover:text-fg")}
			>
				{enabled ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
			</IconButton>
		</Tooltip>
	);
}
