import { appRoute } from "@/plugins/app-routes";

export const POST = appRoute("app-email", "messages/[messageId]/snooze", "POST");
export const DELETE = appRoute("app-email", "messages/[messageId]/snooze", "DELETE");
