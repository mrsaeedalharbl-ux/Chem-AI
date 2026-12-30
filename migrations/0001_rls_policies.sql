-- ChromAI V4.0 — PostgreSQL Row-Level Security (RLS) & Append-Only Audit Trail Hardening
-- Apply as a PostgreSQL superuser / schema owner during production deployment on Cloud SQL.
-- Runtime queries set `SET LOCAL app.current_user_id = '<user_id>'` inside tenant transactions,
-- in addition to mandatory application-layer `WHERE owner_user_id = $1` filters.

-- 1. Enable Row-Level Security on all tenant-owned scientific tables
ALTER TABLE analyses ENABLE ROW LEVEL SECURITY;
ALTER TABLE qc_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE lab_workspaces_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE private_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE generated_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_consents ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE support_access_grants ENABLE ROW LEVEL SECURITY;

-- 2. Strict Owner Isolation Policies (fail-closed when app.current_user_id is unset)
DROP POLICY IF EXISTS analyses_owner_isolation ON analyses;
CREATE POLICY analyses_owner_isolation ON analyses
  USING (owner_user_id = NULLIF(current_setting('app.current_user_id', true), '')::integer)
  WITH CHECK (owner_user_id = NULLIF(current_setting('app.current_user_id', true), '')::integer);

DROP POLICY IF EXISTS qc_records_owner_isolation ON qc_records;
CREATE POLICY qc_records_owner_isolation ON qc_records
  USING (owner_user_id = NULLIF(current_setting('app.current_user_id', true), '')::integer)
  WITH CHECK (owner_user_id = NULLIF(current_setting('app.current_user_id', true), '')::integer);

DROP POLICY IF EXISTS lab_state_owner_isolation ON lab_workspaces_state;
CREATE POLICY lab_state_owner_isolation ON lab_workspaces_state
  USING (owner_user_id = NULLIF(current_setting('app.current_user_id', true), '')::integer)
  WITH CHECK (owner_user_id = NULLIF(current_setting('app.current_user_id', true), '')::integer);

DROP POLICY IF EXISTS private_files_owner_isolation ON private_files;
CREATE POLICY private_files_owner_isolation ON private_files
  USING (owner_user_id = NULLIF(current_setting('app.current_user_id', true), '')::integer)
  WITH CHECK (owner_user_id = NULLIF(current_setting('app.current_user_id', true), '')::integer);

DROP POLICY IF EXISTS generated_reports_owner_isolation ON generated_reports;
CREATE POLICY generated_reports_owner_isolation ON generated_reports
  USING (owner_user_id = NULLIF(current_setting('app.current_user_id', true), '')::integer)
  WITH CHECK (owner_user_id = NULLIF(current_setting('app.current_user_id', true), '')::integer);

DROP POLICY IF EXISTS ai_consents_owner_isolation ON ai_consents;
CREATE POLICY ai_consents_owner_isolation ON ai_consents
  USING (user_id = NULLIF(current_setting('app.current_user_id', true), '')::integer)
  WITH CHECK (user_id = NULLIF(current_setting('app.current_user_id', true), '')::integer);

DROP POLICY IF EXISTS ai_conversations_owner_isolation ON ai_conversations;
CREATE POLICY ai_conversations_owner_isolation ON ai_conversations
  USING (owner_user_id = NULLIF(current_setting('app.current_user_id', true), '')::integer)
  WITH CHECK (owner_user_id = NULLIF(current_setting('app.current_user_id', true), '')::integer);

DROP POLICY IF EXISTS support_grants_owner_isolation ON support_access_grants;
CREATE POLICY support_grants_owner_isolation ON support_access_grants
  USING (owner_user_id = NULLIF(current_setting('app.current_user_id', true), '')::integer)
  WITH CHECK (owner_user_id = NULLIF(current_setting('app.current_user_id', true), '')::integer);

-- 3. Prevent UPDATE/DELETE mutations on append-only audit_logs
CREATE OR REPLACE FUNCTION prevent_audit_log_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only and cannot be modified or deleted';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON audit_logs;
CREATE TRIGGER trg_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION prevent_audit_log_mutation();
