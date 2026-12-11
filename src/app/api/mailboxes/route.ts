import { appRoute } from "@/plugins/app-routes";

export const GET = appRoute("app-email", "mailboxes", "GET");
export const POST = appRoute("app-email", "mailboxes", "POST");
