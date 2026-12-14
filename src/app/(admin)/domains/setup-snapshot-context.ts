import { createContext, useContext, useEffect } from "react";
import type { ProviderStateKind } from "@/lib/domains/provider-state-types";
import type { DomainSetupSnapshot } from "@/lib/domains/setup-snapshot-types";
import { rememberState } from "./setup-seed-utils";

/** The saved setup that came with the DNS view; sections start from it while they refresh. */
export const SetupSnapshotContext = createContext<DomainSetupSnapshot | undefined>(undefined);

export const useSetupSnapshot = () => useContext(SetupSnapshotContext);

/**
 * Writes what a section now shows back into the snapshot. The page keeps the DNS view while it is closed, so
 * reopening starts from this instead of what first arrived.
 */
export function useRememberSetup(kind: ProviderStateKind, value: unknown) {
	const saved = useSetupSnapshot();
	useEffect(() => {
		if (saved && value) rememberState(saved, kind, value);
	}, [saved, kind, value]);
}
