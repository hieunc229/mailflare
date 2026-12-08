import type { BulkMessageAction } from "@/app/api/messages/bulk/types";
import { confirmDestructive } from "@/components/ui/confirm-dialog";
import { authFetch } from "@/lib/auth/client";
import { throwIfDeleteSkipped } from "@/lib/messages/permanent-delete-utils";
import { dispatchMessagesChanged } from "@/lib/messages/change-events";
import { performMessageAction } from "@/lib/messages/actions/client";
import { isReversibleMessageAction } from "@/lib/messages/actions/definitions";
import { getEmailAddress, normalizeEmailAddress, splitEmailAddressList } from "@/lib/email/address";
import { isSharedMailDomain } from "@/lib/spam/domain-utils";
import { getLatestEmailContent } from "@/lib/email/reply-content-utils";
import { formatUserDate } from "@/lib/time/utils";
import { sanitizeEmailHtml } from "@/app/(dashboard)/inbox/[messageId]/email-html-sanitizer";
import { escapeHtml, htmlToPlainText, textToHtml, wrapQuotedHtml } from "@/components/compose/rich-text-utils";
import type { ComposePreparedDraft } from "@/components/compose/types";
import type {
  BlockMessageContactInput,
  ForwardDraftInput,
  MoveMessageActionItem,
  NewDraftPayload,
  ReplyableMessage,
  ReplyDraftInput,
  ReplyMode,
  ReplyRecipients,
  TrashSenderRuleInput,
} from "./types";
import {
  ArchiveIcon,
  InboxIcon,
  ShieldAlertIcon,
  Trash2Icon,
} from "@/components/icons";

export function getMessageBackHref(
  direction: "inbound" | "outbound",
  status: string,
) {
  if (status === "trash") return "/trash";
  if (status === "spam") return "/spam";
  if (status === "archived") return "/archived";
  if (status === "draft") return "/drafts";
  return direction === "inbound" ? "/inbox" : "/sent";
}

export async function runSingleMessageAction(
  messageId: string,
  action: BulkMessageAction,
  options: { undo?: boolean; notify?: boolean } = {},
) {
  if (isReversibleMessageAction(action)) {
    await performMessageAction(
      { action, messageIds: [messageId] },
      { undo: options.undo !== false, notify: options.notify !== false },
    );
    return;
  }
  if (action !== "delete") throw new Error("Unable to update message");

  const response = await authFetch("/api/messages/bulk", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messageIds: [messageId], action }),
  });

  if (!response.ok) {
    throw new Error("Unable to update message");
  }

  await throwIfDeleteSkipped(response, action);
  dispatchMessagesChanged({ kind: "removed", action: "delete", messageIds: [messageId] });
}

export function openUnsubscribeUrl(url: string) {
  window.open(url, "_blank", "noopener,noreferrer");
}

export function confirmTrashWithoutUnsubscribe() {
  return confirmDestructive(
    "This email does not provide an unsubscribe link. It will be moved to Trash, and future emails from this sender will also be moved to Trash.",
  );
}

export async function createTrashSenderRule({
  mailboxId,
  senderAddress,
}: TrashSenderRuleInput) {
  const sender = getEmailAddress(senderAddress).trim().toLowerCase();
  if (!sender) throw new Error("Sender address is required");

  const response = await authFetch("/api/routing-rules", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      mailboxId,
      matchField: "email",
      matchOperator: "exact",
      matchValue: sender,
      destination: "trash",
      priority: 0,
    }),
  });
  const data = (await response.json()) as { error?: string };
  if (!response.ok)
    throw new Error(data.error ?? "Unable to create trash rule");
}

export async function blockMessageContact({
  mailboxId,
  senderAddress,
  scope,
}: BlockMessageContactInput) {
  const response = await authFetch("/api/contacts/block", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ mailboxId, address: senderAddress, scope }),
  });
  const data = (await response.json()) as { error?: string; code?: string };
  if (!response.ok) throw new BlockContactError(data.error ?? "Unable to block contact", data.code);
}

/** A failed block request; `code` is an API value such as OWN_DOMAIN that the UI maps to a translated message. */
export class BlockContactError extends Error {
  constructor(message: string, readonly code?: string) {
    super(message);
  }
}

/** The translation key for a failed block request, falling back to the generic message. */
export function getBlockErrorKey(error: unknown): "message.error.blockDomainOwn" | "message.error.blockDomainShared" | "message.error.block" {
  const code = error instanceof BlockContactError ? error.code : undefined;
  if (code === "OWN_DOMAIN") return "message.error.blockDomainOwn";
  if (code === "SHARED_PROVIDER") return "message.error.blockDomainShared";
  return "message.error.block";
}

