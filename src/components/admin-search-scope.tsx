"use client";

import { createContext, useContext } from "react";

/** The page a top search is scoped to: `in:updates foo` searches the Updates page for `foo`. */
export const UPDATES_SCOPE = "in:updates";

/** The text after `in:updates`, or null when the search is not scoped to Updates. */
export function parseUpdatesScope(search: string): string | null {
	const match = /^in:updates(?:\s+([\s\S]*))?$/i.exec(search.trimStart());
	return match ? (match[1] ?? "") : null;
}

export const withUpdatesScope = (text: string) => `${UPDATES_SCOPE} ${text}`;

type UpdatesSearch = { query: string; setQuery: (text: string) => void };

export const UpdatesSearchContext = createContext<UpdatesSearch>({ query: "", setQuery: () => {} });

/** The Updates page's search: what the user typed after `in:updates` in the top bar. */
export const useUpdatesSearch = () => useContext(UpdatesSearchContext);
