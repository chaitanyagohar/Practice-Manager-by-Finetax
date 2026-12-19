# Staging and switch checklist

Read [the deployment settings](ops/OPERATIONS.md) before starting. This build uses a separate schema and does not upgrade the original Supabase tables in place.
## Set up a private database

Use an isolated PostgreSQL database. A Supabase PostgreSQL connection can be evaluated if it supports the required roles, grants and transaction settings. The earlier Supabase HTTP credentials are insufficient. Keep the original practice running separately during testing. Avoid exposing the duesk schema through a public API.

1. Install Node 24 and run `npm ci --ignore-scripts`. Use the application as a standalone Express server behind HTTPS. Existing serverless deployment settings need separate review.
2. Give a provisioning process `DUESK_ADMIN_URL` through your secret manager. It needs schema and role administration or a DBA-prepared equivalent. Run `npm run migrate`. Review `db/schema.sql` first. It creates a private schema, a NOLOGIN group called duesk_app and forced row policies. The migration can be repeated on this schema.
3. Create a dedicated, unprivileged login, for example duesk_web. It needs membership of duesk_app, with permission to assume that role. Do not give the web login schema ownership or provisioning rights. The provisioning login also needs to assume duesk_app after workspace creation. A DBA can configure the memberships with these statements, substituting the actual login names.

```sql
GRANT duesk_app TO duesk_web;
GRANT duesk_app TO duesk_provisioner;
```

4. Provide a unique initial password via `DUESK_INITIAL_PASSWORD` to the provisioning process. Run `npm run firm -- demo-one "Demo One" partner`. The firm code uses 2–40 lowercase letters, digits or hyphens and begins with a letter or digit. The password must have at least 12 characters and at most 72 UTF-8 bytes. Remove the initial password from the process environment after setup. Never use the fictional demo password.
5. Use the restricted login in DATABASE_URL. Set the exact HTTPS origin, private scanner, persistent MFA key and worker workspace list as described in the operations guide. Run npm start behind HTTPS. Use TRUST_ONE_PROXY=1 only for one trusted proxy. The default bind address is 127.0.0.1 and port is 3000.
6. Sign in with the new workspace and assign named staff. Assign review permission only to designated reviewers. Administrators can review work prepared by someone else. Disable departed staff and use Update team to transfer unfinished services. This leaves already approved work and its evidence intact.
7. Start the background worker. Use npm run schedule -- demo-one 2027-01 for an explicit catch-up through a month. Confirm automatic delivery is disabled until contact preferences and all open requests have been reviewed.

## What the system stores

The transaction sets a firm identifier for forced row policies, then assumes duesk_app. Authentication requires a matching, unexpired server session and an active member. Queries include the firm key. The server remains a trusted component. Users never receive database credentials. Writes within a firm lock its settings row to coordinate import, invoice allocation, service transitions and schedule retries. That design favours a small pilot and limits concurrent throughput.

Files and logo bytes are stored with their workspace in PostgreSQL. The individual limits are 10 MB for a client file and 2 MB for a logo. The demo has no external bucket. Restrict access to backups as carefully as to the database.

Mail is off by default. If needed, supply `DUESK_MAIL` privately as a JSON object keyed by the exact workspace code. Configure separate smtp and imap objects with host, numeric port, user and pass from your secret manager. Example keys are smtp on 465 or 587 and imap on 993. The credentials are server-managed. Validate test delivery and retries using a mail sandbox. The inbox API returns matching envelope information. A mail provider may accept a message before a database commit fails, so confirm delivery before retrying.

## Rehearse the switch

