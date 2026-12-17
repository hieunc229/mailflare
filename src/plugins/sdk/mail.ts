/** SDK entry for mail provider connectors. Server only. */
import type { MailConnector } from "./mail-types";

export type * from "./mail-types";
export { isInboundSmtpMx, isResendInboundMx } from "../../lib/domains/mx-targets";
export { isPublicHttps } from "../../lib/domains/public-origin";
export { MxConflictError } from "../../lib/domains/receiving-dns";
export { SNS_MAX_AGE_MS } from "../../lib/email/sns-max-age";
export { getEmailAddress, getEmailAddressList } from "../../lib/email/address";
export { mapResendEvent, mapSesNotification } from "../../lib/deliverability/suppression-utils";
export { RequestBodyTooLargeError } from "../../lib/http/errors";
export { readRawBody } from "../../lib/http/request";

export function defineMailConnector<Config>(connector: MailConnector<Config>): MailConnector<Config> {
	return connector;
}
