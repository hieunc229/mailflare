/** SDK entry for mail provider connectors. Server only. */
import type { MailConnector } from "./mail-types";

export type * from "./mail-types";
export { isInboundSmtpMx, isResendInboundMx } from "../../../src/lib/domains/mx-targets";
export { isPublicHttps } from "../../../src/lib/domains/public-origin";
export { SNS_MAX_AGE_MS } from "../../../src/lib/email/sns-max-age";
export { getEmailAddress, getEmailAddressList } from "../../../src/lib/email/address";
export { mapResendEvent, mapSesNotification } from "../../../src/lib/deliverability/suppression-utils";
export { RequestBodyTooLargeError } from "../../../src/lib/http/errors";
export { readRawBody } from "../../../src/lib/http/request";

export function defineMailConnector<Config>(connector: MailConnector<Config>): MailConnector<Config> {
	return connector;
}
