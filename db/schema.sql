BEGIN;
CREATE SCHEMA IF NOT EXISTS duesk;
REVOKE ALL ON SCHEMA duesk FROM PUBLIC;
DO $$
BEGIN
 IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='duesk_app') THEN
   CREATE ROLE duesk_app NOLOGIN NOSUPERUSER NOBYPASSRLS;
 END IF;
 IF EXISTS(SELECT FROM pg_roles WHERE rolname='duesk_app' AND (rolsuper OR rolbypassrls)) THEN
   RAISE EXCEPTION 'Unsafe runtime role';
 END IF;
END $$;
GRANT USAGE ON SCHEMA duesk TO duesk_app;

CREATE TABLE IF NOT EXISTS duesk.firms (
 firm text PRIMARY KEY CHECK(firm ~ '^[a-z0-9][a-z0-9-]{1,39}$'),
 created_at timestamptz DEFAULT now()
);
CREATE TABLE IF NOT EXISTS duesk.records (
 firm text NOT NULL REFERENCES duesk.firms(firm), kind text NOT NULL, id text NOT NULL,
 data jsonb NOT NULL CHECK(jsonb_typeof(data) = 'object' AND data ? 'id' AND data->>'id'=id),
 PRIMARY KEY(firm,kind,id)
);
CREATE TABLE IF NOT EXISTS duesk.files (
 firm text NOT NULL REFERENCES duesk.firms(firm), id text NOT NULL, bytes bytea NOT NULL,
 PRIMARY KEY(firm,id)
);
CREATE TABLE IF NOT EXISTS duesk.sessions (
 firm text NOT NULL REFERENCES duesk.firms(firm), token text NOT NULL, member text NOT NULL,
 expires timestamptz NOT NULL, PRIMARY KEY(firm,token)
);
CREATE TABLE IF NOT EXISTS duesk.audit (
 firm text NOT NULL REFERENCES duesk.firms(firm), id uuid NOT NULL, actor text NOT NULL,
 event text NOT NULL, target text NOT NULL, happened timestamptz DEFAULT clock_timestamp(),
 PRIMARY KEY(firm,id)
);
CREATE UNIQUE INDEX IF NOT EXISTS user_names ON duesk.records(firm,lower(data->>'username')) WHERE kind='users';
CREATE UNIQUE INDEX IF NOT EXISTS role_names ON duesk.records(firm,lower(data->>'name')) WHERE kind='roles';
CREATE UNIQUE INDEX IF NOT EXISTS client_key ON duesk.records(firm,lower(data->>'externalId')) WHERE kind='clients' AND data->>'externalId'<>'';
CREATE UNIQUE INDEX IF NOT EXISTS invoice_numbers ON duesk.records(firm,(data->>'invoiceNumber')) WHERE kind='invoices';
CREATE UNIQUE INDEX IF NOT EXISTS invoice_requests ON duesk.records(firm,(data->>'requestKey')) WHERE kind='invoices';
CREATE UNIQUE INDEX IF NOT EXISTS invoiced_work ON duesk.records(firm,(data->>'workId')) WHERE kind='invoices';
CREATE UNIQUE INDEX IF NOT EXISTS task_periods ON duesk.records(firm,(data->>'seriesId'),(data->>'period')) WHERE kind='tasks';
CREATE INDEX IF NOT EXISTS record_client ON duesk.records(firm,kind,(data->>'clientId'));
CREATE INDEX IF NOT EXISTS audit_date ON duesk.audit(firm,happened);
DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['firms','records','files','sessions','audit'] LOOP
   EXECUTE format('ALTER TABLE duesk.%I ENABLE ROW LEVEL SECURITY', t);
   EXECUTE format('ALTER TABLE duesk.%I FORCE ROW LEVEL SECURITY', t);
   EXECUTE format('DROP POLICY IF EXISTS in_firm ON duesk.%I', t);
   EXECUTE format('CREATE POLICY in_firm ON duesk.%I USING (firm = current_setting(''duesk.firm'',true)) WITH CHECK (firm = current_setting(''duesk.firm'',true))', t);
 END LOOP;
END $$;
GRANT SELECT ON duesk.firms TO duesk_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON duesk.records, duesk.files, duesk.sessions TO duesk_app;
GRANT SELECT, INSERT ON duesk.audit TO duesk_app;
CREATE TABLE IF NOT EXISTS duesk.schema_version(version integer PRIMARY KEY, applied_at timestamptz DEFAULT now());
INSERT INTO duesk.schema_version(version) VALUES (3) ON CONFLICT DO NOTHING;
GRANT SELECT ON duesk.schema_version TO duesk_app;
CREATE TABLE IF NOT EXISTS duesk.limits(bucket text PRIMARY KEY,hits integer NOT NULL,expires timestamptz NOT NULL);
GRANT SELECT, INSERT, UPDATE, DELETE ON duesk.limits TO duesk_app;
CREATE INDEX IF NOT EXISTS limit_expiry ON duesk.limits(expires);
CREATE INDEX IF NOT EXISTS session_expiry ON duesk.sessions(firm,expires);
CREATE INDEX IF NOT EXISTS work_by_month ON duesk.records(firm,(data->>'period')) WHERE kind='tasks';
CREATE INDEX IF NOT EXISTS queue_next ON duesk.records(firm,(data->>'state'),(data->>'due')) WHERE kind='outbox';
CREATE UNIQUE INDEX IF NOT EXISTS migrated_payment ON duesk.records(firm,(data->>'externalId')) WHERE kind='receipts' AND data ? 'externalId';
CREATE INDEX IF NOT EXISTS register_dates ON duesk.records(firm,kind,(data->>'date'));
COMMIT;
