<img src="public/icon-192.png" alt="Mailflare" width="96" />


# Mailflare

A self-hosted alternative to Google Workspace: **custom domain email**, **calendar, Drive, booking** and **built-in AI agents**. For people and teams who want their own mail on Cloudflare, Docker or Vercel.

**Don't want to manage a deployment?** Try [Mailflare Cloud](https://mailflare.co?ref=github), with high-deliverability email.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/hieunc229/mailflare) 
<a href="https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fhieunc229%2Fmailflare&amp;env=CRON_SECRET&amp;envDescription=See%20docs%2Fdeploy-vercel.md&amp;envLink=https%3A%2F%2Fgithub.com%2Fhieunc229%2Fmailflare%2Fblob%2Fmain%2Fdocs%2Fdeploy-vercel.md" rel="nofollow"><img src="https://camo.githubusercontent.com/ff0e5692ba93a62d065d9523e5a7e15ed5e2e15a2866758b3276a4f7b77eaac6/68747470733a2f2f76657263656c2e636f6d2f627574746f6e" alt="Deploy with Vercel" data-canonical-src="https://vercel.com/button" style="max-width: 100%;height: 39px;"></a>

## Screenshots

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

## Features

| Feature | What you get |
| --- | --- |
| Email | Personal or shared mailboxes on your domain, with access you control. Send and receive with Cloudflare Email, Resend or Amazon SES. |
| Routing rules | Store, forward, reject or sort incoming mail, including one rule for newsletters and promotions. |
| Calendar | Repeating events with time zones. Attendees get email invitations. |
| Booking | A public link so anyone can book a free time on your calendar. |
| Drive | Store and share files. |
| AI agents | Search mail, draft replies and manage events. Connect other AI tools over MCP (Model Context Protocol). |
| Admin | Users, API keys, webhooks, audit logs and backups. |
| Import | Mail from IMAP, Gmail Takeout, `.eml` and `.mbox`. Calendar events, contacts and Drive files from [Google Takeout](docs/import.md). |
| Databases | Cloudflare D1 (default), PostgreSQL, MySQL, Turso / libSQL or a SQLite file. Set `DATABASE_URL` to switch. Works with Supabase, Neon, PlanetScale, TiDB and more ([databases](docs/databases.md)). |
| File storage | Cloudflare R2, Backblaze B2 or AWS S3. |
| Hosting | Cloudflare Workers, one Docker container, or Vercel. |

Mailflare supports 34 languages: English, Português (Brasil), Português (Portugal), Español, Français, Deutsch, Italiano, Nederlands, Polski, Українська, Русский, Türkçe, 中文（简体）, 日本語, 한국어, Bahasa Indonesia, Bahasa Melayu, Tiếng Việt, ไทย, हिन्दी, বাংলা, मराठी, తెలుగు, தமிழ், ગુજરાતી, ಕನ್ನಡ, മലയാളം, ਪੰਜਾਬੀ, සිංහල, Kiswahili, Hausa, plus العربية, اردو and فارسی (right-to-left).

## Cost

You can receive and send mail for free.

| Task | Service | Price |
| --- | --- | --- |
| Receive | Cloudflare Email Routing | Free |
| Send | Resend | Free tier: 3,000 emails a month |
| Send | Amazon SES | Free tier |
| Send | Cloudflare Email Sending | Needs the $5/month Paid Workers plan |

New Amazon SES accounts start in a sandbox. Ask AWS for production access to lift it. Prices change, so check [Resend](https://resend.com/pricing), [Amazon SES](https://aws.amazon.com/ses/pricing/) and [Cloudflare](https://developers.cloudflare.com/workers/platform/pricing/).

## Deploy to Cloudflare

You need:

- A Cloudflare account with your domain on it.
- A [Cloudflare API token](https://github.com/hieunc229/mailflare/issues/24#issuecomment-5523686105) for `CF_TOKEN` (**required**) with these permissions:
  - All accounts: Email Sending:Edit, DNS Settings:Edit, Email Routing Addresses:Edit
  - All zones: DNS Settings:Edit, Email Routing Rules:Edit, Zone Settings:Edit, DNS:Edit

Steps:

1. Click **Deploy to Cloudflare** above. Keep the app name `mailflare`, or the app breaks.
2. Add your `CF_TOKEN` when asked.
3. Open the app at `/setup` and create your admin account.
4. Add a domain from the same Cloudflare account.
5. Create your first mailbox and send it a test message.

Details: [Cloudflare guide](docs/deploy-cloudflare.md). Problems: [troubleshooting](docs/troubleshooting.md).

## Self-host with Docker

Runs as one container on any server, with SQLite and local files.

```bash
git clone https://github.com/hieunc229/mailflare && cd mailflare
cp .env.docker.example .env.docker
docker compose up -d --build
```

Edit `.env.docker` first to set how mail is received and sent. To skip the build, use the prebuilt image: `docker compose -f docker-compose.image.yml up -d`.

Next: [self-hosting guide](docs/deploy-docker.md).

## Deploy to Vercel

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fhieunc229%2Fmailflare&env=CRON_SECRET&envDescription=See%20docs%2Fdeploy-vercel.md&envLink=https%3A%2F%2Fgithub.com%2Fhieunc229%2Fmailflare%2Fblob%2Fmain%2Fdocs%2Fdeploy-vercel.md)

| Need | Options |
| --- | --- |
| Database | A hosted one, such as Turso from the Vercel Marketplace |
| Storage | Vercel Blob (**must be private**; check the [free limits](docs/deploy-vercel.md#storage)), AWS S3 or Backblaze B2 |
| Queues | Vercel Queues (beta) |
| Receiving mail | [Email relay Worker](deploy/cloudflare-email-relay/README.md), Resend or Amazon SES |

The Hobby plan is for non-commercial use. After deploying, add the database and storage, then start the [five-minute schedule](docs/deploy-vercel.md#five-minute-schedule). Keep the database in the same region as the functions, or [first setup](docs/deploy-vercel.md#first-setup) can take many minutes.

Next: [Vercel guide](docs/deploy-vercel.md).

## Deploy with an AI agent

Paste this into an AI agent that has terminal access (Claude Code, Codex, Cursor and similar):

```text
Install Mailflare for me from https://github.com/hieunc229/mailflare on my Cloudflare account.

1. Read README.md, docs/deploy-cloudflare.md and wrangler.jsonc first.
2. Ask me for my Cloudflare account ID and two API tokens, using a secret input:
   a deploy token (for Wrangler) and a runtime token (the Worker secret CF_TOKEN).
   Never print them, commit them, or pass them as command arguments.
3. Keep the Worker name exactly "mailflare". Create or reuse the D1 database
   "mailflare", the R2 bucket "mailflare-raw", and the queues "mailflare-inbound",
   "mailflare-outbound" and "mailflare-agent".
4. Install dependencies, run `npm run deploy`, and set CF_TOKEN as a Worker secret.
   Do not run remote database migrations yourself. The /setup page does that.
5. Give me the app URL and anything I still need to do. I will open /setup, create
   the admin account and connect my domain.
```

Token permissions: [deployment guide](docs/deploy-cloudflare.md#deploy-with-an-ai-coding-agent).

## Local development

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
