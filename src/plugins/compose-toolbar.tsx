"use client";

import { useCallback, type Dispatch, type SetStateAction } from "react";
import { pluginUis } from "./generated-ui";
import { PluginSlot } from "./plugin-slot";
import type { ComposePluginOptions } from "./types";

function PluginComposeSlot({ id, options, onChange, disabled }: { id: string; options: Record<string, unknown> | undefined; onChange: Dispatch<SetStateAction<ComposePluginOptions>>; disabled: boolean }) {
	const setOption = useCallback(
		(name: string, value: unknown) => onChange((current) => ({ ...current, [id]: { ...current[id], [name]: value } })),
		[id, onChange],
	);
	return <PluginSlot name="compose.toolbar" only={id} options={options ?? {}} setOption={setOption} disabled={disabled} />;
}

/** The composer buttons of every plugin; each reads and writes only its own options. */
export function ComposePluginToolbar({ options, onChange, disabled }: { options: ComposePluginOptions; onChange: Dispatch<SetStateAction<ComposePluginOptions>>; disabled: boolean }) {
	return pluginUis
		.filter((ui) => ui.slots["compose.toolbar"])
		.map((ui) => <PluginComposeSlot key={ui.id} id={ui.id} options={options[ui.id]} onChange={onChange} disabled={disabled} />);
}
