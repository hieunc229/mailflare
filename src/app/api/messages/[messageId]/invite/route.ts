import { appRoute } from "@/plugins/app-routes";

export const GET = appRoute("app-email", "messages/[messageId]/invite", "GET");
export const POST = appRoute("app-email", "messages/[messageId]/invite", "POST");
