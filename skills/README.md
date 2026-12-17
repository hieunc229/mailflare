# Mailflare agent skills

[Agent Skills](https://agentskills.io) that teach coding agents how to build for [Mailflare](https://github.com/coworkinc/mailflare).

| Skill | Use it for |
| --- | --- |
| [`create`](skills/create/) | Say what you want Mailflare to do. Your agent builds it as a plugin, checks it, and helps you publish it |
| [`publish`](skills/publish/) | Say "publish extension". Your agent opens a pull request that lists your plugin in the plugin library |
| [`deploy`](skills/deploy/) | Put your own Mailflare online (Cloudflare, Docker or Vercel), update it, and install plugins |
| [`manage`](skills/manage/) | Set up and run your Mailflare: domains, mailboxes, accounts, plugins, backups |

## Install

```sh
npx skills add coworkinc/skills
```

## Use

Open your agent and ask, for example:

- "Post to my Slack channel when a customer writes to support@"
- "Add a button in the composer that inserts my meeting link"
- "Let me use Zoom for video calls"
- "Deploy Mailflare to my Cloudflare account"
- "Install this plugin on my Mailflare"
- "Add the domain example.com and make a mailbox"

The agent asks only if something is unclear, tells you what it will build, and waits for your yes.
