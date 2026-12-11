import { appRoute } from "@/plugins/app-routes";

export const GET = appRoute("app-email", "messages/[messageId]/follow-up", "GET");
export const PUT = appRoute("app-email", "messages/[messageId]/follow-up", "PUT");
export const DELETE = appRoute("app-email", "messages/[messageId]/follow-up", "DELETE");
