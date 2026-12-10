import { appRoute } from "@/plugins/app-routes";

export const PATCH = appRoute("app-booking", "booking/[eventId]", "PATCH");
export const DELETE = appRoute("app-booking", "booking/[eventId]", "DELETE");
