import { appRoute } from "@/plugins/app-routes";

export const GET = appRoute("app-contacts", "contacts/avatar", "GET");
export const POST = appRoute("app-contacts", "contacts/avatar", "POST");
export const DELETE = appRoute("app-contacts", "contacts/avatar", "DELETE");
