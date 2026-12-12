import type { MailboxOption } from "./mailbox-provider";

export type MailboxSelectorUser = {
	id: string;
	email: string;
	name: string;
	role: "admin" | "user";
	hasAvatar: boolean;
	calendarEnabled: boolean;
	driveEnabled: boolean;
};

export type MailboxSelectorProps = {
	initialUser?: MailboxSelectorUser;
	/** Leaves out the apps menu, for a page that already lists the apps. */
	hideApps?: boolean;
};

export type AccountAvatarProps = {
	name: string;
	colorSeed?: string;
	hasAvatar?: boolean;
	avatarUrl?: string;
	size?: "small" | "large";
	/** Show a neutral person icon while the real mailbox identity is still loading. */
	placeholder?: boolean;
	onAvatarError?: () => void;
};

export type MailboxAccountRowProps = {
	mailbox: MailboxOption;
	unread: number;
	avatarUrl?: string;
	onSelect: () => void;
};

export type AppsMenuProps = {
	user: MailboxSelectorUser | null;
};
