"use client";

import { useState, type FormEvent } from "react";
import { Pencil } from "@/components/icons";
import { useLanguage } from "@/components/language-provider";
import { Button } from "../primitives/button";
import { Input } from "../primitives/input";
import { Textarea } from "../primitives/textarea";
import { SettingRow } from "./field";
import { IconButton } from "./icon-button";
import type { EditableRowProps } from "./types";

/**
 * A text setting shown as its value with an edit button. Editing swaps the value for a field with Save and Cancel.
 * `onSave` may reject; its message shows under the field and the row stays open.
 *
 * @example
 * <EditableRow id="name" label="Name" value={name} onSave={rename} />
 */
export function EditableRow({ id, label, description, info, value, placeholder, multiline = false, disabled = false, onSave, ...field }: EditableRowProps) {
	const { t } = useLanguage();
	const [draft, setDraft] = useState<string | null>(null);
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState<string | null>(null);

	function close() {
		setDraft(null);
		setError(null);
	}

	async function submit(event: FormEvent) {
		event.preventDefault();
		if (draft === null) return;
		if (draft === value) return close();
		setSaving(true);
		setError(null);
		try {
			await onSave(draft);
			close();
		} catch (cause) {
			setError(cause instanceof Error ? cause.message : String(cause));
		} finally {
			setSaving(false);
		}
	}

	const control = { id, value: draft ?? "", placeholder, autoFocus: true, onChange: (event: { target: { value: string } }) => setDraft(event.target.value) };

	return (
		<SettingRow wide label={label} htmlFor={draft === null ? undefined : id} description={description} info={info}>
			{draft === null ? (
				<div className="flex min-w-0 items-center justify-end gap-3">
					<span className="min-w-0 whitespace-pre-wrap break-words text-right text-sm text-fg-muted line-clamp-4">{value || placeholder}</span>
					{!disabled && (
						<IconButton aria-label={`${t("common.edit")}: ${typeof label === "string" ? label : id}`} onClick={() => setDraft(value)}>
							<Pencil className="h-4 w-4" />
						</IconButton>
					)}
				</div>
			) : (
				<form onSubmit={submit} className="space-y-2">
					{multiline ? <Textarea {...control} rows={6} /> : <Input {...control} {...field} />}
					{error && <p role="alert" className="text-sm text-danger">{error}</p>}
					<div className="flex justify-end gap-2">
						<Button type="button" variant="outline" size="sm" disabled={saving} onClick={close}>{t("common.cancel")}</Button>
						<Button type="submit" size="sm" disabled={saving}>{saving ? t("common.saving") : t("common.save")}</Button>
					</div>
				</form>
			)}
		</SettingRow>
	);
}
