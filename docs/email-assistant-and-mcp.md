# Email assistant and MCP

Configure the AI provider in **Admin → Agent**. Mailflare supports Cloudflare Workers AI and OpenAI-compatible providers. A custom provider URL saved in the app must be a public HTTPS host; to use a private endpoint (for example a local model), set it with the `AI_BASE_URL` and `AI_API_KEY` environment variables. You can configure multiple models, then choose a model for each mailbox in the assistant's **Settings** view. Assistant chat is available by default once a provider is configured; an admin can turn it off in **Admin → Agent**. The assistant works within the selected mailbox. Mailbox managers can set writing instructions, a draft reviewer, and a daily auto-draft limit. Automatic reply drafts are off until enabled for that mailbox, and a person must review a draft before sending it. **Admin → Agent → View Usage** shows AI request totals, estimated spend, daily usage, and a paginated activity log.

The `list_emails` tool uses cursor pagination: omit `cursor` or set it to `null` for the first page, then pass the exact `nextCursor` returned by the previous page for the same mailbox and folder. A `null` `nextCursor` means there are no more pages. Cursors are message IDs, not page numbers or offsets; an invalid or inaccessible cursor returns retry guidance rather than restarting pagination silently.

You can follow up on an assistant draft in chat. The assistant can revise its body, subject, sender, recipients, and send time, copy an attachment from an email in the selected mailbox, or remove a draft attachment. It reads the latest draft revision before editing. A requested send time does not queue delivery on its own: the assistant creates a review link, and the user confirms the exact draft and time in Mailflare. The composer can also edit an assistant draft, add local files, and request the same review. Apply the latest database migration before using scheduled assistant drafts.

While the assistant is responding, you can enter more messages. They appear in a queue above the prompt and run in order after the current response. You can edit or remove a queued message, or choose **Steer** to stop the current response and send that queued message next. Switching chats or closing the assistant clears the local queue.

To connect an external AI client, create a key in **Settings → API keys** and enable **Allow MCP access**. Choose the permitted mailboxes and mail tools. After creation, copy the key or the ready-made AI agent instructions; the key is shown only once. Connect the client to `https://<your-mailflare-origin>/mcp` using Streamable HTTP and `Authorization: Bearer <key>`. Mail MCP access is limited to the selected mailboxes and the key owner's current permissions. An alias shares its parent mailbox, so selecting that mailbox also includes mail delivered to its aliases. The MCP `request_send` tool creates a review request; sending still requires confirmation in Mailflare. MCP mail tools do not require an AI provider.

MCP clients can use `update_draft` for the same draft fields and attachments, then `request_send` to create a human review for immediate or scheduled delivery. Attachment additions copy an existing file from an email in the key's permitted mailbox; local files are added through the composer.

Mail tools on `/mcp`, by the permission a key needs:

| Permission | Tools |
| --- | --- |
| Read | `list_mailboxes`, `list_emails`, `search_emails`, `get_email`, `get_thread`, `list_templates`, `get_template`, `get_scheduled_send`, `list_conversation_notes` |
| Draft | `draft_email`, `draft_reply`, `update_draft`, `discard_draft`, `cancel_scheduled_send` (also needs a sending right on the mailbox) |
| Organize | `mark_email_read`, `move_email`, `move_emails`, `add_conversation_note`, `update_conversation_note`, `delete_conversation_note` |
| Request send | `request_send`, `get_send_request` |

`list_templates` and `get_template` return only templates saved under the key's mailboxes.

Calendar access uses separate **Read calendar** and **Manage calendar** MCP permissions. The personal calendar exposes `get_calendars`, `get_schedule`, `search_events`, `get_event`, `find_free_time`, `create_event`, `update_events`, and `delete_events`. Calendar-only keys need no mailbox selection. With an MCP key, `create_event` saves immediately; in the in-app assistant it is only proposed, as are draft edits, until you approve them. Updates and deletes are proposals everywhere. Event updates and deletes use series IDs and affect the entire recurring series; these tools record attendees but do not send invitations or cancellations. Supply absolute ISO 8601 times with offsets. Schedule and availability ranges are limited to 90 days.

For management tools, create a separate MCP key in **Admin → API keys**. Its selected domain, account, and mailbox management permissions do not grant access to mail content. This page also provides copyable AI agent instructions after key creation.

## Assistant: the open email

