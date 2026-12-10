import { appRoute } from "@/plugins/app-routes";

export const PATCH = appRoute("app-email", "messages/[messageId]/notes/[noteId]", "PATCH");
export const DELETE = appRoute("app-email", "messages/[messageId]/notes/[noteId]", "DELETE");
