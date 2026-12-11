import { appRoute } from "@/plugins/app-routes";

export const GET = appRoute("app-email", "drafts/[id]", "GET");
export const PATCH = appRoute("app-email", "drafts/[id]", "PATCH");
export const DELETE = appRoute("app-email", "drafts/[id]", "DELETE");
