import { appRoute } from "@/plugins/app-routes";

export const GET = appRoute("app-email", "folders", "GET");
export const POST = appRoute("app-email", "folders", "POST");
export const PATCH = appRoute("app-email", "folders", "PATCH");
export const DELETE = appRoute("app-email", "folders", "DELETE");
