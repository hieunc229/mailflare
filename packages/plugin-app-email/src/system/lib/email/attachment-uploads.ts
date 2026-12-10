import { newId } from "@mailflare/plugin-sdk/host/lib/ids";
import type { StoredAttachment } from "@mailflare/plugin-sdk/host/lib/email/attachment-types";

export type AttachmentUploadPart = { partNumber: number; etag: string };

export type AttachmentUploadManifest = {
	id: string;
	ownerId: string;
	draftId: string;
	attachmentId: string;
	filename: string;
	type: string;
	size: number;
	partSize: number;
	uploadId: string;
	r2Key: string;
	parts: AttachmentUploadPart[];
};

const UPLOAD_ID = /^upl_[A-Za-z0-9_-]+$/;
const manifestKey = (ownerId: string, id: string) => `attachment-uploads/${ownerId}/${id}.json`;

export function newAttachmentUpload(input: Omit<AttachmentUploadManifest, "id" | "parts">): AttachmentUploadManifest {
	return { ...input, id: newId("upl"), parts: [] };
}

export function isAttachmentUploadId(value: string): boolean {
	return UPLOAD_ID.test(value);
}

export async function loadAttachmentUpload(env: CloudflareEnv, ownerId: string, id: string): Promise<AttachmentUploadManifest | null> {
	if (!isAttachmentUploadId(id)) return null;
	const object = await env.BUCKET.get(manifestKey(ownerId, id));
	if (!object) return null;
	try {
		const manifest = await object.json<AttachmentUploadManifest>();
		return manifest.ownerId === ownerId && manifest.id === id ? manifest : null;
	} catch {
		return null;
	}
}

export async function saveAttachmentUpload(env: CloudflareEnv, manifest: AttachmentUploadManifest): Promise<void> {
	await env.BUCKET.put(manifestKey(manifest.ownerId, manifest.id), JSON.stringify(manifest), {
		httpMetadata: { contentType: "application/json" },
		customMetadata: { ownerId: manifest.ownerId },
	});
}

export async function deleteAttachmentUpload(env: CloudflareEnv, manifest: Pick<AttachmentUploadManifest, "ownerId" | "id">): Promise<void> {
	await env.BUCKET.delete(manifestKey(manifest.ownerId, manifest.id));
}

export function uploadedAttachment(manifest: AttachmentUploadManifest, size: number): StoredAttachment {
	return {
		id: manifest.attachmentId,
		messageId: manifest.draftId,
		filename: manifest.filename,
		type: manifest.type,
		size,
		disposition: "attachment",
		contentId: null,
		r2Key: manifest.r2Key,
	};
}