/** False for addresses whose whole domain must not be blocked (no domain, or a shared mailbox provider). */
export function canBlockSenderDomain(senderAddress: string): boolean {
  const domain = getSenderDomain(senderAddress);
  return !!domain && domain.includes(".") && !isSharedMailDomain(domain);
}

export function getSenderDomain(senderAddress: string): string {
  const address = getEmailAddress(senderAddress).trim().toLowerCase();
  return address.includes("@") ? address.slice(address.lastIndexOf("@") + 1) : "";
}

export function getMoveMessageActions(
  status: string,
  direction: "inbound" | "outbound",
): MoveMessageActionItem[] {
  const actions: MoveMessageActionItem[] = [];
  if ((status === "archived" || status === "spam") && direction === "inbound") {
    actions.push({ action: "inbox", labelKey: status === "spam" ? "common.notSpam" : "navigation.inbox", icon: InboxIcon });
  }
  if (status !== "archived")
    actions.push({ action: "archive", labelKey: "navigation.archived", icon: ArchiveIcon });
  if (status !== "spam")
    actions.push({ action: "spam", labelKey: "navigation.spam", icon: ShieldAlertIcon });
  if (status !== "trash")
    actions.push({ action: "trash", labelKey: "navigation.trash", icon: Trash2Icon });
  return actions;
}

export function getMessageActionRedirect(
  action: BulkMessageAction,
  listHref: string,
) {
  if (action === "trash" || action === "spam" || action === "archive" || action === "inbox") return listHref;
  return null;
}

export function buildReplySubject(subject: string | null | undefined) {
  const trimmed = (subject ?? "").trim();
  if (!trimmed) return "Re:";
  return /^re\s*(\[\d+\])?\s*:/i.test(trimmed) ? trimmed : `Re: ${trimmed}`;
}

export function buildReplyQuote(
  senderAddress: string,
  bodyText: string | null | undefined,
) {
  const latest = getLatestEmailContent(bodyText).trim();
  if (!latest) return "";
  const quoted = latest
    .split("\n")
    .map((line) => `> ${line}`)
    .join("\n");
  return `\n\n${getEmailAddress(senderAddress)} wrote:\n${quoted}\n`;
}

const QUOTE_STYLE = "margin:0 0 0 0;border-left:1px solid #ccc;padding-left:1ex;opacity:0.6";

/**
 * The folded quote under a reply: the "On <date>, <sender> wrote:" line every
 * client recognises, then the original as HTML (sanitised) or as text.
 */
export function buildReplyQuoteHtml(
  senderAddress: string,
  sentAt: string | null | undefined,
  bodyText: string | null | undefined,
  bodyHtml: string | null | undefined,
) {
  const original = bodyHtml ? sanitizeEmailHtml(bodyHtml, { forOutgoing: true }) : textToHtml(bodyText);
  if (!original) return null;
  const when = sentAt ? formatUserDate(sentAt, { weekday: "short", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }) : "an earlier date";
  return wrapQuotedHtml(
    `<div style="margin-top:1.4em">On ${escapeHtml(when)}, ${escapeHtml(senderAddress)} wrote:</div><blockquote style="${QUOTE_STYLE}">${original}</blockquote>`,
  );
}

/**
 * Who a reply goes to. A plain reply answers the sender, or the Reply-To
 * addresses when the message names any (RFC 5322 §3.6.2); reply-all also keeps
 * everyone else on the To and Cc lines, minus the mailbox's own addresses.
 * The original sender stays even when the message came from another own alias.
 * Replying to a sent message re-addresses its original recipients.
 */
export function getReplyRecipients(
  message: ReplyableMessage,
  ownAddresses: string[],
  mode: ReplyMode,
): ReplyRecipients {
  const own = new Set(ownAddresses.map((address) => normalizeEmailAddress(address)));
  const seen = new Set<string>();
  const unique = (entries: string[], excludeOwn = true) =>
    entries.filter((entry) => {
      const key = normalizeEmailAddress(entry);
      if (!key || (excludeOwn && own.has(key)) || seen.has(key)) return false;
      seen.add(key);
      return true;
    });

  if (message.direction === "outbound") {
    const to = unique(splitEmailAddressList(message.toAddr));
    const cc = mode === "replyAll" ? unique(splitEmailAddressList(message.ccAddr)) : [];
    return { to, cc };
  }

  const replyTo = unique(splitEmailAddressList(message.replyTo));
  const to = replyTo.length ? replyTo : unique([message.fromAddr], false);
  if (mode !== "replyAll") return { to, cc: [] };
  const cc = unique([...splitEmailAddressList(message.toAddr), ...splitEmailAddressList(message.ccAddr)]);
  return { to, cc };
}

