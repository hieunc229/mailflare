import type { CatalogPlugin } from "./list-types";

/** The addresses an app claims, from its manifest (`mailflare.app`). */
export type PluginIndexApp = { href: string; pages: string[]; routes: string[] };

/** One plugin of the published plugin list. Every text in it is untrusted: it is cleaned when read (`parsePluginIndex`). */
export type PluginIndexEntry = {
	id: string;
	name: string;
	kind: CatalogPlugin["kind"];
	/** Short text for the card. */
	description: string;
	/** Who made it, as the list states it; null when it does not say. */
	author: string | null;
	/** An https address, or null. */
	icon: string | null;
	/** `owner/repository` the entry was read from. */
	repository: string;
	version: string;
	publishedAt: string | null;
	notes: string;
	/** Ranges the listed release states in its manifest. */
	mailflare: string | null;
	sdk: string | null;
	requires: Record<string, string>;
	/** Every id this plugin had before. An installation that has one of them can update to this plugin. */
	oldNames: string[];
	/** The addresses it claims when it is an app, so a clash shows before the install. */
	app: PluginIndexApp | null;
};

/** The list as Mailflare has it: from GitHub now, or the last good copy when GitHub could not be reached. */
export type PluginLibrary = { entries: Map<string, PluginIndexEntry>; checkedAt: string | null; /** The copy is older than an hour because the list could not be read. */ stale: boolean };
