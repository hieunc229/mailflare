# Importing from Google Takeout

Move your Google Calendar events, contacts and Drive files into Mailflare. This page does not cover mail import.

## Prerequisites

- For contacts: you own the address book, and database migrations are applied.

## Steps

1. Open [Google Takeout](https://takeout.google.com) and choose **Deselect all**.
2. Tick **Calendar**, **Contacts** or **Drive**.
3. Export once. Download every `.zip` from Google's email.
4. In Mailflare, open **Settings → Import → Google Takeout: Calendar, Contacts, Drive**.
5. Pick all the files. A card appears for each kind found.
6. For contacts, select the target mailbox at the top of the page first.
7. Use **Preview** (calendar, contacts), then start the import.
8. **Keep the tab open** until it finishes.

Files are opened in your browser. If an import stops, pick the same files again: finished items are not added twice.

Accepted files:

| Kind | Files |
| --- | --- |
| Calendar | `.zip` or `.ics` (one per calendar) |
| Contacts | `.zip` or `.vcf`; or Google CSV (contacts.google.com → Export → Google CSV, including the older `FF FE` encoded style) |
| Drive | `.zip` (pick all parts together or one at a time) |

## Calendar

- Each Google calendar becomes a **color**. Calendar names are not kept.
- Your address is removed from guest lists, and declined events are skipped (turn off **Skip events you declined**).
- **Import reminders** keeps the smallest reminder before the start.
- No emails or invitations are ever sent.
- Already imported or invited events are skipped. Nothing is overwritten; delete an event to re-import it.

### What changes or is lost

| Google Calendar | In Mailflare |
| --- | --- |
| All-day events | Midnight to midnight in your time zone |
| Every N days or weeks, yearly, "second Tuesday", other unsupported rules | **One event on the first date** (counted as simplified) |
| Monthly on the 29th–31st | One event on the first date (Mailflare would handle short months differently) |
| Invalid end date or count (count: 1–10,000) | One event on the first date |
| Daily, weekly, multi-day weekly, monthly by date | Repeats, including exceptions |
| Several reminders | Smallest only; absolute and end-based ones ignored |
| Guests | Up to 100 addresses; replies not kept |
| Organizer (not you) | Added to the description |
| Meet link | `Join:` line in the description (and location if empty); HTTPS only |
| Event URL | Added to the description; HTTPS only |
| Attachments, categories, visibility, free/busy, custom time zones | Dropped; unknown time zones use yours |

HTML becomes plain text. Links are never opened.

## Contacts

- **One contact per email address.** Other addresses show under **Other addresses**.
- Names you typed are kept. Other names are replaced by the imported one.
- Imported contacts count as saved contacts (spam filter, send review). Blocked contacts stay blocked; remote-content settings stay.
- Phones, addresses, organization, title, birthday and note are saved, read-only. Later imports add phones and addresses and never erase details. Only mailbox managers see them.
- **Import photos** (vCard only): adds JPEG, PNG, GIF or WebP up to 10 MB to contacts without one. Photo links, CSV photos and Gravatar are not used.
- In a shared mailbox you do not own, import is disabled.

### What changes or is lost

| Google Contacts | In Mailflare |
| --- | --- |
| No email address | Not imported (counted; first five named) |
| Invalid address | Skipped; others import |
| Over 20 addresses, 20 phones or 10 postal addresses | Extra ones dropped |
| Phone and address labels | Shortened to 32 characters |
| Websites, chats, relations, custom fields, groups, nicknames, phonetic names, other dates | Dropped |
| Notes | First 4,000 characters |

CSV files need a Google contacts header row.

## Drive

- Folders are recreated inside a new `Google Drive (date)` folder (default), the top of My Drive, or a folder you pick. Same-named folders are reused.
- Google Docs, Sheets and Slides arrive as `.docx`, `.xlsx`, `.pptx`.
- A file with the same name **and** size is skipped, even if the content differs. Same name, different size: saved as `name (1).ext`, up to `(99)`.
- Corrupt files (checksum or size mismatch) are reported, not saved.
- HTML, SVG, XML, scripts and unknown types are stored as plain downloads.
- Dates, `.json` side files, shortcuts and files shared with you are not imported.
- Skipped: links on disk, encrypted entries, bad names (`..`, absolute, too long) and junk (`.DS_Store`, `Thumbs.db`, `__MACOSX`). The card counts them.
- Hidden control characters are removed from names.
- If your export has no `Drive` folder, choose the folder that holds your files.

Resuming a large file first re-reads the uploaded part from your computer, so it takes a moment.

## Limits

### Calendar

| Item | Limit |
| --- | --- |
| `.ics` file | 64 MB |
| Events per file | 50,000 |
| One request | 50 series, 500 events, 1,000 events in all; 256 KB (1 MB hard) |
| One series | 500 changes, 512 KB |
| Excluded dates per series | 1,000, plus cancelled, declined or changed ones |
| Title, location | 500 characters |
| Description | 8,000 characters |

### Contacts

| Item | Limit |
| --- | --- |
| `.vcf` or `.csv` file | 64 MB |
| Contacts per file | 50,000 |
| One request | 100 contacts, 400 addresses; 256 KB (1 MB hard) |
| One vCard contact | 128 KB without photo |
| Photo | 10 MB source, about 750 KB base64 per line |
| Name | 100 characters |

### Drive

| Item | Limit |
| --- | --- |
| Storage per user | Set by admin; import stops with **Drive storage is full** |
| One file | About 640 GB (10,000 parts of 64 MiB); mail attachment limits (100 MB by default) do not apply |
| Files per import | 200,000 |
| Entries per zip | 500,000; 64 MB directory |
| Folder depth | 24, including parent folders |
| Name | 255 characters |
| One planning request | 140 files in 25 folders, or 100 paths with 64 folders |

### Cloudflare Free plan (estimates)

These come from reading the code, not measurements. Paid plans and your own server have no such limits.

| Daily limit | Roughly |
| --- | --- |
| 100,000 requests | 33,000 small files (3 requests each, plus 1 per extra 64 MiB) |
| 100,000 rows written | 15,000 files |
| 5 million rows read | With a per-user storage limit and 10,000 items already stored: about 500 files |

Over 5,000 files, the card offers **Import only this folder**. Repeat after limits reset.

## Troubleshooting

| Problem | Cause | Fix |
| --- | --- | --- |
| Import stops | Tab closed or limit hit | Pick the same files again |
| "Too many requests" | Rate limit | Mailflare retries five times; then try later |
| Large calendar or contact requests fail | Too big | They are split and retried automatically; oversize items are counted |
| Drive stops after 5 failures | Server problem | Fix it, then retry |
| "Apply pending database migrations" | Old database | Migrate in **Admin → Settings** |
| Import button off | Not the address book owner | Use your own mailbox |

The import screen is machine-translated. [Corrections](localization.md) are welcome.
