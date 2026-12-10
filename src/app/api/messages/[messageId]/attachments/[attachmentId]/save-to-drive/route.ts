import { appRoute } from "@/plugins/app-routes";

export const GET = appRoute("app-drive", "messages/[messageId]/attachments/[attachmentId]/save-to-drive", "GET");
export const POST = appRoute("app-drive", "messages/[messageId]/attachments/[attachmentId]/save-to-drive", "POST");
