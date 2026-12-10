# Backup and restore

Save your Mailflare records and bring them back. For administrators.

A backup holds database records. Mail files and attachments stay in [file storage](../deployment.md#object-storage-r2-backblaze-b2-or-aws-s3).

## Back up now

1. Open **Admin → Backups**.
2. Select **Back up**.
3. Wait for **completed** in **Backup history**, then download it if you want a copy.

## Back up automatically

1. Under **Settings**, turn on **Automatic backup**.
2. Choose daily, weekly or monthly (days 1–28). It runs at 02:00 UTC.
3. Optional: delete old backups after a number of days.
4. Select **Save settings**.

Keep all table groups selected. **Only a backup with every group can be restored.**

## Restore

> **Warning:** A full restore replaces all current database records and may sign you out. A safety copy of the current data is saved first.

1. Take a fresh backup first.
2. Open the actions menu (⋮) and choose **Restore from backup**, then pick the backup file.
3. Read the **Restore preview**. Nothing is written yet. It shows, for each app, whether its data **will restore** or **will skip**, and why.
4. Answer every conflict. The recommended option is marked. Choosing **Cancel** (or an option that says to fix something first) changes nothing.
5. Select **Restore** and confirm.

| Conflict | Options |
| --- | --- |
| The backup has data for an app that is not installed, is off, or had its data removed | Install or switch on the app first, then restore again · skip the app (only when it has no data tables here) · restore its data too, leaving the app off · cancel |
| The backup was made on a newer version | Update first, then restore · restore anyway and drop the fields this version does not have · cancel |
| The backup was made on an older version | Restore, then run the pending migrations (automatic) · cancel |
| Plugin on/off states differ | This installation's states are kept. Tick a plugin to take the backup's state instead |
| Stored files the backup refers to are missing | Restore and list the missing files · cancel |

A backup from before versions were recorded restores too; the preview says "versions unknown".

### Restore one app

In the preview, set **What to restore** to one app. Only that app's data is replaced; accounts and everything else stay as they are. A safety copy is saved first, and only that app's conflicts need an answer.

### Keep an app's data before removing it

In **Admin → Plugins**, removing an app that has data asks what to do: download its data then remove it, remove it and keep the data, remove the data too, or cancel. Installing an app over data it left asks: use the existing data, download it and start empty, or cancel. The download is a backup file of that app alone; restore it with **Restore from backup**.

### Restore from the API or MCP

An admin API key with the **Restore backups** permission (primary administrator only) can list backups (`GET /api/v1/backups`), preview (`POST /api/v1/backups/restore` with `{ "backupId", "preview": true }`) and restore (the same call with `choices`: the preview's `token`, one option per conflict in `decisions`, optional `useBackupStates` and `onlyApp`). A restore with an unanswered conflict, or with a token that no longer matches, is refused with the preview and changes nothing. The `manage_backups` MCP tool does the same.

## Troubleshooting

| Problem | Fix |
| --- | --- |
| "Complete backup setup" | Add the listed values to your Worker, then **Check again** |
| Automatic backups missing | [Scheduled backup checks](../troubleshooting.md#scheduled-backups-are-not-running) |

## Related

- [Move to another database](../databases.md#move-to-another-database)
