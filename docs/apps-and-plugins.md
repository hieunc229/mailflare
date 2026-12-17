# Apps and plugins

Mailflare is made of **apps** (Email, Calendar, Booking, Drive, Contacts, Calls) and **plugins** (mail providers, database and storage drivers, read receipts). An administrator can switch an app off without breaking the others. Each lives in its own repository (`coworkinc/plugin-<id>`) and is downloaded when Mailflare is built; see [Releasing a plugin](releasing-a-plugin.md).

## Your own app

Any app works by being listed in `mailflare.config.json` and built again. It brings its own name, icon and address in its `package.json`; the menu, the page and its API are made from that, with nothing added inside Mailflare. How to write one: [Releasing a plugin](releasing-a-plugin.md#an-app-with-its-own-page-and-menu-entry).

## Admin → System

Only the primary administrator manages this page.

| Action | What it does |
| --- | --- |
| Switch off / on | Hides the app and stops its jobs. Its data stays. Switching on runs its pending database migrations. |
| Remove | Takes the app out of the list, and so out of the next build. An app with data asks: keep it (default, installing it again finds the data) or delete it once the save succeeded. |
| Remove data | Drops the app's tables and stored files after you type its name. Only while the app is off and nothing that needs it is on. It also clears the app's phone-sync records (CalDAV for Calendar, CardDAV for Contacts), so a phone starts again from an empty list. |

Refused with a reason: switching off or removing the last app that is on, an app another app needs, a provider that a domain still uses, the last mail provider that can send. **Remove data** is not available for Email yet.

Tick one or more plugins on the Installed, Updates or Library tab and use **Actions** to install, update, remove, turn on or turn off all of them. Install, update and remove are one save and one deploy, after a confirmation that shows what else is needed and what does not fit; turn on and off apply at once. The screen shows **Deploying** until the new build is live. How a save works, renames and the plugin list: [Releasing a plugin](releasing-a-plugin.md#install-update-and-remove-admin--system).

Removing an app takes it out of `mailflare.config.json`. An app with data asks whether to keep it (default) or delete it; data is deleted only after the save succeeded. The saved list is final: the background job only adds a database, sending, receiving or provider plugin that is in use and missing from the file (never an app or a feature). If the new build goes live before a requested data deletion ran, Admin → System says which data was kept; use **Remove data** to delete it. If a deploy does not come within 15 minutes, **Undo this change** puts the list back as it was (deleted data does not come back).

## Admin → System

Lists every app and plugin with its version, whether it fits this Mailflare, whether an update exists, and the checks it runs (what is missing and how to fix it). A release of an app that wants an address another app or Mailflare already uses shows as "does not fit", with the address named.

## Email app and mail providers are different

- A **mail provider** (Cloudflare, Resend, Amazon SES, SMTP) sends mail. Every build has at least one that can send.
- The **Email app** is mailboxes, inbox, composer and JMAP. It is optional.

With the Email app **off**:

- Signing up creates the account with no mailbox.
- Mail sent to your domains is refused once (Cloudflare Email Routing, SMTP) or dropped (Resend, SES, IMAP). Nothing is retried.
- A domain shows only its name and status. Switch Email on to set up sending, receiving and mail records.
- The assistant and MCP offer no mail tools, and JMAP answers 404.
- Calendar sends no invitations and Booking sends no mail. Guests already on an event stay.
- Password reset mail still works, but only from **`SYSTEM_EMAIL_FROM`** (or `CF_`, `RESEND_`, `SES_`, `SMTP_SYSTEM_EMAIL_FROM` for one provider). Without Email there are no mailboxes to guess a sender from, so Admin → System shows it as missing until you set it.

## Where people land after sign-in

`"entry"` in `mailflare.config.json` names the app to open first (default `"app-email"`; a change needs a redeploy). When that app is off for the account: the inbox when Email is on; otherwise the first app that is on for it, in menu order; otherwise a small page that says no app is available and offers sign out. The installed web app opens `/` and follows the same rule.

## Booking without Calendar

Booking keeps its own list of bookings. Without Calendar a host can still share a page and see who booked, and two guests cannot take the same time. See [Booking pages](usage/booking.md).
