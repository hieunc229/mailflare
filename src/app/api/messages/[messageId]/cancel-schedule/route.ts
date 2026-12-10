import { appRoute } from "@/plugins/app-routes";

export const POST = appRoute("app-email", "messages/[messageId]/cancel-schedule", "POST");
