"use client";
import { confirmDestructive } from "@mailflare/plugin-sdk/host/components/ui/confirm-dialog";

import { authFetch } from "@mailflare/plugin-sdk/host/lib/auth/client";
import { usePathname } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowDownToLine, Cloud, ExternalLink } from "@mailflare/plugin-sdk/host/components/icons";
import { useLanguage } from "@mailflare/plugin-sdk/host/components/language-provider";
import { formatUserDate } from "@mailflare/plugin-sdk/host/lib/time/utils";
import { markMessageRead } from "../mark-read";
import { useSelectedMailbox } from "@mailflare/plugin-sdk/host/components/mailbox-provider";
import { ContactDetailsTrigger } from "../contacts/contact-details";
import { ContactAvatar } from "@mailflare/plugin-sdk/host/components/contacts/contact-avatar";
import { MessageActions } from "../message-actions/message-actions";
import { MessageReplyBar } from "../message-actions/message-reply-bar";
import { MessageAttachmentViewer } from "../message-attachment-viewer";
import { MessageAttachmentCard } from "../message-attachment-card";
import { MessageInviteCard } from "../message-invite-card";
import { MessageDetailSkeleton } from "@mailflare/plugin-sdk/host/components/page-skeletons";
import { Skeleton } from "@mailflare/plugin-sdk/host/components/ui/skeleton";
import { Button } from "@mailflare/plugin-sdk/host/components/ui/button";
import { usePageLoading } from "@mailflare/plugin-sdk/host/components/page-loading";
import { PreviousMessage } from "../previous-message";
import { ConversationThread } from "./conversation-thread";
import { getConversationSender } from "./conversation-thread-utils";
import { ConversationLabels } from "../labels/conversation-labels";
import { ConversationNotes } from "./conversation-notes";
import { ConversationNotesProvider } from "./conversation-notes-context";
import { MessageDetailNavigation } from "./message-detail-navigation";
import { MessageReadingHeaderButton } from "./message-reading-header-button";
import { ScheduledSendBanner } from "./scheduled-send-banner";
import { formatScheduledSendTime } from "@mailflare/plugin-sdk/host/components/messages/scheduled-send-utils";
import { QuotedEmailToggle } from "./quoted-email-toggle";
import { ThreadMessageActions } from "./thread-message-actions";
import { MessageUnsubscribeButton } from "./unsubscribe-button";
import { MessageDetailsPopover } from "./message-details-panel";
import { SenderCheckNotice } from "./sender-check-notice";
import { useMessageThread } from "./use-message-thread";
import { useLatestMessagesFirst } from "@mailflare/plugin-sdk/host/components/messages/use-latest-messages-first";
import { useMessageListVisibility } from "./message-list-visibility";
import { subscribePendingOverlay } from "@mailflare/plugin-sdk/host/lib/messages/field-store";
import { splitEmailAddressList } from "@mailflare/plugin-sdk/host/lib/email/address";
import { findInviteAttachment } from "@mailflare/plugin-sdk/host/lib/calendar/invite-attachment";
import { formatRecipientAddressList, type RecipientAddressStyle } from "../../lib/email/recipient-display";
import { RecipientList } from "./recipient-list";
import { useMailboxSenderOptions } from "@mailflare/plugin-sdk/host/components/use-mailbox-sender-options";
import { useShowFullRecipientAddresses } from "@mailflare/plugin-sdk/host/components/messages/use-show-full-recipient-addresses";
import type { MessageAttachment, MessageDetailResponse } from "../../lib/email/reader/types";
import {
  fetchMessageDetail,
  getCachedMessageDetailForDisplay,
  getMessageBodyDisplay,
  getMessageHeaderParties,
  getOwnAddressForMessage,
  resolveInlineAttachmentUrls,
} from "../../lib/email/reader/utils";
import { extractCloudAttachments } from "../../lib/email/reader/cloud-attachment-utils";
import { EmailHtmlRenderer } from "@mailflare/plugin-sdk/host/components/messages/email-html-renderer";
import { getEmailAddress } from "@mailflare/plugin-sdk/host/lib/email/address";
import { useRemoteContent } from "./use-remote-content";
import clsx from "clsx";
import { useAssistantOpen } from "@mailflare/plugin-sdk/host/components/agent/assistant-open-state";
import { useMessageContentScroll } from "../../lib/email/reader/use-message-content-scroll";
import { useSendViewStatus } from "./use-send-view-status";
import { MailingListBanner } from "./mailing-list-banner";
import { useMailingListBanner } from "./use-mailing-list-banner";

