# How the 111 engineering topics apply to Duesk

Numbers correspond to the six reference images. These are engineering topics, not 111 independent tests. The system uses a single Express application, a PostgreSQL database and a supervised worker. Status describes what is implemented or still needs the deployment operator. See [the test record](../CHECKS.md) for what was exercised.

| Reference numbers | Decision and evidence |
| --- | --- |
| 1, 44 | Per-process API and security limits, database-backed login and portal limits, bounded concurrent requests and uploads. Proxy-level filtering still needs deployment. |
| 2, 48–50 | Client and financial APIs return no-store. Only public static assets are candidates for a CDN. Revalidate assets on deploy. Never cache portal or authenticated responses at the edge. |
| 3–5, 45–47 | Caddy configuration fronts one web service. Budget the connection pool and watch wait times before increasing instance count. A separate gateway or load balancer is unnecessary for this topology. |
| 6–9, 104–108 | Dockerfile, Compose, locked npm packages, CI definition and cache for package downloads. Compose DNS is sufficient. Rebuild reviewed image pins on a schedule. Reconsider Kubernetes, Helm or Terraform only with a matching deployment requirement. |
| 10–14 | Provider timeouts, bounded retries for explicit temporary replies, unique identifiers for invoices, imports, service months and worker jobs. A rejected send stops that worker batch. No general-purpose circuit breaker. Test provider outages in staging. |
| 15–21, 35 | Durable PostgreSQL outbox, daily generation, queued work, temporary leases and failed or unknown states for operator review. Core writes stay in one database transaction. No cross-service transaction or saga needed. Provider acceptance is asynchronous and cannot be rolled back with a database transaction. |
| 22–24 | User refresh and post-action reloads suffice for this workflow. Consider live updates if simultaneous editing becomes common. |
| 25–28 | Indexed period, invoice, session, audit and queue lookups, connection pooling, batch client imports and selective monthly reads. Some pages still load whole firm lists. Add pagination or cursor queries before larger firms. |
| 29–34, 85–86 | Managed PostgreSQL backup, replica and failover choices depend on the target provider. Rehearse recovery before production. No sharding, multi-region coordination or custom leader election is indicated by this workload. |
| 36–40 | Stale preview detection, row locks per firm, leased delivery claims, uniqueness constraints, timeouts and transactional rollback tests. Concurrent writes within a large firm can queue. General forms have no universal optimistic version control. |
| 41–43 | Limits on upload size, concurrent handling and workbook expansion. Process peak memory recorded for a short benchmark. Full archives are still assembled in memory. Schedule a longer soak and record heap growth before expanding volume. |
| 51–55 | Automated delivery is opt-in and demo mail is disabled. Release to an isolated firm first, keep the previous deployment and database available, and switch the worker off before rollback. Automated blue-green or canary infrastructure is outside the single-host setup. |
| 56–66 | Liveness, schema readiness, request IDs, structured error and latency counts, tenant audit history and preflight. Configure external alerting, retention, ownership, availability objectives and escalation. Independent service tracing can wait. |
| 67–70 | Environment-supplied credentials, separate database roles, restricted staff access, server-side sessions, revocation, authenticator sign-in and single-use recovery codes. No bearer JWT or OAuth session rotation in this design. |
| 71–75 | HTTPS proxy configuration, secure cookies, HSTS, verified remote database TLS in production and authenticated encryption of archives and authenticator seeds. Encrypt the underlying database, disks and snapshots at the provider. Configure edge WAF and DDoS protection before public rollout. |
| 76–80 | Same-origin requests, no permissive cross-origin API, custom request header, browser fetch metadata, cookie settings, parameterized values, output escaping and content security policy. External delivery uses operator-defined endpoints. File and URL access disabled for mail attachments. Keep outbound network rules restrictive. |
| 81–84 | Versioned, repeatable schema bootstrap, a separate data migration path and encrypted firm archives. Restore to a new workspace. Provider snapshots and a timed restoration rehearsal remain operational requirements. |
| 87–90 | Simulated outages, ambiguous sends and failed writes tested locally. No destructive chaos tests. Long-running web and worker processes avoid a serverless scheduler. Size hosts for PostgreSQL, ClamAV and peak memory. |
| 91–96 | Local throughput, median and tail latency recorded. Database and email timeouts bound waiting. IST calendar dates and month-end tests. Synchronize host and database clocks for authentication codes, expiry and worker leases. |
| 97–101 | Confirm hostname, certificates and proxy behaviour on the actual host. No custom transport, gRPC or inbound webhooks. If delivery receipts or automated opt-out webhooks are added, verify provider signatures and deduplicate events before processing. |
| 102–103 | Semantic prerelease version with an internal same-origin API. Version and document the contract before exposing third-party integrations. |
| 109–111 | [Operations guide](OPERATIONS.md) covers containment, recovery and follow-up. Appoint a responder and rehearse notification, outage handling and post-incident review. |

## Conditions for a real switch

Use anonymised data on staging. Reconcile two closes and independent totals, review privacy notices and retention, confirm the actual file scanner and mail provider, restore a backup, and complete an independent security review. No claim of complete resilience, regulatory compliance or superiority over every competitor is supported by a local suite.
