import { appRoute } from "@/plugins/app-routes";

export const GET = appRoute("app-drive", "drive/items/[id]/shares", "GET");
export const POST = appRoute("app-drive", "drive/items/[id]/shares", "POST");
export const DELETE = appRoute("app-drive", "drive/items/[id]/shares", "DELETE");
