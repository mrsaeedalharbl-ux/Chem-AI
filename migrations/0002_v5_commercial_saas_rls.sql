-- ChromAI 5.0 Commercial Multi-Organization SaaS PostgreSQL RLS & Immutability Migration
-- Apply as a database superuser / schema owner in production after drizzle-kit push.
-- Note: ChromAI enforces tenant & role isolation in the Express application layer AND provides
-- this defense-in-depth PostgreSQL RLS migration for production deployments.

BEGIN;

-- 1. Helper session GUCs used by application connections when RLS is active:
--    SET LOCAL app.current_user_id = '<int>';
--    SET LOCAL app.current_org_id  = '<org_id>';
--    SET LOCAL app.current_role    = '<role>';

-- 2. Enable RLS on all multi-organization V5.0 tables
ALTER TABLE organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE organization_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE organization_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE organization_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE billing_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE billing_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE customer_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE shared_result_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE analysis_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE analysis_review_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE analytical_methods ENABLE ROW LEVEL SECURITY;
ALTER TABLE method_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE api_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE api_usage_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE webhook_endpoints ENABLE ROW LEVEL SECURITY;
ALTER TABLE webhook_deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE organization_onboarding ENABLE ROW LEVEL SECURITY;

-- 3. Strict Organization Isolation Policies
DROP POLICY IF EXISTS org_isolation_organizations ON organizations;
CREATE POLICY org_isolation_organizations ON organizations
  USING (
    id = current_setting('app.current_org_id', true)
    OR owner_user_id = NULLIF(current_setting('app.current_user_id', true), '')::int
  );

DROP POLICY IF EXISTS org_isolation_members ON organization_members;
CREATE POLICY org_isolation_members ON organization_members
  USING (
    organization_id = current_setting('app.current_org_id', true)
    OR user_id = NULLIF(current_setting('app.current_user_id', true), '')::int
  );

DROP POLICY IF EXISTS org_isolation_invites ON organization_invitations;
CREATE POLICY org_isolation_invites ON organization_invitations
  USING (organization_id = current_setting('app.current_org_id', true));

DROP POLICY IF EXISTS org_isolation_subscriptions ON organization_subscriptions;
CREATE POLICY org_isolation_subscriptions ON organization_subscriptions
  USING (organization_id = current_setting('app.current_org_id', true));

DROP POLICY IF EXISTS org_isolation_invoices ON billing_invoices;
CREATE POLICY org_isolation_invoices ON billing_invoices
  USING (organization_id = current_setting('app.current_org_id', true));

DROP POLICY IF EXISTS org_isolation_billing_events ON billing_events;
CREATE POLICY org_isolation_billing_events ON billing_events
  USING (organization_id = current_setting('app.current_org_id', true));

DROP POLICY IF EXISTS org_isolation_customer_orders ON customer_orders;
CREATE POLICY org_isolation_customer_orders ON customer_orders
  USING (organization_id = current_setting('app.current_org_id', true));

DROP POLICY IF EXISTS org_isolation_shared_links ON shared_result_links;
CREATE POLICY org_isolation_shared_links ON shared_result_links
  USING (organization_id = current_setting('app.current_org_id', true));

DROP POLICY IF EXISTS org_isolation_analysis_versions ON analysis_versions;
CREATE POLICY org_isolation_analysis_versions ON analysis_versions
  USING (organization_id = current_setting('app.current_org_id', true));

DROP POLICY IF EXISTS org_isolation_review_events ON analysis_review_events;
CREATE POLICY org_isolation_review_events ON analysis_review_events
  USING (organization_id = current_setting('app.current_org_id', true));

DROP POLICY IF EXISTS org_isolation_methods ON analytical_methods;
CREATE POLICY org_isolation_methods ON analytical_methods
  USING (organization_id = current_setting('app.current_org_id', true));

DROP POLICY IF EXISTS org_isolation_api_keys ON api_keys;
CREATE POLICY org_isolation_api_keys ON api_keys
  USING (organization_id = current_setting('app.current_org_id', true));

DROP POLICY IF EXISTS org_isolation_api_usage ON api_usage_logs;
CREATE POLICY org_isolation_api_usage ON api_usage_logs
  USING (organization_id = current_setting('app.current_org_id', true));

DROP POLICY IF EXISTS org_isolation_webhooks ON webhook_endpoints;
CREATE POLICY org_isolation_webhooks ON webhook_endpoints
  USING (organization_id = current_setting('app.current_org_id', true));

DROP POLICY IF EXISTS org_isolation_webhook_deliveries ON webhook_deliveries;
CREATE POLICY org_isolation_webhook_deliveries ON webhook_deliveries
  USING (organization_id = current_setting('app.current_org_id', true));

DROP POLICY IF EXISTS org_isolation_onboarding ON organization_onboarding;
CREATE POLICY org_isolation_onboarding ON organization_onboarding
  USING (organization_id = current_setting('app.current_org_id', true));

-- 4. Immutability Guard: Approved analysis versions cannot be modified in place
CREATE OR REPLACE FUNCTION chromai_block_approved_version_mutation()
RETURNS TRIGGER AS $$
BEGIN
  IF OLD.is_approved_locked = true THEN
    RAISE EXCEPTION 'Approved analysis version % is locked; create a new version with documented change reason instead.', OLD.id;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_lock_approved_analysis_version ON analysis_versions;
CREATE TRIGGER trg_lock_approved_analysis_version
  BEFORE UPDATE ON analysis_versions
  FOR EACH ROW
  EXECUTE FUNCTION chromai_block_approved_version_mutation();

COMMIT;