- Start with an anonymised export from one firm. The CSV tool maps UTF-8 comma-separated headers, handles quoted fields and previews up to 500 rows, 60 columns and 1 MB. Mark irrelevant columns to skip. Use an internal, stable client identifier and preserve leading zeros as text.
- Match staff usernames in advance. For monthly services, provide a separate reviewer, fee or retainer, first month, target day and optional ending month. A fee of zero is reserved for a retainer. The target offset is 0 or 1 month. Month ends are clipped to the last valid day. Internal dates do not represent legal deadlines.
- Resolve identity conflicts in the source before importing. Review totals and check that the list includes every expected period. Re-running an unchanged batch does not add duplicate clients or service periods. Importing creates the first task. Run the scheduler to fill later periods.
- Import clients first. Then open Move history & files. Use the exact history template, up to 500 rows per batch. The reference identifies a record within its kind. Put invoices before their payments. Use the same references on retries. Keep due dates and issue dates in YYYY-MM-DD format. Set interstate to yes or no. Each invoice is a historical summary with one pre-tax amount and one tax rate. Preserve original invoice PDFs and attach them to the correct client. Imported invoices cannot be emailed or regenerated as new PDFs. A payment must refer to a matching historical invoice and cannot exceed the balance. An imported task is an open, non-recurring assignment. Duplicate document bytes uploaded through this tool for the same client are skipped.
- Historical credits, refunds, multi-rate invoice lines, closed task history, old time logs, users, conversations and passwords are outside these templates. Keep originals and reconcile any exceptions separately. No automatic platform connector or legacy database conversion is included.
- Keep a single system responsible for issuing live invoices and communicating with clients during a parallel run. The pilot carries forward calendar-year numbering and numbers drafts. Validate the numbering scheme, first counter, rounding, required invoice fields and tax settings with the practice before issuing documents. The starter counter begins at zero. A direct cutover could repeat existing numbers.
- Reconcile two complete closes against an independent register. Check expected tasks, missing documents, duplicate fees, unbilled work, retainers and received payments. Ask an unaided partner to find a missing service, the reviewer and the unbilled fee within one minute. This is a target for the trial.

## Compare the two registers

Sign in as an administrator. In Month close, select the service period, then **Export full month (CSV)**. Open the CSV with client codes treated as text so leading zeros survive. Save a dated copy for each trial close. Keep these exports private.

1. Match the other system by period, client code and service. Confirm each service on both sides appears exactly once. Duesk includes a row for each expected monthly service even when the task is missing. It cannot detect an agreement omitted entirely from the import. Use the independent register to catch those omissions.
2. Check missing tasks, owner, reviewer and internal target date. The agreement ID is stable across periods. The task ID changes each period.
3. Sum **Delivered unbilled INR** to see delivered fee work still awaiting a draft. Review waived fees separately. **Fee before tax INR** retains the agreed fee even on a waiver. Retainers carry a zero fee.
4. Compare linked invoices using invoice number, status, total, receipts and outstanding balance. A draft can have an invoice total and zero outstanding. The figures show the latest state of invoices linked to this service month. Payments received later can change that state. Use the full billing register for standalone invoices, the payment ledger for cash received during a date range and an independent check of opening balances.

## Backup, restore and fallback

Use a dedicated DUESK_BACKUP_KEY, separate from the authenticator key. The CLI seals the archive using AES-256-GCM and refuses to overwrite an existing path. Run npm run backup -- demo-one /private/folder/practice.backup with the restricted connection. Store backups and keys separately. Archive contents include documents, password hashes, encrypted factors and accounting records. Sessions, request links, reminder queue, consent settings and scheduler state are excluded. Do not restore to a live firm.

Use `npm run restore -- restore-check /private/folder/practice.backup` with the provisioning connection in an isolated environment. Restore accepts only a fresh firm code. Use trusted, unmodified archives. The new firm inherits the backed-up usernames and hashes. Change passwords before sharing access. Verify file retrieval, client counts, fees, history and counters. Keep provider-level database backups as well. The pilot utility materialises the workspace in memory. Use the original backup key to open the archive and the original MFA key for the restored workspace. Reconfirm contact preferences and disable sending until the restored records have been verified.

If reconciliation fails, stop scheduling and sending, preserve the pilot data, compare the last accepted batch against the original system and continue on the original system until discrepancies are resolved. Avoid resetting live invoice counters or deleting prior records.

## Release gates

Repeat verification on the intended database and proxy. Confirm administrator enrollment, the scanner, backup recovery, contacts, opt-outs, invoice numbering, activity logs and error alerts. Record the outcome with the practice. Do not switch solely on the strength of automated test results. See [the engineering review](ops/CHECKLIST.md).

For a standalone test run, provision a throwaway PostgreSQL server and roles as above, set both database URLs in the test process and set `NATIVE_TEST=1` before running `npm test`. The tests create and modify several temporary workspaces. Use a disposable database only.

## Engineering references

- [PostgreSQL row policies](https://www.postgresql.org/docs/current/ddl-rowsecurity.html)
- [PostgreSQL locking](https://www.postgresql.org/docs/current/explicit-locking.html)
- [Supabase PostgreSQL connections](https://supabase.com/docs/guides/database/connecting-to-postgres)
- [OWASP session management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html)
- [PGlite](https://pglite.dev/docs/)

The brand kit supplies DM Sans and DM Mono. Their licences are in public/Type. The navigation icons are from Lucide with the licence in public/icons.
