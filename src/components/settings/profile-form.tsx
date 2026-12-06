"use client";

import { Skeleton } from "@/components/ui/skeleton";
import { useState } from "react";
import { useLanguage } from "@/components/language-provider";
import { useSelectedMailbox } from "@/components/mailbox-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { authFetch } from "@/lib/auth/client";
import { dispatchProfileNameChanged } from "@/lib/profile/name-client";
import { InboxSwitcher } from "./inbox-switcher";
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
  const [name, setName] = useState(selectedMailbox?.displayName ?? "");
  const [savedName, setSavedName] = useState(selectedMailbox?.displayName ?? "");
  const [resetEmail, setResetEmail] = useState(initialResetEmail ?? "");
  const [savedResetEmail, setSavedResetEmail] = useState(initialResetEmail ?? "");
  const [syncedResetEmail, setSyncedResetEmail] = useState(initialResetEmail);
  if (syncedResetEmail !== initialResetEmail) {
    setSyncedResetEmail(initialResetEmail);
    setResetEmail(initialResetEmail ?? "");
    setSavedResetEmail(initialResetEmail ?? "");
  }
  const [profileStatus, setProfileStatus] = useState<string | null>(null);
  const [recoveryStatus, setRecoveryStatus] = useState<string | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingRecovery, setSavingRecovery] = useState(false);
  const [confirmingRecovery, setConfirmingRecovery] = useState(false);
  const { status: securityStatus } = useSecurityStatus();

  const [syncedMailbox, setSyncedMailbox] = useState({ id: selectedMailbox?.id, displayName: selectedMailbox?.displayName });

  if (syncedMailbox.id !== selectedMailbox?.id || syncedMailbox.displayName !== selectedMailbox?.displayName) {
    const nextName = selectedMailbox?.displayName ?? "";
    setSyncedMailbox({ id: selectedMailbox?.id, displayName: selectedMailbox?.displayName });
    setName(nextName);
    setSavedName(nextName);
    setProfileStatus(null);
  }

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

      const nextSavedResetEmail = data.user?.resetEmail ?? "";
      setResetEmail(nextSavedResetEmail);
      setSavedResetEmail(nextSavedResetEmail);
    } catch (error) {
      throw error instanceof Error
        ? error
        : new Error(t("settings.profile.updateFailed"));
    }
  }

  async function onProfileSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSavingProfile(true);
    setProfileStatus(null);
    try {
      if (!selectedMailbox) return;
      const updated = await updateCurrentMailboxName(selectedMailbox.id, name);
      setSelectedMailbox({ ...selectedMailbox, ...updated });
      setName(updated.displayName ?? "");
      setSavedName(updated.displayName ?? "");
      // The primary inbox is the account, so its name is the profile name.
      if (isPrimary) dispatchProfileNameChanged(updated.displayName ?? "");
      setProfileStatus(t("common.saved"));
    } catch (error) {
      setProfileStatus(
        error instanceof Error ? error.message : t("settings.profile.updateFailed"),
      );
    } finally {
      setSavingProfile(false);
    }
  }

  // Changing where password-reset mail goes asks for the password or a passkey first.
  function onRecoverySubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setRecoveryStatus(null);
    setConfirmingRecovery(true);
  }

  async function saveRecovery(stepUpToken: string) {
    setSavingRecovery(true);
    setRecoveryStatus(null);
    try {
      await saveProfile(resetEmail, stepUpToken);
      setRecoveryStatus(t("common.saved"));
    } catch (error) {
      setRecoveryStatus(
        error instanceof Error
          ? error.message
          : t("settings.profile.recoveryFailed"),
      );
    } finally {
      setSavingRecovery(false);
    }
  }

  if (!isLoading && !selectedMailbox) {
    return <p className="rounded-t-3xl rounded-b-lg bg-white p-6 text-sm text-neutral-500">{t("settings.signature.selectInbox")}</p>;
  }

  const loading = isLoading || !selectedMailbox;
  const address = selectedMailbox ? getMailboxAddress(selectedMailbox) : "";
  const canManage = selectedMailbox?.permission === "full_access";

  return (
    <>
      <form
        onSubmit={onProfileSubmit}
        className="space-y-6 rounded-b-lg rounded-t-3xl bg-white p-6"
      >
        {loading ? <Skeleton className="h-16 w-full rounded-2xl" /> : <InboxSwitcher />}
        <div className="flex items-center gap-4">
          {selectedMailbox && !isLoading ? (
            <ProfileAvatarForm
              mailboxId={selectedMailbox.id}
              initialHasAvatar={!!selectedMailbox.hasAvatar}
              name={savedName || selectedMailbox.localPart}
              colorSeed={address}
            />
          ) : (
            <Skeleton className="h-20 w-20 rounded-full" />
          )}
          <div>
            <p className="text-sm font-medium text-neutral-900">
              {t("settings.profile.pictureTitle")}
            </p>
            <p className="mt-1 text-sm text-neutral-500">
              {t("settings.profile.pictureDescription")}
            </p>
          </div>
        </div>

        <div className="space-y-2">
          <Label htmlFor="name">{t("common.name")}</Label>
          {loading ? <Skeleton className="h-10 w-full" /> : <Input
            id="name"
            autoComplete="name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder={selectedMailbox.localPart}
            required={isPrimary}
            disabled={!canManage || savingProfile}
          />}
        </div>
        <div className="space-y-2">
          <Label htmlFor="accountEmail">{t("settings.profile.currentEmail")}</Label>
          {loading ? <Skeleton className="h-10 w-full" /> : <Input
            id="accountEmail"
            autoComplete="email"
            value={address}
            type="email"
            readOnly
            aria-readonly="true"
            className="bg-neutral-50"
          />}
        </div>

        <div className="flex items-center gap-3">
          <Button
            type="submit"
            disabled={loading || !canManage || savingProfile || name.trim() === savedName}
          >
            {savingProfile ? t("common.saving") : t("settings.profile.save")}
          </Button>
          {profileStatus && (
            <p className="text-sm text-neutral-500">{profileStatus}</p>
          )}
        </div>
      </form>

      {isPrimary && <form
        onSubmit={onRecoverySubmit}
        className="space-y-4 rounded-lg bg-white p-6"
      >
        <div>
          <h3 className="text-lg font-semibold text-neutral-900">
            {t("settings.profile.recoveryTitle")}
          </h3>
          <p className="mt-1 text-sm text-neutral-500">
            {t("settings.profile.recoveryDescription")}
          </p>
        </div>
        <div className="space-y-2">
          <Label htmlFor="resetEmail">{t("settings.profile.emailAddress")}</Label>
          {initialResetEmail === undefined ? <Skeleton className="h-10 w-full" /> : <Input
            id="resetEmail"
            autoComplete="email"
            value={resetEmail}
            onChange={(event) => setResetEmail(event.target.value)}
            type="email"
            placeholder="recovery@example.com"
          />}
        </div>
        <div className="flex items-center gap-3">
          <Button
            type="submit"
            disabled={savingRecovery || resetEmail.trim() === savedResetEmail}
          >
            {savingRecovery ? t("common.saving") : t("settings.profile.saveRecovery")}
          </Button>
          {recoveryStatus && (
            <p className="text-sm text-neutral-500">{recoveryStatus}</p>
          )}
        </div>
      </form>}
      <StepUpDialog
        open={confirmingRecovery}
        hasPassword={securityStatus?.passwordSet ?? true}
        hasPasskey={(securityStatus?.passkeys.length ?? 0) > 0}
        requireSecondFactor={securityStatus?.requireSecondFactor ?? false}
        totpEnabled={securityStatus?.totpEnabled ?? false}
        action="profile.recovery_email"
        onOpenChange={setConfirmingRecovery}
        onAuthorized={saveRecovery}
      />
    </>
  );
}
