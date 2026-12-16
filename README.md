<img src="public/icon-192.png" alt="Mailflare" width="96" />


# Mailflare

_(previously hieunc229/mailflare)_

Mailflare is a self-hosted alternative to Google Workspace, deploy to Cloudflare, Vercel or Docker. Comes with apps like **Email** with custom domains, **Calendar, Drive, Booking, Calls** with **built-in AI agents**. Or use [skills](#skills) to create your own apps and features



**Don't want to manage a deployment?** Try [Cowork.inc](https://cowork.inc?ref=github), official managed Mailflare platform with high-deliverability email.

<table>
  <tr>
    <td align="center"><img src="screenshots/1.png" alt="Inbox" width="320"><br>Inbox</td>
    <td align="center"><img src="screenshots/2.png" alt="Manage domains" width="320"><br>Domains</td>
    <td align="center"><img src="screenshots/3.png" alt="Manage inboxes" width="320"><br>Mailboxes</td>
  </tr>
  <tr>
    <td align="center"><img src="screenshots/4.png" alt="Calendar" width="320"><br>Calendar</td>
    <td align="center"><img src="screenshots/5.png" alt="Booking" width="320"><br>Booking</td>
    <td align="center"><img src="screenshots/6.png" alt="Drive" width="320"><br>Drive</td>
  </tr>
</table>

## Skills

Teach your AI agent to work with Mailflare ([Agent Skills](skills/README.md)):

| Skill | Use it for |
| --- | --- |
| `create` | Say what you want. Your agent builds it as a plugin. |
| `deploy` | Put Mailflare online, update it and install plugins. |
| `manage` | Domains, mailboxes, accounts, plugins and backups. |

```bash
npx skills add coworkinc/skills
```

## Features

Mailflare has a built-in AI agent and MCP (Model Context Protocol) support to work with your AI Agents

It is modular. The default apps are Email, Calendar, Contacts, Booking, Drive and Video calls. Add or remove apps, or ask your AI agent to build a new one with [skills](#skills).

Below are apps and plugins available

<details>
<summary><strong>Apps</strong></summary>

| App | What you get |
| --- | --- |
| [Email](https://github.com/coworkinc/plugin-app-email) | Personal or shared mailboxes on your domain, with access you control. |
| [Calendar](https://github.com/coworkinc/plugin-app-calendar) | Repeating events with time zones. Attendees get email invitations. |
| [Contacts](https://github.com/coworkinc/plugin-app-contacts) | An address book that fills itself from your mail. |
| [Booking](https://github.com/coworkinc/plugin-app-booking) | A public link so anyone can book a free time on your calendar. |
| [Drive](https://github.com/coworkinc/plugin-app-drive) | Store and share files. |
| [Video calls](https://github.com/coworkinc/plugin-app-calls) | Add a meeting link to any event. |
| [Launcher](https://github.com/coworkinc/plugin-app-launcher) | One home screen for all your apps. |
| [Email accounts](https://github.com/coworkinc/plugin-email-client) | Add Gmail or any other IMAP/SMTP email and use it in your inbox. |

</details>

<details>
<summary><strong>Plugins</strong></summary>

Plugins add to Mailflare. Turn them on or off in Admin.

| Type | Available |
| --- | --- |
| Send and receive mail | [Cloudflare Email](https://github.com/coworkinc/plugin-email-cloudflare), [Resend](https://github.com/coworkinc/plugin-email-resend), [Amazon SES](https://github.com/coworkinc/plugin-email-ses), [SMTP](https://github.com/coworkinc/plugin-email-smtp), [IMAP](https://github.com/coworkinc/plugin-email-imap) |
| Email extras | [Read receipts](https://github.com/coworkinc/plugin-email-tracking), [conversation notes](https://github.com/coworkinc/plugin-email-notes), [unified inbox](https://github.com/coworkinc/plugin-email-unified-inbox) |
| Databases | [Cloudflare D1](https://github.com/coworkinc/plugin-db-d1) (default), [PostgreSQL](https://github.com/coworkinc/plugin-db-postgres) ([postgres.js](https://github.com/coworkinc/plugin-db-postgres-js)), [MySQL](https://github.com/coworkinc/plugin-db-mysql), [Neon](https://github.com/coworkinc/plugin-db-neon), [PlanetScale](https://github.com/coworkinc/plugin-db-planetscale), [Turso / libSQL](https://github.com/coworkinc/plugin-db-libsql), [PGlite](https://github.com/coworkinc/plugin-db-pglite). Works with Supabase, TiDB and more ([databases](docs/databases.md)). |
| File storage | [Cloudflare R2](https://github.com/coworkinc/plugin-storage-r2) (default), [Backblaze B2](docs/deployment.md#object-storage-r2-backblaze-b2-or-aws-s3), [AWS S3](docs/deployment.md#object-storage-r2-backblaze-b2-or-aws-s3) |
| Video calls | [Cloudflare Realtime](https://github.com/coworkinc/plugin-calls-cloudflare), [Jitsi Meet](https://github.com/coworkinc/plugin-calls-jitsi) |

</details>

Mailflare supports 34 languages: English, Português (Brasil), Português (Portugal), Español, Français, Deutsch, Italiano, Nederlands, Polski, Українська, Русский, Türkçe, 中文（简体）, 日本語, 한국어, Bahasa Indonesia, Bahasa Melayu, Tiếng Việt, ไทย, हिन्दी, বাংলা, मराठी, తెలుగు, தமிழ், ગુજરાતી, ಕನ್ನಡ, മലയാളം, ਪੰਜਾਬੀ, සිංහල, Kiswahili, Hausa, plus العربية, اردو and فارسی (right-to-left).

## Deployment

<details>
<summary><strong>Deploy to Cloudflare</strong></summary>

You need:

- A Cloudflare account with your domain on it.
- A Cloudflare API token for `CF_TOKEN` (**required**). [Create it here](https://dash.cloudflare.com/?to=/:account/api-tokens&permissionGroupKeys=%5B%7B%22key%22%3A%225df633d6b41c42bcaf5b4a62b9d14b64%22%2C%22type%22%3A%22edit%22%7D%2C%7B%22key%22%3A%22dc44f27f48ab405392a5f69fe822bd01%22%2C%22type%22%3A%22edit%22%7D%2C%7B%22key%22%3A%22e4589eb09e63436686cd64252a3aebeb%22%2C%22type%22%3A%22edit%22%7D%2C%7B%22key%22%3A%22c4df38be41c247b3b4b7702e76eadae0%22%2C%22type%22%3A%22edit%22%7D%2C%7B%22key%22%3A%2279b3ec0d10ce4148a8f8bdc0cc5f97f2%22%2C%22type%22%3A%22edit%22%7D%2C%7B%22key%22%3A%223030687196b94b638145a3953da2b699%22%2C%22type%22%3A%22edit%22%7D%2C%7B%22key%22%3A%224755a26eedb94da69e1066d98aa820be%22%2C%22type%22%3A%22edit%22%7D%2C%7B%22key%22%3A%22c8fed203ed3043cba015a93ad1616f1f%22%2C%22type%22%3A%22read%22%7D%5D&name=mailflare-runtime) with the permissions already filled in, or add them yourself:
  - All accounts: Email Sending:Edit, DNS Settings:Edit, Email Routing Addresses:Edit
  - All zones: DNS Settings:Edit, Email Routing Rules:Edit, Zone Settings:Edit, DNS:Edit

Steps:

1. Click the button below. Keep the app name `mailflare`, or the app breaks.
2. Add your `CF_TOKEN` when asked.
3. Open the app at `/setup` and create your admin account.
4. Add a domain from the same Cloudflare account.
5. Create your first mailbox and send it a test message.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/coworkinc/mailflare)

Details: [Cloudflare guide](docs/deploy-cloudflare.md). Problems: [troubleshooting](docs/troubleshooting.md).

</details>

<details>
<summary><strong>Deploy to Vercel</strong></summary>

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fcoworkinc%2Fmailflare&env=CRON_SECRET&envDescription=See%20docs%2Fdeploy-vercel.md&envLink=https%3A%2F%2Fgithub.com%2Fcoworkinc%2Fmailflare%2Fblob%2Fmain%2Fdocs%2Fdeploy-vercel.md)

| Need | Options |
| --- | --- |
| Database | A hosted one, such as Turso from the Vercel Marketplace |
| Storage | Vercel Blob (**must be private**; check the [free limits](docs/deploy-vercel.md#storage)), AWS S3 or Backblaze B2 |
| Queues | Vercel Queues (beta) |
| Receiving mail | [Email relay Worker](deploy/cloudflare-email-relay/README.md), Resend or Amazon SES |

The Hobby plan is for non-commercial use. After deploying, add the database and storage, then start the [five-minute schedule](docs/deploy-vercel.md#five-minute-schedule). Keep the database in the same region as the functions, or [first setup](docs/deploy-vercel.md#first-setup) can take many minutes.

Next: [Vercel guide](docs/deploy-vercel.md).

</details>

<details>
<summary><strong>Self-host with Docker</strong></summary>

Runs as one container on any server, with SQLite and local files.

```bash
git clone https://github.com/coworkinc/mailflare && cd mailflare
cp .env.docker.example .env.docker
docker compose up -d --build
```

Edit `.env.docker` first to set how mail is received and sent. To skip the build, use the prebuilt image: `docker compose -f docker-compose.image.yml up -d`.

Next: [self-hosting guide](docs/deploy-docker.md).

</details>

<details>
<summary><strong>Deploy with an AI agent</strong></summary>

Paste this into an AI agent that has terminal access (Claude Code, Codex, Cursor and similar):

```text
Install Mailflare for me from https://github.com/coworkinc/mailflare.

1. Read README.md and the guides in docs/ first.
2. Ask me these, one at a time. Offer the default (first option) and let me choose:
   - Where to deploy: Cloudflare (default), Docker or Vercel.
   - Database: Cloudflare D1 (default), PostgreSQL, MySQL, Turso or SQLite.
   - File storage: Cloudflare R2 (default), Backblaze B2 or AWS S3.
   - Receiving mail: Cloudflare Email (default), Resend or Amazon SES.
   - Sending mail: Resend (default), Amazon SES or Cloudflare Email.
   - Apps and plugins to keep. Default is all.
3. If the host needs tokens, tell me exactly which ones and send me the link to
   create each. On Cloudflare that is two: a deploy token (for Wrangler, permissions
   in docs/deploy-cloudflare.md) and a runtime token for CF_TOKEN (use the "Create it
   here" link in the README). Ask me to paste them using a secret input, then fill
   them in yourself. Never print them, commit them, or pass them as command arguments.
4. Deploy with my choices. Keep the Worker name exactly "mailflare" on Cloudflare.
   Do not run remote database migrations yourself. The /setup page does that.
5. Give me the app URL and anything I still need to do. I will open /setup, create
   the admin account and connect my domain.
```

Token permissions: [deployment guide](docs/deploy-cloudflare.md#deploy-with-an-ai-coding-agent).

</details>

<details>
<summary><strong>Local development</strong></summary>

```bash
cp .dev.vars.example .dev.vars
npm install
npm run db:migrate:local
npm run dev
```

Add your Cloudflare credentials to `.dev.vars`, then open [localhost:3000](http://localhost:3000).

| Command | What it does |
| --- | --- |
| `npm run db:seed` | Load sample data (the app must be running) |
| `npm run build` | Build the Worker |
| `npm run deploy` | Build and deploy |
| `npm run lint` | Lint |

A schema change needs a migration for each database type. See [migrations](docs/databases.md#migrations).

</details>

## Documentation

### Using Mailflare

- [Getting started](docs/usage/getting-started.md)
- [Writing and sending email](docs/usage/email.md)
- [Organizing your mail](docs/usage/organize.md)
- [Contacts](docs/usage/contacts.md)
- [Calendar](docs/usage/calendar.md)
- [Calendar and contacts sync](docs/caldav-carddav.md)
- [Booking pages](docs/usage/booking.md)
- [Drive](docs/usage/drive.md)
- [Account security](docs/usage/account-security.md)
- [Mail apps](docs/usage/mail-apps.md)
- [Managing people and mailboxes](docs/usage/admin-users.md)
- [Backup and restore](docs/usage/admin-backups.md)

### Setup and reference

- [Deployment and configuration](docs/deployment.md)
- [Deploying to Cloudflare](docs/deploy-cloudflare.md)
- [Self-hosting with Docker](docs/deploy-docker.md)
- [Deploying to Vercel](docs/deploy-vercel.md)
- [Databases](docs/databases.md)
- [Sending and receiving providers](docs/providers.md)
- [Cloudflare mail](docs/provider-cloudflare.md)
- [Resend](docs/provider-resend.md)
- [Amazon SES](docs/provider-ses.md)
- [Troubleshooting](docs/troubleshooting.md)
- [Importing from Google Takeout](docs/import.md)
- [Email assistant and MCP](docs/email-assistant-and-mcp.md)
- [Spam protection](docs/spam-protection.md)
- [Promotions and subscriptions](docs/promotions.md)
- [Bounce and complaint suppression list](docs/deliverability.md)
- [DMARC aggregate reports](docs/dmarc-reports.md)
- [MTA-STS and TLS reports](docs/mta-sts.md)
- [Security notes](docs/security.md)
- [API and integrations](docs/api.md)
- [Interface languages](docs/localization.md)

## License

See [LICENSE](LICENSE).
