import { Info } from "@/components/icons";
import { Tooltip } from "../primitives/tooltip";
import { IconButton } from "./icon-button";

/**
 * Small info circle that shows extra detail on hover, focus or tap. Keep the short description visible beside it.
 *
 * @example
 * <InfoHint text="Saved in this browser." />
 */
export function InfoHint({ text }: { text: string }) {
	return (
		<Tooltip label={text} closeOnClick={false} className="align-middle">
			<IconButton aria-label={text} className="p-0.5 text-fg-muted">
				<Info aria-hidden="true" className="h-3.5 w-3.5" />
				{/* Read by screen readers and found by settings search. */}
				<span className="sr-only">{text}</span>
			</IconButton>
		</Tooltip>
	);
}
