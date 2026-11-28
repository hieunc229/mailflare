/** Longest value a rule pattern is run against. Addresses and subjects are far shorter; bodies are cut. */
export const MAX_REGEX_INPUT = 10_000;

type Group = { atoms: { literalSeparator: boolean }[]; alternation: boolean; unbounded: boolean; wildcard: boolean };

/**
 * Rejects the pattern shapes that backtrack exponentially: a repeated group that holds an
 * alternation, a repeated wildcard, or another repetition with no punctuation fencing it off
 * (`(a+)+`, `(a|a)*`). `([^.]+\.)*` stays allowed. A heuristic, not a proof.
 */
export function isBacktrackingRisk(pattern: string): boolean {
	const newGroup = (): Group => ({ atoms: [], alternation: false, unbounded: false, wildcard: false });
	const stack: Group[] = [newGroup()];
	const quantifier = /^(?:[*+?]|\{\d+(?:,\d*)?\})\??/;
	let index = 0;
	while (index < pattern.length) {
		const char = pattern[index];
		const group = stack[stack.length - 1];
		if (char === "(") {
			stack.push(newGroup());
			index += 1 + (/^\?(?:<[=!]|<[^>]*>|[:=!])/.exec(pattern.slice(index + 1))?.[0].length ?? 0);
			continue;
		}
		if (char === "|") {
			group.alternation = true;
			index += 1;
			continue;
		}
		let closed: Group | null = null;
		let separator = false;
		let wildcard = false;
		if (char === ")" && stack.length > 1) {
			closed = stack.pop()!;
			index += 1;
		} else if (char === "[") {
			index += 1;
			while (index < pattern.length && pattern[index] !== "]") index += pattern[index] === "\\" ? 2 : 1;
			index += 1;
		} else if (char === "\\") {
			separator = /[^A-Za-z0-9]/.test(pattern[index + 1] ?? "");
			index += 2;
		} else {
			separator = "@-_,;:/ ".includes(char);
			wildcard = char === ".";
			index += 1;
		}
		const repeat = quantifier.exec(pattern.slice(index))?.[0] ?? "";
		index += repeat.length;
		const unbounded = /^[*+]|^\{\d+,\}/.test(repeat);
		const parent = stack[stack.length - 1];
		if (closed) {
			const fenced = !!(closed.atoms[0]?.literalSeparator || closed.atoms.at(-1)?.literalSeparator);
			if (unbounded && (closed.alternation || closed.wildcard || (closed.unbounded && !fenced))) return true;
			parent.unbounded ||= closed.unbounded;
			parent.wildcard ||= closed.wildcard;
		}
		parent.unbounded ||= unbounded;
		parent.wildcard ||= wildcard && unbounded;
		parent.atoms.push({ literalSeparator: separator && !repeat });
	}
	return false;
}
