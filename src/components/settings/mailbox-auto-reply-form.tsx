"use client";

import { Skeleton } from "@/components/ui/skeleton";
import { useState } from "react";
import { useLanguage } from "@/components/language-provider";
import { useSelectedMailbox } from "@/components/mailbox-provider";
import { EditableRow, SettingRow } from "@/design-system";
import type { MailboxAutoReplySettings } from "./types";
import { updateMailboxAutoReply } from "./utils";

import { Switch } from "../ui/switch";

export function MailboxAutoReplyForm() {
  const { t } = useLanguage();
  const { selectedMailbox, setSelectedMailbox, isLoading } =
    useSelectedMailbox();
  const mailboxSettings: MailboxAutoReplySettings = {
    enabled: selectedMailbox?.autoReplyEnabled ?? false,
    subject: selectedMailbox?.autoReplySubject ?? "Out of office",
    body: selectedMailbox?.autoReplyBody ?? "",
  };
  const mailboxKey = {
    id: selectedMailbox?.id,
    enabled: selectedMailbox?.autoReplyEnabled,
    subject: selectedMailbox?.autoReplySubject,
    body: selectedMailbox?.autoReplyBody,
  };
  const [settings, setSettings] = useState(mailboxSettings);
  const [savedSettings, setSavedSettings] = useState(mailboxSettings);
  const [status, setStatus] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [syncedMailbox, setSyncedMailbox] = useState(mailboxKey);

  if (
    syncedMailbox.id !== mailboxKey.id ||
    syncedMailbox.enabled !== mailboxKey.enabled ||
    syncedMailbox.subject !== mailboxKey.subject ||
    syncedMailbox.body !== mailboxKey.body
  ) {
    setSyncedMailbox(mailboxKey);
    setSettings(mailboxSettings);
    setSavedSettings(mailboxSettings);
  }

  async function save(next: MailboxAutoReplySettings) {
    if (!selectedMailbox) return;
    if (next.enabled && !next.body.trim()) throw new Error(t("settings.autoReply.needMessage"));
    const saved = await updateMailboxAutoReply(selectedMailbox.id, next);
    setSettings(saved);
    setSavedSettings(saved);
    setSelectedMailbox({
      ...selectedMailbox,
      autoReplyEnabled: saved.enabled,
      autoReplySubject: saved.subject,
      autoReplyBody: saved.body,
    });
  }

  async function toggle(enabled: boolean) {
    const next = { ...settings, enabled };
    setSettings(next);
    setStatus(null);
    // Switching on without a message waits for the message to be saved.
    if (next.enabled && !next.body.trim()) {
      setStatus(t("settings.autoReply.needMessage"));
      return;
    }
    setSaving(true);
    try {
      await save(next);
      setStatus(t("common.saved"));
    } catch (error) {
      setSettings(savedSettings);
      setStatus(error instanceof Error ? error.message : t("settings.autoReply.failed"));
    } finally {
      setSaving(false);
    }
  }

  if (isLoading) return <Skeleton className="h-14 w-full" />;
  if (!selectedMailbox)
    return (
      <p className="text-sm text-neutral-500">
        {t("settings.autoReply.selectInbox")}
      </p>
    );

  const address = `${selectedMailbox.localPart}@${selectedMailbox.hostname}`;
  const canManage = selectedMailbox.permission === "full_access";

  return (
    <div>
      <SettingRow label={t("settings.autoReply.enableFor", { address })} htmlFor="autoReplyEnabled" description={t("settings.autoReply.limit")}>
        <Switch
          id="autoReplyEnabled"
          checked={settings.enabled}
          onCheckedChange={(enabled) => void toggle(enabled)}
          disabled={!canManage || saving}
        />
      </SettingRow>
      {settings.enabled && (
        <>
          <EditableRow
            id="autoReplySubject"
            label={t("settings.autoReply.subject")}
            value={settings.subject}
            placeholder={t("settings.autoReply.subjectPlaceholder")}
            disabled={!canManage}
            onSave={(subject) => save({ ...settings, subject })}
          />
          <EditableRow
            id="autoReplyBody"
            multiline
            label={t("settings.autoReply.message")}
            value={settings.body}
            placeholder={t("settings.autoReply.messagePlaceholder")}
            disabled={!canManage}
            onSave={(body) => save({ ...settings, body })}
          />
        </>
      )}
      {!canManage && (
        <p className="text-sm text-neutral-500">
          {t("settings.autoReply.needFullAccess")}
        </p>
      )}
      {status && <p role="status" className="text-sm text-neutral-500">{status}</p>}
    </div>
  );
}
