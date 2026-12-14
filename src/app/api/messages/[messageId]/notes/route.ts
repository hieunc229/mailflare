import { appRoute } from "@/plugins/app-routes";

export const GET = appRoute("email-notes", "messages/[messageId]/notes", "GET");
export const POST = appRoute("email-notes", "messages/[messageId]/notes", "POST");
