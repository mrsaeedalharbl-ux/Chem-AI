import crypto from 'node:crypto';
import { eq } from 'drizzle-orm';
import { db } from '../src/db/index.ts';
import { subscriptionPlans } from '../src/db/schema.ts';

/**
 * ChromAI 5.0 — Commercial SaaS Subscription Plans & Payment Provider Layer
 *
 * CRITICAL HONESTY & SECURITY RULES:
 * 1. Never store credit card PANs, CVVs, or bank account numbers in ChromAI.
 * 2. Prices below are configurable TRIAL/INDICATIVE pricing editable from Platform Admin.
 * 3. Live payment collection is DISABLED until external provider credentials & webhook
 *    signing secrets are configured (STRIPE_SECRET_KEY / MOYASAR_SECRET_KEY / HYPERPAY_ACCESS_TOKEN).
 */

export interface PlanLimits {
  maxLabs: number;
  maxMembers: number;
  maxAnalysesPerMonth: number;
  maxStorageMb: number;
  maxAiCallsPerMonth: number;
  apiAccessEnabled: boolean;
  webhooksEnabled: boolean;
  customerPortalEnabled: boolean;
  biAnalyticsEnabled: boolean;
  reviewWorkflowEnabled: boolean;
  limsElnEnabled: boolean;
}

export interface DefaultPlanDefinition {
  code: 'individual' | 'laboratory' | 'enterprise';
  name: string;
  nameAr: string;
  targetAudience: string;
  description: string;
  monthlyPriceCents: number;
  annualPriceCents: number;
  currency: string;
  trialDays: number;
  limits: PlanLimits;
  features: string[];
}

export const DEFAULT_SUBSCRIPTION_PLANS: DefaultPlanDefinition[] = [
  {
    code: 'individual',
    name: 'Individual',
    nameAr: 'فردي (باحث / محلل مستقل)',
    targetAudience: 'For independent analysts, researchers & students',
    description:
      'Single-user personal laboratory workspace with core chromatography DSP, peak integration, calibration, and PDF reporting.',
    monthlyPriceCents: 2900, // Indicative trial pricing — editable from Platform Admin
    annualPriceCents: 29000,
    currency: 'USD',
    trialDays: 14,
    limits: {
      maxLabs: 1,
      maxMembers: 1,
      maxAnalysesPerMonth: 150,
      maxStorageMb: 500,
      maxAiCallsPerMonth: 100,
      apiAccessEnabled: false,
      webhooksEnabled: false,
      customerPortalEnabled: false,
      biAnalyticsEnabled: false,
      reviewWorkflowEnabled: true,
      limsElnEnabled: false,
    },
    features: [
      '1 Personal Lab Workspace',
      '1 Active Analyst Seat',
      'Core DSP, Peak Integration & Quantitation',
      '500 MB Private Encrypted Vault Storage',
      'Bilingual EN / AR A4 Vector PDF Reports',
    ],
  },
  {
    code: 'laboratory',
    name: 'Laboratory',
    nameAr: 'مختبر (فريق عمل وضبط جودة)',
    targetAudience: 'For analytical QC teams, contract labs & university labs',
    description:
      'Multi-user laboratory operations with LIMS/ELN, scientific review & approval workflows, method library, Customer Portal, and BI performance dashboards.',
    monthlyPriceCents: 14900, // Indicative trial pricing — editable from Platform Admin
    annualPriceCents: 149000,
    currency: 'USD',
    trialDays: 14,
    limits: {
      maxLabs: 3,
      maxMembers: 15,
      maxAnalysesPerMonth: 2500,
      maxStorageMb: 10240,
      maxAiCallsPerMonth: 1500,
      apiAccessEnabled: true,
      webhooksEnabled: true,
      customerPortalEnabled: true,
      biAnalyticsEnabled: true,
      reviewWorkflowEnabled: true,
      limsElnEnabled: true,
    },
    features: [
      'Up to 3 Independent Lab Workspaces',
      'Up to 15 Team Members with Granular RBAC',
      'LIMS, ELN, Customer Portal & Shared Result Links',
      '6-Stage Scientific Review & Approval Workflow',
      'Centralized Method Library & Lab BI Dashboard',
      '10 GB Private Vault Storage & Scoped API Access',
    ],
  },
  {
    code: 'enterprise',
    name: 'Enterprise',
    nameAr: 'مؤسسي (مختبرات متعددة وتكامل كامل)',
    targetAudience: 'For multi-site organizations, pharma & industrial QA networks',
    description:
      'Multi-laboratory enterprise tenancy with customizable usage limits, full API & Webhook automation, advanced governance, and dedicated institutional onboarding.',
    monthlyPriceCents: 49900, // Indicative trial pricing — editable from Platform Admin
    annualPriceCents: 499000,
    currency: 'USD',
    trialDays: 30,
    limits: {
      maxLabs: 25,
      maxMembers: 200,
      maxAnalysesPerMonth: 50000,
      maxStorageMb: 102400,
      maxAiCallsPerMonth: 20000,
      apiAccessEnabled: true,
      webhooksEnabled: true,
      customerPortalEnabled: true,
      biAnalyticsEnabled: true,
      reviewWorkflowEnabled: true,
      limsElnEnabled: true,
    },
    features: [
      'Up to 25 Multi-Site Lab Workspaces (Customizable)',
      'Up to 200 Members & Custom Org Governance',
      'Full REST API v1, Scoped Keys & Signed Webhooks',
      '100 GB Private Vault Storage & Custom Quotas',
      'Optional Cost-Per-Analysis BI & Executive Reporting',
      'Priority Enterprise Support (Explicit Grant Only)',
    ],
  },
];

