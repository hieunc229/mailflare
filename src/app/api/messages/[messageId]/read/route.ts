import { appRoute } from "@/plugins/app-routes";

export const POST = appRoute("app-email", "messages/[messageId]/read", "POST");
