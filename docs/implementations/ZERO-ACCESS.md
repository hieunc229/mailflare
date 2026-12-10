# Zero-access email implementation plan

Status: plan only, written December 9, 2026. Nothing is built yet. This covers email first; calendar, contacts, Drive and notes come later.

## Goal

When a user turns on zero-access, the server can no longer read their stored mail. Only the user's own devices can unlock it.

The server still sees mail at two unavoidable moments:

- Incoming mail arrives readable over SMTP. The server processes it, then locks it and deletes the readable copy.
- Mail sent to outside recipients leaves readable. Only the stored Sent copy is locked.

## Decisions

| Topic | Decision |
| --- | --- |
| Format | OpenPGP (openpgp.js). Users can export their keys and mail and read them elsewhere. |
| Keys | One key per mailbox (address), each locked with the user's own key. Keys are created in the browser. The server stores public keys and locked private keys only. |
| Login | One password. The browser stretches it with Argon2 and splits the result into a login value (sent to the server, hashed again and stored) and an unlock key (never leaves the device). |
| Recovery | A recovery phrase is shown once when zero-access is turned on. Without it, a lost password means lost mail. |
| Opt-in | Per user, off by default. |
| Subject | Per-user option: locked or readable. |
| Search | Per-user option: blind index (default) or local index. |
| Old mail | Not optional. Turning zero-access on locks all existing mail in a background job. |
| AI | Per-session permission. The browser hands over keys for single messages only. |

## How locking works

- OpenPGP locks each message with its own random message key, then locks that message key with the mailbox public key.
- The server can lock data at any time (it has the public key) but can never unlock it.
- Rule: the server uses readable mail at the last moment it needs it, locks it, then deletes the readable copy.

What gets locked: body (text and HTML), snippet, attachments, raw MIME, and the subject when that option is on.

What stays readable: from, to, cc, bcc, reply-to, dates, flags (read, starred, labels, folder, status), `providerMessageId`, `inReplyTo`, `references`, `threadId`, spam score and verdict, category. This keeps lists, threading, rules and server-side filters working.

## Phases

### Phase 1: Keys and login

- New user settings: zero-access on/off, lock subject on/off, search mode.
- New storage for each user: user public key, locked user private key, locked search key, key version. Each mailbox gets a public key and a private key locked with the user key. Schema changes in all three dialects (SQLite, PostgreSQL, MySQL).
- Login (`src/app/api/auth/login`, `src/lib/auth/password.ts`): the browser derives the login value and unlock key from the password with Argon2. The server stores a hash of the login value, never the password.
- Turning zero-access on: the user enters their password once so the browser can create the new login value, the keys and the recovery phrase.
- Signup and password change (`src/app/api/auth/register`, account settings): the browser creates the new login value and re-locks the user private key.
- Phone app login (`src/app/api/auth/device`): same split, done on the device.
- User created by an admin: the server sets the first password, so keys are created at the user's first login.
- Password reset by link or by admin (`src/lib/auth/password-reset.ts`, `src/lib/auth/admin.ts`): old mail stays locked. It can be unlocked only with the recovery phrase. The UI must say this before the reset.
- MFA and app passwords: unchanged. App passwords never unlock mail.

### Phase 2: Incoming mail

- `worker.ts` `email` handler: unchanged. It still writes raw MIME to R2 and enqueues.
- `processInboundMessage` (`src/lib/email/inbound.ts`) and `intakeIncomingMail` (`src/lib/email/intake.ts`): after routing, spam scoring, parsing, contact upsert, webhooks and notifications, lock the content with the mailbox public key.
- Locked content goes in new columns. `textBody`, `htmlBody`, `snippet` (and `subject` when locked) are left empty, so the FTS5 triggers index nothing for locked rows.
- Rewrite raw MIME and attachments in `env.BUCKET` as locked objects and delete the readable versions.
- Blind index: also store a locked word list for the message (see Phase 5).
- A per-row flag marks the message as locked.
- Notification previews keep working: they are built at arrival, and native push already encrypts them to each device's key (`src/lib/push/native-crypto.ts`).

### Phase 3: Reading

- The browser unlocks the user key with the unlock key, then the mailbox keys.
- The message list, reader and attachment downloads fetch locked data and unlock it in the browser.
- With the subject locked, the browser unlocks each subject in the list (about 50 per page).
- Unlocked content is kept in memory, or in browser storage locked with a device key if the user allows it.

### Phase 4: Sending and drafts

