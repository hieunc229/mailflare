import type { ReactNode } from "react";
import { Skeleton } from "@/components/ui/skeleton";

/**
 * A skeleton until a provider's setup has everything it shows. The content stays mounted underneath, since
 * its credential rows do their own loading.
 */
export default function ProviderSetupGate({ ready, children }: { ready: boolean; children: ReactNode }) {
	return (
		<>
			{!ready && (
				<div className="space-y-2" aria-busy="true">
					{Array.from({ length: 3 }, (_, index) => <Skeleton key={index} className="h-16 w-full rounded-xl" />)}
				</div>
			)}
			<div hidden={!ready} className="space-y-2">{children}</div>
		</>
	);
}
