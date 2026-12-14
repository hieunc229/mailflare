import { appRoute } from "@/plugins/app-routes";

export const PATCH = appRoute("email-notes", "messages/[messageId]/notes/[noteId]", "PATCH");
export const DELETE = appRoute("email-notes", "messages/[messageId]/notes/[noteId]", "DELETE");
