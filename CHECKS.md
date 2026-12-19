# Duesk 0.3.0-rc.1 verification

A clean install using the lockfile ran on Linux with Node.js 24.24.0. The tests use disposable practice data. The 47 cases were run against two configurations. Provider, archive and startup checks are included in those 47.

| Configuration | Passed | Failed | Evidence |
| --- | ---: | ---: | --- |
| Embedded PGlite, Asia/Kolkata | 47 | 0 | [Test names and results](checks/embedded.txt) |
| Separate local PostgreSQL process, restricted runtime role | 47 | 0 | [Test names and results](checks/postgresql.txt) |
| Chromium smoke checks | 21 screens | 0 reported | [Run summary](checks/browser.txt) |

The standalone server reported PostgreSQL 19.0. The CI configuration targets PostgreSQL 17 separately. No production database was used. The request logs in the test runner include an expected simulated outage.

## Scope exercised

- Firm isolation, equal staff names across workspaces, role updates, revocation, MFA enrollment, recovery code reuse prevention and session controls.
- Upload policy and file ownership, revocation and expiry of links, simultaneous submissions, replacement, client approval separation and no duplicate delivery under concurrent worker claims.
- Spreadsheet mapping, failed batch rollback, duplicate payment rejection, partial and full receipts, month-end clipping, open prior months, parallel invoicing and an injected transaction failure.
- Archive round-trip into a fresh workspace, exclusion of active credentials and delivery state, encrypted archive integrity and retained file bytes. Password hashes and encrypted authenticator factors are part of the protected archive.
- Production startup guards and simulated ClamAV, SMTP and WhatsApp responses. The provider checks use local test doubles. No actual client was contacted.
- Chromium desktop and narrow viewports. Month close was checked for horizontal overflow at 1440, 1024, 850, 768, 390 and 320 CSS pixels. Browser exercises include navigation, spreadsheet review, draft invoice link, staff to partner handoff, client upload, practice insights, history import, authenticator enrollment and subsequent sign-in.
- [Dependency audit](checks/npm-audit.json) reported zero known production dependency advisories at the time of the run. The release file list was checked for credential patterns and excluded local databases, real tenant exports, environment files, backups and build dependencies.

## Performance sample

The same local benchmark imported 250 synthetic clients and services, then read the month, dashboard, clients and insights via the loopback HTTP server. Each run issued 120 reads at six concurrent requests. See [the results](checks/benchmark.json) and [benchmark script](scripts/benchmark.js).

| Run | Preview and import | Median read | p95 read | p99 read | Reads per second | Peak process RSS |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Before batching | 5,977 ms | 261 ms | 1,019 ms | 1,289 ms | 16.1 | 198 MiB |
| After batching | 1,162 ms | 257 ms | 822 ms | 1,014 ms | 17.8 | 223 MiB |

These are short runs on a shared host. Memory rose in the second run. The figures are unsuitable as a customer performance guarantee. Test the actual database, uploader, backup sizes and concurrent users before setting limits.

## Open release checks

The Windows launcher, real phones and other browsers, hosted proxy, container stack, actual antivirus engine, real SMTP/IMAP, approved WhatsApp template and end-to-end restore on the intended host require confirmation. Use [the switch checklist](STAGING.md) and [deployment guide](ops/OPERATIONS.md). A local test pass cannot establish an absence of security defects.
