"use client";

import { FileText, X } from "@/components/icons";
import { useLanguage } from "@/components/language-provider";
import { IconButton, Tooltip } from "@/design-system";
import type { ChatFileChipsProps } from "./types";

/** The files that go with every message of the open chat. */
export function ChatFileChips({ files, onRemove }: ChatFileChipsProps) {
	const { t } = useLanguage();
	if (!files.length) return null;
	return <div className="mx-auto flex w-full max-w-3xl flex-wrap gap-1.5 px-4 pb-1.5">
		{files.map((file) => <span key={file.name} className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-surface-muted py-1 pl-3 pr-1 text-xs text-fg-muted">
			<FileText size={12} className="shrink-0" aria-hidden="true" />
			<span className="truncate">{file.name}</span>
			<Tooltip label={t("agent.files.remove", { name: file.name })}><IconButton className="p-0.5" aria-label={t("agent.files.remove", { name: file.name })} onClick={() => onRemove(file.name)}><X size={12} aria-hidden="true" /></IconButton></Tooltip>
		</span>)}
	</div>;
}
