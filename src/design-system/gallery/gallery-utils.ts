import { colorTokens } from "@/design-system/tokens";

/** Left menu of the gallery. Item titles must match the section titles in `gallery.tsx`. */
export const gallerySections = [
	{ title: "Tokens", items: [...Object.keys(colorTokens), "Spacing", "Radius", "Shadow", "Type", "Layers and motion"] },
	{
		title: "Primitives",
		items: ["Button", "Badge", "Input, Textarea, Label, Select", "Checkbox and Switch", "Dialog, confirm dialog, Tooltip", "Card", "List", "Skeleton", "ResizeHandle"],
	},
	{
		title: "Patterns",
		items: ["Panel", "Headings", "SectionGroup and Section", "Field", "Alert", "InfoRow and EmptyState", "Spinner and ProgressBar", "IconButton", "DropdownMenu", "Table and TableAction", "Toolbar"],
	},
];
