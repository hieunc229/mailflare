/** SDK entry for AWS: the signed client Mailflare also uses for object storage. Server only. */
export { AwsError, awsJson, awsQuery, awsRequest } from "../../lib/aws/client";
export { presignS3Url, sha256Hex, signAwsRequest } from "../../lib/aws/sigv4";
export { xmlBlocks, xmlTag, xmlTags } from "../../lib/aws/xml";
export type * from "../../lib/aws/aws-types";
export type { SesSendingView } from "../../lib/aws/ses-sending-types";
