"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { loadShowFullRecipientAddresses, peekRecipientAddressPreference, subscribeRecipientAddressPreference, updateShowFullRecipientAddresses } from "./use-show-full-recipient-addresses-utils";

/** The signed-in user's choice for To, Cc, and Bcc. Default is the mailbox only. */
export function useShowFullRecipientAddresses() {
	const storedPreference = useSyncExternalStore(subscribeRecipientAddressPreference, peekRecipientAddressPreference, () => undefined);
	const [optimistic, setOptimistic] = useState<boolean>();
	const enabled = optimistic ?? storedPreference ?? false;
	const [loading, setIsLoading] = useState(true);
	const [error, setError] = useState<string | null>(null);

	useEffect(() => {
		let cancelled = false;
		if (storedPreference !== undefined) return;
		// eslint-disable-next-line react-hooks/set-state-in-effect -- starts the external preference fetch; the loading flag must flip with it.
		setIsLoading(true);
		setError(null);
		loadShowFullRecipientAddresses()
			.catch((loadError) => {
				if (cancelled) return;
				setError(loadError instanceof Error ? loadError.message : "Failed to load recipient address settings");
			})
			.finally(() => {
				if (!cancelled) setIsLoading(false);
			});
		return () => {
			cancelled = true;
		};
	}, [storedPreference]);

	const setEnabled = useCallback(async (next: boolean) => {
		setOptimistic(next);
		setError(null);
		try {
			await updateShowFullRecipientAddresses(next);
		} catch (updateError) {
			const message = updateError instanceof Error ? updateError.message : "Failed to update recipient address settings";
			setError(message);
			throw new Error(message);
		} finally {
			setOptimistic(undefined);
		}
	}, []);

	return { enabled, error, isLoading: storedPreference === undefined && loading, setEnabled };
}
