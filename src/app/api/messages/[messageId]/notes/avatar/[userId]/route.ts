import { appRoute } from "@/plugins/app-routes";

export const GET = appRoute("email-notes", "messages/[messageId]/notes/avatar/[userId]", "GET");
