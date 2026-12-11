import { appRoute } from "@/plugins/app-routes";

export const GET = appRoute("app-calendar", "calendar/events", "GET");
export const POST = appRoute("app-calendar", "calendar/events", "POST");
