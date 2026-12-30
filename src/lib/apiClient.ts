import { auth } from './firebase';

/**
 * ChromAI V4.0 Authenticated API Client
 * Security Rule: NEVER stores long-lived session tokens or raw passwords in localStorage/sessionStorage.
 * Uses either:
 *  - On-demand short-lived Firebase ID tokens (`auth.currentUser.getIdToken()`)
 *  - In-memory opaque session token + HttpOnly secure session cookie (`credentials: 'include'`)
 */

let memorySessionToken: string | null = null;
let activeOrganizationHeader: string | null = null;
let activeWorkspaceHeader: string | null = null;

export function setMemorySessionToken(token: string | null): void {
  memorySessionToken = token;
}

export function clearMemorySessionToken(): void {
  memorySessionToken = null;
  activeOrganizationHeader = null;
  activeWorkspaceHeader = null;
}

export function setActiveTenantHeaders(orgId: string | null, workspaceId: string | null): void {
  activeOrganizationHeader = orgId;
  activeWorkspaceHeader = workspaceId;
}

export function hasMemorySessionToken(): boolean {
  return Boolean(memorySessionToken);
}

export async function apiFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);

  if (memorySessionToken) {
    headers.set('Authorization', `Bearer ${memorySessionToken}`);
  } else {
    try {
      await auth.authStateReady();
      const fbUser = auth.currentUser;
      if (fbUser) {
        const idToken = await fbUser.getIdToken();
        headers.set('Authorization', `Bearer ${idToken}`);
      }
    } catch {
      // Fall back to HttpOnly session cookie via credentials: 'include'
    }
  }

  if (activeOrganizationHeader && !headers.has('X-Organization-Id')) {
    headers.set('X-Organization-Id', activeOrganizationHeader);
  }
  if (activeWorkspaceHeader && !headers.has('X-Workspace-Id')) {
    headers.set('X-Workspace-Id', activeWorkspaceHeader);
  }

  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  return fetch(input, {
    ...init,
    headers,
    credentials: 'include',
  });
}

export interface AuthUserProfile {
  id: number;
  email: string;
  displayName: string;
  role: string;
  authMethod?: 'firebase' | 'password' | 'api_key';
  emailVerified: boolean;
  mfaEnabled: boolean;
  retentionDays?: number;
  deletionPolicy?: 'hard-delete' | 'anonymize-audit';
  organizationId?: string;
  organizationName?: string;
  workspaceId: string;
  workspaceName?: string;
  permissions: {
    canViewOwnWorkspace: boolean;
    canCreateEditAnalyses: boolean;
    canDeleteOwnAnalyses: boolean;
    canReviewApproveRuns: boolean;
    canManageWorkspaceRoles: boolean;
    canManageOrganization?: boolean;
    canManageBilling?: boolean;
    canManageMethods?: boolean;
    canApproveMethods?: boolean;
    canManageApiKeys?: boolean;
    canManageCustomerOrders?: boolean;
    canViewBi?: boolean;
    canAccessPlatformAdmin?: boolean;
    canManageBackups: boolean;
    canUseAiWithConsent: boolean;
    hasAutomaticAnalyticalAccess: boolean;
  };
}

export interface ServerAiConsent {
  enabled: boolean;
  provider: string;
  redactPii: boolean;
  categories: {
    chromatogramMetrics: boolean;
    calibrationSummary: boolean;
    qcMetrics: boolean;
    spectralPeaks: boolean;
    troubleshootingSymptoms: boolean;
    researchQueries: boolean;
    imageDigitization: boolean;
  };
  grantedAt: string | null;
  withdrawnAt: string | null;
}
