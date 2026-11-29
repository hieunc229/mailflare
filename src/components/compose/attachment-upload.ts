import { authFetch } from "@/lib/auth/client";
import { needsDirectUpload, prepareUpload } from "@/lib/uploads/client";
import type { ComposeStoredAttachment } from "./types";

async function errorFrom(response: Response, fallback: string): Promise<Error> {
	const data = await response.json().catch(() => null) as { error?: string } | null;
	return new Error(data?.error || `${fallback} (${response.status})`);
}

async function uploadLargeAttachment(
	draftId: string,
	file: File,
	onProgress?: (percent: number) => void,
): Promise<ComposeStoredAttachment> {
	const start = await authFetch(`/api/drafts/${draftId}/attachments/multipart`, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ filename: file.name, size: file.size, type: file.type }),
	});
	if (!start.ok) throw await errorFrom(start, "Could not start the attachment upload");
	const session = await start.json() as { id?: string; partSize?: number; parts?: number };
	if (!session.id || !session.partSize || !session.parts) throw new Error("Could not start the attachment upload");
	const { id, partSize, parts } = session;

	for (let index = 0; index < parts; index += 1) {
		const chunk = file.slice(index * partSize, (index + 1) * partSize);
		// Raw bytes, not multipart/form-data: the runtime rejects large multipart POST bodies.
		const prepared = needsDirectUpload(chunk)
			? await prepareUpload(chunk)
			: { body: chunk as Blob | undefined, headers: {} };
		const part = await authFetch(`/api/drafts/${draftId}/attachments/multipart/${id}?part=${index + 1}`, {
			method: "PUT",
			body: prepared.body,
			headers: prepared.body ? { "Content-Type": "application/octet-stream" } : prepared.headers,
		});
		if (!part.ok) throw await errorFrom(part, "Could not upload the attachment");
		onProgress?.(Math.floor(((index + 1) / parts) * 99));
	}

	const finish = await authFetch(`/api/drafts/${draftId}/attachments/multipart/${id}`, { method: "POST" });
	if (!finish.ok) throw await errorFrom(finish, "Could not finish the attachment upload");
	const result = await finish.json() as { attachments?: ComposeStoredAttachment[] };
	const stored = result.attachments?.[0];
	if (!stored) throw new Error("Could not finish the attachment upload");
	onProgress?.(100);
	return stored;
}

/**
 * Uploads files onto a draft. Small files keep the existing form-data request; larger ones go to
 * the R2 multipart endpoint so a whole file is never held in the Worker's memory.
 */
export async function uploadDraftAttachmentFiles(
	draftId: string,
	files: File[],
	multipartThresholdBytes: number,
	onProgress?: (file: File, percent: number) => void,
): Promise<ComposeStoredAttachment[]> {
	const stored: ComposeStoredAttachment[] = [];
	for (const file of files) {
		if (file.size > multipartThresholdBytes) {
			stored.push(await uploadLargeAttachment(draftId, file, (percent) => onProgress?.(file, percent)));
			continue;
		}
		const form = new FormData();
		form.append("attachments", file);
		const prepared = await prepareUpload(form);
		const response = await authFetch(`/api/drafts/${draftId}/attachments`, { method: "POST", ...prepared });
		if (!response.ok) throw await errorFrom(response, "Could not add attachments");
		const result = await response.json() as { attachments?: ComposeStoredAttachment[] };
		stored.push(...(result.attachments ?? []));
		onProgress?.(file, 100);
	}
	return stored;
}
