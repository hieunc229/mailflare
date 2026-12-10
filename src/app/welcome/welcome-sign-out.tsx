"use client";

import { Button } from "@/design-system";

export function WelcomeSignOut({ label }: { label: string }) {
	return (
		<Button
			variant="outline"
			onClick={async () => {
				await fetch("/api/auth/logout", { method: "POST" });
				window.location.href = "/login";
			}}
		>
			{label}
		</Button>
	);
}
