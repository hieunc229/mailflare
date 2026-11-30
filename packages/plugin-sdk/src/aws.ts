/** SDK entry for AWS: the signed client Mailflare also uses for object storage. Server only. */
export { AwsError, awsJson, awsQuery, awsRequest } from "../../../src/lib/aws/client";
export { presignS3Url, sha256Hex, signAwsRequest } from "../../../src/lib/aws/sigv4";
export { xmlBlocks, xmlTag, xmlTags } from "../../../src/lib/aws/xml";
export type * from "../../../src/lib/aws/aws-types";
export type { SesSendingView } from "../../../src/lib/aws/ses-sending-types";
