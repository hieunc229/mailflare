import { appRoute } from "@/plugins/app-routes";

export const GET = appRoute("app-email", "mailboxes/[id]", "GET");
export const PATCH = appRoute("app-email", "mailboxes/[id]", "PATCH");
export const DELETE = appRoute("app-email", "mailboxes/[id]", "DELETE");
