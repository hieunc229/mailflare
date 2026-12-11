const FULL_AVATAR_EDGE = 512;
const PREVIEW_AVATAR_EDGE = 16;
const ALLOWED_SOURCE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
export const MAX_SOURCE_AVATAR_SIZE = 10 * 1024 * 1024;

function canvasBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
	return new Promise((resolve, reject) => {
		// WebKit does not support WebP encoding and falls back to PNG. Use the
		// type the browser actually produced instead of rejecting the upload.
		canvas.toBlob((blob) => {
			if (!blob || (blob.type !== "image/webp" && blob.type !== "image/png")) {
				reject(new Error("Unable to process this image"));
				return;
			}
			resolve(blob);
		}, "image/webp", quality);
	});
}

function avatarFileName(prefix: string, blob: Blob): string {
	return `${prefix}.${blob.type === "image/png" ? "png" : "webp"}`;
}

async function resizeAvatar(image: ImageBitmap, maxEdge: number, quality: number): Promise<Blob> {
	const scale = Math.min(1, maxEdge / Math.max(image.width, image.height));
	const canvas = document.createElement("canvas");
	canvas.width = Math.max(1, Math.round(image.width * scale));
	canvas.height = Math.max(1, Math.round(image.height * scale));
	const context = canvas.getContext("2d");
	if (!context) throw new Error("Unable to process this image");
	context.imageSmoothingEnabled = true;
	context.imageSmoothingQuality = "high";
	context.drawImage(image, 0, 0, canvas.width, canvas.height);
	return canvasBlob(canvas, quality);
}

export async function appendOptimizedAvatar(form: FormData, source: File): Promise<void> {
	if (!ALLOWED_SOURCE_TYPES.has(source.type)) throw new Error("Use a JPEG, PNG, WebP, or GIF image");
	if (source.size > MAX_SOURCE_AVATAR_SIZE) throw new Error("Image must be 10 MB or smaller");
	let image: ImageBitmap;
	try {
		image = await createImageBitmap(source);
	} catch {
		throw new Error("Unable to process this image");
	}
	try {
		const [full, preview] = await Promise.all([
			resizeAvatar(image, FULL_AVATAR_EDGE, 0.85),
			resizeAvatar(image, PREVIEW_AVATAR_EDGE, 0.7),
		]);
		form.set("file", full, avatarFileName("avatar", full));
		form.set("preview", preview, avatarFileName("avatar-preview", preview));
	} finally {
		image.close();
	}
}
