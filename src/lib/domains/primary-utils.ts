/**
 * Orders domains oldest first with the primary one at the front, and flags it. Without a stored choice
 * among them, the oldest is primary when `fallback` is set.
 */
export function orderByPrimary<T extends { id: string; createdAt: Date }>(
	rows: T[],
	storedId: string | null,
	fallback: boolean,
): (T & { isPrimary: boolean })[] {
	const sorted = [...rows].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
	const primaryId = storedId ?? (fallback ? sorted[0]?.id : undefined);
	return sorted
		.map((row) => ({ ...row, isPrimary: row.id === primaryId }))
		.sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary));
}
