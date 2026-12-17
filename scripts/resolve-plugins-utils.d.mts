export const DEFAULT_PLUGINS: Record<string, string>;
export function satisfies(version: string, range: string | undefined): boolean;
export function dependencyMap(value: unknown, what?: string): Record<string, string>;

type AddressApp = { id: string; name?: string; app?: { href?: string; pages?: string[]; routes?: string[] } | null };
type CoreAddresses = { pages: { segments: string[]; catchAll: boolean; file: string; owner?: string }[]; api: { segments: string[]; catchAll: boolean; file: string; owner?: string }[] };
/** Why an app's addresses do not fit next to the given apps and what Mailflare serves itself; empty when they fit. */
export function appAddressProblems(candidate: AddressApp, others: AddressApp[], core: CoreAddresses): string[];
