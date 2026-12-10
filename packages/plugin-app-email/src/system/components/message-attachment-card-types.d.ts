import type { TranslationKey } from "@mailflare/plugin-sdk/host/lib/i18n/types";
import type { MessageAttachment } from "../lib/email/reader/types";
import type { LucideIcon } from "@mailflare/plugin-sdk/host/components/icons";

export interface MessageAttachmentCardProps {
	attachment: MessageAttachment;
	messageId: string;
	onPreview: (attachment: MessageAttachment) => void;
}

export type AttachmentVisual = {
	icon: LucideIcon;
	iconClassName: string;
	labelKey: TranslationKey;
	thumbnail: "image" | "video" | null;
};
