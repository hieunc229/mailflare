"use client";

import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { useSettingsHeaderClass } from "@/components/settings/settings-heading";
import type { FormEvent } from "react";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Folder, Forward, Pencil, Plus, ShieldAlert, Trash2 } from "@/components/icons";
import { useLanguage } from "@/components/language-provider";
import { useSelectedMailbox } from "@/components/mailbox-provider";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Panel, Table, TableAction, InfoHint } from "@/design-system";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ClientRequestError } from "@/lib/http/client-error";
import { useSecurityStatus } from "./security-status-store";
import { StepUpDialog } from "./step-up-dialog";
import { MAIL_TYPE_UNSAFE_ACTION } from "@/lib/email/mail-type-rule";
import { RoutingRuleSelect } from "./domain-routing/routing-rule-select";
import type { InboxRule, InboxRuleInput } from "./inbox-rules-types";
import {
  createInboxRule,
  deleteInboxRule,
  fetchInboxRules,
  fetchRuleFolders,
  getInboxRuleDestination,
  getRuleFieldLabel,
  getRuleOperatorLabel,
  updateInboxRule,
} from "./inbox-rules-utils";

/** State, queries and dialogs of the mailbox rules, shared by the Inbox rules section and the merged rules table. */
export function useInboxRules() {
  const { t } = useLanguage();
  const queryClient = useQueryClient();
  const { selectedMailbox } = useSelectedMailbox();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingRule, setEditingRule] = useState<InboxRule | null>(null);
  const [matchField, setMatchField] = useState<InboxRule["matchField"]>(
    "email",
  );
  const [matchOperator, setMatchOperator] = useState<"contains" | "exact">(
    "contains",
  );
  const [matchValue, setMatchValue] = useState("");
  const [destination, setDestination] = useState("");
  const [forwardTo, setForwardTo] = useState("");
  const [keepCopy, setKeepCopy] = useState(false);
  const [confirmingForward, setConfirmingForward] = useState(false);
  const { status: securityStatus } = useSecurityStatus();
  const isForward = destination === "forward";
  const isMailType = matchField === "mail_type";
  const mailboxId = selectedMailbox?.id ?? "";

  const folders = useQuery({
    queryKey: ["folders", mailboxId],
    enabled: !!mailboxId,
    queryFn: () => fetchRuleFolders(mailboxId),
  });
  const rules = useQuery({
    queryKey: ["routing-rules", mailboxId],
    enabled: !!mailboxId,
    queryFn: () => fetchInboxRules(mailboxId),
  });

  const save = useMutation({
    mutationFn: (stepUpToken?: string) => {
      const input: InboxRuleInput = {
        mailboxId,
        matchField,
        matchOperator,
        matchValue,
        destination,
        ...(isForward ? { forwardTo: forwardTo.trim(), keepCopy: keepCopy || isMailType } : {}),
        priority: editingRule?.priority ?? 10,
        ...(stepUpToken ? { stepUpToken } : {}),
      };
      return editingRule
        ? updateInboxRule(editingRule.id, input)
        : createInboxRule(input);
    },
    // A forward to an outside address asks the user to confirm it is them, then retries.
    onError: (error) => {
      if (error instanceof ClientRequestError && error.code === "verification_failed") setConfirmingForward(true);
    },
    onSuccess: () => {
      setConfirmingForward(false);
      setDialogOpen(false);
      setEditingRule(null);
      queryClient.invalidateQueries({ queryKey: ["routing-rules", mailboxId] });
    },
  });
  const remove = useMutation({
    mutationFn: deleteInboxRule,
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: ["routing-rules", mailboxId] }),
  });

  const folderMap = new Map(
    (folders.data?.folders ?? []).map((folder) => [folder.id, folder.name]),
  );

  function getRuleDestinationLabel(
    rule: Pick<InboxRule, "action" | "folderId" | "forwardTo" | "keepCopy">,
  ) {
    if (rule.action === "forward") {
      return t(rule.keepCopy ? "rules.forwardCopyTo" : "rules.forwardTo", { to: rule.forwardTo ?? "—" });
    }
    if (rule.action === "spam") return t("navigation.spam");
    if (rule.action === "trash") return t("navigation.trash");
    return folderMap.get(rule.folderId ?? "") ?? t("rules.unknownFolder");
  }

  function openCreateDialog() {
    setEditingRule(null);
    setMatchField("email");
    setMatchOperator("contains");
    setMatchValue("");
    setDestination("");
    setForwardTo("");
    setKeepCopy(false);
    save.reset();
    setDialogOpen(true);
  }

  function openEditDialog(rule: InboxRule) {
    setEditingRule(rule);
    setMatchField(rule.matchField);
    setMatchOperator(rule.matchOperator);
    setMatchValue(rule.matchValue || rule.pattern);
    setDestination(getInboxRuleDestination(rule));
    setForwardTo(rule.forwardTo ?? "");
    setKeepCopy(rule.keepCopy);
    save.reset();
    setDialogOpen(true);
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    save.mutate(undefined);
  }

  const ruleList = rules.data?.rules ?? [];

  const dialogs = (
    <>
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-h-[calc(100vh-4rem)] overflow-y-auto sm:max-w-[560px]">
          <DialogHeader>
            <DialogTitle>
              {editingRule ? t("rules.update") : t("rules.new")}
            </DialogTitle>
            <DialogDescription>
              {t("rules.dialogDescription")}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={onSubmit} className="space-y-4">
            <div className="grid grid-cols-1 items-end gap-4 sm:grid-cols-2">
              <div className="grid min-w-0 gap-2">
                <Label htmlFor="matchField">{t("rules.fieldLabel")}</Label>
                <RoutingRuleSelect
                  id="matchField"
                  value={matchField}
                  onChange={(event) => {
                    const next = event.target.value as InboxRule["matchField"];
                    setMatchField(next);
                    // "Newsletter or promotional mail" is a yes/no condition: no text to enter.
                    if (next === "mail_type") {
                      setMatchOperator("contains");
                      setMatchValue("bulk");
                      // Forwarding newsletters must keep a copy, or a misjudged message is lost.
                      if (isForward) setKeepCopy(true);
                    } else if (matchField === "mail_type") {
                      setMatchValue("");
                    }
                    // Forwarding happens before the body is read, so it cannot match on content.
                    if (next === "content" && isForward) setDestination("");
                  }}
                >
                  <option value="email">{t("rules.field.email")}</option>
                  <option value="content">{t("rules.field.content")}</option>
                  <option value="title">{t("rules.field.title")}</option>
                  <option value="mail_type">{t("rules.field.mailType")}</option>
                </RoutingRuleSelect>
              </div>
              {isMailType ? (
                <p className="text-xs leading-5 text-neutral-500">{t("rules.mailTypeHint")} <InfoHint text={t("rules.mailTypeHintInfo")} /></p>
              ) : (
              <div className="grid min-w-0 gap-2">
                <Label htmlFor="matchOperator">{t("rules.matchLabel")}</Label>
                <RoutingRuleSelect
                  id="matchOperator"
                  value={matchOperator}
                  onChange={(event) =>
                    setMatchOperator(event.target.value as "contains" | "exact")
                  }
                >
                  <option value="contains">{t("rules.operatorOption.contains")}</option>
                  <option value="exact">{t("rules.operatorOption.exact")}</option>
                </RoutingRuleSelect>
              </div>
              )}
            </div>
            <div className="grid grid-cols-1 items-end gap-4 sm:grid-cols-2">
              {!isMailType && (
              <div className="grid min-w-0 gap-2">
                <Label htmlFor="matchValue">{t("rules.valueLabel")}</Label>
                <Input
                  id="matchValue"
                  value={matchValue}
                  onChange={(event) => setMatchValue(event.target.value)}
                  placeholder={
                    matchField === "email" ? t("rules.valuePlaceholderEmail") : t("rules.valuePlaceholderOther")
                  }
                />
              </div>
              )}
              <div className="grid min-w-0 gap-2">
                <Label htmlFor="destination">{t("rules.destination")}</Label>
                <RoutingRuleSelect
                  id="destination"
                  value={destination}
                  onChange={(event) => {
                    setDestination(event.target.value);
                    if (event.target.value === "forward" && isMailType) setKeepCopy(true);
                  }}
                >
                  <option value="">{t("rules.selectDestination")}</option>
                  {matchField !== "content" && (
                    <option value="forward">{t("rules.forwardOption")}</option>
                  )}
                  <option value="spam">{t("navigation.spam")}</option>
                  <option value="trash">{t("navigation.trash")}</option>
                  {(folders.data?.folders ?? []).map((folder) => (
                    <option key={folder.id} value={`folder:${folder.id}`}>
                      {folder.name}
                    </option>
                  ))}
                </RoutingRuleSelect>
              </div>
            </div>
            {isForward && (
              <div className="grid gap-3">
                <div className="grid min-w-0 gap-2">
                  <Label htmlFor="forwardTo">{t("rules.forwardAddress")}</Label>
                  <Input
                    id="forwardTo"
                    type="email"
                    autoComplete="email"
                    value={forwardTo}
                    onChange={(event) => setForwardTo(event.target.value)}
                    placeholder="destination@example.com"
                  />
                  <p className="text-xs leading-5 text-neutral-500">{t("rules.forwardHint")} <InfoHint text={t("rules.forwardHintInfo")} /></p>
                </div>
                <label className="flex items-center gap-2 text-sm text-neutral-700">
                  <Checkbox
                    checked={keepCopy || isMailType}
                    disabled={isMailType}
                    onChange={(event) => setKeepCopy(event.target.checked)}
                  />
                  {t("rules.forwardKeepCopy")}
                </label>
              </div>
            )}
            {save.isError && !confirmingForward && (
              <p role="alert" className="text-sm text-red-600">{save.error.message === MAIL_TYPE_UNSAFE_ACTION ? t("rules.mailTypeUnsafeAction") : save.error.message}</p>
            )}
            <div className="flex justify-end gap-2 border-t border-neutral-200 pt-4">
              <Button
                type="button"
                variant="outline"
                onClick={() => setDialogOpen(false)}
              >
                {t("common.cancel")}
              </Button>
              <Button
                type="submit"
                disabled={
                  !mailboxId ||
                  !destination ||
                  (isForward && !forwardTo.trim()) ||
                  !matchValue.trim() ||
                  save.isPending
                }
              >
                {save.isPending
                  ? t("common.saving")
                  : editingRule
                    ? t("rules.saveChanges")
                    : t("rules.create")}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
      <StepUpDialog
        open={confirmingForward}
        hasPassword={securityStatus?.passwordSet ?? true}
        hasPasskey={(securityStatus?.passkeys.length ?? 0) > 0}
        requireSecondFactor={securityStatus?.requireSecondFactor ?? false}
        totpEnabled={securityStatus?.totpEnabled ?? false}
        action="routing.forward"
        onOpenChange={setConfirmingForward}
        onAuthorized={(token) => save.mutate(token)}
      />
    </>
  );

  return { mailboxId, rules, ruleList, remove, openCreateDialog, openEditDialog, getRuleDestinationLabel, dialogs };
}

