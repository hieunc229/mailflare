import { appRoute } from "@/plugins/app-routes";

export const GET = appRoute("app-drive", "drive/public/[token]", "GET");
