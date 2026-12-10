import { appRoute } from "@/plugins/app-routes";

// RFC 8620 §2.2 autodiscovery, answered by the Email app's JMAP server.
export const GET = appRoute("app-email", "well-known/jmap", "GET");
export const POST = appRoute("app-email", "well-known/jmap", "POST");
export const OPTIONS = appRoute("app-email", "well-known/jmap", "OPTIONS");
export const dynamic = "force-dynamic";
