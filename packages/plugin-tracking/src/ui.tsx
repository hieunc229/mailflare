"use client";

import { definePluginUi } from "@mailflare/plugin-sdk/ui";
import { TrackingDefaultSetting } from "./components/default-setting";
import { MessageOpenStatus, OpenedIndicator } from "./components/open-status";
import { TrackOpensToggle } from "./components/track-toggle";
import { TrackingHostSection } from "./components/tracking-host";

export default definePluginUi({
	id: "tracking",
	slots: {
		"compose.toolbar": TrackOpensToggle,
		"message.reader.panel": ({ messageId, direction }) => (direction === "outbound" ? <MessageOpenStatus messageId={messageId} /> : null),
		"message.list.indicator": ({ fields }) => <OpenedIndicator count={Number(fields.openCount ?? 0)} />,
		"settings.compose": TrackingDefaultSetting,
		"domains.detail": ({ domain, runtime }) => (domain.sendingProvider === "none" ? null : <TrackingHostSection domain={domain} runtime={runtime} />),
	},
});
