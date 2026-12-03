# Getting started

Set up your workspace after deploying Mailflare: admin account, domain and first mailbox.

## Prerequisites

- A [deployed Mailflare](../deployment.md#platforms).
- A domain that uses Cloudflare DNS.

## Set up your workspace

1. Open `/setup` on your Mailflare address and create the admin account.
2. On **Connect mail routing**, add your domain.
3. If asked about existing MX records, read the warning, then decide.
4. On **Create your first mailbox**, choose the address.
5. Select **Go to inbox**.
6. Send an email to the new address from another account.

> **Warning:** **Delete MX records and continue** removes your current mail records. Your previous mail provider stops receiving mail for the domain.

## Find your way around

| Place | Use it for |
| --- | --- |
| Apps menu | Inbox, Calendar, Drive, Contacts |
| Mailbox selector | Switch inbox |
| Account menu | Settings, Admin, add another account, sign out |
| Search (press `/`) | Find mail |
| Command palette (`⌘K`) | Jump to actions |

## Make it yours

| Setting | Where |
| --- | --- |
| Name, picture, recovery email, signature | **Settings → Account** |
| Language, time zone | **Settings → Account** |
| Light or dark theme, reading layout, conversations | **Settings → Inbox** |

Set a **recovery email**. Password reset needs it.

## Troubleshooting

| Problem | Fix |
| --- | --- |
| Domain check fails | Confirm the domain is on the Cloudflare account of your [`CF_TOKEN`](../deploy-cloudflare.md#1-create-cf_token) |
| Test email missing | [Inbound mail checklist](../troubleshooting.md#inbound-mail-is-not-arriving) |

## Next

- [Send email](email.md)
- [Add people](admin-users.md)
