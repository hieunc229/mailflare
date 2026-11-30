import assert from "node:assert/strict";
import test, { after } from "node:test";
import { loadFixture } from "./helpers/fixtures.mjs";

// A build without the Resend and SES connectors (the minimal preset).
const fixture = await loadFixture({
	name: "mail-connectors-missing",
	entryPoint: "src/lib/mail-connectors/registry.ts",
	mocks: {
		"@/plugins/generated-mail": "export const mailConnectors = [];",
		"./host": "export function createMailHost() { throw new Error('no host without a connector'); }",
	},
});
const registry = await fixture.import();
after(() => fixture.dispose());

for (const provider of ["resend", "ses"]) {
	test(`${provider} webhooks answer 404 so the provider retries after a redeploy`, async () => {
		const response = await registry.connectorRoute({}, provider, "inbound");
		assert.equal(response.status, 404);
		assert.match((await response.json()).error, /not in this build.*Admin → Plugins/);
	});

	test(`${provider} sending and setup fail with the missing-connector message`, () => {
		assert.throws(() => registry.mailConnector({}, provider), registry.MissingConnectorError);
	});

	test(`${provider} status reads fall back`, async () => {
		assert.equal(await registry.connectorQuery({}, provider, "credentials", null), null);
		assert.equal(await registry.connectorReceivingPresence({}, provider, {}), null);
	});
}
