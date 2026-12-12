import assert from "node:assert/strict";
import test from "node:test";
import { landingPath, SYSTEM_LANDING_PATH } from "../src/lib/apps/landing-utils.ts";

const email = { id: "app-email", href: "/inbox", order: 10 };
const calendar = { id: "app-calendar", href: "/calendar", order: 20 };
const drive = { id: "app-drive", href: "/drive", order: 40 };

test("Email on lands on the inbox", () => {
	assert.equal(landingPath([drive, calendar, email]), "/inbox");
});

test("Email off lands on the first app in menu order", () => {
	assert.equal(landingPath([drive, calendar]), "/calendar");
});

test("the entry app wins while it is on, else the usual rule", () => {
	assert.equal(landingPath([drive, calendar, email], "app-drive"), "/drive");
	assert.equal(landingPath([calendar, email], "app-drive"), "/inbox");
});

test("no app lands on the system page", () => {
	assert.equal(landingPath([]), SYSTEM_LANDING_PATH);
	assert.equal(SYSTEM_LANDING_PATH, "/welcome");
});