let plansSeeded = false;

export async function ensureDefaultSubscriptionPlans(): Promise<void> {
  if (plansSeeded) return;
  for (const plan of DEFAULT_SUBSCRIPTION_PLANS) {
    await db
      .insert(subscriptionPlans)
      .values({
        code: plan.code,
        name: plan.name,
        nameAr: plan.nameAr,
        targetAudience: plan.targetAudience,
        description: plan.description,
        monthlyPriceCents: plan.monthlyPriceCents,
        annualPriceCents: plan.annualPriceCents,
        currency: plan.currency,
        isTrialPricingNotice: true,
        trialDays: plan.trialDays,
        limitsJson: plan.limits,
        featuresJson: plan.features,
        isActive: true,
      })
      .onConflictDoNothing();
  }
  plansSeeded = true;
}

export interface PaymentProviderStatus {
  configured: boolean;
  provider: 'stripe' | 'moyasar' | 'hyperpay' | 'tap' | 'not_configured';
  mode: 'live_ready' | 'not_configured';
  supportedProviders: Array<{
    id: string;
    label: string;
    requiredEnvVars: string[];
    configured: boolean;
  }>;
  cardStoragePolicy: string;
  notice: string;
}

export function getPaymentProviderStatus(): PaymentProviderStatus {
  const stripeConfigured = Boolean(
    process.env['STRIPE_SECRET_KEY'] && process.env['STRIPE_WEBHOOK_SECRET']
  );
  const moyasarConfigured = Boolean(
    process.env['MOYASAR_SECRET_KEY'] && process.env['MOYASAR_WEBHOOK_SECRET']
  );
  const hyperpayConfigured = Boolean(
    process.env['HYPERPAY_ACCESS_TOKEN'] && process.env['HYPERPAY_WEBHOOK_SECRET']
  );
  const tapConfigured = Boolean(
    process.env['TAP_SECRET_KEY'] && process.env['TAP_WEBHOOK_SECRET']
  );

  let activeProvider: PaymentProviderStatus['provider'] = 'not_configured';
  if (stripeConfigured) activeProvider = 'stripe';
  else if (moyasarConfigured) activeProvider = 'moyasar';
  else if (hyperpayConfigured) activeProvider = 'hyperpay';
  else if (tapConfigured) activeProvider = 'tap';

  const configured = activeProvider !== 'not_configured';

  return {
    configured,
    provider: activeProvider,
    mode: configured ? 'live_ready' : 'not_configured',
    supportedProviders: [
      {
        id: 'stripe',
        label: 'Stripe Billing (Global)',
        requiredEnvVars: ['STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET'],
        configured: stripeConfigured,
      },
      {
        id: 'moyasar',
        label: 'Moyasar (MENA / Saudi Mada & Cards)',
        requiredEnvVars: ['MOYASAR_SECRET_KEY', 'MOYASAR_WEBHOOK_SECRET'],
        configured: moyasarConfigured,
      },
      {
        id: 'hyperpay',
        label: 'HyperPay (GCC / Enterprise)',
        requiredEnvVars: ['HYPERPAY_ACCESS_TOKEN', 'HYPERPAY_WEBHOOK_SECRET'],
        configured: hyperpayConfigured,
      },
      {
        id: 'tap',
        label: 'Tap Payments (MENA)',
        requiredEnvVars: ['TAP_SECRET_KEY', 'TAP_WEBHOOK_SECRET'],
        configured: tapConfigured,
      },
    ],
    cardStoragePolicy:
      'ChromAI NEVER collects, processes, or stores raw credit card numbers, CVV codes, or bank account credentials.',
    notice: configured
      ? `External payment adapter "${activeProvider}" credentials detected. Live billing requires verified webhook handshake.`
      : 'Payment Provider Status: Not Configured. Subscriptions operate in Trial / Sandbox governance mode with no real monetary charges until provider credentials and webhook signing secrets are supplied.',
  };
}

