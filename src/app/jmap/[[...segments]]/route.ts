import { appRoute } from "@/plugins/app-routes";

// The JMAP server belongs to the Email app (packages/plugin-app-email/src/jmap).
export const GET = appRoute("app-email", "jmap", "GET");
export const POST = appRoute("app-email", "jmap", "POST");
export const OPTIONS = appRoute("app-email", "jmap", "OPTIONS");
export const dynamic = "force-dynamic";
