import { hostAlias } from "./helpers/host-alias.mjs";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import test, { after } from "node:test";
import { build } from "esbuild";
import { JSDOM } from "jsdom";

const root = fileURLToPath(new URL("../", import.meta.url));
const temp = mkdtempSync(join(root, "node_modules", "mailflare-message-hover-actions-"));
after(() => rmSync(temp, { recursive: true, force: true }));

const dom = new JSDOM("<!doctype html><html><body></body></html>", {
	url: "https://mail.example/inbox",
	pretendToBeVisual: true,
});
for (const key of ["window", "document", "HTMLElement", "Element", "Node", "Event", "MouseEvent", "HTMLInputElement", "CustomEvent"]) {
	globalThis[key] = key === "window" ? dom.window : dom.window[key];
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver = class {
	observe() {}
	disconnect() {}
};
globalThis.requestAnimationFrame = dom.window.requestAnimationFrame.bind(dom.window);
globalThis.cancelAnimationFrame = dom.window.cancelAnimationFrame.bind(dom.window);
globalThis.localStorage = dom.window.localStorage;
globalThis.sessionStorage = dom.window.sessionStorage;

const languageStub = `
export function useLanguage() {
  return { t(key, vars) { globalThis.__translationVars?.push([key, vars]); return key; } };
}
`;

const uiStub = `
import React from "react";
export const Button = React.forwardRef(function Button({ children, variant, size, className, ...props }, ref) {
  return React.createElement("button", { ref, className, ...props }, children);
});
export function Tooltip({ children }) { return children; }
export function Dialog({ open, children }) {
  return open ? React.createElement("div", { "data-testid": "snooze-dialog" }, children) : null;
}
export function DialogContent({ children }) { return React.createElement("div", null, children); }
export function DialogHeader({ children }) { return React.createElement("div", null, children); }
export function DialogDescription({ children }) { return React.createElement("div", null, children); }
export function DialogTitle({ children }) { return React.createElement("h2", null, children); }
export function Input(props) { return React.createElement("input", props); }
export function Skeleton(props) { return React.createElement("div", props); }
export function Checkbox({ className, ...props }) { return React.createElement("input", { type: "checkbox", className, ...props }); }
export async function confirmDestructive(message) {
  globalThis.__confirmations?.push(message);
  return globalThis.__confirmDestructive === true;
}
export async function alertDialog() {}
`;

const iconStub = `
import React from "react";
function Icon(props) { return React.createElement("span", { "aria-hidden": "true", ...props }); }
export const Archive = Icon;
export const ArchiveRestore = Icon;
export const CalendarClock = Icon;
export const Calendar04 = Icon;
export const ChevronLeft = Icon;
export const ChevronRight = Icon;
export const Clock = Icon;
export const Folder = Icon;
export const ListFilter = Icon;
export const Mail = Icon;
export const MailOpen = Icon;
export const MailCheck = Icon;
export const MoreVertical = Icon;
export const Send = Icon;
export const ShieldAlert = Icon;
export const ShieldCheck = Icon;
export const Star = Icon;
export const Trash2 = Icon;
export const Tag = Icon;
export const Inbox = Icon;
export const Undo2 = Icon;
`;

const rowActionsUtilsStub = `
export function isMessageSnoozed(value) {
  return !!value && new Date(value) > new Date();
}
export function getSnoozePresets() {
  return [{ labelKey: "snooze.tomorrow", value: "2026-10-02T09:00" }];
}
export async function snoozeMessage(messageId, snoozedUntil) {
  globalThis.__snoozeCalls.push({ messageId, snoozedUntil });
}
export async function unsnoozeMessage(messageId) {
  globalThis.__unsnoozeCalls.push(messageId);
}
`;

const actionMenuStub = `
import React from "react";
export function MessageActionMenu({ label, trigger, children }) {
  return React.createElement("div", { "data-testid": "action-menu", "data-label": label },
    trigger,
    React.createElement("div", { "data-testid": "action-menu-items" }, children),
  );
}
export function MessageActionMenuItem({ children, onSelect, disabled, destructive }) {
  return React.createElement("button", {
    type: "button",
    onClick: onSelect,
    disabled,
    "data-destructive": String(!!destructive),
  }, children);
}
export function MessageActionMenuSeparator() { return null; }
export function MessageActionMenuLabel({ children }) { return React.createElement("div", null, children); }
`;

await build({
	stdin: {
		contents: `
			export { MessageListRowActions } from "./packages/plugin-app-email/src/system/components/messages/message-list-row-actions.tsx";
		`,
		resolveDir: root,
		sourcefile: "message-row-actions-entry.tsx",
		loader: "tsx",
	},
	outfile: join(temp, "row-actions.mjs"),
	bundle: true,
	platform: "browser",
	format: "esm",
	jsx: "automatic",
	packages: "external",
	alias: { "@": join(root, "src") },
	plugins: [hostAlias, {
		name: "message-row-actions-stubs",
		setup(b) {
			b.onResolve({ filter: /.*/ }, (args) => {
				if (args.path.startsWith("@/components/ui/")) return { path: "ui", namespace: "test-stub" };
				if (args.path === "@/components/language-provider") return { path: "language", namespace: "test-stub" };
				if (args.path === "@/components/icons") return { path: "icons", namespace: "test-stub" };
				if (/(^|\/)message-actions\/action-menu$/.test(args.path)) return { path: "action-menu", namespace: "test-stub" };
				if (args.path === "@/lib/time/utils") return { path: "time", namespace: "test-stub" };
				if (args.path === "./message-list-row-actions-utils") return { path: "row-actions-utils", namespace: "test-stub" };
				if (args.path === "./unsubscribe-button") return { path: "unsubscribe", namespace: "test-stub" };
				return undefined;
			});
			b.onLoad({ filter: /.*/, namespace: "test-stub" }, (args) => {
				if (args.path === "ui") return { contents: uiStub, loader: "tsx", resolveDir: root };
				if (args.path === "language") return { contents: languageStub, loader: "tsx", resolveDir: root };
				if (args.path === "icons") return { contents: iconStub, loader: "tsx", resolveDir: root };
				if (args.path === "action-menu") return { contents: actionMenuStub, loader: "tsx", resolveDir: root };
				if (args.path === "time") return { contents: `export function getUserTimeZone() { return "UTC"; }`, loader: "tsx", resolveDir: root };
				if (args.path === "row-actions-utils") return { contents: rowActionsUtilsStub, loader: "tsx", resolveDir: root };
				if (args.path === "unsubscribe") return {
					contents: `
						import React from "react";
						export function MessageUnsubscribeButton({ messageId, iconOnly }) {
							return React.createElement("button", {
								"aria-label": "actions.unsubscribe",
								"data-message-id": messageId,
								"data-icon-only": String(!!iconOnly),
							}, "unsubscribe");
						}
					`,
					loader: "tsx",
					resolveDir: root,
				};
				return undefined;
			});
		},
	}],
	logLevel: "silent",
});

const { createElement, act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { MessageListRowActions } = await import(pathToFileURL(join(temp, "row-actions.mjs")).href);

function message(overrides = {}) {
	return {
		id: "m1",
		userId: "user-1",
		mailboxId: "mailbox-1",
		folderId: null,
		direction: "inbound",
		providerMessageId: null,
		fromAddr: "sender@example.net",
		toAddr: "tester@example.com",
		ccAddr: null,
		bccAddr: null,
		fromContactName: "Sender",
		subject: "Subject",
		snippet: "Preview",
		status: "received",
		read: false,
		starred: false,
		threadId: null,
		createdAt: "2026-10-01T10:00:00.000Z",
		hasUnsubscribe: false,
		snoozedUntil: null,
		...overrides,
	};
}

async function renderActions(props) {
	const container = document.createElement("div");
	container.className = "group relative";
	document.body.appendChild(container);
	const reactRoot = createRoot(container);
	await act(async () => {
		reactRoot.render(createElement(MessageListRowActions, props));
	});
	return {
		container,
		async rerender(nextProps) {
			await act(async () => {
				reactRoot.render(createElement(MessageListRowActions, nextProps));
			});
		},
		async cleanup() {
			await act(async () => reactRoot.unmount());
			container.remove();
		},
	};
}

function button(container, label) {
	const match = container.querySelector(`button[aria-label="${label}"]`);
	assert.ok(match, `expected a ${label} action`);
	return match;
}

function menuItem(container, label) {
	const items = [...container.querySelectorAll('[data-testid="action-menu-items"] button')];
	const match = items.find((item) => item.textContent.includes(label));
	assert.ok(match, `expected a ${label} overflow action`);
	return match;
}

test("the compact rail keeps a small primary set and reaches the rest from overflow", async (t) => {
	const actions = [];
	const { container, rerender, cleanup } = await renderActions({
		message: message({ hasUnsubscribe: true }),
		onAction: async (action) => { actions.push(action); },
		compact: true,
		active: true,
	});
	t.after(cleanup);

	const rail = container.querySelector("div.absolute");
	assert.ok(rail, "the action rail is absolute inside the row");
	assert.match(rail.className, /(^|\s)bg-\(--row-bg\)(\s|$)/, "the rail takes the surface of its row");
	assert.match(rail.className, /(^|\s)bottom-0(\s|$)/, "the rail sits in the corner instead of spanning the row");
	assert.match(rail.className, /has-\[\[data-state=open\]\]:opacity-100/, "the pill stays visible while the overflow menu is open");
	assert.doesNotMatch(rail.className, /(^|\s)inset-y-0(\s|$)/, "the rail has no full-height dead click area");
	assert.equal(container.querySelector('[aria-label="actions.unsubscribe"]')?.dataset.iconOnly, "true", "the unsubscribe action is icon-sized in the compact rail");

	assert.ok(button(container, "common.archive"), "archive stays a direct primary action");
	assert.ok(button(container, "common.moreActions"), "the overflow trigger is discoverable");
	assert.equal(container.querySelector('button[aria-label="common.trash"]'), null, "destructive trash is not under the row open area");
	assert.equal(container.querySelector('button[aria-label="common.markRead"]'), null, "read is in overflow");
	assert.equal(container.querySelector('button[aria-label="common.snooze"]'), null, "snooze is in overflow");
	assert.equal(menuItem(container, "common.trash").dataset.destructive, "true");

	await act(async () => button(container, "common.archive").click());
	await act(async () => menuItem(container, "common.markRead").click());
	await act(async () => menuItem(container, "common.trash").click());
	assert.deepEqual(actions, ["archive", "read", "trash"]);

	await rerender({
		message: message({ read: true }),
		onAction: async (action) => { actions.push(action); },
		compact: true,
		active: false,
	});
	assert.match(container.querySelector("div.absolute").className, /(^|\s)bg-\(--row-bg\)(\s|$)/);
	assert.ok(menuItem(container, "common.markUnread"), "the overflow action follows the current read state");
});

test("folder views make the action that leaves the folder primary", async (t) => {
	const actions = [];
	const props = {
		message: message(),
		onAction: async (action) => { actions.push(action); },
		compact: true,
	};
	const { container, rerender, cleanup } = await renderActions({ ...props, folder: "archived" });
	t.after(cleanup);

	assert.ok(button(container, "common.unarchive"), "archived mail offers unarchive as the primary action");
	assert.equal(container.querySelector('button[aria-label="common.trash"]'), null, "trash stays in the compact overflow");
	assert.equal(container.querySelector('button[aria-label="common.snooze"]'), null, "archived mail cannot be snoozed");
	assert.ok(menuItem(container, "common.markRead"));
	assert.equal([...container.querySelectorAll('[data-testid="action-menu-items"] button')].some((item) => item.textContent.includes("common.snooze")), false);
	await act(async () => button(container, "common.unarchive").click());

	await rerender({ ...props, folder: "spam" });
	assert.ok(button(container, "common.notSpam"), "spam offers not spam as the primary action");
	assert.ok(menuItem(container, "common.deleteForever"), "spam can delete forever from the overflow");
	assert.equal(container.querySelector('button[aria-label="common.markRead"]'), null, "read is not relevant in spam");
	assert.equal([...container.querySelectorAll('[data-testid="action-menu-items"] button')].some((item) => item.textContent.includes("common.trash")), false);
	await act(async () => button(container, "common.notSpam").click());

	await rerender({ ...props, folder: "trash" });
	assert.ok(button(container, "common.restore"), "trash offers restore as the primary action");
	assert.ok(menuItem(container, "common.deleteForever"), "trash can delete forever from the overflow");
	assert.equal(container.querySelector('button[aria-label="common.markRead"]'), null, "read is not relevant in trash");
	await act(async () => button(container, "common.restore").click());

	await rerender({ ...props, folder: "inbox", folderId: "folder-1" });
	assert.ok(button(container, "common.archive"), "custom folders archive the message out of the folder");
	assert.equal([...container.querySelectorAll('[data-testid="action-menu-items"] button')].some((item) => item.textContent.includes("common.snooze")), false, "custom folders do not offer snooze");
	await act(async () => button(container, "common.archive").click());

	assert.deepEqual(actions, ["inbox", "inbox", "inbox", "archive"]);
});

test("the snoozed folder offers unsnooze as its primary action", async (t) => {
	globalThis.__unsnoozeCalls = [];
	const changes = [];
	const { container, cleanup } = await renderActions({
		message: message({ snoozedUntil: "2099-01-01T00:00:00.000Z" }),
		folder: "snoozed",
		onAction: async () => {},
		compact: true,
		onSnoozeChange: (messageId, snoozed) => changes.push([messageId, snoozed]),
	});
	t.after(cleanup);

	assert.ok(button(container, "common.unsnooze"), "snoozed mail offers unsnooze as the primary action");
	assert.equal(container.querySelector('button[aria-label="common.archive"]'), null, "archive stays in the compact overflow");
	await act(async () => {
		button(container, "common.unsnooze").click();
		await new Promise((resolve) => setTimeout(resolve, 0));
	});
	assert.deepEqual(globalThis.__unsnoozeCalls, ["m1"]);
	assert.deepEqual(changes, [["m1", false]], "the list is told the row may leave");
});

test("the expanded rail follows the same folder actions", async (t) => {
	const actions = [];
	const { container, rerender, cleanup } = await renderActions({
		message: message(),
		folder: "archived",
		onAction: async (action) => { actions.push(action); },
	});
	t.after(cleanup);

	assert.ok(button(container, "common.unarchive"), "the expanded rail offers unarchive");
	assert.ok(button(container, "common.trash"), "archived mail can still be trashed");
	assert.ok(button(container, "common.markRead"), "archived mail can still be marked read");
	assert.equal(container.querySelector('button[aria-label="common.snooze"]'), null, "no snooze for archived mail");
	await act(async () => button(container, "common.unarchive").click());

	await rerender({
		message: message(),
		folder: "trash",
		onAction: async (action) => { actions.push(action); },
	});
	assert.ok(button(container, "common.restore"), "the expanded rail offers restore");
	assert.ok(button(container, "common.deleteForever"), "the expanded rail offers delete forever");
	assert.equal(container.querySelector('button[aria-label="common.trash"]'), null, "trash is not offered twice");
	assert.equal(container.querySelector('button[aria-label="common.markRead"]'), null, "no read action in trash");

	assert.deepEqual(actions, ["inbox"]);
});

test("delete forever confirms only the thread members in this folder", async (t) => {
	globalThis.__confirmations = [];
	globalThis.__translationVars = [];
	globalThis.__confirmDestructive = true;
	const actions = [];
	const { container, cleanup } = await renderActions({
		message: message({ status: "trash", threadCount: 4, threadMessageIds: ["m1", "m2"] }),
		folder: "trash",
		onAction: async (action) => { actions.push(action); },
		compact: true,
	});
	t.after(() => {
		globalThis.__confirmDestructive = false;
		cleanup();
	});

	await act(async () => {
		menuItem(container, "common.deleteForever").click();
		await new Promise((resolve) => setTimeout(resolve, 0));
	});

	assert.deepEqual(globalThis.__confirmations, ["delete.confirm"]);
	assert.deepEqual(
		globalThis.__translationVars.find(([key]) => key === "delete.confirm")?.[1],
		{ count: 2 },
		"the confirmation describes the two in-folder rows, not the four-message thread",
	);
	assert.deepEqual(actions, ["delete"]);
});

test("snoozing and unsnoozing notify the list only after the API succeeds", async (t) => {
	globalThis.__snoozeCalls = [];
	globalThis.__unsnoozeCalls = [];
	const changes = [];
	const props = {
		message: message(),
		onAction: async () => {},
		compact: true,
		onSnoozeChange: (messageId, snoozed) => changes.push([messageId, snoozed]),
	};
	const { container, rerender, cleanup } = await renderActions(props);
	t.after(cleanup);

	await act(async () => menuItem(container, "common.snooze").click());
	const dialog = container.querySelector('[data-testid="snooze-dialog"]');
	assert.ok(dialog, "the snooze dialog opens from the compact row");
	await act(async () => {
		[...dialog.querySelectorAll("button")].at(-1).click();
		await new Promise((resolve) => setTimeout(resolve, 0));
	});

	assert.deepEqual(globalThis.__snoozeCalls, [{ messageId: "m1", snoozedUntil: "2026-10-02T09:00" }]);
	assert.deepEqual(changes, [["m1", true]], "a successful snooze tells the list the row may leave");

	await rerender({
		...props,
		message: message({ snoozedUntil: "2099-01-01T00:00:00.000Z" }),
	});
	await act(async () => {
		menuItem(container, "common.unsnooze").click();
		await new Promise((resolve) => setTimeout(resolve, 0));
	});
	assert.deepEqual(globalThis.__unsnoozeCalls, ["m1"]);
	assert.deepEqual(changes, [["m1", true], ["m1", false]], "a successful unsnooze tells the list the row may leave");
});

const pageMocks = new Map([
	["next/navigation", `
import React from "react";
export function useRouter() {
  return { push(path) { globalThis.__pushedPaths.push(path); }, prefetch() {}, refresh() {} };
}
export function usePathname() { return "/inbox"; }
`],
	["next/link", `
import React from "react";
export default function Link({ href, children, ...props }) {
  return React.createElement("a", { href, ...props }, children);
}
`],
	["@/components/language-provider", languageStub],
	["@/components/mail-search/mail-search-context", `
export function useMailSearch() { return { query: "" }; }
`],
	["@/components/mailbox-provider", `
export function useSelectedMailbox() {
  return {
    selectedMailbox: {
      id: "mailbox-1",
      localPart: "tester",
      hostname: "example.com",
      displayName: "Tester",
      senderAddresses: ["tester@example.com"],
    },
    isLoading: false,
    mailboxes: [],
  };
}
`],
	["@/components/page-loading", `export function usePageLoading() {}`],
	["@/components/sidebar-mobile-utils", `
export function useIsMobile() { return globalThis.__isMobile === true; }
export function useIsDesktop() { return globalThis.__isDesktop !== false; }
export function useHasHover() { return globalThis.__hasHover !== false; }
`],
	["@/hooks/use-message-counts", `
export function useMessageCounts() {
  return {
    counts: {
      folders: { inbox: { total: 2, unread: 2 }, snoozed: { total: 1, unread: 0 }, starred: { total: 1, unread: 1 } },
      customFolders: {},
      mailboxes: [],
    },
  };
}
`],
	["./packages/plugin-app-email/src/system/hooks/use-messages", `
export function useMessages() {
  return {
    messages: globalThis.__testMessages,
    isLoading: false,
    total: globalThis.__testMessages.length,
    limit: 25,
    updateMessages() {},
  };
}
`],
	// Pulls in the plugin UI barrel (and with it the whole design system), which a list test has no use for.
	["./packages/plugin-app-email/src/system/plugins/list-indicators", `export function PluginListIndicators() { return null; }`],
	["./packages/plugin-app-email/src/system/components/follow-ups/due-follow-ups", `export function DueFollowUps() { return null; }`],
	["@/components/messages/use-conversation-view", `export function useConversationView() { return [globalThis.__grouped === true, () => {}]; }`],
	["@/components/messages/message-open-status", `
export function OpenedIndicator() { return null; }
`],
	["./packages/plugin-app-email/src/system/components/messages/message-notes-popover", `
export function MessageNotesPopover() { return null; }
export function NoteBadge() { return null; }
`],
	["./packages/plugin-app-email/src/system/components/messages/bulk-message-toolbar", `export function BulkMessageToolbar() { return null; }`],
	["./packages/plugin-app-email/src/system/components/messages/message-list-refresh-button", `export function MessageListRefreshButton() { return null; }`],
	["./packages/plugin-app-email/src/system/components/messages/message-list-row-actions", `
import React from "react";
export function MessageListRowActions({ message, onAction, onSnoozeChange, compact, active }) {
  globalThis.__rowSnoozeCallbacks[message.id] = onSnoozeChange;
  return React.createElement("div", {
    "data-testid": "row-actions",
    "data-message-id": message.id,
    "data-compact": String(!!compact),
    "data-active": String(!!active),
  },
    React.createElement("button", { "aria-label": "stub-archive", onClick: () => { void onAction("archive"); } }),
    React.createElement("button", { "aria-label": "stub-read", onClick: () => { void onAction("read"); } }),
    React.createElement("button", { "aria-label": "stub-inbox", onClick: () => { void onAction("inbox"); } }),
    React.createElement("button", { "aria-label": "stub-delete", onClick: () => { void onAction("delete"); } }),
    React.createElement("button", { "aria-label": "stub-snooze", onClick: () => onSnoozeChange?.(message.id, true) }),
    React.createElement("button", { "aria-label": "stub-unsnooze", onClick: () => onSnoozeChange?.(message.id, false) }),
  );
}
`],
	["./packages/plugin-app-email/src/system/components/messages/message-navigation", `
export function useMessageNavigation() {
  return { onNavigate() {}, prefetch() {}, prefetchNow() {}, cancelPrefetch() {} };
}
`],
	["./packages/plugin-app-email/src/system/components/messages/message-detail-navigation-utils", `export function rememberOpenedUnreadMessage() {}`],
	["./packages/plugin-app-email/src/system/components/messages/swipeable-row", `
export function SwipeableRow({ children }) { return children; }
`],
]);

const relativeMocks = new Map([
	["./bulk-message-toolbar", "./packages/plugin-app-email/src/system/components/messages/bulk-message-toolbar"],
	["./message-detail-navigation-utils", "./packages/plugin-app-email/src/system/components/messages/message-detail-navigation-utils"],
	["./message-list-refresh-button", "./packages/plugin-app-email/src/system/components/messages/message-list-refresh-button"],
	["./message-list-row-actions", "./packages/plugin-app-email/src/system/components/messages/message-list-row-actions"],
	["./message-navigation", "./packages/plugin-app-email/src/system/components/messages/message-navigation"],
	["./message-notes-popover", "./packages/plugin-app-email/src/system/components/messages/message-notes-popover"],
	["./message-open-status", "@/components/messages/message-open-status"],
	["./swipeable-row", "./packages/plugin-app-email/src/system/components/messages/swipeable-row"],
	["./use-conversation-view", "@/components/messages/use-conversation-view"],
]);

await build({
	stdin: {
		contents: `
			import React from "react";
			import { MessageFolderPage } from "./packages/plugin-app-email/src/system/components/messages/message-folder-page.tsx";
			import { inboxFolderConfig, snoozedFolderConfig, starredFolderConfig, archivedFolderConfig, spamFolderConfig, trashFolderConfig, sentFolderConfig } from "./packages/plugin-app-email/src/system/components/messages/message-folder-configs.ts";
			export { MessageFolderPage, inboxFolderConfig, snoozedFolderConfig, starredFolderConfig, archivedFolderConfig, spamFolderConfig, trashFolderConfig, sentFolderConfig };
		`,
		resolveDir: root,
		sourcefile: "message-folder-hover-actions-entry.tsx",
		loader: "tsx",
	},
	outfile: join(temp, "folder-page.mjs"),
	bundle: true,
	platform: "browser",
	format: "esm",
	jsx: "automatic",
	packages: "external",
	alias: { "@": join(root, "src") },
	plugins: [hostAlias, {
		name: "message-folder-hover-actions-stubs",
		setup(b) {
			b.onResolve({ filter: /.*/ }, (args) => {
				// A relative import is matched by the file it names, so moving a module only needs its mock key to move too.
				const named = args.path.startsWith(".") ? `./${relative(root, join(args.resolveDir, args.path)).split(sep).join("/")}` : null;
				const mockPath = pageMocks.has(args.path) ? args.path : named && pageMocks.has(named) ? named : relativeMocks.get(args.path);
				if (mockPath) return { path: mockPath, namespace: "test-stub" };
				if (args.path.startsWith("@/components/ui/")) return { path: "ui", namespace: "test-stub" };
				if (args.path === "@/components/icons") return { path: "icons", namespace: "test-stub" };
				return undefined;
			});
			b.onLoad({ filter: /.*/, namespace: "test-stub" }, (args) => {
				if (args.path === "ui") return { contents: uiStub, loader: "tsx", resolveDir: root };
				if (args.path === "icons") return { contents: iconStub, loader: "tsx", resolveDir: root };
				return { contents: pageMocks.get(args.path), loader: "tsx", resolveDir: root };
			});
		},
	}],
	logLevel: "silent",
});

const { MessageFolderPage, inboxFolderConfig, snoozedFolderConfig, starredFolderConfig, archivedFolderConfig, spamFolderConfig, trashFolderConfig, sentFolderConfig } = await import(pathToFileURL(join(temp, "folder-page.mjs")).href);

function listMessage(id, overrides = {}) {
	return {
		id,
		userId: "user-1",
		mailboxId: "mailbox-1",
		folderId: null,
		direction: "inbound",
		providerMessageId: null,
		fromAddr: "sender@example.net",
		toAddr: "tester@example.com",
		ccAddr: null,
		bccAddr: null,
		fromContactName: "Sender",
		subject: `Subject ${id}`,
		snippet: "Preview",
		status: "received",
		read: false,
		starred: false,
		threadId: null,
		createdAt: "2026-10-01T10:00:00.000Z",
		...overrides,
	};
}

function setCurrentRoute(config, selectedMessageId) {
	const path = selectedMessageId ? `${config.hrefPrefix}/${selectedMessageId}` : config.hrefPrefix;
	window.history.replaceState({}, "", path);
}

function jsonResponse(body) {
	return new Response(JSON.stringify(body), {
		status: 200,
		headers: { "Content-Type": "application/json" },
	});
}

/**
 * The action client moved from /api/messages/bulk to /api/messages/actions in
 * the undo branch. Answer both shapes so this harness stays branch-independent.
 */
function actionApiResponse(input, init) {
	let body = {};
	try {
		body = JSON.parse(String(init?.body ?? "{}"));
	} catch {
		body = {};
	}
	const url = typeof input === "string" ? input : input.url;
	if (url.includes("/api/messages/actions")) {
		if (body.op === "undo") return jsonResponse({ ok: true, action: body.action ?? "archive", restored: [], skipped: [] });
		return jsonResponse({ ok: true, action: body.action ?? "archive", applied: [], skipped: [] });
	}
	return jsonResponse({ ok: true });
}

async function renderFolderPage({ config = inboxFolderConfig, selectedMessageId, messages, desktop = true, mobile = false, hover = true, grouped = false } = {}) {
	globalThis.__isDesktop = desktop;
	globalThis.__isMobile = mobile;
	globalThis.__hasHover = hover;
	globalThis.__grouped = grouped;
	globalThis.__testMessages = messages ?? [listMessage("m1"), listMessage("m2")];
	globalThis.__pushedPaths = [];
	globalThis.__rowSnoozeCallbacks = {};
	globalThis.__deferredAction = null;
	globalThis.fetch = async (input, init) => {
		if (globalThis.__deferredAction) await globalThis.__deferredAction.promise;
		return actionApiResponse(input, init);
	};

	const container = document.createElement("div");
	document.body.appendChild(container);
	const reactRoot = createRoot(container);
	setCurrentRoute(config, selectedMessageId);
	await act(async () => {
		reactRoot.render(createElement(MessageFolderPage, {
			config,
			compact: true,
			selectedMessageId,
		}));
	});
	return {
		container,
		async rerender(nextSelectedMessageId) {
			setCurrentRoute(config, nextSelectedMessageId);
			await act(async () => {
				reactRoot.render(createElement(MessageFolderPage, {
					config,
					compact: true,
					selectedMessageId: nextSelectedMessageId,
				}));
			});
		},
		async cleanup() {
			await act(async () => reactRoot.unmount());
			container.remove();
		},
	};
}

function deferredAction() {
	let resolve;
	const promise = new Promise((next) => { resolve = next; });
	return { promise, resolve };
}

function rowActions(container, messageId) {
	return container.querySelector(`[data-testid="row-actions"][data-message-id="${messageId}"]`);
}

test("the compact list exposes actions only beside an open desktop reader", async (t) => {
	const open = await renderFolderPage({ selectedMessageId: "m1" });
	t.after(open.cleanup);
	const activeActions = rowActions(open.container, "m1");
	assert.ok(activeActions, "the open row keeps its hover actions in the split list");
	assert.equal(activeActions.dataset.compact, "true");
	assert.ok(rowActions(open.container, "m2"), "every eligible row can be acted on from the list");
	assert.match(
		rowActions(open.container, "m2").parentElement.className,
		/focus-within:\[--row-bg:var\(--color-neutral-50\)\]/,
		"keyboard focus uses the same row surface as the rail",
	);

	const coarse = await renderFolderPage({ selectedMessageId: "m1", hover: false });
	t.after(coarse.cleanup);
	assert.equal(rowActions(coarse.container, "m1"), null, "wide touch screens get no invisible hover-only rail");

	const mobile = await renderFolderPage({ selectedMessageId: "m1", desktop: false, mobile: true, hover: false });
	t.after(mobile.cleanup);
	assert.equal(rowActions(mobile.container, "m1"), null, "mobile keeps its swipe-only rows");

	const starred = await renderFolderPage({ config: starredFolderConfig, selectedMessageId: "m1" });
	t.after(starred.cleanup);
	assert.equal(rowActions(starred.container, "m1"), null, "mixed views keep no ambiguous folder action");

	for (const config of [archivedFolderConfig, spamFolderConfig, trashFolderConfig]) {
		const folder = await renderFolderPage({
			config,
			selectedMessageId: "m1",
			messages: [listMessage("m1", { status: config.folder })],
		});
		t.after(folder.cleanup);
		assert.ok(rowActions(folder.container, "m1"), `${config.folder} rows get the action that leaves the folder`);
	}

	const customConfig = { ...inboxFolderConfig, folderId: "folder-1", hrefPrefix: "/folders/folder-1", title: "Projects" };
	const custom = await renderFolderPage({ config: customConfig, selectedMessageId: "m1" });
	t.after(custom.cleanup);
	assert.ok(rowActions(custom.container, "m1"), "custom folders get the action that leaves the folder");

	const sent = await renderFolderPage({
		config: sentFolderConfig,
		selectedMessageId: "m1",
		messages: [listMessage("m1", { direction: "outbound", status: "sent" })],
	});
	t.after(sent.cleanup);
	assert.equal(rowActions(sent.container, "m1"), null, "sent keeps no folder action");

	const outbound = await renderFolderPage({
		selectedMessageId: "m1",
		messages: [listMessage("m1", { direction: "outbound" })],
	});
	t.after(outbound.cleanup);
	assert.equal(rowActions(outbound.container, "m1"), null, "direction eligibility stays unchanged");
});

test("restoring or unarchiving the open message returns to its list", async (t) => {
	const archived = await renderFolderPage({
		config: archivedFolderConfig,
		selectedMessageId: "m1",
		messages: [listMessage("m1", { status: "archived" })],
	});
	t.after(archived.cleanup);
	await act(async () => {
		archived.container.querySelector('[data-message-id="m1"] [aria-label="stub-inbox"]').click();
		await new Promise((resolve) => setTimeout(resolve, 0));
	});
	assert.deepEqual(globalThis.__pushedPaths, ["/archived"]);

	const spam = await renderFolderPage({
		config: spamFolderConfig,
		selectedMessageId: "m1",
		messages: [listMessage("m1", { status: "spam" })],
	});
	t.after(spam.cleanup);
	await act(async () => {
		spam.container.querySelector('[data-message-id="m1"] [aria-label="stub-inbox"]').click();
		await new Promise((resolve) => setTimeout(resolve, 0));
	});
	assert.deepEqual(globalThis.__pushedPaths, ["/spam"]);

	const trash = await renderFolderPage({
		config: trashFolderConfig,
		selectedMessageId: "m1",
		messages: [listMessage("m1", { status: "trash" })],
	});
	t.after(trash.cleanup);
	await act(async () => {
		trash.container.querySelector('[data-message-id="m1"] [aria-label="stub-inbox"]').click();
		await new Promise((resolve) => setTimeout(resolve, 0));
	});
	assert.deepEqual(globalThis.__pushedPaths, ["/trash"]);

	const deleted = await renderFolderPage({
		config: trashFolderConfig,
		selectedMessageId: "m1",
		messages: [listMessage("m1", { status: "trash" })],
	});
	t.after(deleted.cleanup);
	await act(async () => {
		deleted.container.querySelector('[data-message-id="m1"] [aria-label="stub-delete"]').click();
		await new Promise((resolve) => setTimeout(resolve, 0));
	});
	assert.deepEqual(globalThis.__pushedPaths, ["/trash"], "deleting forever also closes the open message");

	const customConfig = { ...inboxFolderConfig, folderId: "folder-1", hrefPrefix: "/folders/folder-1", title: "Projects" };
	const custom = await renderFolderPage({ config: customConfig, selectedMessageId: "m1" });
	t.after(custom.cleanup);
	await act(async () => {
		custom.container.querySelector('[data-message-id="m1"] [aria-label="stub-inbox"]').click();
		await new Promise((resolve) => setTimeout(resolve, 0));
	});
	assert.deepEqual(globalThis.__pushedPaths, ["/folders/folder-1"]);
});

test("removing the open message from the folder returns to its list", async (t) => {
	const archive = await renderFolderPage({ selectedMessageId: "m1" });
	t.after(archive.cleanup);
	await act(async () => {
		archive.container.querySelector('[data-message-id="m1"] [aria-label="stub-archive"]').click();
		await new Promise((resolve) => setTimeout(resolve, 0));
	});
	assert.deepEqual(globalThis.__pushedPaths, ["/inbox"]);

	const read = await renderFolderPage({ selectedMessageId: "m1" });
	t.after(read.cleanup);
	await act(async () => {
		read.container.querySelector('[data-message-id="m1"] [aria-label="stub-read"]').click();
		await new Promise((resolve) => setTimeout(resolve, 0));
	});
	assert.deepEqual(globalThis.__pushedPaths, [], "read and unread leave the reader open");
});

test("a pending removal for A does not close B after navigating away", async (t) => {
	const page = await renderFolderPage({ selectedMessageId: "m1" });
	t.after(page.cleanup);
	const request = deferredAction();
	globalThis.__deferredAction = request;

	await act(async () => rowActions(page.container, "m1").querySelector('[aria-label="stub-archive"]').click());
	await page.rerender("m2");
	request.resolve();
	await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));

	assert.deepEqual(globalThis.__pushedPaths, [], "the reader that is open when the request finishes stays open");
});

