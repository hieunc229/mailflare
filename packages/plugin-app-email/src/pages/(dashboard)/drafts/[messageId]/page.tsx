"use client";

import { use } from "react";
import DraftsPage from "../page";
import { OpenDraftOnRoute } from "./open-draft-on-route";
import type { DraftRoutePageProps } from "./types";

export default function DraftMessagePage({ params }: DraftRoutePageProps) {
	const { messageId } = use(params);
	return <><DraftsPage /><OpenDraftOnRoute draftId={messageId} /></>;
}
