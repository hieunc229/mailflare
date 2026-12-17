"use client";

import { useEffect, useRef } from "react";
import { PAYMUG_STORE_URL } from "@/lib/licenses/constants";

declare global {
	interface Window {
		Paymug?: { scan?: () => void };
	}
}

/** Paymug's embedded payment box (https://store.paymug.co/docs/embed-workflows.md). */
export function PaymugEmbed({ productId }: { productId: string }) {
	const container = useRef<HTMLDivElement>(null);

	useEffect(() => {
		const scriptUrl = `${PAYMUG_STORE_URL}/embed.js`;
		const existing = document.querySelector<HTMLScriptElement>(`script[src="${scriptUrl}"]`);
		if (existing) {
			window.Paymug?.scan?.();
			return;
		}
		const script = document.createElement("script");
		script.src = scriptUrl;
		script.async = true;
		document.body.appendChild(script);
	}, [productId]);

	return <div ref={container} key={productId} data-paymug-product={productId} className="min-h-96" data-paymug-content="left" />;
}
