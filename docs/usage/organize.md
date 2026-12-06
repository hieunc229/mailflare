# Organizing your mail

Sort mail with folders and rules, find it with search, and clear your inbox.

## Create a folder

1. In the sidebar, select **Create folder**.
2. Enter a name and pick a color.

## Sort mail automatically

1. Open **Settings → Rules & Routing**.
2. Select **New rule**.
3. Choose the **Field**, **Match** (contains or exact) and **Value**.
4. Choose a **Destination**, then **Create rule**.

Rules apply to the selected mailbox. Forwarding rules can match sender, recipient or title only, and the address must be a verified Cloudflare destination. Turn on **Also keep a copy** to keep the mail.

To catch marketing mail, match **Newsletter or promotional mail**.

## Search

Press `/` and type.

| Search | Finds |
| --- | --- |
| `invoice` | Words starting with "invoice" |
| `"private window"` | The exact phrase |
| `-word` | Mail without the word |
| `from:maya`, `to:sam`, `subject:report` | One field |
| `has:attachment` | Mail with files |
| `is:unread`, `is:read`, `is:starred` | By status |
| `after:2026-09-01`, `before:2026-09-30` | By date |

## Clear your inbox

| Action | Shortcut | Result |
| --- | --- | --- |
| Archive | `e` | Moves to **Archived** |
| Delete | `#` | Moves to **Trash** |
| Report spam | `!` | Moves to **Spam** and trains the filter |
| Snooze | | Hides until the time you choose; find it in **Snoozed** |
| Star | | Lists it in **Starred** |
| Unsubscribe | | Asks the sender to remove you |

Shortcuts work when enabled under **Settings → Inbox → Shortcuts**. Most actions show **Undo**.

## Empty Trash and Spam

Select **Empty** in the folder, or set **Settings → Inbox → Trash and Spam clean-up**. **Deleted mail cannot be recovered.**

## Export a mailbox

**Settings → Export → Download .mbox** saves headers and message text. Attachments are not included.

## Related

- [Spam protection](../spam-protection.md)
- [Promotions](../promotions.md)
- [Import from Google](../import.md)
