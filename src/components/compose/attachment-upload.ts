import { authFetch, getAuthHeaders } from "@/lib/auth/client";
import { needsDirectUpload, prepareUpload } from "@/lib/uploads/client";
import type { ComposeStoredAttachment } from "./types";

async function errorFrom(response: Response, fallback: string): Promise<Error> {
	const data = await response.json().catch(() => null) as { error?: string } | null;
	return new Error(data?.error || `${fallback} (${response.status})`);
}

/** The server understood the part and said no (a 4xx), so sending it again will not help. */
class PartRefusedError extends Error {}

/** PUTs raw bytes with XMLHttpRequest, because only it reports upload progress; `fetch` does not. */
function putPart(url: string, body: Blob, onProgress: (loaded: number) => void): Promise<void> {
	return new Promise((resolve, reject) => {
		const request = new XMLHttpRequest();
		request.open("PUT", url);
		getAuthHeaders({ "Content-Type": "application/octet-stream" }).forEach((value, name) => request.setRequestHeader(name, value));
		request.upload.onprogress = (event) => { if (event.lengthComputable) onProgress(event.loaded); };
		request.onload = () => {
			if (request.status >= 200 && request.status < 300) return resolve();
			let message = "";
			try { message = (JSON.parse(request.responseText) as { error?: string }).error ?? ""; } catch { /* not JSON */ }
			const error = message || `Could not upload the attachment (${request.status})`;
			reject(request.status >= 400 && request.status < 500 && request.status !== 408 && request.status !== 429 ? new PartRefusedError(error) : new Error(error));
		};
		request.onerror = () => reject(new Error("Could not upload the attachment: network error"));
		request.send(body);
	});
}

const PART_ATTEMPTS = 3;

/** A part that fails on the network or with a server error is sent again after a short wait; a refusal (4xx) is final. Sending the same part number again replaces it, so a retry is safe. */
async function putPartWithRetry(url: string, body: Blob, onProgress: (loaded: number) => void): Promise<void> {
	for (let attempt = 1; ; attempt += 1) {
		try {
			return await putPart(url, body, onProgress);
		} catch (error) {
			const refused = error instanceof PartRefusedError;
			if (refused || attempt >= PART_ATTEMPTS) throw error;
			onProgress(0);
			await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** (attempt - 1)));
		}
	}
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
		const url = `/api/drafts/${draftId}/attachments/multipart/${id}?part=${index + 1}`;
		if (needsDirectUpload(chunk)) {
			const prepared = await prepareUpload(chunk);
			const part = await authFetch(url, { method: "PUT", body: prepared.body, headers: prepared.body ? { "Content-Type": "application/octet-stream" } : prepared.headers });
			if (!part.ok) throw await errorFrom(part, "Could not upload the attachment");
		} else {
			await putPartWithRetry(url, chunk, (loaded) => onProgress?.(Math.min(99, Math.floor(((index * partSize + loaded) / file.size) * 100))));
		}
		onProgress?.(Math.min(99, Math.floor(((index * partSize + chunk.size) / file.size) * 100)));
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
