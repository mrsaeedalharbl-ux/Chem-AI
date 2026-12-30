import { CHROMAI_SOFTWARE_VERSION } from './securityCore.ts';
import { WEBHOOK_EVENTS } from './webhookDispatcher.ts';

export function buildOpenApiSpec(serverOrigin: string): Record<string, unknown> {
  return {
    openapi: '3.1.0',
    info: {
      title: 'ChromAI 5.0 Commercial Analytical Laboratory API',
      version: CHROMAI_SOFTWARE_VERSION,
      description:
        'Multi-organization REST API for analytical chromatography sample intake, result retrieval, signed report downloads, scientific review workflows, method libraries, and signed webhooks. All endpoints enforce strict organization, workspace, RBAC, and subscription quota checks.',
    },
    servers: [
      {
        url: serverOrigin || 'http://localhost:3000',
        description: 'Active ChromAI Instance',
      },
    ],
    components: {
      securitySchemes: {
        BearerAuth: {
          type: 'http',
          scheme: 'bearer',
          description: 'Session token (chr_...) or Firebase Auth ID token',
        },
        ApiKeyAuth: {
          type: 'apiKey',
          in: 'header',
          name: 'X-API-Key',
          description: 'Scoped organization API key (chak_...) honoring role & scope ceilings',
        },
      },
    },
    security: [{ BearerAuth: [] }, { ApiKeyAuth: [] }],
    paths: {
      '/api/v1/samples': {
        get: {
          summary: 'List organization sample orders',
          tags: ['Integration v1'],
          responses: {
            '200': { description: 'Organization-scoped sample orders' },
            '401': { description: 'Unauthorized' },
            '403': { description: 'Missing scope or plan entitlement' },
          },
        },
        post: {
          summary: 'Import a new sample order via API (triggers sample.created webhook)',
          tags: ['Integration v1'],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['sampleCode', 'sampleName'],
                  properties: {
                    sampleCode: { type: 'string' },
                    sampleName: { type: 'string' },
                    sampleMatrix: { type: 'string' },
                    requestedAnalysisType: { type: 'string' },
                    customerName: { type: 'string' },
                    customerEmail: { type: 'string' },
                  },
                },
              },
            },
          },
          responses: {
            '201': { description: 'Sample order created' },
            '403': { description: 'Forbidden scope or quota exceeded' },
          },
        },
      },
      '/api/v1/analyses': {
        get: {
          summary: 'Export organization chromatography analyses (JSON)',
          tags: ['Integration v1'],
          responses: {
            '200': { description: 'Analysis results array' },
            '403': { description: 'Forbidden' },
          },
        },
      },
      '/api/v1/reports': {
        get: {
          summary: 'List generated A4 PDF analytical reports with signed download references',
          tags: ['Integration v1'],
          responses: {
            '200': { description: 'Generated reports array' },
          },
        },
      },
      '/api/v1/reports/{reportId}/sign': {
        post: {
          summary: 'Issue a short-lived (3-minute) HMAC-SHA256 signed download URL for an authorized PDF report',
          tags: ['Integration v1'],
          parameters: [
            { name: 'reportId', in: 'path', required: true, schema: { type: 'string' } },
          ],
          responses: {
            '200': { description: 'Signed download URL and expiration timestamp' },
            '403': { description: 'Cross-organization access denied' },
          },
        },
      },
      '/api/orgs/current': {
        get: {
          summary: 'Retrieve active organization, multi-lab workspaces, members, and subscription status',
          tags: ['Organizations'],
          responses: { '200': { description: 'Organization context' } },
        },
      },
      '/api/billing/overview': {
        get: {
          summary: 'Retrieve subscription plan, quota utilization, invoices, billing events, and payment provider state',
          tags: ['Billing'],
          responses: { '200': { description: 'Billing overview' } },
        },
      },
      '/api/reviews/{analysisId}': {
        get: {
          summary: 'Inspect 6-stage scientific review workflow, immutable versions, and audit history',
          tags: ['Review & Approval'],
          parameters: [{ name: 'analysisId', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Review state & version history' } },
        },
      },
      '/api/methods': {
        get: {
          summary: 'List centralized analytical methods (HPLC, UHPLC, GC, GC-MS, IC, UV-Vis, FTIR, Raman)',
          tags: ['Method Library'],
          responses: { '200': { description: 'Analytical methods array' } },
        },
      },
      '/api/bi/summary': {
        get: {
          summary: 'Retrieve role-scoped Laboratory Business Intelligence KPIs and monthly trends',
          tags: ['Business Intelligence'],
          responses: { '200': { description: 'Laboratory BI metrics' } },
        },
      },
    },
    'x-webhooks': {
      events: WEBHOOK_EVENTS,
      signingHeader: 'X-ChromAI-Signature-256',
      algorithm: 'HMAC-SHA256(timestamp + "." + rawJsonBody, endpointSecret)',
      ssrfPolicy: 'HTTPS only; private/loopback/metadata IP ranges blocked.',
    },
  };
}
