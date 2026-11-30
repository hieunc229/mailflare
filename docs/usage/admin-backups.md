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

> **Warning:** Restore replaces all current database records and may sign you out.

1. Take a fresh backup first.
2. Open the backup's actions and choose **Restore from backup**.
3. Confirm.

## Troubleshooting

| Problem | Fix |
| --- | --- |
| "Complete backup setup" | Add the listed values to your Worker, then **Check again** |
| Automatic backups missing | [Scheduled backup checks](../troubleshooting.md#scheduled-backups-are-not-running) |

## Related

- [Move to another database](../databases.md#move-to-another-database)
