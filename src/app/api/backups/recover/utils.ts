import { expectedRequestOrigin } from "@/lib/auth/origin";

export function recoveryResponse(request: Request, result: "recovered" | "unavailable" | "failed") {
	const url = new URL("/backup-recovery", expectedRequestOrigin(request));
	url.searchParams.set("result", result);
	return new Response(null, { status: 303, headers: { Location: url.toString(), "Cache-Control": "no-store" } });
}
