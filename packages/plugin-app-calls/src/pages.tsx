"use client";

import layout from "./pages/layout";
import page from "./pages/calls/page";
import settings from "./pages/settings";

/**
 * Screens by the name the thin files in src/app ask for. `settings` is shown on Admin -> System -> the app.
 */
export default {
	calls: page,
	layout,
	settings,
};
