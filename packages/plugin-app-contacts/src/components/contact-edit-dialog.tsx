"use client";

import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { useLanguage } from "@mailflare/plugin-sdk/host/components/language-provider";
import { Button } from "@mailflare/plugin-sdk/host/components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@mailflare/plugin-sdk/host/components/ui/dialog";
import { Input } from "@mailflare/plugin-sdk/host/components/ui/input";
import { Label } from "@mailflare/plugin-sdk/host/components/ui/label";
import { parseAddress } from "@mailflare/plugin-sdk/host/lib/utils";
import { ContactAvatarForm } from "@mailflare/plugin-sdk/host/components/contacts/contact-avatar-form";
import type { ContactDetailsRecord } from "@mailflare/plugin-sdk/host/components/contacts/contact-details-types";
import { fetchContactDetails } from "@mailflare/plugin-sdk/host/components/contacts/contact-details-utils";
import { ContactImportedDetails } from "@mailflare/plugin-sdk/host/components/contacts/contact-imported-details";
import type { ContactEditDialogProps, ContactListItem } from "./contacts-page-types";
import { createContact, renameContact } from "./contacts-page-utils";

/** Create or rename a contact. Editing also allows changing the photo; creating collects email and name. */
export function ContactEditDialog({
	mailboxId,
	contact,
	open,
	onOpenChange,
	onSaved,
}: ContactEditDialogProps) {
	const { t } = useLanguage();
	const editing = contact !== null;

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent>
				<DialogHeader>
					<DialogTitle>{editing ? t("contacts.edit") : t("contacts.new")}</DialogTitle>
					<DialogDescription>{t("contacts.dialogDescription")}</DialogDescription>
				</DialogHeader>
				{/* Lives inside DialogContent so it unmounts with the dialog and every open starts clean. */}
				<ContactEditForm
					mailboxId={mailboxId}
					contact={contact}
					onOpenChange={onOpenChange}
					onSaved={onSaved}
				/>
			</DialogContent>
		</Dialog>
	);
}

function ContactEditForm({
	mailboxId,
	contact,
	onOpenChange,
	onSaved,
}: {
	mailboxId: string;
	contact: ContactListItem | null;
	onOpenChange: ContactEditDialogProps["onOpenChange"];
	onSaved: ContactEditDialogProps["onSaved"];
}) {
	const { t } = useLanguage();
	const editing = contact !== null;
	const [email, setEmail] = useState(contact?.email ?? "");
	const [displayName, setDisplayName] = useState(contact?.displayName ?? "");
	// `contact` is the snapshot taken when the dialog opened, so the photo flag is tracked here.
	const [hasAvatar, setHasAvatar] = useState(contact?.hasAvatar ?? false);
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState<string | null>(null);
	// Phones, addresses and so on from an import. The list does not carry them, so an existing contact is looked up once.
	const [details, setDetails] = useState<ContactDetailsRecord["details"]>();
	const editedAddress = contact?.email;
	useEffect(() => {
		if (!editedAddress) return;
		let cancelled = false;
		fetchContactDetails(mailboxId, editedAddress).then((loaded) => { if (!cancelled) setDetails(loaded.details); }).catch(() => undefined);
		return () => { cancelled = true; };
	}, [mailboxId, editedAddress]);

	async function onSubmit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const name = displayName.trim();
		if (editing) {
			if (!name) return;
		} else if (!parseAddress(email)) {
			setError(t("contacts.invalidEmail"));
			return;
		}
		setSaving(true);
		setError(null);
		try {
			const saved = editing
				? await renameContact(mailboxId, contact.email, name)
				: await createContact(mailboxId, { address: email.trim(), displayName: name || undefined });
			onSaved(saved);
			onOpenChange(false);
		} catch (saveError) {
			setError(saveError instanceof Error ? saveError.message : t("contacts.saveFailed"));
		} finally {
			setSaving(false);
		}
	}

	return (
		<form onSubmit={onSubmit} className="space-y-4">
			{editing && (
				<ContactAvatarForm
					mailboxId={mailboxId}
					address={contact.email}
					name={displayName}
					hasAvatar={hasAvatar}
					onAvatarChange={(next) => {
						setHasAvatar(next);
						onSaved({ ...contact, hasAvatar: next });
					}}
				/>
			)}
			<div className="space-y-2">
				<Label htmlFor="contact-edit-name">{t("contact.name")}</Label>
				<Input
					id="contact-edit-name"
					value={displayName}
					onChange={(event) => setDisplayName(event.target.value)}
					disabled={saving}
					autoFocus={editing}
				/>
			</div>
			<div className="space-y-2">
				<Label htmlFor="contact-edit-email">{t("contact.email")}</Label>
				<Input
					id="contact-edit-email"
					type="email"
					value={email}
					onChange={(event) => setEmail(event.target.value)}
					placeholder={t("contacts.emailPlaceholder")}
					disabled={saving || editing}
					autoFocus={!editing}
					required={!editing}
				/>
			</div>
			{editing && <ContactImportedDetails details={details} address={contact.email} />}
			{error && <p role="alert" className="text-sm text-red-600">{error}</p>}
			<div className="flex justify-end gap-2 border-t border-neutral-200 pt-4">
				<Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
					{t("common.cancel")}
				</Button>
				<Button
					type="submit"
					disabled={saving || (editing ? !displayName.trim() : !email.trim())}
				>
					{saving ? t("common.saving") : t("common.save")}
				</Button>
			</div>
		</form>
	);
}
