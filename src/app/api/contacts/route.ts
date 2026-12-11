import { appRoute } from "@/plugins/app-routes";

export const GET = appRoute("app-contacts", "contacts", "GET");
export const POST = appRoute("app-contacts", "contacts", "POST");
export const DELETE = appRoute("app-contacts", "contacts", "DELETE");
export const PATCH = appRoute("app-contacts", "contacts", "PATCH");
