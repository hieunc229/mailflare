import { eq, isNull, or, type SQL } from "drizzle-orm";
import { imapUids } from "@/db/schema";

/**
 * Who may see a UID, from the mark recorded with it (`imap_uids.private_user_id`, sync.ts `markOf`): everyone when it is null, else the user it names.
 * The mark changes only together with the UID (a message whose visibility changes gets a new one), so a view built from it moves only inside sync
 * batches. Binds one parameter, like `draftsVisibleTo`, so `DRAFT_FILTER_PARAMS` covers it.
 */
export const uidVisibleTo = (userId: string): SQL => or(isNull(imapUids.privateUserId), eq(imapUids.privateUserId, userId))!;

/** The same rule for raw SQL over `imap_uids` or `imap_expunged` (one parameter: the user). */
export const MARK_VISIBLE_TO_SQL = "(private_user_id IS NULL OR private_user_id = ?)";
