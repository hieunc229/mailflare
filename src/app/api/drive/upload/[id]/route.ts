import { appRoute } from "@/plugins/app-routes";

export const POST = appRoute("app-drive", "drive/upload/[id]", "POST");
export const PUT = appRoute("app-drive", "drive/upload/[id]", "PUT");
export const DELETE = appRoute("app-drive", "drive/upload/[id]", "DELETE");