The chat assistant has a `get_current_email` tool that reads the email you have open, when it needs it, along with the rest of its conversation when you ask about the thread or the task needs earlier messages. Nothing about the open email reaches the AI provider unless the assistant calls the tool.

## Assistant: templates, files and emails to several people

The two template tools are also on Mailflare's MCP server (see above). `read_file` and `propose_emails` are in the chat assistant only.

- `list_templates` and `get_template` read your saved templates (the ones in the composer). Links appear as `text (address)`.
- Attach files with the paperclip: CSV or TSV, text formats (txt, md, JSON, XML, YAML, HTML, eml, ics, vcf) and Word `.docx`. PDF, images and Excel files are not supported; save a spreadsheet as CSV. Up to 5 files, 5 MB each, and about 1,000,000 characters of text in total. The browser turns each file into text; `read_file` reads it a page at a time, and the parts it reads go to your AI provider. Files are not stored: they stay with the open chat and are gone after you switch chats or reload.
- `propose_emails` shows a table of up to 50 emails. Open a row to read or edit it, untick rows to leave out, then **Send** (after a confirmation that names recipients you have never emailed or saved), **Save as drafts** or **Cancel**. Only these buttons send; the assistant cannot. Rows are handled one at a time and a failed row can be tried again. Edits are kept until you reload; rows already handled stay marked. Saved drafts need the usual review before sending.

## Assistant: attachments, contacts, folders and follow-ups

These tools are in the chat assistant only, not on Mailflare's MCP server. Four of them only read:

- `read_attachment` reads an attachment of an email, a page at a time: CSV or TSV, text formats and Word `.docx`, up to 5 MB. PDF, images and spreadsheets cannot be read. The parts it reads go to your AI provider.
- `search_contacts` finds your contacts by name or address.
- `list_folders` lists the selected mailbox's custom folders.
- `list_follow_ups` lists your reminders on sent emails that have had no reply, due or still waiting. It only knows about emails that have a reminder.

The rest only propose a change. The panel shows it with an **Approve** button, and nothing happens until you press it; permissions are checked again at that point.

| Tool | Change |
| --- | --- |
| `star_emails` | Star or unstar up to 20 emails |
| `snooze_emails` | Snooze received inbox emails, or end a snooze |
| `move_to_folder` | Move received emails into a custom folder |
| `set_follow_up` | Set (1 to 30 days) or remove a reminder on a sent email |
| `create_inbox_rule` | File future mail into a folder, spam or trash. Cannot forward or reject |
| `unsubscribe_sender` | Unsubscribe the way the reader's button does. If the list only offers a web page, a link appears for you to finish there |
| `save_template` | Save a new email template |
| `add_note` | Add a conversation note, visible to everyone who can read the mailbox |

## Assistant: outside MCP servers

The chat assistant can use remote MCP servers (Streamable HTTP, on a public `https://` address). This is separate from Mailflare's own MCP server described above.

- Add a server under **Settings → MCP credentials**, where it can also be edited and tested before saving. Leaving the token empty while editing keeps the saved one, unless the address changed.
- Or paste its details into the chat: `mcpServers` JSON, `url:` / `token:` lines, an address and token in a sentence, or just an address in a message that mentions MCP. The token is removed from the message before it is stored or sent to the AI provider, and Mailflare asks whether to save it. A server you do not save is used only in the open chat and can be saved later from the panel. **Always save** (also a switch in settings, kept per browser) stops the question.
- A message containing something shaped like a token that cannot be matched to a server address is not sent.
- Servers are saved per account (up to 20). Saved tokens are never shown again.
- A tool the server does not mark as read-only runs only after you choose **Run**; **Deny** refuses it. **Always allow this tool** skips the question for that tool on a saved server; **Ask again** in settings undoes it. The assistant carries on once every question is answered.

### Token encryption

Set `MCP_ENCRYPTION_KEY` to a random string of at least 16 characters (for example `openssl rand -base64 32`): `npx wrangler secret put MCP_ENCRYPTION_KEY` on Cloudflare, an environment variable when self-hosted or on Vercel. Tokens are then stored with AES-256-GCM, so a leaked database or backup does not reveal them. It does not protect against someone who can read the server's environment.

Without the key, Mailflare warns before saving and stores the token in plain text; database backups then contain it. Tokens saved earlier stay as they were until you add them again. If the key changes or is lost, remove and re-add the servers.

This needs database migration `0107_mcp_credentials` (PostgreSQL and MySQL: `0031`).
