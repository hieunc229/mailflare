import type { ComponentType } from "react";

/** The props core passes to each UI slot. */
export type PluginSlotProps = {
	/** Composer buttons. Options are sent to the plugin's `email:beforeDeliver` hook with the message. */
	"compose.toolbar": { options: Record<string, unknown>; setOption: (name: string, value: unknown) => void; disabled: boolean };
	"message.reader.panel": { messageId: string; direction: "inbound" | "outbound" };
	/** Beside a row in a message list; `fields` is what `messages:decorateList` returned for it. */
	"message.list.indicator": { fields: Record<string, unknown> };
	"settings.compose": Record<never, never>;
	"domains.detail": { domain: { id: string; hostname: string; sendingProvider: string; receivingProvider: string }; runtime: string };
	"admin.page": Record<never, never>;
	/** Replaces the Email left menu below Compose; the normal menu shows when no plugin fills it. */
	"mail.navigation": Record<never, never>;
	/** A plugin's own block on Settings -> Plugins. */
	"settings.plugins": Record<never, never>;
};

export type PluginSlotName = keyof PluginSlotProps;

export type PluginUi = {
	id: string;
	/** The plugin's own entry under Plugins in Settings; used with the `settings.plugins` slot. */
	settings?: { title: string; description?: string };
	slots: { [K in PluginSlotName]?: ComponentType<PluginSlotProps[K]> };
};
