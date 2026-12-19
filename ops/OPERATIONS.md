# Running Duesk

## Provisioning

First follow [the database checklist](../STAGING.md). Use a private database, a restricted runtime login and an independent schema owner. A production connection to a remote PostgreSQL server must use `sslmode=verify-full` with a trusted certificate chain. Avoid giving the web process provisioning credentials.

Keep the following settings outside Git and the Docker build context. Supply them using a secret manager or a restricted environment file. Generate independent secrets with a password manager or `openssl rand -hex 32`. Keep recoverable copies in a separate access-controlled vault.

| Setting | Where it belongs |
| --- | --- |
| DATABASE_URL | Restricted runtime PostgreSQL connection for web, worker and backup |
| DUESK_ADMIN_URL | Schema migration, workspace provisioning and isolated restore jobs only |
| DUESK_INITIAL_PASSWORD | Initial administrator provisioning process only |
| DUESK_MFA_KEY | 64 hexadecimal characters used to encrypt authenticator seeds. Persist across restarts and preserve for recovery |
| DUESK_BACKUP_KEY | Separate 64 hexadecimal characters for the archive utility only |
| DUESK_WORKSPACES | Comma-separated firm codes for worker and preflight |
| PUBLIC_ORIGIN | Exact external HTTPS origin without a trailing slash |
| CLAMD_HOST | Scanner on a private network, TCP 3310 by default. Optional CLAMD_PORT |
| DUESK_SEND | Keep unset until approvals and sandbox tests pass. The value `enabled` enables automated delivery |
| DUESK_MAIL | Optional JSON object keyed by workspace with smtp and optionally imap settings |
| DUESK_WHATSAPP | Optional JSON object keyed by workspace with phoneId, version, template, language and token |

If running without containers, launch `npm start` and `npm run worker` separately. Run one supervised worker. Set `NODE_ENV=production` on the CLI jobs, including provisioning. Trust a single proxy only if the application port is completely private and the proxy replaces forwarding headers. Serve the application on a dedicated HTTPS origin. Add a managed edge policy for abuse filtering and large traffic spikes. Never expose the scanner or database to the public network.

## Container option

Set `DUESK_HOST` to the public hostname and `DUESK_RUNTIME_FILE` to an absolute path outside the checkout. The Compose file supplies the origin, scanner host and proxy settings. It expects a separately provisioned PostgreSQL service. Inspect and pin the image digests for the target platform before releasing.

```sh
docker compose config --quiet
docker compose build
docker compose up -d
docker compose ps
docker compose exec -T web node ops/verify.js
```

Only the reverse proxy publishes ports. It obtains certificates for the configured hostname. Point DNS at the staging host first. The signature download needs outbound access and sufficient memory. A scanner failure blocks file submissions. Confirm the scanner health command matches the deployed image and exercise one clean file through the actual proxy. The web and worker containers share the restricted runtime environment file in the sample configuration. Use separate secret sets for tighter isolation. Provisioning and archive keys never belong in that file.

Enroll every active administrator in two-step sign-in before running the final preflight. The preflight checks prerequisites, a benign scan, schema readiness, administrator enrollment and recent daily scheduling. It cannot determine whether every future administrator stays enrolled. Schedule it and alert on failures.

## Delivery and consent

The worker checks for work every minute. The daily job generates through next month in India time, prunes expired sessions, schedules eligible requests and records the latest successful daily run. For an external scheduler, use `npm run worker -- --once` every minute instead of the continuous process. A daily run may also be initiated manually with `npm run schedule -- firm-code` for work creation only.

For mail, each smtp or imap object uses host, port as a number, user and pass. Use TLS on SMTP port 465 or STARTTLS on 587. Use implicit TLS IMAP on 993. Configure a sandbox first. The existing manual invoice email is a separate action and requires the client address on file. It is independent of the automated reminder switch. Verify the recipient before sending, and inspect the provider log before retrying a manual send after any uncertain outcome.