const EMPTY_ATTACHMENTS: MessageAttachment[] = [];

export default function MessageDetailPage() {
  // From the URL, not route params: opening a message changes only the URL.
  const messageId = usePathname().split("/").filter(Boolean).pop() ?? "";
  return <MessageDetailContent key={messageId} messageId={messageId} />;
}

function MessageDetailContent({ messageId }: { messageId: string }) {
  const { t } = useLanguage();
  const { selectedMailbox, mailboxes: mailboxOptions } = useSelectedMailbox();
  const [data, setData] = useState<MessageDetailResponse | null>(
    () => getCachedMessageDetailForDisplay(messageId) ?? null,
  );
  useSendViewStatus(messageId, data?.scheduledAt);
  const [loading, setLoading] = useState(
    () => !getCachedMessageDetailForDisplay(messageId)?.message,
  );
  const [bodyPending, setBodyPending] = useState(() => {
    const cached = getCachedMessageDetailForDisplay(messageId);
    return !!cached?.message && !cached.body;
  });
  const [bodyError, setBodyError] = useState(false);
  const [previewAttachment, setPreviewAttachment] =
    useState<MessageAttachment | null>(null);
  const [threadExpanded, setThreadExpanded] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [latestMessagesFirst] = useLatestMessagesFirst();
  const { enabled: showFullRecipientAddresses } = useShowFullRecipientAddresses();
  const remote = useRemoteContent(
    data?.message ? getEmailAddress(data.message.fromAddr) : undefined,
    data?.message?.status === "spam",
    !!data?.body,
  );
  const { visible: messageListVisible } = useMessageListVisibility();
  usePageLoading(loading, true);
  const thread = useMessageThread(messageId, data?.thread ? data.message?.threadId : undefined, data?.thread);
  const mailboxes = useMailboxSenderOptions(mailboxOptions, !!data?.body && data.message?.direction === "inbound");
  const assistantVisible = useAssistantOpen();
  const isAnyPanelVisible = messageListVisible || assistantVisible;
  const { scrollRef, scrolled, handleScroll } = useMessageContentScroll(messageId, loading);
  const [unsubBannerDismissed, dismissUnsubBanner] = useMailingListBanner(messageId);
  // A browser/server response can race the explicit read this reader sends when
  // opening an unread message. Only that operation may preserve read=true.
  const openingRead = useRef(false);

  function markMessageReadOnOpen(id: string) {
    if (openingRead.current) return;
    openingRead.current = true;
    void markMessageRead(id).finally(() => {
      openingRead.current = false;
    });
  }

  useEffect(() => {
    let cancelled = false;

    async function loadMessage() {
      const cachedData = getCachedMessageDetailForDisplay(messageId);
      if (cachedData?.message) {
        setData(cachedData);
        setLoading(false);
        if (!cachedData.message.read) markMessageReadOnOpen(cachedData.message.id);
        if (cachedData.body && cachedData.attachments !== undefined && cachedData.thread !== undefined) {
          setBodyPending(false);
          return;
        }
        setBodyPending(!cachedData.body);
        setBodyError(false);
        try {
          const full = await fetchMessageDetail(messageId, true);
          if (!cancelled) {
            setData(() => {
              // A prefetched body may predate the opening read request.
              if (openingRead.current && full.message) return { ...full, message: { ...full.message, read: true } };
              return full;
            });
            setBodyPending(false);
          }
        } catch {
          if (!cancelled) {
            setBodyPending(false);
            setBodyError(true);
          }
        }
        return;
      }
      setLoading(true);
      const nextData = await fetchMessageDetail(messageId).catch(() => fetchMessageDetail(messageId)).catch(() => ({ error: t("message.notFound") }));
      if (!cancelled) {
        setData(nextData);
        setLoading(false);
        if ("message" in nextData && nextData.message && !nextData.message.read) markMessageReadOnOpen(nextData.message.id);
      }
    }

    void loadMessage();
    return () => {
      cancelled = true;
    };
  }, [messageId]);

  // Read, star and membership changes (including undo) can target the message
  // that is already open. Keep the mounted reader in sync with the detail cache;
  // if a failed/skipped undo invalidated it, fetch the server value explicitly.
  useEffect(() => {
    let cancelled = false;
    function syncCachedState() {
      const cached = getCachedMessageDetailForDisplay(messageId);
      if (!cached?.message) {
        void fetchMessageDetail(messageId, true).then((nextData) => {
          if (cancelled || !("message" in nextData) || !nextData.message) return;
          const nextMessage = nextData.message;
          setData((current) => {
            if (!current?.message) return nextData;
            // Only the explicit opening read may still be in flight; a
            // legitimate unread/timeout result must remain unread.
            const keepRead = openingRead.current;
            return { ...nextData, message: keepRead ? { ...nextMessage, read: true } : nextMessage };
          });
        }).catch(() => undefined);
        return;
      }
      const cachedMessage = cached.message;
      setData((current) => {
        if (!current?.message) return current;
        const next = {
          read: cachedMessage.read,
          starred: cachedMessage.starred,
          status: cachedMessage.status,
          folderId: cachedMessage.folderId,
          snoozedUntil: cachedMessage.snoozedUntil,
        };
        if (
          current.message.read === next.read
          && current.message.starred === next.starred
          && current.message.status === next.status
          && current.message.folderId === next.folderId
          && current.message.snoozedUntil === next.snoozedUntil
        ) return current;
        return { ...current, message: { ...current.message, ...next } };
      });
    }
    window.addEventListener("mailflare:messages-changed", syncCachedState);
    const unsubscribePending = subscribePendingOverlay(syncCachedState);
    return () => {
      cancelled = true;
      window.removeEventListener("mailflare:messages-changed", syncCachedState);
      unsubscribePending();
    };
  }, [messageId]);

  async function retryBody() {
    setBodyPending(true);
    setBodyError(false);
    try {
      const full = await fetchMessageDetail(messageId, true);
      setData(() => {
        if (openingRead.current && full.message) return { ...full, message: { ...full.message, read: true } };
        return full;
      });
      setBodyPending(false);
    } catch {
      setBodyPending(false);
      setBodyError(true);
    }
  }

  const message = data?.message;
  const body = data?.body;
  const attachments = data?.attachments ?? EMPTY_ATTACHMENTS;
  const scheduledAt = data?.scheduledAt;
  const messageMailbox =
    mailboxes.find((mailbox) => mailbox.id === message?.mailboxId) ?? selectedMailbox;
  const currentAccountName =
    messageMailbox?.displayName ?? messageMailbox?.localPart;
  const headerParties = message
    ? getMessageHeaderParties(message, currentAccountName)
    : null;
  const fromName = headerParties?.fromName ?? "";
  const fromAddress = headerParties?.fromAddress ?? "";
  const ownAddresses = messageMailbox
    ? messageMailbox.senderAddresses?.length
      ? messageMailbox.senderAddresses
      : [`${messageMailbox.localPart}@${messageMailbox.hostname}`]
    : [];
  const ownAddress = message ? getOwnAddressForMessage(message, ownAddresses) : "";
  const canUnsubscribe = message?.direction === "inbound" && message.status !== "spam" && !!message.hasUnsubscribe;
  const bodyDisplay = useMemo(
    () => getMessageBodyDisplay(body?.textBody, body?.htmlBody, message?.snippet, ownAddress),
    [body?.textBody, body?.htmlBody, message?.snippet, ownAddress],
  );
  const htmlBody = useMemo(
    () => resolveInlineAttachmentUrls(bodyDisplay.htmlBody, message?.id ?? "", attachments),
    [attachments, bodyDisplay.htmlBody, message?.id],
  );
  const quotedHtml = useMemo(
    () => resolveInlineAttachmentUrls(bodyDisplay.quotedHtml, message?.id ?? "", attachments),
    [attachments, bodyDisplay.quotedHtml, message?.id],
  );
  const cloudAttachmentResult = useMemo(
    () => extractCloudAttachments(bodyDisplay.latestContent),
    [bodyDisplay.latestContent],
  );
  const noteEmails = useMemo(() => {
    const style: RecipientAddressStyle = showFullRecipientAddresses ? "full" : "address";
    const emails = thread.messages.map((item) => ({
      id: item.id,
      sender: getConversationSender(item, currentAccountName),
      recipient: item.direction === "outbound" ? noteRecipient(item, style) : undefined,
      createdAt: item.createdAt,
    }));
    if (message && !emails.some((item) => item.id === message.id)) {
      emails.push({ id: message.id, sender: fromName, recipient: message.direction === "outbound" ? noteRecipient(message, style) : undefined, createdAt: message.createdAt });
    }
    return emails;
  }, [thread.messages, message, fromName, currentAccountName, showFullRecipientAddresses]);

  if (loading) {
    return <MessageDetailSkeleton />;
  }

  if (!message) {
    return (
      <p className="px-6 py-4 text-sm text-neutral-500">
        {data?.error ?? t("message.notFound")}
      </p>
    );
  }

  const currentThreadMessage = {
    ...message,
    textBody: body?.textBody ?? null,
    htmlBody: body?.htmlBody ?? null,
    attachments,
  };
  const toEntries = splitEmailAddressList(message.toAddr);
  const ccEntries = splitEmailAddressList(message.ccAddr);
  const bccEntries = splitEmailAddressList(message.bccAddr);
  const onDownloadAllAttachments = async () => {
    const url = `/api/messages/${message.id}/attachments.zip`;
    try {
      const response = await authFetch(url, { method: "HEAD" });
      if (response.status === 409 && !await confirmDestructive(t("attachment.downloadAllFlagged"))) return;
      window.location.assign(response.status === 409 ? `${url}?acknowledge=1` : url);
    } catch {
      window.location.assign(url);
    }
  };

  const messageDate = (withTime: boolean) => scheduledAt
    ? formatScheduledSendTime(scheduledAt, t)
    : formatUserDate(message.createdAt, withTime
      ? { month: "short", day: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }
      : { month: "short", day: "2-digit", year: "numeric" });
  return (<ConversationNotesProvider key={message.threadId ?? message.id} messageId={message.id} conversationKey={JSON.stringify([message.mailboxId, message.threadId ?? message.id])} emails={noteEmails}>

    <div className={clsx("flex py-2 h-12 items-center px-2 border-b sticky top-0 bg-white z-40 gap-3", scrolled ? "border-neutral-200" : "border-transparent")}>
      <MessageReadingHeaderButton />
      {/* <div className="min-w-0 flex-1" /> */}
      {/* <div className="flex items-center flex-row gap-6">
					<Link
						href={getMessageBackHref(message.direction, message.status)}
						className="rounded-full p-2 text-neutral-600 hover:bg-neutral-100"
					>
						<ArrowLeft className="h-5 w-5" />
					</Link>
				</div> */}
      <MessageActions
        messageId={message.id}
        mailboxId={message.mailboxId}
        senderAddress={message.fromAddr}
        direction={message.direction}
        status={message.status}
        read={message.read}
        unsubscribeUrl={data.unsubscribeUrl ?? data.unsubscribeViaBody}
        subject={message.subject}
        bodyText={body?.textBody}
        ownAddress={ownAddress}
        ownAddresses={ownAddresses}
        message={message}
        messageMeta={message}
        bodyHtml={body?.htmlBody}
        category={message.category}
        senderKey={message.senderAddress}
      />
      <MessageDetailNavigation messageId={message.id} unread={message.direction === "inbound" && !message.read} />
    </div>

    <div ref={scrollRef} onScroll={handleScroll} className="h-full overflow-y-auto overscroll-contain scrollbar-gutter-stable flex-1 min-h-0">
      <h1 className={clsx("sm:pl-[var(--reader-indent,30px)] px-4 pb-2 pt-2 text-2xl text-neutral-900 sm:pr-6")} title={message.subject ?? t("list.noSubject")}>
        <span className="align-middle">{message.subject ?? t("list.noSubject")}</span>
        <ConversationLabels messageId={message.id} className="ml-2 align-middle" />
      </h1>
      <MessageInviteCard key={message.id} messageId={message.id} hasCalendarAttachment={!!findInviteAttachment(attachments)} className={clsx("sm:ml-[var(--reader-indent,30px)] mx-4 mb-3 sm:mr-6")} />
      <ConversationNotes
        className={clsx("sm:pl-[var(--reader-indent,30px)] px-4 sm:pr-6")}
      />
      {/* <div className="px-6">
        <div className="mx-auto w-full max-w-[640px]">
          <SpamScoreDetails
            score={message.spamScore}
            verdict={message.spamVerdict}
            signals={message.spamSignals}
            analysisError={message.spamAnalysisError}
          />
        </div>
      </div> */}
      <ConversationThread
        currentMessageId={message.id}
        position={latestMessagesFirst ? "after" : "before"}
        messages={thread.messages}
        mailboxId={message.mailboxId}
        currentAccountName={currentAccountName}
        ownAddress={ownAddress}
        ownAddresses={ownAddresses}
        latestMessagesFirst={latestMessagesFirst}
        showFullRecipientAddresses={showFullRecipientAddresses}
        expandedAll={threadExpanded}
        onExpandedAllChange={setThreadExpanded}
      />
      <article data-message-id={message.id} className={"pb-4 sm:pl-0 sm:pr-6"}>
        <div className="w-full">
          {canUnsubscribe && !unsubBannerDismissed && (
            <MailingListBanner messageId={message.id} onDismiss={dismissUnsubBanner} />
          )}
          <div className="flex items-start justify-between gap-x-3 px-4 pb-2 sm:px-0 sm:pl-[78px]">
            <div className="flex min-w-0 flex-1 items-start gap-3">
              <ContactAvatar
                mailboxId={message.mailboxId}
                address={message.fromAddr}
                name={fromName}
                hasManagedAvatar={message.direction === "inbound"}
                managedAvatarUrl={message.direction === "outbound" && message.mailboxId
                  ? `/api/mailboxes/${message.mailboxId}/avatar`
                  : undefined}
                className="mt-2 sm:-ml-12"
              />
              <div className="flex-1 min-w-0">
                <p className="text-neutral-900 mt-1.25 flex flex-row items-center gap-1 w-full overflow-hidden">
                  {/* Name and address keep their full width; the button is clipped first. */}
                  <span className="max-w-full shrink-0 truncate">
                    <b className="[&_button]:max-w-full [&_button]:truncate [&_button]:align-bottom">
                      {message.direction === "inbound" ? (
                        <ContactDetailsTrigger
                          mailboxId={message.mailboxId}
                          address={message.fromAddr}
                          name={fromName}
                        />
                      ) : (
                        fromName
                      )}
                    </b>
                    <span className="ml-1 hidden text-sm text-neutral-500 sm:inline">&lt;{fromAddress}&gt;</span>
                  </span>
                  {canUnsubscribe && unsubBannerDismissed && (
                    <span className="shrink-0">
                      <MessageUnsubscribeButton key={message.id} messageId={message.id} />
                    </span>
                  )}
                </p>
                <div className="flex items-center gap-1 text-xs text-neutral-500">
                  <p className="min-w-0 truncate [&_button]:max-w-full [&_button]:truncate [&_button]:align-bottom">
                    {t("source.to").toLowerCase()}{" "}
                    <RecipientList
                      entries={toEntries}
                      mailboxId={message.mailboxId}
                      style={showFullRecipientAddresses ? "full" : "address"}
                    />
                  </p>
                  <MessageDetailsPopover message={message} open={detailsOpen} onOpenChange={setDetailsOpen} />
                </div>
                <div className="sm:hidden flex items-center gap-2 text-xs text-neutral-500">
                  <span>{messageDate(false)}</span>
                </div>
                {ccEntries.length > 0 && (
                  <p className="truncate text-xs text-neutral-500 [&_button]:max-w-full [&_button]:truncate [&_button]:align-bottom">
                    {t("message.cc")} <RecipientList entries={ccEntries} mailboxId={message.mailboxId} style={showFullRecipientAddresses ? "full" : "address"} />
                  </p>
                )}
                {bccEntries.length > 0 && (
                  <p className="truncate text-xs text-neutral-500 [&_button]:max-w-full [&_button]:truncate [&_button]:align-bottom">
                    {t("message.bcc")} <RecipientList entries={bccEntries} mailboxId={message.mailboxId} style={showFullRecipientAddresses ? "full" : "address"} />
                  </p>
                )}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <p className="hidden text-xs text-neutral-500 sm:block">{messageDate(true)}</p>
              <ThreadMessageActions
                message={currentThreadMessage}
                mailboxId={message.mailboxId}
                ownAddress={ownAddress}
                ownAddresses={ownAddresses}
                starOnly={!thread.messages.some((threadMessage) => threadMessage.id === message.id) || !thread.messages.some((threadMessage) => threadMessage.id !== message.id)}
              />
            </div>
          </div>

          <SenderCheckNotice
            message={message}
            detailsOpen={detailsOpen}
            onViewDetails={() => setDetailsOpen((open) => !open)}
            announce
            className="mb-4 px-4 sm:px-0 sm:pl-[var(--reader-indent,30px)] sm:pr-4"
          />

          {scheduledAt && <div className="px-4 sm:px-0 sm:pl-[var(--reader-indent,30px)]"><ScheduledSendBanner messageId={message.id} scheduledAt={scheduledAt} onRescheduled={(next) => setData((current) => current ? { ...current, scheduledAt: next } : current)} /></div>}
          <div className="prose max-w-none px-4 text-neutral-900 sm:px-0 sm:pl-[var(--reader-indent,30px)]">
            {bodyError ? (
              <div role="alert" className="not-prose rounded-lg border border-neutral-200 bg-neutral-50 p-4">
                <p className="text-sm text-neutral-700">{t("source.loadFailed")}</p>
                <Button type="button" variant="outline" size="sm" className="mt-3" onClick={() => void retryBody()}>
                  {t("webhooks.retry")}
                </Button>
              </div>
            ) : bodyPending ? (
              <div aria-busy="true" aria-label={t("common.loading")} className="space-y-3">
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-11/12" />
                <Skeleton className="h-4 w-4/5" />
                <Skeleton className="h-4 w-5/6" />
              </div>
            ) : htmlBody ? (
              <EmailHtmlRenderer key={message.id} className="mx-auto" html={htmlBody} autoAllowRemote={remote.autoAllow} onAllowRemote={remote.allowSender} />
            ) : (
              <pre className="whitespace-pre-wrap text-sm text mx-auto">
                {cloudAttachmentResult.content}
              </pre>
            )}
            {quotedHtml && <QuotedEmailToggle html={quotedHtml} autoAllowRemote={remote.autoAllow} onAllowRemote={remote.allowSender} />}
            {bodyDisplay.quotedContent.map((quotedContent) => (
              <PreviousMessage
                key={`${quotedContent.dateLine}-${quotedContent.content.slice(0, 24)}`}
                message={quotedContent}
              />
            ))}
          </div>
          {cloudAttachmentResult.attachments.length > 0 && (
            <section className="mt-8 border-t border-neutral-100 px-4 py-6 sm:px-0 sm:pl-[var(--reader-indent,30px)]">
              <h2 className="mb-3 text-sm font-semibold text-neutral-900">
                {t("message.cloudFiles", { count: cloudAttachmentResult.attachments.length })}
              </h2>
              <div className="grid gap-2 sm:grid-cols-2">
                {cloudAttachmentResult.attachments.map((attachment) => (
                  <a
                    key={attachment.id}
                    href={attachment.url}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center gap-3 rounded-lg border border-neutral-200 p-3 text-left hover:border-blue-200 hover:bg-blue-50/40"
                  >
                    <Cloud className="h-5 w-5 shrink-0 text-blue-600" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-neutral-900">
                        {attachment.filename}
                      </span>
                      <span className="block text-xs text-neutral-500">
                        {t("message.openFrom", { provider: attachment.provider })}
                      </span>
                    </span>
                    <ExternalLink className="h-4 w-4 shrink-0 text-neutral-400" aria-hidden="true" />
                    <span className="sr-only"> ({t("common.opensInNewTab")})</span>
                  </a>
                ))}
              </div>
            </section>
          )}
          {attachments.length > 0 && (
            <section className="mt-8 border-t border-neutral-100 px-4 py-6 sm:px-0 sm:pl-[var(--reader-indent,30px)]">
              <div className="mb-3 flex items-center justify-between gap-3">
                <h2 className="text-sm font-semibold text-neutral-900">
                  {t("message.attachments", { count: attachments.length })}
                </h2>
                <button
                  type="button"
                  className="inline-flex shrink-0 items-center gap-1.5 text-xs font-medium text-blue-600 hover:text-blue-700"
                  onClick={() => void onDownloadAllAttachments()}
                >
                  <ArrowDownToLine className="h-3.5 w-3.5" />
                  {t("attachment.downloadAll")}
                </button>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                {attachments.map((attachment) => (
                  <MessageAttachmentCard
                    key={attachment.id}
                    attachment={attachment}
                    messageId={message.id}
                    onPreview={setPreviewAttachment}
                  />
                ))}
              </div>
            </section>
          )}
        </div>
      </article>
      <ConversationThread
        currentMessageId={message.id}
        position={latestMessagesFirst ? "before" : "after"}
        messages={thread.messages}
        mailboxId={message.mailboxId}
        currentAccountName={currentAccountName}
        ownAddress={ownAddress}
        ownAddresses={ownAddresses}
        latestMessagesFirst={latestMessagesFirst}
        showFullRecipientAddresses={showFullRecipientAddresses}
        expandedAll={threadExpanded}
        onExpandedAllChange={setThreadExpanded}
      />
      <MessageAttachmentViewer
        attachment={previewAttachment}
        messageId={message.id}
        open={previewAttachment !== null}
        onOpenChange={(open) => {
          if (!open) setPreviewAttachment(null);
        }}
      />
    </div>
    <MessageReplyBar
      key={message.id}
      mailboxId={message.mailboxId}
      senderAddress={message.fromAddr}
      direction={message.direction}
      subject={message.subject}
      bodyText={body?.textBody}
      bodyHtml={body?.htmlBody}
      ownAddress={ownAddress}
      ownAddresses={ownAddresses}
      message={message}
      messageMeta={message}
    />
  </ConversationNotesProvider>
  );
}

/** The To and Cc names of an email, for naming an outbound email on a note chip. */
function noteRecipient(message: { toAddr: string; ccAddr?: string | null }, style: RecipientAddressStyle): string | undefined {
  const recipients = [message.toAddr, message.ccAddr]
    .map((list) => formatRecipientAddressList(list, style))
    .filter(Boolean)
    .join(", ");
  return recipients || undefined;
}
