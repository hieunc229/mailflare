/** A folder row used as a label: a name and colour belonging to one mailbox. */
export type Label = {
	id: string;
	mailboxId: string;
	name: string;
	color: string;
};

/** What a list row or an open conversation shows of a label. */
export type LabelChip = Pick<Label, "id" | "name" | "color">;
