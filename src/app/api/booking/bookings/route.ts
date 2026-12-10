import { appRoute } from "@/plugins/app-routes";

export const GET = appRoute("app-booking", "booking/bookings", "GET");
export const DELETE = appRoute("app-booking", "booking/bookings", "DELETE");