test("a pending removal does not navigate after switching folders", async (t) => {
	const page = await renderFolderPage({ selectedMessageId: "m1" });
	t.after(page.cleanup);
	const request = deferredAction();
	globalThis.__deferredAction = request;

	await act(async () => rowActions(page.container, "m1").querySelector('[aria-label="stub-archive"]').click());
	window.history.replaceState({}, "", "/sent/m2");
	request.resolve();
	await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));

	assert.deepEqual(globalThis.__pushedPaths, [], "an old folder's pending action cannot move the current route");
});

test("a pending removal for the current reader still returns to the list", async (t) => {
	const page = await renderFolderPage({ selectedMessageId: "m1" });
	t.after(page.cleanup);
	const request = deferredAction();
	globalThis.__deferredAction = request;

	await act(async () => rowActions(page.container, "m1").querySelector('[aria-label="stub-archive"]').click());
	request.resolve();
	await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));

	assert.deepEqual(globalThis.__pushedPaths, ["/inbox"]);
});

test("delayed snooze callbacks check the reader that is open when they resolve", async (t) => {
	const inbox = await renderFolderPage({ selectedMessageId: "m1" });
	t.after(inbox.cleanup);
	const staleInboxSnooze = globalThis.__rowSnoozeCallbacks.m1;
	await inbox.rerender("m2");
	await act(async () => staleInboxSnooze("m1", true));
	assert.deepEqual(globalThis.__pushedPaths, [], "a snooze for the previous reader leaves the current reader open");

	await inbox.rerender("m1");
	const currentInboxSnooze = globalThis.__rowSnoozeCallbacks.m1;
	await act(async () => currentInboxSnooze("m1", true));
	assert.deepEqual(globalThis.__pushedPaths, ["/inbox"], "a snooze for the current reader still closes it");

	const snoozed = await renderFolderPage({
		config: snoozedFolderConfig,
		selectedMessageId: "m1",
		messages: [listMessage("m1", { snoozedUntil: "2099-01-01T00:00:00.000Z" })],
	});
	t.after(snoozed.cleanup);
	const staleUnsnooze = globalThis.__rowSnoozeCallbacks.m1;
	await snoozed.rerender("m2");
	await act(async () => staleUnsnooze("m1", false));
	assert.deepEqual(globalThis.__pushedPaths, [], "an unsnooze for the previous reader leaves the current reader open");

	await snoozed.rerender("m1");
	const currentUnsnooze = globalThis.__rowSnoozeCallbacks.m1;
	await act(async () => currentUnsnooze("m1", false));
	assert.deepEqual(globalThis.__pushedPaths, ["/snoozed"], "an unsnooze for the current reader still closes it");
});

