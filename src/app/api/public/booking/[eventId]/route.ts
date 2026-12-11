import { appRoute } from "@/plugins/app-routes";

export const GET = appRoute("app-booking", "public/booking/[eventId]", "GET");
export const POST = appRoute("app-booking", "public/booking/[eventId]", "POST");
