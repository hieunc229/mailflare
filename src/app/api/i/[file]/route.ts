import { getEnv } from "@/lib/cloudflare";
import { pixelFallback } from "@/lib/plugins/pixel-fallback";
import { dispatchPluginRoute } from "@/lib/plugins/routes";

/** The address read-receipt pixels already point at. The tracking plugin answers it; without it, a plain GIF does. */
export async function GET(request: Request, { params }: { params: Promise<{ file: string }> }) {
	const { file } = await params;
	try {
		return await dispatchPluginRoute(getEnv(), request, "email-tracking", ["pixel", file], pixelFallback);
	} catch (error) {
		console.error("Serving a pixel failed", error);
		return pixelFallback();
	}
}
