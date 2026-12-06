/** Oxlint rules that keep UI on the design system. Each message says how to fix the violation. */
const DOCS = "See src/design-system/DESIGN_SYSTEM.md.";

const ELEMENTS = {
	button: "Use `<Button>` or `<IconButton>` from `@/design-system`.",
	input: "Use `<Input>`, `<Checkbox>` or `<Switch>` from `@/design-system`.",
	textarea: "Use `<Textarea>` from `@/design-system`.",
	select: "Use `<Select>` from `@/design-system`.",
};

const COLOR_PREFIX = "(?:text|bg|border(?:-[trblxy])?|ring(?:-offset)?|outline|fill|stroke|from|via|to|divide|decoration|accent|caret|placeholder|shadow)";
const HARDCODED = new RegExp(`(?<![\\w-])${COLOR_PREFIX}-\\[(?:#|rgb|hsl|oklch|var\\(--(?!radix))[^\\]]*\\]`, "g");
const PALETTE = new RegExp(`(?<![\\w-])${COLOR_PREFIX}-(?:white|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\\d{2,3})(?![\\w-])`, "g");
// Layout sizes (w, h, min, max, grid) may be arbitrary; token scales may not.
const ARBITRARY = /(?<![\w-])(?:-?(?:p[xytrblse]?|m[xytrblse]?|gap(?:-[xy])?|space-[xy])-\[(?!env|max\(|var\()[^\]]*\]|(?:rounded(?:-[trblse]{1,2})?|shadow|z)-\[[^\]]*\]|text-\[\d[^\]]*\])/g;

function classRule(pattern, message) {
	return {
		create(context) {
			function check(node, value) {
				if (typeof value !== "string") return;
				const found = value.match(pattern);
				if (found) context.report({ node, message: `${message} Found: ${[...new Set(found)].join(", ")}. ${DOCS}` });
			}
			return {
				Literal: (node) => check(node, node.value),
				TemplateElement: (node) => check(node, node.value.raw),
			};
		},
	};
}

const plugin = {
	meta: { name: "design-system" },
	rules: {
		"no-raw-element": {
			create(context) {
				return {
					JSXOpeningElement(node) {
						const message = node.name.type === "JSXIdentifier" && ELEMENTS[node.name.name];
						if (message) context.report({ node, message: `${message} ${DOCS}` });
					},
				};
			},
		},
		"no-hardcoded-color": classRule(HARDCODED, "Use a colour token such as `bg-canvas` or `text-fg` instead of a hardcoded colour."),
		"no-palette-color": classRule(PALETTE, "Use a semantic token (`text-fg-muted`, `bg-surface`, `border-line`) instead of a palette colour."),
		"no-arbitrary-value": classRule(ARBITRARY, "Use a scale step or `zLayer` instead of an arbitrary value."),
	},
};

export default plugin;