export function InboxRules() {
	const headerClass = useSettingsHeaderClass();
  const { t } = useLanguage();
  const { mailboxId, rules, remove, openCreateDialog, openEditDialog, getRuleDestinationLabel, dialogs } = useInboxRules();

  return (
    <section className="space-y-4">
      <div className={cn("flex flex-row items-center", headerClass)}>
        <header className="flex-1">
          <h2 className="text-2xl font-semibold text-neutral-900">
            {t("rules.mailboxTitle")}
          </h2>
          <p className="mt-1 text-sm text-neutral-500">
            {t("rules.appliedAfterDelivery")} <InfoHint text={t("rules.appliedAfterDeliveryInfo")} />
          </p>
        </header>

        <Button type="button" onClick={openCreateDialog} disabled={!mailboxId}>
          <Plus className="h-4 w-4" />
          {t("rules.new")}
        </Button>
      </div>
      <Panel>
        {rules.isLoading && <Skeleton className="h-14 w-full rounded-xl" />}
        {!rules.isLoading && (rules.data?.rules ?? []).length === 0 && (
          <p className="text-sm text-fg-muted">{t("rules.none")}</p>
        )}
        {remove.isError && (
          <p role="alert" className="mb-2 text-sm text-danger">{remove.error.message}</p>
        )}
        {(rules.data?.rules ?? []).length > 0 && (
          <Table>
            <thead>
              <tr>
                <th>{t("routing.condition")}</th>
                <th>{t("rules.destination")}</th>
                <th><span className="sr-only">{t("common.actions")}</span></th>
              </tr>
            </thead>
            <tbody>
              {(rules.data?.rules ?? []).map((rule) => {
                const Icon = rule.action === "forward" ? Forward : rule.action === "spam" ? ShieldAlert : rule.action === "trash" ? Trash2 : Folder;
                const condition = rule.matchField === "mail_type"
                  ? getRuleFieldLabel(rule.matchField, t)
                  : `${getRuleFieldLabel(rule.matchField, t)} ${getRuleOperatorLabel(rule.matchOperator, t)} ${rule.matchValue || rule.pattern}`;
                return (
                  <tr key={rule.id}>
                    <td className="break-words font-medium text-fg">{condition}</td>
                    <td className="text-fg-muted">
                      <span className="flex items-center gap-2">
                        <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                        {getRuleDestinationLabel(rule)}
                      </span>
                    </td>
                    <td className="whitespace-nowrap text-right">
                      <TableAction label={t("rules.update")} name={condition} onClick={() => openEditDialog(rule)}>
                        <Pencil className="h-4 w-4" />
                      </TableAction>
                      <TableAction label={t("rules.delete")} name={condition} disabled={remove.isPending} onClick={() => remove.mutate(rule.id)}>
                        <Trash2 className="h-4 w-4" />
                      </TableAction>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Panel>

      {dialogs}
    </section>
  );
}
