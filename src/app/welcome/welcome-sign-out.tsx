"use client";

import { useRouter } from "next/navigation";
import { Button } from "@/design-system";

export function WelcomeSignOut({ label }: { label: string }) {
	const router = useRouter();
	return (
		<Button
			variant="outline"
			onClick={async () => {
				await fetch("/api/auth/logout", { method: "POST" });
				router.replace("/login");
			}}
		>
			{label}
		</Button>
	);
}
