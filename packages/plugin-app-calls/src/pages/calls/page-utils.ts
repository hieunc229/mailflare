export type Meeting = { id: string; joinUrl: string; startsAt: number; endsAt: number; instant: boolean; video: boolean };

async function failure(response: Response): Promise<never> {
	const body = (await response.json().catch(() => ({}))) as { error?: unknown };
	throw new Error(typeof body.error === "string" ? body.error : `HTTP ${response.status}`);
}

export async function fetchMeetings(): Promise<Meeting[]> {
	const response = await fetch("/api/calls/meetings");
	if (!response.ok) return failure(response);
	return ((await response.json()) as { meetings: Meeting[] }).meetings;
}

/** Starts a call now, with video or voice only; the answer is the address to open. */
export async function startCall(video: boolean): Promise<{ joinUrl: string }> {
	const response = await fetch("/api/calls/meetings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ video }) });
	if (!response.ok) return failure(response);
	return (await response.json()) as { joinUrl: string };
}

/** Deletes one of your rooms: everyone inside leaves and the link stops working. */
export async function deleteCall(id: string): Promise<void> {
	const response = await fetch(`/api/calls/meetings?id=${encodeURIComponent(id)}`, { method: "DELETE" });
	if (!response.ok) return failure(response);
}
