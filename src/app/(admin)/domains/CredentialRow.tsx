"use client";

import { useState, type ReactNode } from "react";
import { Check } from "@/components/icons";
import { useLanguage } from "@/components/language-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { IconButton } from "@/design-system";
import { StatusRow } from "./status-row";
import type { CredentialRowProps } from "./types";

/** One credential as a status card: its input, and a save button once something was typed. */
export default function CredentialRow({ ok, label, envName, value, savedText, placeholder, secret, list, fromEnvironment = false, editing, busy, onChange, onSave, extra, hint, info, note, resetValue = "", badge, surface }: CredentialRowProps): ReactNode {
	const { t } = useLanguage();
	const [focused, setFocused] = useState(false);
	// An existing value reads as text until clicked.
	const showText = !!savedText && !focused && !editing;
	return (
		<StatusRow
			ok={ok}
			title={info ? <span className="flex items-center gap-1">{label}{info}</span> : label}
			hint={hint ?? envName ?? ""}
			badge={badge}
			surface={surface}
			action={editing ? (
				<IconButton aria-label={t("domains.saveCredential", { label })} title={t("domains.saveCredential", { label })} disabled={busy} onClick={onSave}>
					<Check className="h-4 w-4" />
				</IconButton>
			) : extra}
		>
			{fromEnvironment ? t("domains.setFromEnv", { name: envName ?? "" }) : showText ? (
				<Button type="button" variant="ghost" aria-label={t("domains.editCredential", { label })} disabled={busy} onClick={() => setFocused(true)} className="h-auto max-w-full justify-start truncate p-0 font-normal hover:bg-transparent">
					{savedText}
				</Button>
			) : (
				<Input
					autoFocus={focused}
					onBlur={() => setFocused(false)}
					type={secret ? "password" : "text"}
					autoComplete="off"
					list={list}
					aria-label={label}
					placeholder={placeholder}
					value={value}
					disabled={busy}
					onChange={(event) => onChange(event.target.value)}
					onKeyDown={(event) => {
						if (event.key === "Enter" && editing) { event.preventDefault(); setFocused(false); onSave(); }
						if (event.key === "Escape") { onChange(resetValue); setFocused(false); }
					}}
					className="bg-white"
				/>
			)}
			{note}
		</StatusRow>
	);
}
