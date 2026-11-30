"use client";

import { PluginSlot } from "./plugin-slot";

/** What plugins show beside a message list row, from the fields they added to the message. */
export function PluginListIndicators({ plugins }: { plugins?: Record<string, Record<string, unknown>> }) {
	return Object.entries(plugins ?? {}).map(([id, fields]) => <PluginSlot key={id} name="message.list.indicator" only={id} fields={fields} />);
}