test("archiving a conversation row closes the reader when the open message is in its thread", async (t) => {
	const page = await renderFolderPage({
		selectedMessageId: "m1-thread",
		grouped: true,
		messages: [listMessage("m1", { threadMessageIds: ["m1", "m1-thread"], threadCount: 2 })],
	});
	t.after(page.cleanup);

	await act(async () => {
		rowActions(page.container, "m1").querySelector('[aria-label="stub-archive"]').click();
		await new Promise((resolve) => setTimeout(resolve, 0));
	});
	assert.deepEqual(globalThis.__pushedPaths, ["/inbox"], "the whole row leaves the folder with the open thread member");
});

test("snooze changes close the reader only when the row leaves snoozed or inbox", async (t) => {
	const inbox = await renderFolderPage({ selectedMessageId: "m1" });
	t.after(inbox.cleanup);
	await act(async () => rowActions(inbox.container, "m1").querySelector('[aria-label="stub-snooze"]').click());
	assert.deepEqual(globalThis.__pushedPaths, ["/inbox"]);

	const snoozed = await renderFolderPage({
		config: snoozedFolderConfig,
		selectedMessageId: "m1",
		messages: [listMessage("m1", { snoozedUntil: "2099-01-01T00:00:00.000Z" })],
	});
	t.after(snoozed.cleanup);
	await act(async () => rowActions(snoozed.container, "m1").querySelector('[aria-label="stub-unsnooze"]').click());
	assert.deepEqual(globalThis.__pushedPaths, ["/snoozed"]);

	const custom = await renderFolderPage({
		config: { ...inboxFolderConfig, folderId: "folder-1", hrefPrefix: "/folders/folder-1" },
		selectedMessageId: "m1",
		messages: [listMessage("m1", { folderId: "folder-1" })],
	});
	t.after(custom.cleanup);
	await act(async () => rowActions(custom.container, "m1").querySelector('[aria-label="stub-snooze"]').click());
	assert.deepEqual(globalThis.__pushedPaths, [], "a custom folder keeps a snoozed row visible");
});
