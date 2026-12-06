"use client";

import dynamic from "next/dynamic";

// A `.dev.tsx` route: see next.config.ts. Lazy so it stays out of every other page's chunks.
const Gallery = dynamic(() => import("@/design-system/gallery/gallery").then((module) => module.Gallery), { ssr: false });

export default function DesignSystemPage() {
	return <Gallery />;
}