Use an approved WhatsApp template with a single body text variable for the private HTTPS link. Set version to a supported Graph API version, use an international number beginning with +, and test the actual button or link on a device. An email security gateway or messaging client that strips a URL fragment can break a link. No public URL shortener is used.

1. Record permission and its reference for the selected client and channel. Confirm that contact details are current.
2. Review older open work before enabling the worker. An eligible historical open request can also receive a reminder. Confirm one sandbox delivery and its follow-up. Re-check consent, contact changes and stop behaviour.
3. One request and a follow-up three days later can be queued per task and consent revision. Check the queue before enabling delivery. A new automatic link replaces any previous link for that task. Uploaded files, closed tasks and revoked links stop further sends. Withdrawal stops queued work. A request already submitted to a provider cannot be recalled.
4. Mark a client Off on opt-out. Monitor replies separately. There is no automated inbound opt-out webhook. Treat unknown delivery as a manual check. A provider acceptance is not proof that a person read a message.
5. For explicit temporary rejections, attempts back off by one, two and four minutes. After four attempts or a permanent rejection the job is marked failed. An ambiguous timeout or expired sending lease moves to unknown. Check provider records and reissue a private link only after resolving the outcome. The queue is not a bulk advertising tool.

## Operations and privacy

- Keep API responses uncached. The live probe checks the process. The ready probe checks database access and schema version. Alert on sustained readiness failures, high error rates, repeated worker failures, stalled daily runs, scanner health, backup age, connection saturation and a growing failed or unknown queue.
- Monitor HTTP response times using the proxy and per-minute app counts. The counters reset on process restart. Assign the first responder and escalation contact. Start by investigating p95 above one second for five minutes or 5xx responses above 1% over five minutes. Agree an availability target, recovery time and acceptable data loss with the practice after observing normal traffic.
- Enable encryption for databases, disk volumes and provider snapshots. Keep keys separately. Back up daily and use provider point-in-time recovery where available. Test encrypted restoration in an isolated environment and reconcile counts, original files, balances and login controls. Recovery instructions are in STAGING.md.
- Restrict access to file exports, the audit log and backups. Do not log request bodies, cookies, authorization headers, full links, OTPs, tax IDs or files. Review provider logs too. The app records mutation metadata and selected security events. It does not maintain a complete read-access audit.
- Agree a retention schedule with each practice. The worker prunes eligible expired and completed operational records. Business records and backup copies need a separate documented retention process. Verify identity before a data export or deletion. Check accounting retention obligations, preserve legal holds and apply any approved deletion to backups when they expire. The client portal displays the receiving firm and a short purpose notice. Publish a reviewed privacy notice with the firm's contact and processors before enrolling real clients.
- If a disclosure is suspected, pause outgoing delivery, disable affected accounts, revoke open links, contain access and preserve logs. Notify the designated incident owner, assess affected tenants and engage the responsible privacy contact. Restore only from verified copies. Record the timeline, scope, actions, assigned owners and follow-up dates.
- Roll out first to a separate test firm. Keep the previous service and database available. Stop the worker before switching back. Never run two invoice issuers. Review any work created during the overlap before reopening writes.

## Reproduce checks

Use Node.js 24. For the native run create a throwaway PostgreSQL instance, migrate it, grant duesk_app to a restricted login and set the two URLs plus a temporary MFA key. Run `NATIVE_TEST=1 npm test`. Running `NATIVE_TEST=1 npm run benchmark` also requires loopback database hosts. It creates a synthetic workspace and exercises 250 services and 120 reads. Destroy the entire test instance afterwards.

For browser checks install Playwright and its Chromium browser in a disposable development copy, run a fresh `npm run demo` and run `node test/browser.cjs` in another terminal. Set CHROMIUM_PATH only to override Playwright's browser. Run the UI checks with a fresh demo each time. Keep browser traces private because they can include temporary request links.
