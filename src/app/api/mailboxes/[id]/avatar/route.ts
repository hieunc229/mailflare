import { appRoute } from "@/plugins/app-routes";

export const GET = appRoute("app-email", "mailboxes/[id]/avatar", "GET");
export const POST = appRoute("app-email", "mailboxes/[id]/avatar", "POST");
