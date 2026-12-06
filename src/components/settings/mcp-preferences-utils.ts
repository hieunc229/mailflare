const ALWAYS_SAVE_KEY = "mailflare-mcp-always-save";

/** Save servers pasted into the chat without asking. A choice of this browser, off until the user turns it on. */
export function readAlwaysSaveMcp(): boolean {
	try { return localStorage.getItem(ALWAYS_SAVE_KEY) === "1"; }
	catch { return false; }
}

export function writeAlwaysSaveMcp(value: boolean) {
	try {
		if (value) localStorage.setItem(ALWAYS_SAVE_KEY, "1");
		else localStorage.removeItem(ALWAYS_SAVE_KEY);
	} catch { /* Storage is optional. */ }
}
