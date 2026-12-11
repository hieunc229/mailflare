import { appRoute } from "@/plugins/app-routes";

export const GET = appRoute("app-email", "mailboxes/[id]/aliases", "GET");
export const POST = appRoute("app-email", "mailboxes/[id]/aliases", "POST");
export const PATCH = appRoute("app-email", "mailboxes/[id]/aliases", "PATCH");
export const DELETE = appRoute("app-email", "mailboxes/[id]/aliases", "DELETE");
