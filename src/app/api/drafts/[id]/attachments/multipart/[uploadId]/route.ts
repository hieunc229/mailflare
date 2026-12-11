import { appRoute } from "@/plugins/app-routes";

export const POST = appRoute("app-email", "drafts/[id]/attachments/multipart/[uploadId]", "POST");
export const PUT = appRoute("app-email", "drafts/[id]/attachments/multipart/[uploadId]", "PUT");
export const DELETE = appRoute("app-email", "drafts/[id]/attachments/multipart/[uploadId]", "DELETE");
