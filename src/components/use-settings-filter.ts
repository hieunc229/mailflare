"use client";

import { useEffect, useState } from "react";

// A section is hidden like a single setting, so no heading is left standing over nothing.
const SEARCHABLE = "section, [data-setting-section], [data-setting-block]";

/**
 * Hides the sections and settings under `root` that do not mention the query, and reports whether all of them are
 * hidden. One whose title matches keeps everything inside it. Pages without any, such as plain lists, are left alone.
 */
export function useSettingsFilter(root: HTMLElement | null, query: string, showAll: boolean) {
	const [noMatch, setNoMatch] = useState(false);

	useEffect(() => {
		const needle = showAll ? "" : query.trim().toLocaleLowerCase();
		if (!root) return;
		const includes = (element: Element | null) => element?.textContent?.toLocaleLowerCase().includes(needle) ?? false;
		const titleMatches = (block: Element) => includes(block.querySelector("h2, h3, h4, label"));

		function apply() {
			const blocks = Array.from(root!.querySelectorAll(SEARCHABLE));
			let shown = 0;
			for (const block of blocks) {
				let visible = !needle || includes(block);
				for (let parent = block.parentElement?.closest(SEARCHABLE); !visible && parent && root!.contains(parent); parent = parent.parentElement?.closest(SEARCHABLE)) {
					visible = titleMatches(parent);
				}
				block.toggleAttribute("data-search-hidden", !visible);
				if (visible) shown += 1;
			}
			setNoMatch(blocks.length > 0 && shown === 0);
		}

		apply();
		if (!needle) return;
		// Pages load their settings after the first render. Attribute changes are not observed, so hiding does not loop.
		const observer = new MutationObserver(apply);
		observer.observe(root, { childList: true, subtree: true, characterData: true });
		return () => observer.disconnect();
	}, [root, query, showAll]);

	return noMatch;
}
