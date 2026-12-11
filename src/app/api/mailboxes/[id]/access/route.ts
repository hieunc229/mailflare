import { appRoute } from "@/plugins/app-routes";

export const GET = appRoute("app-email", "mailboxes/[id]/access", "GET");
export const POST = appRoute("app-email", "mailboxes/[id]/access", "POST");
export const DELETE = appRoute("app-email", "mailboxes/[id]/access", "DELETE");
