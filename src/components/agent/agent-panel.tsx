"use client";

import "./style.css"

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { createPortal } from "react-dom";
import { ArrowLeft, HelpCircle, ListChecks, Maximize2, MessageCircle, Minimize2, Pause, PauseCircle, Plus, Send, Server, Settings2, Sparkles, Square, Trash2, X } from "@/components/icons";
import { useLanguage } from "@/components/language-provider";
import { authFetch } from "@/lib/auth/client";
import { getUserTimeZone } from "@/lib/time/utils";
import { useSelectedMailbox } from "@/components/mailbox-provider";
import { useCompose } from "@/components/compose/compose-context";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogTitle, IconButton, Input, Tooltip } from "@/design-system";
import { cn } from "@/lib/utils";
import { ChatFileChips } from "./chat-file-chips";
import { addChatFiles, CHAT_FILE_ACCEPT } from "./chat-files";
import type { AgentChatFile } from "@/lib/agent/types";
import { AgentTurnView } from "./agent-turn";
import { ConversationSkeleton } from "./conversation-skeleton";
import { QueuedAgentMessages } from "./queued-messages";
import { SendReview } from "./send-review";
import type { ReviewSnapshot } from "./send-review-types";
import { approveAgentAction, requestDraftReview, requestUnsubscribe } from "./client-actions";
import { offerToSaveMcpServers } from "./mcp-offer";
import { McpPendingServers } from "./mcp-pending-servers";
import { saveMcpServer } from "@/components/settings/mcp-credentials-utils";
import { writeAlwaysSaveMcp } from "@/components/settings/mcp-preferences-utils";
import { hasMcpRequest, hideSecrets, looksLikeSecret, parseMcpText } from "@/lib/agent/mcp/parse-utils";
import type { McpTemporaryServer } from "@/lib/agent/mcp/types";
import type { McpApprovalChoice, AgentConversation, AgentConversationsResponse, AgentErrorResponse, AgentEvent, AgentHistoryResponse, AgentJob, AgentJobsResponse, AgentMessage, AgentPanelProps, AgentPanelView, AgentSettings, AgentSettingsResponse, QueuedAgentMessage } from "./types";
import { agentActionProposal, appendAgentReasoning, consumeAgentStream, editQueuedAgentMessage, enqueueAgentMessage, groupAgentMessages, isAgentScrollAtBottom, markAgentDraftSent, moveAgentTextToNote, normalizeAgentHistory, readAgentConversationId, removeQueuedAgentMessage, resizeAgentInput, saveAgentConversationId, shouldSubmitAgentInput, steerQueuedAgentMessage, uniqueAgentDraftActions } from "./utils";
import { Select } from "@/components/ui/select";

