"use client";

import clsx from "clsx";
import { useEffect } from "react";
import { Sparkles } from "@/components/icons";
import { useLanguage } from "@/components/language-provider";
import { headerButtonClass } from "@/components/page-header-utils";
import { ToolbarButton } from "@/design-system";
import { cn } from "@/lib/utils";
import { useDashboardState } from "@/app/(dashboard)/dashboard-state";
import { useAssistantAvailability } from "@/app/(dashboard)/use-assistant-availability";
import { AgentPanel } from "./agent-panel";

/**
 * Header button that opens and closes the AI assistant. The state is passed in: every `useDashboardState` call keeps
 * its own copy, so the button must share the one that drives the panel.
 */
export function AssistantButton({ open, onToggle }: { open: boolean; onToggle: () => void }) {
	const { t } = useLanguage();
	return (
		<ToolbarButton label={open ? t("agent.assistant.close") : t("agent.assistant.open")} icon={<Sparkles className="h-5 w-5" />} className={cn(headerButtonClass, open && "bg-blue-50 text-blue-700")} onClick={onToggle} aria-expanded={open} aria-controls="email-assistant-panel" />
	);
}

/** Header button and side panel of the AI assistant, for layouts to place. */
export function useAssistantPanel(panelClassName?: string) {
	const { assistantOpen, setAssistantOpen, assistantFullSize, setAssistantFullSize } = useDashboardState();
	const enabled = useAssistantAvailability();
	const visible = enabled === true && assistantOpen;
	const covering = visible && assistantFullSize;

	useEffect(() => {
		if (enabled === false && (assistantOpen || assistantFullSize)) {
			setAssistantOpen(false);
			setAssistantFullSize(false);
		}
	}, [enabled, assistantOpen, assistantFullSize, setAssistantOpen, setAssistantFullSize]);

	const button = enabled && <AssistantButton open={assistantOpen} onToggle={() => { setAssistantOpen((current) => !current); setAssistantFullSize(false); }} />;

	const panel = (
		<aside className={clsx("min-h-0 min-w-0 shrink-0 overflow-hidden transition-[width] duration-300 ease-in-out motion-reduce:transition-none max-md:p-0", visible ? ["pr-2 pb-2", assistantFullSize ? "pl-0" : "pl-4"] : "p-0", !visible && "opacity-0", panelClassName)} style={{ width: visible ? assistantFullSize ? "100%" : "min(390px, 100%)" : "0px" }} aria-hidden={!visible} inert={!visible}>
			{enabled && <AgentPanel open={visible} fullSize={assistantFullSize} onToggleFullSize={() => setAssistantFullSize((current) => !current)} onClose={() => { setAssistantOpen(false); setAssistantFullSize(false); }} />}
		</aside>
	);

	return { button, panel, visible, covering };
}
