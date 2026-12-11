import { appRoute } from "@/plugins/app-routes";

export const PATCH = appRoute("app-calendar", "calendar/events/[eventId]", "PATCH");
export const DELETE = appRoute("app-calendar", "calendar/events/[eventId]", "DELETE");
