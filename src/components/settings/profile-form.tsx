"use client";

import { Skeleton } from "@/components/ui/skeleton";
import { useState } from "react";
import { useLanguage } from "@/components/language-provider";
import { useSelectedMailbox } from "@/components/mailbox-provider";
import { EditableRow, SettingRow } from "@/design-system";
import { authFetch } from "@/lib/auth/client";
import { dispatchProfileNameChanged } from "@/lib/profile/name-client";
import { useSecurityStatus } from "./security-status-store";
import { StepUpDialog } from "./step-up-dialog";
import { ProfileAvatarForm } from "./profile-avatar-form";
import type { ProfileFormProps, ProfileFormResponse } from "./types";
import { getMailboxAddress, updateCurrentMailboxName } from "./utils";

export function ProfileForm({
  initialResetEmail,
}: ProfileFormProps) {
  const { t } = useLanguage();
  const { selectedMailbox, setSelectedMailbox, isLoading } = useSelectedMailbox();
  const [resetEmail, setResetEmail] = useState(initialResetEmail ?? "");
  const [syncedResetEmail, setSyncedResetEmail] = useState(initialResetEmail);
  if (syncedResetEmail !== initialResetEmail) {
    setSyncedResetEmail(initialResetEmail);
    setResetEmail(initialResetEmail ?? "");
  }
  const [recoveryStatus, setRecoveryStatus] = useState<string | null>(null);
  // The new address waits here until the password or passkey confirmation.
  const [pendingEmail, setPendingEmail] = useState<string | null>(null);
  const { status: securityStatus } = useSecurityStatus();

  // Name and avatar belong to the selected inbox. Only the primary inbox is the
  // account itself, so the recovery email applies to it alone.
  const isPrimary = !!selectedMailbox?.isPrimary && selectedMailbox.type === "personal";

  async function saveProfile(nextResetEmail: string, stepUpToken?: string) {
    try {
      const res = await authFetch("/api/settings/profile", {
        method: "PATCH",
        // With a proof attached, a 401 means the proof was refused, not that the session ended.
        redirectOnUnauthorized: !stepUpToken,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ resetEmail: nextResetEmail, stepUpToken }),
      });
      const data = (await res.json()) as ProfileFormResponse;

      if (!res.ok) {
        throw new Error(
          typeof data.error === "string"
            ? data.error
            : t("settings.profile.updateFailed"),
        );
      }

      setResetEmail(data.user?.resetEmail ?? "");
    } catch (error) {
      throw error instanceof Error
        ? error
        : new Error(t("settings.profile.updateFailed"));
    }
  }

  async function saveName(next: string) {
    if (!selectedMailbox) return;
    const updated = await updateCurrentMailboxName(selectedMailbox.id, next);
    setSelectedMailbox({ ...selectedMailbox, ...updated });
    // The primary inbox is the account, so its name is the profile name.
    if (isPrimary) dispatchProfileNameChanged(updated.displayName ?? "");
  }

  async function saveRecovery(stepUpToken: string) {
    if (pendingEmail === null) return;
    setRecoveryStatus(null);
    try {
      await saveProfile(pendingEmail, stepUpToken);
      setRecoveryStatus(t("common.saved"));
    } catch (error) {
      setRecoveryStatus(
        error instanceof Error
          ? error.message
          : t("settings.profile.recoveryFailed"),
      );
    }
  }

  if (!isLoading && !selectedMailbox) {
    return <p className="text-sm text-neutral-500">{t("settings.signature.selectInbox")}</p>;
  }

  const loading = isLoading || !selectedMailbox;
  const address = selectedMailbox ? getMailboxAddress(selectedMailbox) : "";
  const canManage = selectedMailbox?.permission === "full_access";

  return (
    <>
      <SettingRow label={t("settings.profile.pictureTitle")} description={t("settings.profile.pictureDescription")}>
        <div className="flex md:justify-end">
          {selectedMailbox && !isLoading ? (
            <ProfileAvatarForm
              mailboxId={selectedMailbox.id}
              initialHasAvatar={!!selectedMailbox.hasAvatar}
              name={selectedMailbox.displayName || selectedMailbox.localPart}
              colorSeed={address}
            />
          ) : (
            <Skeleton className="h-20 w-20 rounded-full" />
          )}
        </div>
      </SettingRow>
      {loading ? <Skeleton className="h-14 w-full" /> : <EditableRow
        id="name"
        autoComplete="name"
        label={t("common.name")}
        value={selectedMailbox.displayName ?? ""}
        placeholder={selectedMailbox.localPart}
        required={isPrimary}
        disabled={!canManage}
        onSave={saveName}
      />}
      <SettingRow label={t("settings.profile.currentEmail")}>
        <p className="break-all text-right text-sm text-fg-muted">{address}</p>
      </SettingRow>

      {isPrimary && (initialResetEmail === undefined ? <Skeleton className="h-14 w-full" /> : <EditableRow
        id="resetEmail"
        type="email"
        autoComplete="email"
        label={t("settings.profile.recoveryTitle")}
        description={<>{t("settings.profile.recoveryDescription")}{recoveryStatus && <span role="status" className="block">{recoveryStatus}</span>}</>}
        value={resetEmail}
        placeholder="recovery@example.com"
        // Changing where password-reset mail goes asks for the password or a passkey first.
        onSave={(next) => { setRecoveryStatus(null); setPendingEmail(next); }}
      />)}
      <StepUpDialog
        open={pendingEmail !== null}
        hasPassword={securityStatus?.passwordSet ?? true}
        hasPasskey={(securityStatus?.passkeys.length ?? 0) > 0}
        requireSecondFactor={securityStatus?.requireSecondFactor ?? false}
        totpEnabled={securityStatus?.totpEnabled ?? false}
        action="profile.recovery_email"
        onOpenChange={(open) => { if (!open) setPendingEmail(null); }}
        onAuthorized={saveRecovery}
      />
    </>
  );
}