export function AgentPanel({ open, fullSize, onClose, onToggleFullSize, variant = "panel", collapsed = false, headerSlot }: AgentPanelProps) {
	const { t } = useLanguage();
	const { selectedMailbox } = useSelectedMailbox();
	const pathname = usePathname();
	const { openDraftComposer } = useCompose();
	const [view, setView] = useState<AgentPanelView>("chat");
	const [settings, setSettings] = useState<AgentSettings | null>(null);
	const [availableModels, setAvailableModels] = useState<string[]>([]);
	const [reviewers, setReviewers] = useState<{ id: string; name: string; email: string }[]>([]);
	const [canManage, setCanManage] = useState(false);
	const [providerConfigured, setProviderConfigured] = useState(false);
	const [autoReplyEnabled, setAutoReplyEnabled] = useState(false);
	const [conversationId, setConversationId] = useState<string | null>(null);
	const [deletingConversationId, setDeletingConversationId] = useState<string | null>(null);
	const [conversations, setConversations] = useState<AgentConversation[]>([]);
	const [messages, setMessages] = useState<AgentMessage[]>([]);
	const [loadingConversation, setLoadingConversation] = useState(false);
	const [jobs, setJobs] = useState<AgentJob[]>([]);
	const [input, setInput] = useState("");
	const [queuedMessages, setQueuedMessages] = useState<QueuedAgentMessage[]>([]);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [approvingId, setApprovingId] = useState<string | null>(null);
	const [draftReview, setDraftReview] = useState<{ approvalId: string; snapshot: ReviewSnapshot; draftId: string } | null>(null);
	const abort = useRef<AbortController | null>(null);
	const queuedMessagesRef = useRef<QueuedAgentMessage[]>([]);
	const runningRef = useRef(false);
	const queueGenerationRef = useRef(0);
	const menuRef = useRef<HTMLDetailsElement | null>(null);
	const inputRef = useRef<HTMLTextAreaElement | null>(null);
	const chatScrollRef = useRef<HTMLDivElement | null>(null);
	const stickToBottomRef = useRef(true);
	const selectedConversationRef = useRef<string | null>(null);
	// MCP servers pasted into this chat and not saved. They live in memory only and go with each request.
	const temporaryMcpRef = useRef<McpTemporaryServer[]>([]);
	const [temporaryMcp, setTemporaryMcpState] = useState<McpTemporaryServer[]>([]);
	const setTemporaryMcp = useCallback((servers: McpTemporaryServer[]) => { temporaryMcpRef.current = servers; setTemporaryMcpState(servers); }, []);
	const [savingMcp, setSavingMcp] = useState(false);
	// Attached files live in memory only and go with each request, like unsaved MCP servers.
	const filesRef = useRef<AgentChatFile[]>([]);
	const [files, setFilesState] = useState<AgentChatFile[]>([]);
	const setFiles = useCallback((next: AgentChatFile[]) => { filesRef.current = next; setFilesState(next); }, []);
	const fileInputRef = useRef<HTMLInputElement | null>(null);
	// An approval answered while a reply is still streaming resumes once it ends.
	const resumeRef = useRef(false);
	const mailboxId = selectedMailbox?.id;
	const selectedMessageId = pathname.match(/^\/(?:inbox|sent|archived|spam|trash|starred|snoozed|folders\/[^/]+)\/([^/]+)/)?.[1] ?? null;
	const openEmailIdRef = useRef<string | null>(null);
	const welcomePrompts = [
		...(selectedMessageId ? [
			{ label: t("agent.welcome.actionsThis"), detail: t("agent.welcome.actionsThisDetail"), prompt: `Read the thread containing email ${selectedMessageId} and list the action items.`, icon: ListChecks },
		] : [
			{ label: t("agent.welcome.actions"), detail: t("agent.welcome.actionsDetail"), prompt: "Find action items in my recent email.", icon: ListChecks },
		]),
		{ label: t("agent.welcome.mcp"), detail: t("agent.welcome.mcpDetail"), prompt: "List my MCP servers and what their tools can do. If none are connected, explain how to add one.", icon: Server },
		{ label: t("agent.welcome.howTo"), detail: t("agent.welcome.howToDetail"), prompt: "How do I add a passkey in Mailflare?", icon: HelpCircle },
	];

	// On the page the message box floats over the chat, so the chat keeps this much room under its last line.
	const [dockHeight, setDockHeight] = useState(0);
	const dockRef = useCallback((node: HTMLDivElement | null) => {
		if (!node) return;
		const observer = new ResizeObserver(() => setDockHeight(node.offsetHeight));
		observer.observe(node);
		return () => observer.disconnect();
	}, []);

	const columnRef = useRef<HTMLDivElement | null>(null);
	const viewRef = useRef(view);
	useEffect(() => { viewRef.current = view; }, [view]);
	// Background refreshes must not overwrite unsaved edits while the settings form is open.
	// A collapsed panel is only the message box: it needs the settings, not the chats or the jobs.
	const collapsedRef = useRef(collapsed);
	const refresh = useCallback(async (replaceSettings = false) => {
		if (!mailboxId) return;
		const [settingsResponse, conversationsResponse, jobsResponse] = await Promise.all([
			authFetch(`/api/agent/settings?mailboxId=${encodeURIComponent(mailboxId)}`),
			collapsedRef.current ? null : authFetch(`/api/agent/conversations?mailboxId=${encodeURIComponent(mailboxId)}`),
			collapsedRef.current ? null : authFetch(`/api/agent/jobs?mailboxId=${encodeURIComponent(mailboxId)}`),
		]);
		if (!settingsResponse.ok) {
			const data = await settingsResponse.json().catch(() => ({})) as AgentErrorResponse;
			setError(data.error || t("agent.panel.settingsLoadFailed"));
			return;
		}
		if (settingsResponse.ok) {
			const data = await settingsResponse.json() as AgentSettingsResponse;
			if (replaceSettings || viewRef.current !== "settings") setSettings(data.settings);
			setAvailableModels(data.models ?? []);
			setCanManage(data.canManage);
			setProviderConfigured(data.providerConfigured);
			setAutoReplyEnabled(data.autoReplyEnabled);
			setReviewers(data.reviewers ?? []);
		}
		if (conversationsResponse?.ok) setConversations(((await conversationsResponse.json()) as AgentConversationsResponse).conversations ?? []);
		if (jobsResponse?.ok) setJobs(((await jobsResponse.json()) as AgentJobsResponse).jobs ?? []);
	}, [mailboxId, t]);

	// Opening the box fetches what was skipped. Kept above the loading effect so the ref is current when it runs.
	useEffect(() => {
		const opened = collapsedRef.current && !collapsed;
		collapsedRef.current = collapsed;
		if (opened && open) void refresh().catch(() => undefined);
	}, [collapsed, open, refresh]);

	// Queued messages send later, so they read the email that is open at that moment.
	useEffect(() => { openEmailIdRef.current = selectedMessageId; }, [selectedMessageId]);

	useEffect(() => {
		abort.current?.abort();
		abort.current = null;
		runningRef.current = false;
		queueGenerationRef.current += 1;
		queuedMessagesRef.current = [];
		resumeRef.current = false;
		// eslint-disable-next-line react-hooks/set-state-in-effect -- clears chat state in step with aborting the running stream and loading the new session
		setTemporaryMcp([]); setFiles([]);
		setQueuedMessages([]);
		setBusy(false);
		if (!open || !mailboxId) return;
		let cancelled = false;
		stickToBottomRef.current = true;
		setConversationId(null);
		setMessages([]);
		setSettings(null);
		setView("chat");
		if (menuRef.current) menuRef.current.open = false;
		setError(null);
		void refresh(true).catch(() => { if (!cancelled) setError(t("agent.panel.settingsLoadFailed")); });
		// The full page starts on its home screen, with the earlier chats listed there.
		const savedId = variant === "page" ? null : readAgentConversationId(mailboxId);
		selectedConversationRef.current = savedId;
		setLoadingConversation(Boolean(savedId));
		if (savedId) void authFetch(`/api/agent/conversations/${encodeURIComponent(savedId)}?mailboxId=${encodeURIComponent(mailboxId)}`).then(async (response) => {
			if (cancelled || selectedConversationRef.current !== savedId) return;
			if (!response.ok) { saveAgentConversationId(mailboxId, null); selectedConversationRef.current = null; setLoadingConversation(false); return; }
			const history = await response.json() as AgentHistoryResponse;
			if (cancelled || selectedConversationRef.current !== savedId) return;
			setConversationId(savedId);
			setMessages(normalizeAgentHistory(history.messages ?? []));
		}).catch(() => undefined).finally(() => {
			if (!cancelled && selectedConversationRef.current === savedId) setLoadingConversation(false);
		});
		return () => { cancelled = true; abort.current?.abort(); };
	}, [mailboxId, open, variant, refresh, setTemporaryMcp, setFiles]);

	useEffect(() => {
		const closeMenu = (event: PointerEvent) => {
			if (menuRef.current && !menuRef.current.contains(event.target as Node)) menuRef.current.open = false;
		};
		const closeOnEscape = (event: KeyboardEvent) => {
			if (event.key === "Escape" && menuRef.current?.open) menuRef.current.open = false;
		};
		document.addEventListener("pointerdown", closeMenu);
		document.addEventListener("keydown", closeOnEscape);
		return () => {
			document.removeEventListener("pointerdown", closeMenu);
			document.removeEventListener("keydown", closeOnEscape);
		};
	}, []);

	useLayoutEffect(() => { resizeAgentInput(inputRef.current); }, [input, view]);
	useLayoutEffect(() => {
		const container = chatScrollRef.current;
		if (container && stickToBottomRef.current) container.scrollTop = container.scrollHeight;
	}, [messages, busy, loadingConversation, view, fullSize, collapsed, dockHeight]);

	useEffect(() => {
		function onDraft(event: Event) {
			const data = (event as CustomEvent<{ mailboxId: string }>).detail;
			if (open && data.mailboxId === mailboxId) void refresh();
		}
		window.addEventListener("mailflare:agent-draft", onDraft);
		return () => window.removeEventListener("mailflare:agent-draft", onDraft);
	}, [mailboxId, open, refresh]);

	useEffect(() => {
		if (!open || collapsed) return;
		// A hidden tab does not poll; it catches up as soon as it is looked at again.
		const timer = window.setInterval(() => { if (!document.hidden) void refresh(); }, 30_000);
		const onVisibilityChange = () => { if (!document.hidden) void refresh(); };
		document.addEventListener("visibilitychange", onVisibilityChange);
		return () => {
			window.clearInterval(timer);
			document.removeEventListener("visibilitychange", onVisibilityChange);
		};
	}, [open, collapsed, refresh]);

	async function selectConversation(id: string) {
		if (!mailboxId) return;
		abort.current?.abort();
		abort.current = null;
		runningRef.current = false;
		queueGenerationRef.current += 1;
		queuedMessagesRef.current = [];
		setQueuedMessages([]);
		setBusy(false);
		selectedConversationRef.current = id;
		setTemporaryMcp([]); setFiles([]);
		resumeRef.current = false;
		stickToBottomRef.current = true;
		saveAgentConversationId(mailboxId, id);
		setConversationId(id);
		setMessages([]);
		setLoadingConversation(true);
		setView("chat");
		if (menuRef.current) menuRef.current.open = false;
		try {
			const response = await authFetch(`/api/agent/conversations/${id}?mailboxId=${encodeURIComponent(mailboxId)}`);
			if (!response.ok) throw new Error(t("agent.panel.conversationLoadFailed"));
			const history = await response.json() as AgentHistoryResponse;
			if (selectedConversationRef.current === id) setMessages(normalizeAgentHistory(history.messages ?? []));
		} catch (cause) {
			if (selectedConversationRef.current === id) setError(cause instanceof Error ? cause.message : t("agent.panel.conversationLoadFailed"));
		} finally {
			if (selectedConversationRef.current === id) setLoadingConversation(false);
		}
	}

	function startNewChat() {
		abort.current?.abort();
		abort.current = null;
		runningRef.current = false;
		queueGenerationRef.current += 1;
		queuedMessagesRef.current = [];
		setQueuedMessages([]);
		setBusy(false);
		selectedConversationRef.current = null;
		setTemporaryMcp([]); setFiles([]);
		resumeRef.current = false;
		stickToBottomRef.current = true;
		if (mailboxId) saveAgentConversationId(mailboxId, null);
		setConversationId(null);
		setMessages([]);
		setLoadingConversation(false);
		setInput("");
		setError(null);
		setView("chat");
		if (menuRef.current) menuRef.current.open = false;
	}

	async function deleteConversation(id: string) {
		if (deletingConversationId) return;
		setDeletingConversationId(id);
		try {
			const response = await authFetch(`/api/agent/conversations/${encodeURIComponent(id)}`, { method: "DELETE" });
			if (!response.ok) throw new Error(t("agent.panel.conversationDeleteFailed"));
			setConversations((current) => current.filter((item) => item.id !== id));
			if (selectedConversationRef.current === id || conversationId === id) {
				abort.current?.abort();
				abort.current = null;
				runningRef.current = false;
				queueGenerationRef.current += 1;
				queuedMessagesRef.current = [];
				setQueuedMessages([]);
				setBusy(false);
				selectedConversationRef.current = null;
				setTemporaryMcp([]); setFiles([]);
				resumeRef.current = false;
				if (mailboxId) saveAgentConversationId(mailboxId, null);
				setConversationId(null);
				setMessages([]);
				setLoadingConversation(false);
			}
		} catch (cause) {
			setError(cause instanceof Error ? cause.message : t("agent.panel.conversationDeleteFailed"));
		} finally {
			setDeletingConversationId(null);
		}
	}

	async function send(text: string, queued?: QueuedAgentMessage, resume = false) {
		if (!mailboxId || (!resume && !text.trim()) || runningRef.current || loadingConversation) return;
		if (resume && !selectedConversationRef.current) return;
		const controller = new AbortController();
		const generation = queueGenerationRef.current;
		const userMessageId = crypto.randomUUID();
		const assistantMessageId = crypto.randomUUID();
		// eslint-disable-next-line react-hooks/purity -- send() only runs from event handlers; the compiler flags it through the onClick closures built in render-time .map() calls
		const startedAt = Date.now();
		let accepted = false;
		let streamErrored = false;
		abort.current = controller;
		runningRef.current = true;
		setBusy(true);
		setError(null);
		setMessages((current) => [...current, ...(resume ? [] : [{ id: userMessageId, role: "user" as const, content: text, createdAt: new Date(startedAt).toISOString() }]), { id: assistantMessageId, role: "assistant", content: "", pending: true }]);
		try {
			const response = await authFetch("/api/agent/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mailboxId, ...(selectedConversationRef.current ? { conversationId: selectedConversationRef.current } : {}), ...(openEmailIdRef.current ? { currentMessageId: openEmailIdRef.current } : {}), ...(resume ? { resume: true } : { text }), timeZone: getUserTimeZone(), ...(temporaryMcpRef.current.length ? { mcpServers: temporaryMcpRef.current } : {}), ...(filesRef.current.length ? { files: filesRef.current } : {}) }), signal: controller.signal });
			if (!response.ok) throw new Error(((await response.json()) as AgentErrorResponse).error || t("agent.panel.unavailable"));
			accepted = true;
			const responseConversationId = response.headers.get("X-Conversation-Id");
			if (responseConversationId && generation === queueGenerationRef.current) { selectedConversationRef.current = responseConversationId; saveAgentConversationId(mailboxId, responseConversationId); setConversationId(responseConversationId); }
			await consumeAgentStream(response, (event: AgentEvent) => {
				if (generation !== queueGenerationRef.current) return;
				if (event.type === "conversation") { selectedConversationRef.current = event.conversationId; saveAgentConversationId(mailboxId, event.conversationId); setConversationId(event.conversationId); }
				if (event.type === "text") setMessages((current) => current.map((item) => item.id === assistantMessageId ? { ...item, content: item.content + event.text } : item));
				if (event.type === "reasoning") setMessages((current) => appendAgentReasoning(current, assistantMessageId, event.text));
				if (event.type === "reclassify") setMessages((current) => moveAgentTextToNote(current, assistantMessageId, event.text));
				if (event.type === "tool") {
					const toolId = `${assistantMessageId}:tool:${event.id}`;
					const content = event.state === "running" ? "" : typeof event.result === "string" ? event.result : JSON.stringify(event.result) ?? "";
					const toolState = event.state === "running" ? "running" : event.state === "failed" ? "failed" : "used";
					setMessages((current) => current.some((item) => item.id === toolId) ? current.map((item) => item.id === toolId ? { ...item, toolState, content, recordId: event.recordId } : item) : [...current, { id: toolId, role: "tool", toolName: event.name, toolState, content, recordId: event.recordId, detail: event.detail }]);
				}
				if (event.type === "error") { streamErrored = true; setMessages((current) => current.map((item) => item.id === assistantMessageId ? { ...item, error: event.message } : item)); }
			});
			if (generation === queueGenerationRef.current) {
				setMessages((current) => current.map((item) => item.id === assistantMessageId ? { ...item, pending: false, durationMs: Date.now() - startedAt, createdAt: new Date().toISOString() } : item));
				void refresh();
			}
		} catch (cause) {
			if (generation !== queueGenerationRef.current) return;
			// A request the user stopped before the server took it leaves no trace.
			if (!accepted && controller.signal.aborted) {
				setMessages((current) => current.filter((item) => item.id !== userMessageId && item.id !== assistantMessageId));
			} else {
				const failure = controller.signal.aborted ? undefined : cause instanceof Error ? cause.message : t("agent.panel.failed");
				setMessages((current) => current.map((item) => item.id === assistantMessageId ? { ...item, pending: false, error: failure, durationMs: Date.now() - startedAt, createdAt: new Date().toISOString() } : item));
			}
			streamErrored = !controller.signal.aborted;
		} finally {
			if (abort.current !== controller) return;
			abort.current = null;
			runningRef.current = false;
			setBusy(false);
			if (generation === queueGenerationRef.current && !streamErrored && queuedMessagesRef.current.length) {
				const [next, ...remaining] = queuedMessagesRef.current;
				queuedMessagesRef.current = remaining;
				setQueuedMessages(remaining);
				// The queued message carries the approval's outcome with it.
				resumeRef.current = false;
				void send(next.text, next);
			} else if (generation === queueGenerationRef.current && !streamErrored && resumeRef.current) {
				resumeRef.current = false;
				void send("", undefined, true);
			}
		}
	}

	async function submitMessage(raw: string) {
		if (!mailboxId || !settings || !providerConfigured || loadingConversation) return;
		// Files alone are a message too.
		if (!raw.trim()) {
			if (!filesRef.current.length) return;
			raw = t("agent.files.look");
		}
		let text = raw;
		const pasted = parseMcpText(raw);
		if (pasted.servers.length) {
			// The token is taken out of the message before anything is sent.
			setInput("");
			text = hideSecrets(pasted.redacted);
			const generation = queueGenerationRef.current;
			const offered = await offerToSaveMcpServers(pasted.servers, t);
			if (generation !== queueGenerationRef.current) return;
			if (offered.error) setError(offered.error);
			const replaced = new Set(pasted.servers.map((server) => server.url));
			setTemporaryMcp([...temporaryMcpRef.current.filter((server) => !replaced.has(server.url)), ...offered.temporary].slice(-5));
			const added = [...offered.saved, ...offered.temporary];
			// Details with no request are answered here, without the AI provider.
			if (!offered.known.length && !hasMcpRequest(pasted.rest)) {
				if (!added.length) return;
				const reply = t(offered.temporary.length ? "agent.mcp.added" : "agent.mcp.addedSaved", { servers: added.map((server) => server.name).join(", ") });
				stickToBottomRef.current = true;
				setMessages((current) => [...current, { id: crypto.randomUUID(), role: "user", content: text, createdAt: new Date().toISOString() }, { id: crypto.randomUUID(), role: "assistant", content: reply, createdAt: new Date().toISOString() }]);
				return;
			}
		} else if (looksLikeSecret(raw)) {
			// A token with no address to go with it is neither saved nor sent.
			setError(t("agent.mcp.unreadable"));
			return;
		}
		setInput("");
		if (runningRef.current || queuedMessagesRef.current.length) {
			queuedMessagesRef.current = enqueueAgentMessage(queuedMessagesRef.current, text);
			setQueuedMessages(queuedMessagesRef.current);
			if (!runningRef.current) {
				const [next, ...remaining] = queuedMessagesRef.current;
				queuedMessagesRef.current = remaining;
				setQueuedMessages(remaining);
				void send(next.text, next);
			}
			return;
		}
		void send(text.trim());
	}

	async function attachFiles(picked: File[]) {
		const generation = queueGenerationRef.current;
		const added = await addChatFiles(filesRef.current, picked, t);
		if (generation !== queueGenerationRef.current) return;
		setFiles(added.files);
		setError(added.error);
	}

	async function saveSettings() {
		if (!settings) return;
		setBusy(true);
		setError(null);
		try {
			const response = await authFetch("/api/agent/settings", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(settings) });
			if (!response.ok) throw new Error(((await response.json()) as AgentErrorResponse).error || t("agent.panel.saveFailed"));
			await refresh(true);
		} catch (cause) { setError(cause instanceof Error ? cause.message : t("agent.panel.saveFailed")); }
		finally { setBusy(false); }
	}

	async function retryJob(id: string) {
		const response = await authFetch(`/api/agent/jobs/${id}/retry`, { method: "POST" });
		if (response.ok) await refresh();
		else setError(((await response.json()) as AgentErrorResponse).error || t("agent.panel.retryFailed"));
	}

	async function discardJobDraft(draftId: string) {
		const response = await authFetch(`/api/drafts/${encodeURIComponent(draftId)}`, { method: "DELETE" });
		if (response.ok) await refresh();
		else setError(((await response.json()) as AgentErrorResponse).error || t("agent.panel.discardFailed"));
	}

	async function startDraftReview(draftId: string, revision: number) {
		setApprovingId(draftId);
		setError(null);
		try { setDraftReview({ ...await requestDraftReview(draftId, revision), draftId }); }
		catch (cause) { setError(cause instanceof Error ? cause.message : t("agent.panel.reviewFailed")); }
		finally { setApprovingId(null); }
	}

	async function confirmAction(item: AgentMessage, choice?: McpApprovalChoice) {
		if (!item.recordId) return;
		setApprovingId(item.id);
		setError(null);
		const generation = queueGenerationRef.current;
		try {
			const isMcp = item.toolName === "mcp_call_tool";
			const proposal = agentActionProposal(item.content);
			const unsubscribed = proposal?.action === "unsubscribe_sender" ? await requestUnsubscribe(String(proposal.input?.emailId ?? "")) : {};
			const result = await approveAgentAction(item.recordId, isMcp ? { always: choice === "always", deny: choice === "deny", ...(temporaryMcpRef.current.length ? { mcpServers: temporaryMcpRef.current } : {}) } : unsubscribed);
			if (generation !== queueGenerationRef.current) return;
			setMessages((current) => current.map((message) => message.id === item.id ? { ...message, content: JSON.stringify(result) } : message));
			if (!isMcp) { window.dispatchEvent(new Event("mailflare:messages-changed")); return; }
			// Carry on with the reply once every call it asked about has an answer.
			if (messages.some((message) => message.id !== item.id && message.toolName === "mcp_call_tool" && agentActionProposal(message.content)?.status === "pending_approval")) return;
			if (runningRef.current) resumeRef.current = true;
			else void send("", undefined, true);
		} catch (cause) { setError(cause instanceof Error ? cause.message : t("agent.panel.approveFailed")); }
		finally { setApprovingId(null); }
	}

	async function saveTemporaryMcp(server: McpTemporaryServer, always: boolean) {
		setSavingMcp(true);
		setError(null);
		if (always) writeAlwaysSaveMcp(true);
		try {
			const { id: _id, ...details } = server;
			if (await saveMcpServer(details, t)) setTemporaryMcp(temporaryMcpRef.current.filter((item) => item.id !== server.id));
		} catch (cause) { setError(cause instanceof Error ? cause.message : t("mcp.saveFailed")); }
		finally { setSavingMcp(false); }
	}

	const draftActions = uniqueAgentDraftActions(messages);
	const page = variant === "page";
	const inChat = messages.length > 0 || loadingConversation;
	const header = !collapsed && <header className={cn("flex shrink-0 items-center justify-between gap-2", page ? "h-16 w-full" : "h-14 border-b border-neutral-100 pl-4 pr-2")}>
			{page ? <Button key={inChat ? "chat" : "home"} type="button" variant="ghost" className="agent-nav-left px-2 text-base" onClick={inChat ? startNewChat : onClose}><ArrowLeft size={20} aria-hidden="true" />{inChat ? t("agent.panel.assistant") : t("account.apps")}</Button> : <div className="flex min-w-0 items-center gap-2.5">{view === "settings" ? <Tooltip label={t("agent.panel.backToAssistant")}><IconButton className="-ml-2" onClick={() => setView("chat")} aria-label={t("agent.panel.backToAssistant")}><ArrowLeft size={18} /></IconButton></Tooltip> : <Sparkles className="h-5 w-5 shrink-0" aria-hidden="true" />}<div className="min-w-0"><strong className="block truncate text-sm font-semibold">{view === "settings" ? t("agent.panel.settings") : t("agent.panel.assistant")}</strong></div></div>}
			<div className={cn("flex shrink-0 items-center gap-0.5", page && "agent-nav-right")}><details ref={menuRef} className="relative"><summary className={`list-none cursor-pointer rounded-full hover:bg-neutral-100 [&::-webkit-details-marker]:hidden ${view === "settings" ? "text-blue-700" : "text-neutral-600 hover:text-neutral-900"}`} aria-label={t("agent.panel.menuLabel")}><Tooltip label={t("agent.panel.menuLabel")} className="p-2"><Settings2 size={page ? 20 : 18} /></Tooltip></summary><div className="absolute -right-16 top-full z-30 mt-2 flex w-72 flex-col overflow-hidden rounded-2xl border border-neutral-200 bg-white py-2 text-sm shadow-xl"><button type="button" className="flex items-center gap-2 px-4 py-2 text-left text-neutral-800 hover:bg-neutral-50" onClick={startNewChat}><Plus size={16} /> {t("agent.panel.newChat")}</button><div className="mx-3 my-2 border-t border-neutral-100" />{conversations.length ? <><p className="px-4 pb-1 text-xs font-medium text-neutral-500">{t("agent.panel.previousChats")}</p><div className="max-h-64 overflow-y-auto">{conversations.map((item) => <div key={item.id} className={`group flex items-center hover:bg-neutral-50 ${conversationId === item.id ? "bg-blue-50 text-blue-700" : "text-neutral-700"}`}><button type="button" className="min-w-0 flex-1 truncate py-2 pl-4 pr-2 text-left" onClick={() => void selectConversation(item.id)}>{item.title}</button><Tooltip label={t("agent.panel.deleteChat")}><button type="button" className="mr-2 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-neutral-500 opacity-0 transition-opacity hover:bg-red-50 hover:text-red-600 focus-visible:opacity-100 group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-100" aria-label={t("agent.panel.deleteChatLabel", { title: item.title })} disabled={deletingConversationId !== null} onClick={() => void deleteConversation(item.id)}><Trash2 size={15} /></button></Tooltip></div>)}</div></> : <p className="px-4 py-3 text-neutral-500">{t("agent.panel.noChats")}</p>}<div className="mx-3 my-2 border-t border-neutral-100" /><button type="button" className="flex items-center gap-2 px-4 py-2 text-left text-neutral-800 hover:bg-neutral-50" onClick={() => { setView((current) => current === "settings" ? "chat" : "settings"); menuRef.current!.open = false; }}><Settings2 size={16} /> {view === "settings" ? t("agent.panel.backToChat") : t("agent.panel.settings")}</button></div></details>{onToggleFullSize && <Tooltip label={fullSize ? t("agent.panel.exitFullTitle") : t("agent.panel.fullTitle")}><IconButton onClick={onToggleFullSize} aria-label={fullSize ? t("agent.panel.exitFull") : t("agent.panel.expandFull")} aria-pressed={fullSize}>{fullSize ? <Minimize2 size={18} /> : <Maximize2 size={18} />}</IconButton></Tooltip>}{!page && <Tooltip label={t("agent.panel.close")}><IconButton onClick={onClose} aria-label={t("agent.panel.close")}><X size={18} /></IconButton></Tooltip>}</div>
		</header>;
	/** On the home screen, a click beside the column goes back. Popups and the top bar are not beside it. */
	function closeFromBeside(event: React.MouseEvent<HTMLElement>) {
		const target = event.target as HTMLElement;
		const column = columnRef.current?.getBoundingClientRect();
		if (collapsed || inChat || view !== "chat" || !column || !event.currentTarget.contains(target)) return;
		// A click on the scrollbar is not a click on the page.
		if (event.nativeEvent.offsetX >= target.clientWidth && target.scrollHeight > target.clientHeight) return;
		if (event.clientX < column.left || event.clientX > column.right) onClose();
	}

	const settingsForm = <>
			{!canManage && <p>{t("agent.panel.needPermission")}</p>}
			{settings && <>
				<label className="block">{t("agent.panel.reviewer")}<Select containerClassName="mt-2 flex w-full rounded-xl bg-white" className="p-2" value={settings.reviewerUserId ?? ""} disabled={!canManage} onChange={(event) => setSettings({ ...settings, reviewerUserId: event.target.value })}>{reviewers.map((reviewer) => <option key={reviewer.id} value={reviewer.id}>{reviewer.name} ({reviewer.email})</option>)}</Select></label>
				<label className="block">{t("agent.panel.model")}<Select containerClassName="mt-2 flex w-full rounded-xl bg-white" className="p-2" value={settings.modelId ?? ""} disabled={!canManage || !availableModels.length} onChange={(event) => setSettings({ ...settings, modelId: event.target.value })}>{!availableModels.length && <option value="">{t("agent.panel.noModels")}</option>}{availableModels.map((model) => <option key={model} value={model}>{model}</option>)}</Select></label>
				<div className="flex items-center justify-between gap-3"><span>{t("agent.panel.autoDraft")}</span><Switch checked={settings.autoDraftEnabled} disabled={!canManage || autoReplyEnabled} onCheckedChange={(checked) => setSettings({ ...settings, autoDraftEnabled: checked })} aria-label={t("agent.panel.autoDraft")} /></div>
				{autoReplyEnabled && <p className="text-amber-700">{t("agent.panel.disableOoo")}</p>}
				<label className="block">{t("agent.panel.instructions")}<textarea className="mt-2 min-h-32 w-full rounded-xl border border-neutral-200 p-2 outline-none focus:border-blue-400" value={settings.instructions} disabled={!canManage} onChange={(event) => setSettings({ ...settings, instructions: event.target.value })} /></label>
				<label className="block">{t("agent.panel.dailyLimit")}<input className="mt-2 w-full rounded-xl border border-neutral-200 p-2 outline-none focus:border-blue-400" type="number" min="1" max="100" value={settings.dailyLimit} disabled={!canManage} onChange={(event) => setSettings({ ...settings, dailyLimit: Number(event.target.value) })} /></label>
				<Button type="button" size="sm" disabled={!canManage || busy} onClick={() => void saveSettings()}>{t("agent.panel.save")}</Button>
			</>}
			<p className="text-xs text-neutral-500">{t("agent.panel.privacy")}</p>
			{jobs.filter((job) => job.status === "failed" || job.status === "skipped").slice(0, 5).map((job) => <p key={job.id} className="text-xs">{job.status}: {job.reason}{job.status === "failed" && <button type="button" className="ml-2 text-blue-700 underline" onClick={() => void retryJob(job.id)}>{t("agent.panel.retry")}</button>}</p>)}
		
	</>;
	return <section id="email-assistant-panel" onClick={page ? closeFromBeside : undefined} className={page ? "relative flex h-full w-full min-w-0 flex-col text-fg [&_.max-w-3xl]:max-w-150" : "flex h-full w-full min-w-0 flex-col overflow-hidden rounded-3xl border border-neutral-200/70 bg-white text-neutral-900 shadow-xl shadow-neutral-300/30 dark:shadow-black/15 max-md:rounded-b-none max-md:border-0 max-md:shadow-none"} aria-label={t("agent.panel.label")}>
		{headerSlot ? header && createPortal(header, headerSlot) : header}
		{!collapsed && error && <p role="alert" className="mx-4 mt-3 break-words rounded-xl border border-red-100 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
		{(view === "chat" || collapsed || page) && <>
			{!collapsed && <div ref={chatScrollRef} onScroll={(event) => { stickToBottomRef.current = isAgentScrollAtBottom(event.currentTarget); }} className={cn("min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 text-sm sm:px-5", page ? "pt-1" : "py-5")} style={page ? { paddingBottom: dockHeight } : undefined}>
				<div ref={columnRef} className="mx-auto max-w-3xl space-y-5 pb-10">
					{settings && !providerConfigured && <p className="rounded-2xl border border-amber-100 bg-amber-50 p-3 text-amber-800">{t("agent.panel.configureProvider")}</p>}
					{loadingConversation && <ConversationSkeleton />}
					{!loadingConversation && messages.length === 0 && settings && <div className={page ? undefined : "pt-3"}><label className="agent-welcome-heading mt-1 font-medium leading-tight text-neutral-800">{t("agent.panel.welcome")}</label><div className="mt-7 space-y-2">{welcomePrompts.map((item) => { const Icon = item.icon; return <button key={item.label} type="button" className="agent-welcome-prompt flex w-full items-center gap-3 rounded-2xl bg-[#f0f3f9] px-3 py-3 text-left transition-colors hover:bg-[#e6ecf6] disabled:cursor-not-allowed disabled:opacity-50" disabled={!providerConfigured || busy} onClick={() => void submitMessage(item.prompt)}><span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-neutral-800"><Icon size={18} /></span><span className="min-w-0"><span className="block font-medium text-neutral-800">{item.label}</span><span className="block text-xs text-neutral-500">{item.detail}</span></span></button>; })}</div>{page && conversations.length > 0 && <div className="agent-history mt-7"><p className="pb-2 font-medium leading-tight text-neutral-800">{t("agent.panel.previousChats")}</p>{conversations.map((item) => <div key={item.id} className="group flex items-center gap-1"><Button type="button" variant="ghost" className="-ml-3 min-w-0 flex-1 justify-start gap-3 px-3" onClick={() => void selectConversation(item.id)}><MessageCircle size={15} className="shrink-0 text-fg-muted" aria-hidden="true" /><span className="truncate">{item.title}</span></Button><Tooltip label={t("agent.panel.deleteChat")}><IconButton aria-label={t("agent.panel.deleteChatLabel", { title: item.title })} className="opacity-0 focus-visible:opacity-100 group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-100" disabled={deletingConversationId !== null} onClick={() => void deleteConversation(item.id)}><Trash2 size={15} /></IconButton></Tooltip></div>)}</div>}</div>}
					{groupAgentMessages(messages).map((turn) => <AgentTurnView key={turn.id} turn={turn} draftActions={draftActions} onOpenDraft={openDraftComposer} onApproveDraft={(draftId, revision) => void startDraftReview(draftId, revision)} onApproveAction={(item, choice) => void confirmAction(item, choice)} onUpdateItem={(id, content) => setMessages((current) => current.map((message) => message.id === id ? { ...message, content } : message))} approvingId={approvingId} />)}
					{jobs.filter((job) => job.status === "completed" && job.draftId).slice(0, 5).map((job) => <div key={job.id} className="rounded-2xl border border-neutral-200 bg-white p-3"><p>{t("agent.panel.autoDraftReady")}</p><div className="mt-2 flex gap-3 text-blue-700"><button type="button" onClick={() => openDraftComposer(job.draftId!)}>{t("agent.panel.openDraft")}</button><button type="button" disabled={busy} onClick={() => void submitMessage(`Read the thread containing email ${job.sourceMessageId} and draft another reply. Preserve the existing draft.`)}>{t("agent.panel.regenerate")}</button><button type="button" className="text-red-600" onClick={() => void discardJobDraft(job.draftId!)}>{t("agent.panel.discard")}</button></div></div>)}
				</div>
			</div>}
			{/* In the panel this wrapper takes no part in the layout. On the page it floats, and slides from the middle
			    of the screen to the bottom when the chat opens. */}
			<div ref={dockRef} className={page ? cn("launcher-box pointer-events-auto absolute inset-x-4 transition-[bottom] duration-300 motion-reduce:transition-none", !collapsed && "bg-linear-to-b from-transparent via-surface to-surface pt-8 pb-4") : "contents"} style={page ? { bottom: collapsed ? "max(0px, calc(40% - 6rem))" : 0 } : undefined}>
			{!collapsed && <QueuedAgentMessages messages={queuedMessages} running={busy} onRemove={(id) => { queuedMessagesRef.current = removeQueuedAgentMessage(queuedMessagesRef.current, id); setQueuedMessages(queuedMessagesRef.current); }} onEdit={(id, text) => { queuedMessagesRef.current = editQueuedAgentMessage(queuedMessagesRef.current, id, text); setQueuedMessages(queuedMessagesRef.current); }} onSteer={(id) => { queuedMessagesRef.current = steerQueuedAgentMessage(queuedMessagesRef.current, id); setQueuedMessages(queuedMessagesRef.current); if (runningRef.current) abort.current?.abort(); else { const [next, ...remaining] = queuedMessagesRef.current; if (next) { queuedMessagesRef.current = remaining; setQueuedMessages(remaining); void send(next.text, next); } } }} />}
			<McpPendingServers servers={temporaryMcp} busy={savingMcp || busy} onSave={(server, always) => void saveTemporaryMcp(server, always)} onRemove={(server) => setTemporaryMcp(temporaryMcpRef.current.filter((item) => item.id !== server.id))} />
			<ChatFileChips files={files} onRemove={(name) => setFiles(filesRef.current.filter((file) => file.name !== name))} />
			<form className="relative mx-auto w-full max-w-3xl pb-2 px-3" onSubmit={(event) => { event.preventDefault(); void submitMessage(input); }}><textarea ref={inputRef} rows={1} className={cn("block w-full resize-none rounded-4xl pr-14 outline-none focus:border-line-strong disabled:opacity-50", page ? "border border-line bg-surface dark:bg-neutral-50 py-3.5 pl-14 text-base leading-6 shadow-xl shadow-neutral-200/70 dark:shadow-black/15" : "bg-blue-100/40 py-3 pl-12 text-sm leading-5")} value={input} onChange={(event) => setInput(event.target.value)} onKeyDown={(event) => { if (!shouldSubmitAgentInput(event)) return; event.preventDefault(); if ((input.trim() || files.length) && settings && providerConfigured && !loadingConversation) event.currentTarget.form?.requestSubmit(); }} placeholder={t("agent.panel.promptPlaceholder")} name="message" disabled={!settings || !providerConfigured || loadingConversation} />
				<Input ref={fileInputRef} type="file" multiple accept={CHAT_FILE_ACCEPT} className="hidden" onChange={(event) => { const picked = Array.from(event.target.files ?? []); event.target.value = ""; if (picked.length) void attachFiles(picked); }} />
				<div className={cn("absolute flex", page ? "bottom-4.75 left-6" : "bottom-3.5 left-5")}>
					<Tooltip label={t("agent.files.attach")}><IconButton className="p-1.5" aria-label={t("agent.files.attach")} disabled={!settings || !providerConfigured || loadingConversation} onClick={() => fileInputRef.current?.click()}><Plus size={18} /></IconButton></Tooltip>
				</div>
				<div className={cn("absolute right-5 flex", page ? "bottom-4.75" : "bottom-3.5")}>
					{busy ? <Tooltip label={t("agent.panel.stop")}><Button type="button" variant="ghost" size="sm" onClick={() => abort.current?.abort()} className="bg-neutral-500/10 text-neutral-500 rounded-full" aria-label={t("agent.panel.stop")}><Pause size={16} /></Button></Tooltip> : <Tooltip label={t("agent.panel.send")}><Button type="submit" variant="ghost" size="sm" disabled={(!input.trim() && !files.length) || !settings || !providerConfigured || loadingConversation} aria-label={t("agent.panel.send")}><Send size={page ? 20 : 18} /></Button></Tooltip>}
				</div>
			</form>
			</div>
		</>}
		{/* In the panel the settings replace the chat; on the page they open over it. */}
		{view === "settings" && !collapsed && (page ? <Dialog open onOpenChange={(next) => { if (!next) setView("chat"); }}>
			<DialogContent aria-describedby={undefined}>
				<DialogTitle>{t("agent.panel.settings")}</DialogTitle>
				{error && <p role="alert" className="break-words text-sm text-danger">{error}</p>}
				<div className="space-y-4 text-sm">{settingsForm}</div>
			</DialogContent>
		</Dialog> : <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-4 text-sm">{settingsForm}</div>)}
		{draftReview && <SendReview approvalId={draftReview.approvalId} snapshot={draftReview.snapshot} onClose={() => setDraftReview(null)} onSent={() => { setMessages((current) => markAgentDraftSent(current, draftReview.draftId)); setDraftReview(null); void refresh(); }} />}
	</section>;
}
