"use client";

import { cn } from "@/lib/utils";
import { useSettingsHeaderClass } from "@/components/settings/settings-heading";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { confirmDestructive } from "@/components/ui/confirm-dialog";
import { AtSign, Check, Copy, Save, Sparkles, Trash2, UserPlus } from "@/components/icons";
import { useParams, usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { useLanguage } from "@/components/language-provider";
import { useSettingsModal } from "@/components/settings/settings-modal-context";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import {
  createMailboxAlias,
  deleteMailbox,
  deleteMailboxAlias,
  fetchMailbox,
  fetchMailboxAliases,
  fetchSharedInboxAccess,
  getMailboxAddress,
  grantSharedInboxAccess,
  revokeSharedInboxAccess,
  updateMailboxAlias,
  updateMailboxSettings,
} from "./utils";
import { getMailboxesBase } from "../utils";
import MailboxAvatarForm from "./MailboxAvatarForm";

export default function MailboxSettingsPage() {
	const headerClass = useSettingsHeaderClass();
  const { t } = useLanguage();
  const params = useParams<{ id: string }>();
  const settingsModal = useSettingsModal();
  const mailboxId = settingsModal?.mailboxId ?? params.id;
  const qc = useQueryClient();
  const [displayName, setDisplayName] = useState("");
  const [useAllDomains, setUseAllDomains] = useState(true);
  const [selectedUserId, setSelectedUserId] = useState("");
  const [aliasLocalPart, setAliasLocalPart] = useState("");
  const [aliasDomainId, setAliasDomainId] = useState("");
  const [aliasLabel, setAliasLabel] = useState("");
  const [copiedAliasId, setCopiedAliasId] = useState<string | null>(null);

  const mailbox = useQuery({
    queryKey: ["mailbox", mailboxId],
    queryFn: () => fetchMailbox(mailboxId),
    enabled: !!mailboxId,
  });

  // Copy each newly loaded mailbox into the form fields.
  const [syncedMailbox, setSyncedMailbox] = useState<typeof mailbox.data>(undefined);
  if (mailbox.data !== syncedMailbox) {
    setSyncedMailbox(mailbox.data);
    if (mailbox.data) {
      setDisplayName(mailbox.data.displayName ?? "");
      setUseAllDomains(mailbox.data.useAllDomains);
      setAliasDomainId(aliasDomainId || mailbox.data.domainId);
    }
  }

  const updateName = useMutation({
    mutationFn: () => updateMailboxSettings(mailboxId, { displayName, useAllDomains }),
    onSuccess: (updatedMailbox) => {
      qc.setQueryData(["mailbox", mailboxId], updatedMailbox);
      qc.invalidateQueries({ queryKey: ["mailboxes"] });
    },
  });

  const router = useRouter();
  const routeBase = getMailboxesBase(usePathname());
  const base = settingsModal?.mailboxesBase ?? routeBase;
  const removeMailbox = useMutation({
    mutationFn: () => deleteMailbox(mailboxId),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["mailboxes"] });
      router.push(base);
    },
  });

  const aliases = useQuery({
    queryKey: ["mailbox", mailboxId, "aliases"],
    queryFn: () => fetchMailboxAliases(mailboxId),
    enabled: !!mailboxId,
  });
  const addAlias = useMutation({
    mutationFn: () =>
      createMailboxAlias(mailboxId, {
        domainId: aliasDomainId,
        localPart: aliasLocalPart.trim(),
        label: aliasLabel.trim() || undefined,
      }),
    onSuccess: async () => {
      setAliasLocalPart("");
      setAliasLabel("");
      await qc.invalidateQueries({ queryKey: ["mailbox", mailboxId, "aliases"] });
    },
  });
  const generateAlias = useMutation({
    mutationFn: () =>
      createMailboxAlias(mailboxId, {
        domainId: aliasDomainId,
        generate: true,
        label: aliasLabel.trim() || undefined,
      }),
    onSuccess: async () => {
      setAliasLabel("");
      await qc.invalidateQueries({ queryKey: ["mailbox", mailboxId, "aliases"] });
    },
  });
  const updateAlias = useMutation({
    mutationFn: (input: { aliasId: string; enabled?: boolean; label?: string | null }) =>
      updateMailboxAlias(mailboxId, input),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["mailbox", mailboxId, "aliases"] }),
  });
  const removeAlias = useMutation({
    mutationFn: (aliasId: string) => deleteMailboxAlias(mailboxId, aliasId),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["mailbox", mailboxId, "aliases"] }),
  });

  function copyAlias(aliasId: string, address: string) {
    void navigator.clipboard?.writeText(address);
    setCopiedAliasId(aliasId);
    setTimeout(() => setCopiedAliasId((current) => (current === aliasId ? null : current)), 1500);
  }

  const sharedAccess = useQuery({
    queryKey: ["mailbox", mailboxId, "access"],
    queryFn: () => fetchSharedInboxAccess(mailboxId),
    enabled: mailbox.data?.canManageSharing === true,
  });
  const addMember = useMutation({
    mutationFn: () => grantSharedInboxAccess(mailboxId, selectedUserId),
    onSuccess: async () => {
      setSelectedUserId("");
      await qc.invalidateQueries({ queryKey: ["mailbox", mailboxId, "access"] });
    },
  });
  const removeMember = useMutation({
    mutationFn: (userId: string) => revokeSharedInboxAccess(mailboxId, userId),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["mailbox", mailboxId, "access"] }),
  });

  const address = mailbox.data ? getMailboxAddress(mailbox.data) : "";

  return (
    <div className="space-y-6">
      <div className={cn("flex items-start justify-between gap-4", headerClass)}>
        <div className="min-w-0">
          <h1 className={settingsModal ? "truncate text-xl font-semibold text-fg" : "truncate text-2xl md:text-3xl font-medium text-neutral-900"}>
            {t("mailbox.title")}
          </h1>
          {address ? (
            <p className="mt-1 truncate no-font-mono text-sm text-neutral-500">
              {address}
            </p>
          ) : (
            <Skeleton className="mt-2 h-4 w-52" />
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {mailbox.data?.type === "shared" && (
            <Badge variant="secondary">{t("mailboxes.shared")}</Badge>
          )}
          {mailbox.data?.isPrimary && (
            <Badge variant="secondary">{t("mailbox.primary")}</Badge>
          )}
        </div>
      </div>

      {mailbox.isError && (
        <p className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {mailbox.error instanceof Error
            ? mailbox.error.message
            : t("mailbox.loadFailed")}
        </p>
      )}

      <Card className="rounded-3xl border-0 bg-white p-6">
        <CardHeader className="py-0">
          <CardTitle>{t("mailbox.account")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4 pt-5">
          {mailbox.data ? (
            <MailboxAvatarForm
              mailboxId={mailbox.data.id}
              hasAvatar={!!mailbox.data.hasAvatar}
              name={mailbox.data.displayName || mailbox.data.localPart}
            />
          ) : (
            <Skeleton className="h-24 w-24 rounded-full" />
          )}

          <div className="space-y-2">
            <Label htmlFor="displayName">{t("common.name")}</Label>
            <Input
              id="displayName"
              value={displayName}
              onChange={(event) => setDisplayName(event.target.value)}
              placeholder={mailbox.data?.localPart ?? t("mailboxes.namePlaceholder")}
              disabled={mailbox.isLoading || updateName.isPending}
            />
          </div>
          <label className="flex items-start gap-3 rounded-xl bg-neutral-50 p-4">
            <Checkbox
              checked={useAllDomains}
              onChange={(event) => setUseAllDomains(event.target.checked)}
              disabled={mailbox.isLoading || updateName.isPending}
            />
            <span>
              <span className="block text-sm font-medium text-neutral-900">{t("aliases.useAll")}</span>
              <span className="mt-1 block text-sm text-neutral-500">
                {t("mailbox.useAllHint")}
              </span>
            </span>
          </label>
          {updateName.isError && (
            <p className="text-sm text-red-600">
              {updateName.error instanceof Error
                ? updateName.error.message
                : t("mailbox.updateFailed")}
            </p>
          )}
          {updateName.isSuccess && (
            <p className="text-sm text-green-700">{t("mailbox.saved")}</p>
          )}
          <Button
            onClick={() => updateName.mutate()}
            disabled={mailbox.isLoading || updateName.isPending}
          >
            <Save className="h-4 w-4" />
            {updateName.isPending ? t("common.saving") : t("settings.mailbox.saveChanges")}
          </Button>
        </CardContent>
      </Card>

      <Card className="rounded-3xl border-0 bg-white p-6">
        <CardHeader className="py-0">
          <CardTitle>{t("mailbox.aliases")}</CardTitle>
          <CardDescription>
            {t("mailbox.aliasesDescription")}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 pt-5">
          {aliases.isLoading && <Skeleton className="h-12 w-full rounded-2xl" />}
          {(aliases.data?.aliases ?? []).map((alias) => {
            const address = `${alias.localPart}@${alias.hostname}`;
            return (
              <div
                key={alias.id}
                className="flex items-center justify-between gap-3 rounded-2xl bg-neutral-50 px-4 py-3"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <AtSign className="h-4 w-4 shrink-0 text-neutral-400" />
                  <p
                    className={`truncate no-font-mono text-sm font-medium ${
                      alias.enabled ? "text-neutral-900" : "text-neutral-400 line-through"
                    }`}
                  >
                    {address}
                  </p>
                  {alias.masked && <Badge variant="secondary">{t("mailbox.masked")}</Badge>}
                  {alias.label && (
                    <span className="truncate text-sm text-neutral-500">{alias.label}</span>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    aria-label={t("mailbox.copyAddress", { address })}
                    onClick={() => copyAlias(alias.id, address)}
                  >
                    {copiedAliasId === alias.id ? (
                      <Check className="h-4 w-4 text-green-600" />
                    ) : (
                      <Copy className="h-4 w-4" />
                    )}
                  </Button>
                  <Switch
                    checked={alias.enabled}
                    disabled={updateAlias.isPending}
                    aria-label={t(alias.enabled ? "mailbox.disableAlias" : "mailbox.enableAlias", { address })}
                    onCheckedChange={(enabled) => updateAlias.mutate({ aliasId: alias.id, enabled })}
                  />
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    aria-label={t("mailbox.removeAddress", { address })}
                    disabled={removeAlias.isPending}
                    onClick={() => removeAlias.mutate(alias.id)}
                  >
                    <Trash2 className="h-4 w-4 text-red-600" />
                  </Button>
                </div>
              </div>
            );
          })}
          {aliases.data && aliases.data.aliases.length === 0 && (
            <p className="rounded-2xl bg-neutral-50 px-4 py-3 text-sm text-neutral-500">
              {t("mailbox.noAliases")}
            </p>
          )}
          {aliases.isError && (
            <p className="text-sm text-red-600">
              {aliases.error instanceof Error
                ? aliases.error.message
                : t("mailbox.aliasesLoadFailed")}
            </p>
          )}
          <div className="flex gap-2">
            <Input
              value={aliasLocalPart}
              onChange={(event) => setAliasLocalPart(event.target.value)}
              placeholder={t("mailbox.aliasPlaceholder")}
              className="min-w-0 flex-1"
              disabled={addAlias.isPending}
            />
            <Select
              value={aliasDomainId}
              onChange={(event) => setAliasDomainId(event.target.value)}
              className="h-10 min-w-0 flex-1 text-sm"
              disabled={addAlias.isPending}
            >
              {(aliases.data?.availableDomains ?? []).map((domain) => (
                <option key={domain.id} value={domain.id}>
                  @{domain.hostname}
                </option>
              ))}
            </Select>
            <Button
              type="button"
              disabled={!aliasLocalPart.trim() || !aliasDomainId || addAlias.isPending}
              onClick={() => addAlias.mutate()}
            >
              <AtSign className="h-4 w-4" />
              {addAlias.isPending ? t("account.mailboxes.adding") : t("mailbox.addAlias")}
            </Button>
          </div>
          <div className="flex gap-2">
            <Input
              value={aliasLabel}
              onChange={(event) => setAliasLabel(event.target.value)}
              placeholder={t("mailbox.aliasLabelPlaceholder")}
              className="min-w-0 flex-1"
              disabled={addAlias.isPending || generateAlias.isPending}
            />
            <Button
              type="button"
              variant="secondary"
              disabled={!aliasDomainId || generateAlias.isPending || addAlias.isPending}
              onClick={() => generateAlias.mutate()}
            >
              <Sparkles className="h-4 w-4" />
              {generateAlias.isPending ? t("account.mailboxes.adding") : t("mailbox.generateMasked")}
            </Button>
          </div>
          {addAlias.isError && (
            <p className="text-sm text-red-600">
              {addAlias.error instanceof Error ? addAlias.error.message : t("mailbox.aliasAddFailed")}
            </p>
          )}
          {generateAlias.isError && (
            <p className="text-sm text-red-600">
              {generateAlias.error instanceof Error ? generateAlias.error.message : t("mailbox.aliasAddFailed")}
            </p>
          )}
          {updateAlias.isError && (
            <p className="text-sm text-red-600">
              {updateAlias.error instanceof Error ? updateAlias.error.message : t("mailbox.aliasUpdateFailed")}
            </p>
          )}
          {removeAlias.isError && (
            <p className="text-sm text-red-600">
              {removeAlias.error instanceof Error
                ? removeAlias.error.message
                : t("mailbox.aliasRemoveFailed")}
            </p>
          )}
        </CardContent>
      </Card>

      {mailbox.data?.canManageSharing && (
        <Card className="rounded-3xl border-0 bg-white p-6">
          <CardHeader className="py-0">
            <CardTitle>{t("mailbox.sharedAccess")}</CardTitle>
            <CardDescription>
              {t("mailbox.sharedAccessDescription")}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 pt-5">
            {sharedAccess.isLoading && <Skeleton className="h-16 w-full rounded-2xl" />}
            {(sharedAccess.data?.members ?? []).map((member) => (
              <div
                key={member.userId}
                className="flex items-center justify-between gap-3 rounded-2xl bg-neutral-50 px-4 py-3"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-neutral-900">
                    {member.userName}
                  </p>
                  <p className="truncate text-xs text-neutral-500">{member.userEmail}</p>
                </div>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  aria-label={t("mailbox.removeAddress", { address: member.userName })}
                  disabled={removeMember.isPending}
                  onClick={() => removeMember.mutate(member.userId)}
                >
                  <Trash2 className="h-4 w-4 text-red-600" />
                </Button>
              </div>
            ))}
            {sharedAccess.data && sharedAccess.data.members.length === 0 && (
              <p className="rounded-2xl bg-neutral-50 px-4 py-3 text-sm text-neutral-500">
                {t("mailbox.noMembers")}
              </p>
            )}
            {sharedAccess.isError && (
              <p className="text-sm text-red-600">
                {sharedAccess.error instanceof Error
                  ? sharedAccess.error.message
                  : t("mailbox.sharedLoadFailed")}
              </p>
            )}
            <div className="flex gap-2">
              <Select
                value={selectedUserId}
                onChange={(event) => setSelectedUserId(event.target.value)}
                className="h-10 min-w-0 flex-1 text-sm"
              >
                <option value="">{t("mailbox.chooseAccount")}</option>
                {(sharedAccess.data?.availableUsers ?? [])
                  .filter(
                    (account) =>
                      !sharedAccess.data?.members.some((member) => member.userId === account.id),
                  )
                  .map((account) => (
                    <option key={account.id} value={account.id}>
                      {account.name} ({account.email})
                    </option>
                  ))}
              </Select>
              <Button
                type="button"
                disabled={!selectedUserId || addMember.isPending}
                onClick={() => addMember.mutate()}
              >
                <UserPlus className="h-4 w-4" />
                {addMember.isPending ? t("account.mailboxes.adding") : t("mailbox.addUser")}
              </Button>
            </div>
            {addMember.isError && (
              <p className="text-sm text-red-600">
                {addMember.error instanceof Error ? addMember.error.message : t("mailbox.accountAddFailed")}
              </p>
            )}
          </CardContent>
        </Card>
      )}
      <Card className="rounded-3xl border-0 bg-white p-6">
        <CardHeader className="py-0">
          <CardTitle className="text-red-700">{t("mailbox.dangerZone")}</CardTitle>
          <CardDescription>
            {t("mailbox.dangerDescription", { address: address || t("mailbox.thisAddress") })}
          </CardDescription>
        </CardHeader>
        <CardContent className="pt-5">
          {mailbox.data?.isProtected && <p className="mb-4 text-sm text-fg-muted">{t("mailbox.primaryProtected")}</p>}
          {removeMailbox.isError && (
            <p className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              {removeMailbox.error instanceof Error
                ? removeMailbox.error.message
                : t("mailbox.deleteFailed")}
            </p>
          )}
          <Button
            type="button"
            variant="destructive"
            disabled={!mailbox.data || mailbox.data.isProtected || removeMailbox.isPending}
            onClick={async () => {
              if (!await confirmDestructive(t("mailbox.deleteConfirm", { address }))) return;
              removeMailbox.mutate();
            }}
          >
            <Trash2 className="h-4 w-4" />
            {removeMailbox.isPending ? t("mailbox.deleting") : t("mailbox.delete")}
          </Button>
        </CardContent>
      </Card>

{/* 
      <Card className="rounded-3xl border-0 bg-white p-6">
        <CardHeader className="py-0">
          <CardTitle>Address</CardTitle>
          <CardDescription>
            The email address, username, and domain are managed as routing
            resources.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 pt-5">
          <div className="space-y-1">
            <p className="text-xs font-medium uppercase tracking-wide text-neutral-500">
              Email
            </p>
            <p className="truncate no-font-mono text-sm text-neutral-900">
              {address || "-"}
            </p>
          </div>
          <div className="space-y-1">
            <p className="text-xs font-medium uppercase tracking-wide text-neutral-500">
              Username
            </p>
            <p className="truncate no-font-mono text-sm text-neutral-900">
              {mailbox.data?.localPart ?? "-"}
            </p>
          </div>
          <div className="space-y-1">
            <p className="text-xs font-medium uppercase tracking-wide text-neutral-500">
              Domain
            </p>
            <p className="truncate no-font-mono text-sm text-neutral-900">
              {mailbox.data?.hostname ?? "-"}
            </p>
          </div>
          <div className="space-y-1">
            <p className="text-xs font-medium uppercase tracking-wide text-neutral-500">
              Routing
            </p>
            <p className="flex items-center gap-2 text-sm text-neutral-900">
              <Mail className="h-4 w-4 text-neutral-400" />
              Cloudflare Email Routing
            </p>
          </div>
        </CardContent>
      </Card> */}
    </div>
  );
}