/** Reply-all is only worth offering when it would reach someone a plain reply would not. */
export function hasAdditionalRecipients(message: ReplyableMessage, ownAddresses: string[]): boolean {
  const all = getReplyRecipients(message, ownAddresses, "replyAll");
  const single = getReplyRecipients(message, ownAddresses, "reply");
  return all.to.length + all.cc.length > single.to.length + single.cc.length;
}

/** The threading headers a reply must carry so both sides file it in the same conversation. */
export function getReplyThreading(message: ReplyableMessage) {
  const parentId = (message.providerMessageId ?? "").trim().replace(/^<|>$/g, "") || null;
  const chain = (message.references ?? "")
    .split(/\s+/)
    .map((id) => id.replace(/^<|>$/g, ""))
    .filter(Boolean);
  if (parentId && !chain.includes(parentId)) chain.push(parentId);
  return {
    inReplyTo: parentId,
    references: chain.length ? chain.join(" ") : null,
    threadId: message.threadId ?? parentId,
  };
}

export function buildForwardSubject(subject: string | null | undefined) {
  const trimmed = (subject ?? "").trim();
  if (!trimmed) return "Fwd:";
  return /^fwd?:/i.test(trimmed) ? trimmed : `Fwd: ${trimmed}`;
}

/** The header block mail clients put above a forwarded message, as folded HTML. */
export function buildForwardHtml(
  message: ForwardDraftInput["message"],
  bodyText: string | null | undefined,
  bodyHtml: string | null | undefined,
) {
  const lines = [
    `From: ${message.fromAddr}`,
    `Date: ${formatUserDate(message.createdAt, { weekday: "short", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" })}`,
    `Subject: ${message.subject ?? "(no subject)"}`,
    `To: ${message.toAddr}`,
  ];
  if (message.ccAddr) lines.push(`Cc: ${message.ccAddr}`);
  const header = `<div>---------- Forwarded message ---------<br>${lines.map(escapeHtml).join("<br>")}</div><br>`;
  const original = bodyHtml ? sanitizeEmailHtml(bodyHtml, { forOutgoing: true }) : textToHtml(bodyText);
  return wrapQuotedHtml(`${header}${original ?? ""}`);
}

/**
 * A forward keeps the original's attachments (copied onto the draft server-side)
 * and references its Message-ID so recipients who already have it see the link.
 */
let preparedCount = 0;

/** Starts saving a draft and returns what the composer needs to show it right away. */
function prepareDraft(payload: NewDraftPayload, needsServerDraft: boolean, failure: string): ComposePreparedDraft {
  const created = authFetch("/api/drafts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  }).then(async (response) => {
    const data = (await response.json()) as { draft?: { id: string }; error?: string };
    if (!response.ok || !data.draft) throw new Error(data.error ?? failure);
    return data.draft.id;
  });
  created.catch(() => {});
  return {
    key: `prepared-${++preparedCount}`,
    draft: {
      id: "",
      mailboxId: payload.mailboxId ?? null,
      fromAddr: payload.from,
      toAddr: payload.to,
      ccAddr: payload.cc,
      subject: payload.subject,
      textBody: payload.text,
      htmlBody: payload.html,
      inReplyTo: payload.inReplyTo,
      references: payload.references,
      threadId: payload.threadId,
    },
    created,
    needsServerDraft,
  };
}

export function prepareForwardDraft({ mailboxId, ownAddress, message, bodyText, bodyHtml }: ForwardDraftInput) {
  const html = buildForwardHtml(message, bodyText, bodyHtml);
  return prepareDraft({
    mailboxId,
    from: getEmailAddress(ownAddress ?? ""),
    to: "",
    subject: buildForwardSubject(message.subject),
    html,
    text: htmlToPlainText(html),
    references: getReplyThreading(message).references,
    threadId: message.threadId,
    forwardOfMessageId: message.id,
  }, true, "Unable to start forward");
}

export function prepareReplyDraft({
  mailboxId,
  senderAddress,
  ownAddress,
  subject,
  bodyText,
  bodyHtml,
  sentAt,
  recipients,
  threading,
}: ReplyDraftInput) {
  if (recipients.to.length === 0) throw new Error("Sender address is required");
  const html = buildReplyQuoteHtml(senderAddress, sentAt, bodyText, bodyHtml) ?? "";
  return prepareDraft({
    mailboxId,
    // The API rejects the draft unless `from` matches the mailbox address.
    from: getEmailAddress(ownAddress ?? ""),
    to: recipients.to.join(", "),
    cc: recipients.cc.join(", "),
    subject: buildReplySubject(subject),
    html,
    text: htmlToPlainText(html),
    ...threading,
  }, false, "Unable to create reply draft");
}
