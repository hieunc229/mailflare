# Mail apps

Read your mail in another app with an **app password**: a separate password for one app.

## Prerequisites

- An app that supports **JMAP** (a modern mail protocol).

TODO: Which of IMAP, SMTP and calendar and contacts sync (CalDAV/CardDAV) are ready for users? The app password screen lists them, but the technical docs say only JMAP is served.

## Connect an app

1. Open **Settings → App passwords** and create one.
2. Tick what it can use, and choose the mailboxes.
3. Confirm it is you.
4. Copy the password. **It is shown only once.**
5. In your mail app, enter:

| Field | Value |
| --- | --- |
| Server | `https://<your-mailflare-address>/.well-known/jmap` |
| Username | Any value |
| Password | The app password |

## Remove access

The list under **Your app passwords** shows when and where each was last used. Revoke any you don't recognize.

## Mobile app

You can sign in with your email and password, or scan the sign-in QR code. **Anyone who scans the code can use your mail.**

TODO: Where do users get the mobile app, and which screen shows the QR code?

## Troubleshooting

| Problem | Fix |
| --- | --- |
| Password stopped working | Changing your password or two-step sign-in deletes app passwords. Create a new one. |
| A mailbox is missing | Create a password that includes it |

## Related

- [Account security](account-security.md)
- [JMAP details](../api.md#jmap)
