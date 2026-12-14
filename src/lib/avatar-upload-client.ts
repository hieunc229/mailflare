const FULL_AVATAR_EDGE = 512;
const PREVIEW_AVATAR_EDGE = 16;
// Server limit for the stored full image (avatar-images.ts).
const MAX_STORED_AVATAR_SIZE = 1024 * 1024;
const ALLOWED_SOURCE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
export const MAX_SOURCE_AVATAR_SIZE = 10 * 1024 * 1024;

function canvasBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob> {
	return new Promise((resolve, reject) => {
		canvas.toBlob((blob) => {
			if (!blob?.size || !["image/webp", "image/png", "image/jpeg"].includes(blob.type)) {
				reject(new Error("Unable to process this image"));
				return;
			}
			resolve(blob);
		}, type, quality);
	});
}

// WebKit (Safari, every iOS browser) cannot encode WebP from a canvas and
// returns PNG instead. PNG is kept for transparency; photos go to JPEG, which
// is far smaller and always fits the server limit.
async function encodeAvatar(canvas: HTMLCanvasElement, quality: number, sourceType: string): Promise<Blob> {
	const blob = await canvasBlob(canvas, "image/webp", quality);
	if (blob.type === "image/webp") return blob;
	if (sourceType !== "image/jpeg" && blob.size <= MAX_STORED_AVATAR_SIZE) return blob;
	return canvasBlob(canvas, "image/jpeg", quality);
}

function avatarFileName(prefix: string, blob: Blob): string {
	return `${prefix}.${blob.type.slice("image/".length)}`;
}

async function resizeAvatar(image: ImageBitmap, maxEdge: number, quality: number, sourceType: string): Promise<Blob> {
	const scale = Math.min(1, maxEdge / Math.max(image.width, image.height));
	const canvas = document.createElement("canvas");
	canvas.width = Math.max(1, Math.round(image.width * scale));
	canvas.height = Math.max(1, Math.round(image.height * scale));
	const context = canvas.getContext("2d");
	if (!context) throw new Error("Unable to process this image");
	context.imageSmoothingEnabled = true;
	context.imageSmoothingQuality = "high";
	context.drawImage(image, 0, 0, canvas.width, canvas.height);
	return encodeAvatar(canvas, quality, sourceType);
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
			resizeAvatar(image, FULL_AVATAR_EDGE, 0.85, source.type),
			resizeAvatar(image, PREVIEW_AVATAR_EDGE, 0.7, source.type),
		]);
		form.set("file", full, avatarFileName("avatar", full));
		form.set("preview", preview, avatarFileName("avatar-preview", preview));
	} finally {
		image.close();
	}
}
