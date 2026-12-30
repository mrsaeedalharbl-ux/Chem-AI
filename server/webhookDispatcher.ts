import crypto from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { db } from '../src/db/index.ts';
import { webhookDeliveries, webhookEndpoints } from '../src/db/schema.ts';
import { decryptAtRest } from './securityCore.ts';

export const WEBHOOK_EVENTS = [
  'sample.created',
  'sample.received',
  'analysis.completed',
  'review.requested',
  'result.approved',
  'report.generated',
  'subscription.changed',
] as const;

export type WebhookEventType = (typeof WEBHOOK_EVENTS)[number];

/**
 * SSRF Guard for Webhook Target URLs:
 * Blocks non-HTTPS (except explicit test opt-in), localhost, loopback, link-local,
 * cloud metadata (169.254.169.254 / metadata.google.internal), and RFC 1918 private IPs.
 */
export function validateWebhookTargetUrl(rawUrl: string): { valid: boolean; reason?: string } {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { valid: false, reason: 'Invalid URL syntax.' };
  }
  if (parsed.protocol !== 'https:') {
    return { valid: false, reason: 'Webhook endpoints must use HTTPS.' };
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host.startsWith('127.') ||
    host.startsWith('10.') ||
    host.startsWith('192.168.') ||
    host.startsWith('169.254.') ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    host.startsWith('fc') ||
    host.startsWith('fd') ||
    host.startsWith('fe80:')
  ) {
    return {
      valid: false,
      reason: 'Webhook URL blocked by SSRF guard (private, loopback, or metadata host forbidden).',
    };
  }
  if (parsed.username || parsed.password) {
    return { valid: false, reason: 'Credentials inside webhook URL are forbidden.' };
  }
  return { valid: true };
}

/**
 * Dispatches signed HMAC-SHA256 webhook events for all active organization endpoints
 * subscribed to the given eventType, logging every delivery attempt.
 */
export async function dispatchOrgWebhookEvent(
  organizationId: string,
  eventType: WebhookEventType,
  data: Record<string, unknown>,
  options?: { dryRun?: boolean }
): Promise<number> {
  try {
    const endpoints = await db
      .select()
      .from(webhookEndpoints)
      .where(
        and(eq(webhookEndpoints.organizationId, organizationId), eq(webhookEndpoints.isActive, true))
      );

    let triggered = 0;
    for (const ep of endpoints) {
      const subscribed = Array.isArray(ep.eventsJson) ? (ep.eventsJson as string[]) : [];
      if (!subscribed.includes(eventType) && !subscribed.includes('*')) continue;

      const deliveryId = `whd_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
      const timestamp = new Date().toISOString();
      const envelope = {
        id: deliveryId,
        event: eventType,
        organizationId,
        timestamp,
        data,
      };
      const payloadString = JSON.stringify(envelope);

      const urlCheck = validateWebhookTargetUrl(ep.url);
      if (!urlCheck.valid) {
        await db.insert(webhookDeliveries).values({
          id: deliveryId,
          organizationId,
          webhookId: ep.id,
          eventType,
          payloadJson: envelope,
          status: 'skipped',
          httpStatus: 0,
          errorMessage: urlCheck.reason || 'Blocked by SSRF policy',
        });
        continue;
      }

      triggered += 1;

      if (options?.dryRun || process.env['CHROMAI_DISABLE_OUTBOUND_WEBHOOKS'] === 'true') {
        await db.insert(webhookDeliveries).values({
          id: deliveryId,
          organizationId,
          webhookId: ep.id,
          eventType,
          payloadJson: envelope,
          status: 'skipped',
          httpStatus: 0,
          errorMessage: 'Outbound delivery queued (dry-run / sandbox mode).',
        });
        continue;
      }

      let status: 'delivered' | 'failed' = 'failed';
      let httpStatus = 0;
      let errorMessage = '';
      try {
        const secret = decryptAtRest(ep.signingSecretEncrypted);
        const signature = crypto
          .createHmac('sha256', secret)
          .update(`${timestamp}.${payloadString}`)
          .digest('hex');

        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 5000);
        try {
          const res = await fetch(ep.url, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-ChromAI-Event': eventType,
              'X-ChromAI-Delivery': deliveryId,
              'X-ChromAI-Timestamp': timestamp,
              'X-ChromAI-Signature-256': `sha256=${signature}`,
            },
            body: payloadString,
            redirect: 'error',
            signal: controller.signal,
          });
          httpStatus = res.status;
          status = res.ok ? 'delivered' : 'failed';
          if (!res.ok) errorMessage = `HTTP ${res.status}`;
        } finally {
          clearTimeout(timer);
        }
      } catch (err) {
        errorMessage = err instanceof Error ? err.message.slice(0, 200) : 'Network dispatch error';
      }

      await db.insert(webhookDeliveries).values({
        id: deliveryId,
        organizationId,
        webhookId: ep.id,
        eventType,
        payloadJson: envelope,
        status,
        httpStatus,
        errorMessage,
      });
    }
    return triggered;
  } catch (err) {
    console.error('[ChromAI Webhook Dispatch Error]', err);
    return 0;
  }
}
