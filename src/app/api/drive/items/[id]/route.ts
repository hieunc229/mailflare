import { appRoute } from "@/plugins/app-routes";

export const PATCH = appRoute("app-drive", "drive/items/[id]", "PATCH");
export const DELETE = appRoute("app-drive", "drive/items/[id]", "DELETE");
