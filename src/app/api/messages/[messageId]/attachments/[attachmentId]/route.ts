import { appRoute } from "@/plugins/app-routes";

export const GET = appRoute("app-email", "messages/[messageId]/attachments/[attachmentId]", "GET");
