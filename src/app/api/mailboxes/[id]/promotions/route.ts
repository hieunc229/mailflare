import { appRoute } from "@/plugins/app-routes";

export const GET = appRoute("app-email", "mailboxes/[id]/promotions", "GET");
export const PUT = appRoute("app-email", "mailboxes/[id]/promotions", "PUT");