/**
 * Verifies an external payment provider webhook HMAC-SHA256 signature.
 * Fails closed when the provider webhook secret is not configured.
 */
export function verifyPaymentWebhookSignature(
  rawBody: string,
  signatureHeader: string | undefined,
  provider: 'stripe' | 'moyasar' | 'hyperpay' | 'tap'
): { valid: boolean; reason: string } {
  const secretMap: Record<typeof provider, string | undefined> = {
    stripe: process.env['STRIPE_WEBHOOK_SECRET'],
    moyasar: process.env['MOYASAR_WEBHOOK_SECRET'],
    hyperpay: process.env['HYPERPAY_WEBHOOK_SECRET'],
    tap: process.env['TAP_WEBHOOK_SECRET'],
  };
  const secret = secretMap[provider];
  if (!secret) {
    return { valid: false, reason: `Payment provider "${provider}" webhook secret is Not Configured.` };
  }
  if (!signatureHeader) {
    return { valid: false, reason: 'Missing webhook signature header.' };
  }
  const expected = crypto.createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex');
  const provided = signatureHeader.replace(/^sha256=/i, '').trim();
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(provided, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { valid: false, reason: 'Webhook HMAC signature mismatch.' };
  }
  return { valid: true, reason: 'Signature verified.' };
}

export function getEffectivePlanLimits(
  planLimitsJson: unknown,
  customLimitsJson?: unknown
): PlanLimits {
  const base = (planLimitsJson && typeof planLimitsJson === 'object'
    ? planLimitsJson
    : DEFAULT_SUBSCRIPTION_PLANS[0].limits) as Partial<PlanLimits>;
  const custom = (customLimitsJson && typeof customLimitsJson === 'object'
    ? customLimitsJson
    : {}) as Partial<PlanLimits>;
  return {
    maxLabs: Number(custom.maxLabs ?? base.maxLabs ?? 1),
    maxMembers: Number(custom.maxMembers ?? base.maxMembers ?? 1),
    maxAnalysesPerMonth: Number(custom.maxAnalysesPerMonth ?? base.maxAnalysesPerMonth ?? 150),
    maxStorageMb: Number(custom.maxStorageMb ?? base.maxStorageMb ?? 500),
    maxAiCallsPerMonth: Number(custom.maxAiCallsPerMonth ?? base.maxAiCallsPerMonth ?? 100),
    apiAccessEnabled: Boolean(custom.apiAccessEnabled ?? base.apiAccessEnabled ?? false),
    webhooksEnabled: Boolean(custom.webhooksEnabled ?? base.webhooksEnabled ?? false),
    customerPortalEnabled: Boolean(custom.customerPortalEnabled ?? base.customerPortalEnabled ?? false),
    biAnalyticsEnabled: Boolean(custom.biAnalyticsEnabled ?? base.biAnalyticsEnabled ?? false),
    reviewWorkflowEnabled: Boolean(custom.reviewWorkflowEnabled ?? base.reviewWorkflowEnabled ?? true),
    limsElnEnabled: Boolean(custom.limsElnEnabled ?? base.limsElnEnabled ?? false),
  };
}
