"use client";

import type { ComponentType, ReactNode } from "react";
import type { PluginSlotName, PluginSlotProps } from "@mailflare/plugin-sdk/ui";
import { pluginUis } from "./generated-ui";
import { useEnabledPlugins } from "./use-enabled-plugins";

/** The enabled plugins that have their own page under Plugins in Settings. */
export function usePluginSettingsPages(): { id: string; title: string; description?: string }[] {
	const filled = pluginUis.filter((ui) => ui.slots["settings.plugins"]);
	const enabled = useEnabledPlugins(filled.length > 0);
	return filled.filter((ui) => enabled.has(ui.id)).map((ui) => ({ id: ui.id, title: ui.settings?.title ?? ui.id, description: ui.settings?.description }));
}

/**
 * Places the UI of every enabled plugin that fills this slot. `only` limits it to one plugin, for slots whose
 * props belong to a single plugin. `fallback` shows while no enabled plugin fills the slot.
 */
export function PluginSlot<K extends PluginSlotName>({ name, only, fallback, ...props }: { name: K; only?: string; fallback?: ReactNode } & PluginSlotProps[K]) {
	const filled = pluginUis.filter((ui) => ui.slots[name] && (!only || ui.id === only));
	const enabled = useEnabledPlugins(filled.length > 0);
	const shown = filled.filter((ui) => enabled.has(ui.id));
	if (!shown.length) return fallback ?? null;
	return shown
		.map((ui) => {
			const Component = ui.slots[name] as ComponentType<PluginSlotProps[K]>;
			return <Component key={ui.id} {...(props as unknown as PluginSlotProps[K])} />;
		});
}
