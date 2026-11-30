"use client";

import type { ComponentType } from "react";
import type { PluginSlotName, PluginSlotProps } from "@mailflare/plugin-sdk/ui";
import { pluginUis } from "./generated-ui";
import { useEnabledPlugins } from "./use-enabled-plugins";

/**
 * Places the UI of every enabled plugin that fills this slot. `only` limits it to one plugin, for slots whose
 * props belong to a single plugin.
 */
export function PluginSlot<K extends PluginSlotName>({ name, only, ...props }: { name: K; only?: string } & PluginSlotProps[K]) {
	const filled = pluginUis.filter((ui) => ui.slots[name] && (!only || ui.id === only));
	const enabled = useEnabledPlugins(filled.length > 0);
	return filled
		.filter((ui) => enabled.has(ui.id))
		.map((ui) => {
			const Component = ui.slots[name] as ComponentType<PluginSlotProps[K]>;
			return <Component key={ui.id} {...(props as unknown as PluginSlotProps[K])} />;
		});
}
