import { appRoute } from "@/plugins/app-routes";

export const GET = appRoute("app-email", "messages/[messageId]/labels", "GET");
export const PUT = appRoute("app-email", "messages/[messageId]/labels", "PUT");