- Drafts are locked in the browser before they are saved.
- On send, the browser sends the readable message once. `deliverEmail` (`src/lib/email/send.ts`) delivers it, then locks the stored Sent copy.
- Scheduled send and undo-send keep the readable message until delivery, then lock it.
- Forwarding copies locked attachments as they are. The browser unlocks them for the outgoing message.

### Phase 5: Search

Always on the server: sender, recipients, date, flags, labels, folder, and the subject when it is not locked.

**Blind index (default)**

- A random search key, locked with the user key, never leaves the device.
- At arrival the server stores the message's word list locked with the public key.
- On the next login the browser unlocks the word lists, scrambles each word with the search key (HMAC), uploads the codes and deletes the word list. This runs in the background in batches.
- To search, the browser scrambles the query words and the server matches the codes against the index.
- Whole words only: no phrase, prefix or typo-tolerant search.
- A message is searchable only after a device has processed its word list.
- Cap the words per message (for example the subject plus the first N unique words) to limit database rows.

**Local index**

- The browser downloads and unlocks all mail and builds an index on the device, stored locked in browser storage.
- Optional embeddings, made either on the device or by the server at arrival (then locked with the public key).
- Works per device only. The phone app keeps its own index.

Free-text search on locked rows never uses the FTS5 index or the `LIKE` fallback in `src/lib/search/conditions.ts`.

### Phase 6: Old mail

- Turning zero-access on locks new mail immediately and starts a background job for existing mail.
- The job locks messages in small batches (same pattern as the promotions backfill), using only the public key. The UI shows progress.
- Readers check the per-row flag while the job runs. Search covers both kinds of row until the job finishes.
- The browser processes old word lists for the blind index gradually after login.

### Phase 7: AI by session

- The user turns on "Allow AI for this session".
- AI search goes through the browser: the browser scrambles the words for the blind index, or searches its local index.
- The browser unlocks the message keys for the matching messages only and sends them. The server keeps them in memory with a time limit and drops them when the session ends.
- The private keys and the search key are never sent.
- Work that runs with no user present (auto-drafts, scheduled agent runs, external MCP clients) cannot read locked mail.

### Turning zero-access off

- The browser unlocks the keys and sends them to the server, which unlocks all mail in a background job and rebuilds the server search index.

## Concerns

- **Passkey login.** A passkey login has no password, so there is no unlock key. Either ask for the password to unlock after a passkey login, or derive the unlock key from the passkey (WebAuthn PRF extension) where the browser supports it.
- **Shared mailboxes (`mailbox_access`).** A new member needs the mailbox key, which only an existing member's browser can hand over (locked with the new member's public key). Until then the new member cannot read the mail. Removing a member should create a new mailbox key for future mail.
- **Trust in the web app code.** The server delivers the code that unlocks mail, so a compromised server could steal keys. The phone app and published build fingerprints reduce this.
- **What the blind index leaks.** The server can see which messages share a word, how often a word appears, and which codes are searched. If the search key ever reached the server, it could match common words against the codes and recover much of the content.
- **Database cost.** A blind index adds about 100 to 300 rows per message, which is heavy on D1. Locking old mail fires the existing message triggers (JMAP change log, search index) on every update, so about two to three row writes per message.
- **Server CPU.** OpenPGP locking on Workers is limited by CPU time. Large attachments must be processed in pieces.
- **Readable window.** Raw mail waits readable in R2 while queued, up to about an hour when inbound retries run. Scheduled sends hold readable content until delivery. Logs must never include content.
- **Features that read content later.**
  - Promotions backfill: classify at arrival only.
  - Spam learning from "mark as spam" (`src/lib/spam/classifier.ts`): the browser sends the needed words when the user reports spam.
  - Auto-draft context and the email assistant outside a session.
  - JMAP clients (`src/lib/jmap/`): block JMAP for zero-access users, or return locked OpenPGP mail.
  - Export (`src/lib/export/mbox.ts`): export locked OpenPGP mail plus the key, or unlock in the browser.
- **Leaks outside email.** Calendar events created from invitations, contacts picked up from senders, and webhook bodies are readable. With zero-access on, webhooks should leave out bodies.
- **Backups and account transfer** (`src/lib/backups/`) must include the locked keys, or restored mail can never be unlocked.
- **Recovery.** If both the password and the recovery phrase are lost, the mail is gone. The UI must say so clearly when turning zero-access on and before any password reset.
- **Size.** openpgp.js adds a few hundred KB to the web app. Large attachments are unlocked in the browser.
- **Phone app.** Needs OpenPGP, unlocking keys on the device, and its own blind index or local index work.

## Order

Phase 1 → 2 → 3 → 4 → 6 → 5 → 7. After Phase 3, early users can turn it on and use it without content search.
