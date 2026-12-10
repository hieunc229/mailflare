import * as rJmap from "./routes/jmap/route";
import * as rWellKnownJmap from "./routes/well-known/jmap/route";
import * as r0 from "./routes/drafts/route";
import * as r1 from "./routes/drafts/[id]/route";
import * as r2 from "./routes/drafts/[id]/attachments/route";
import * as r3 from "./routes/drafts/[id]/attachments/[attachmentId]/route";
import * as r4 from "./routes/drafts/[id]/attachments/multipart/route";
import * as r5 from "./routes/drafts/[id]/attachments/multipart/[uploadId]/route";
import * as r6 from "./routes/folders/route";
import * as r7 from "./routes/follow-ups/route";
import * as r8 from "./routes/follow-ups/[id]/route";
import * as r9 from "./routes/mailboxes/route";
import * as r10 from "./routes/mailboxes/[id]/route";
import * as r11 from "./routes/mailboxes/[id]/access/route";
import * as r12 from "./routes/mailboxes/[id]/aliases/route";
import * as r13 from "./routes/mailboxes/[id]/avatar/route";
import * as r14 from "./routes/mailboxes/[id]/promotions/route";
import * as r15 from "./routes/messages/route";
import * as r16 from "./routes/messages/[messageId]/route";
import * as r17 from "./routes/messages/[messageId]/attachments.zip/route";
import * as r18 from "./routes/messages/[messageId]/attachments/[attachmentId]/route";
import * as r20 from "./routes/messages/[messageId]/authentication/route";
import * as r21 from "./routes/messages/[messageId]/cancel-schedule/route";
import * as r22 from "./routes/messages/[messageId]/category/route";
import * as r23 from "./routes/messages/[messageId]/follow-up/route";
import * as r24 from "./routes/messages/[messageId]/invite/route";
import * as r25 from "./routes/messages/[messageId]/labels/route";
import * as r26 from "./routes/messages/[messageId]/metadata/route";
import * as r27 from "./routes/messages/[messageId]/notes/route";
import * as r28 from "./routes/messages/[messageId]/notes/[noteId]/route";
import * as r29 from "./routes/messages/[messageId]/notes/avatar/[userId]/route";
import * as r30 from "./routes/messages/[messageId]/original/route";
import * as r31 from "./routes/messages/[messageId]/read/route";
import * as r32 from "./routes/messages/[messageId]/reschedule/route";
import * as r33 from "./routes/messages/[messageId]/send-now/route";
import * as r34 from "./routes/messages/[messageId]/send-status/route";
import * as r35 from "./routes/messages/[messageId]/snooze/route";
import * as r36 from "./routes/messages/[messageId]/star/route";
import * as r37 from "./routes/messages/[messageId]/status/route";
import * as r38 from "./routes/messages/[messageId]/thread/route";
import * as r39 from "./routes/messages/[messageId]/unsubscribe/route";
import * as r40 from "./routes/messages/actions/route";
import * as r41 from "./routes/messages/bulk/route";
import * as r42 from "./routes/messages/counts/route";
import * as r43 from "./routes/messages/empty/route";
import * as r44 from "./routes/messages/navigation/route";
import * as r45 from "./routes/send/route";
import * as r46 from "./routes/subscriptions/route";
import * as r47 from "./routes/subscriptions/preference/route";
import * as r48 from "./routes/subscriptions/trash/route";
import * as r49 from "./routes/templates/route";
import * as r50 from "./routes/templates/[id]/route";

/** Route handlers by the path they answer under /api, picked up by the build's generated app registry. */
export default {
	"drafts": r0,
	"drafts/[id]": r1,
	"drafts/[id]/attachments": r2,
	"drafts/[id]/attachments/[attachmentId]": r3,
	"drafts/[id]/attachments/multipart": r4,
	"drafts/[id]/attachments/multipart/[uploadId]": r5,
	"folders": r6,
	"follow-ups": r7,
	"follow-ups/[id]": r8,
	"jmap": rJmap,
	"well-known/jmap": rWellKnownJmap,
	"mailboxes": r9,
	"mailboxes/[id]": r10,
	"mailboxes/[id]/access": r11,
	"mailboxes/[id]/aliases": r12,
	"mailboxes/[id]/avatar": r13,
	"mailboxes/[id]/promotions": r14,
	"messages": r15,
	"messages/[messageId]": r16,
	"messages/[messageId]/attachments.zip": r17,
	"messages/[messageId]/attachments/[attachmentId]": r18,
	"messages/[messageId]/authentication": r20,
	"messages/[messageId]/cancel-schedule": r21,
	"messages/[messageId]/category": r22,
	"messages/[messageId]/follow-up": r23,
	"messages/[messageId]/invite": r24,
	"messages/[messageId]/labels": r25,
	"messages/[messageId]/metadata": r26,
	"messages/[messageId]/notes": r27,
	"messages/[messageId]/notes/[noteId]": r28,
	"messages/[messageId]/notes/avatar/[userId]": r29,
	"messages/[messageId]/original": r30,
	"messages/[messageId]/read": r31,
	"messages/[messageId]/reschedule": r32,
	"messages/[messageId]/send-now": r33,
	"messages/[messageId]/send-status": r34,
	"messages/[messageId]/snooze": r35,
	"messages/[messageId]/star": r36,
	"messages/[messageId]/status": r37,
	"messages/[messageId]/thread": r38,
	"messages/[messageId]/unsubscribe": r39,
	"messages/actions": r40,
	"messages/bulk": r41,
	"messages/counts": r42,
	"messages/empty": r43,
	"messages/navigation": r44,
	"send": r45,
	"subscriptions": r46,
	"subscriptions/preference": r47,
	"subscriptions/trash": r48,
	"templates": r49,
	"templates/[id]": r50,
};
