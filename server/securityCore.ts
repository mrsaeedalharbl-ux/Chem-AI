import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { NextFunction, Request, Response } from 'express';

export const CHROMAI_SOFTWARE_VERSION = 'ChromAI-5.0.0';
export const CHROMAI_ALGORITHM_VERSION = 'DSP-2.1/Quant-2.0/QC-1.2';

export type RbacRole =
  | 'Organization Owner'
  | 'Laboratory Administrator'
  | 'QA Manager'
  | 'Laboratory Reviewer'
  | 'Laboratory Analyst'
  | 'External Customer'
  | 'Platform Support Administrator'
  | 'Workspace Owner'; // V4.0 backwards-compatible alias (maps to Organization Owner privileges)

export const VALID_RBAC_ROLES: readonly RbacRole[] = [
  'Organization Owner',
  'Laboratory Administrator',
  'QA Manager',
  'Laboratory Reviewer',
  'Laboratory Analyst',
  'External Customer',
  'Platform Support Administrator',
  'Workspace Owner',
] as const;

export interface RolePermissions {
  canViewOwnWorkspace: boolean;
  canCreateEditAnalyses: boolean;
  canDeleteOwnAnalyses: boolean;
  canReviewApproveRuns: boolean;
  canManageWorkspaceRoles: boolean;
  canManageBackups: boolean;
  canUseAiWithConsent: boolean;
  canManageOrganization: boolean;
  canManageBilling: boolean;
  canManageMethods: boolean;
  canApproveMethods: boolean;
  canManageApiKeys: boolean;
  canManageCustomerOrders: boolean;
  canViewBi: boolean;
  canAccessPlatformAdmin: boolean;
  hasAutomaticAnalyticalAccess: boolean;
}

export const ROLE_PERMISSION_MATRIX: Record<RbacRole, RolePermissions> = {
  'Organization Owner': {
    canViewOwnWorkspace: true,
    canCreateEditAnalyses: true,
    canDeleteOwnAnalyses: true,
    canReviewApproveRuns: true,
    canManageWorkspaceRoles: true,
    canManageBackups: true,
    canUseAiWithConsent: true,
    canManageOrganization: true,
    canManageBilling: true,
    canManageMethods: true,
    canApproveMethods: true,
    canManageApiKeys: true,
    canManageCustomerOrders: true,
    canViewBi: true,
    canAccessPlatformAdmin: false,
    hasAutomaticAnalyticalAccess: false,
  },
  'Workspace Owner': {
    canViewOwnWorkspace: true,
    canCreateEditAnalyses: true,
    canDeleteOwnAnalyses: true,
    canReviewApproveRuns: true,
    canManageWorkspaceRoles: true,
    canManageBackups: true,
    canUseAiWithConsent: true,
    canManageOrganization: true,
    canManageBilling: true,
    canManageMethods: true,
    canApproveMethods: true,
    canManageApiKeys: true,
    canManageCustomerOrders: true,
    canViewBi: true,
    canAccessPlatformAdmin: false,
    hasAutomaticAnalyticalAccess: false,
  },
  'Laboratory Administrator': {
    canViewOwnWorkspace: true,
    canCreateEditAnalyses: true,
    canDeleteOwnAnalyses: true,
    canReviewApproveRuns: true,
    canManageWorkspaceRoles: true,
    canManageBackups: true,
    canUseAiWithConsent: true,
    canManageOrganization: true,
    canManageBilling: true,
    canManageMethods: true,
    canApproveMethods: true,
    canManageApiKeys: true,
    canManageCustomerOrders: true,
    canViewBi: true,
    canAccessPlatformAdmin: false,
    hasAutomaticAnalyticalAccess: false,
  },
  'QA Manager': {
    canViewOwnWorkspace: true,
    canCreateEditAnalyses: true,
    canDeleteOwnAnalyses: false,
    canReviewApproveRuns: true,
    canManageWorkspaceRoles: true,
    canManageBackups: true,
    canUseAiWithConsent: true,
    canManageOrganization: false,
    canManageBilling: false,
    canManageMethods: true,
    canApproveMethods: true,
    canManageApiKeys: false,
    canManageCustomerOrders: true,
    canViewBi: true,
    canAccessPlatformAdmin: false,
    hasAutomaticAnalyticalAccess: false,
  },
  'Laboratory Reviewer': {
    canViewOwnWorkspace: true,
    canCreateEditAnalyses: true,
    canDeleteOwnAnalyses: false,
    canReviewApproveRuns: true,
    canManageWorkspaceRoles: false,
    canManageBackups: false,
    canUseAiWithConsent: true,
    canManageOrganization: false,
    canManageBilling: false,
    canManageMethods: true,
    canApproveMethods: false,
    canManageApiKeys: false,
    canManageCustomerOrders: true,
    canViewBi: true,
    canAccessPlatformAdmin: false,
    hasAutomaticAnalyticalAccess: false,
  },
  'Laboratory Analyst': {
    canViewOwnWorkspace: true,
    canCreateEditAnalyses: true,
    canDeleteOwnAnalyses: true,
    canReviewApproveRuns: false,
    canManageWorkspaceRoles: false,
    canManageBackups: false,
    canUseAiWithConsent: true,
    canManageOrganization: false,
    canManageBilling: false,
    canManageMethods: true,
    canApproveMethods: false,
    canManageApiKeys: false,
    canManageCustomerOrders: false,
    canViewBi: false,
    canAccessPlatformAdmin: false,
    hasAutomaticAnalyticalAccess: false,
  },
  'External Customer': {
    canViewOwnWorkspace: false,
    canCreateEditAnalyses: false,
    canDeleteOwnAnalyses: false,
    canReviewApproveRuns: false,
    canManageWorkspaceRoles: false,
    canManageBackups: false,
    canUseAiWithConsent: false,
    canManageOrganization: false,
    canManageBilling: false,
    canManageMethods: false,
    canApproveMethods: false,
    canManageApiKeys: false,
    canManageCustomerOrders: false,
    canViewBi: false,
    canAccessPlatformAdmin: false,
    hasAutomaticAnalyticalAccess: false,
  },
  'Platform Support Administrator': {
    canViewOwnWorkspace: true,
    canCreateEditAnalyses: false,
    canDeleteOwnAnalyses: false,
    canReviewApproveRuns: false,
    canManageWorkspaceRoles: false,
    canManageBackups: true,
    canUseAiWithConsent: false,
    canManageOrganization: false,
    canManageBilling: false,
    canManageMethods: false,
    canApproveMethods: false,
    canManageApiKeys: false,
    canManageCustomerOrders: false,
    canViewBi: false,
    canAccessPlatformAdmin: true,
    // CRITICAL PRIVACY RULE: Platform Support NEVER gets automatic access to private analytical content.
    hasAutomaticAnalyticalAccess: false,
  },
};

export function getPermissionsForRole(role: string): RolePermissions {
  if (role in ROLE_PERMISSION_MATRIX) {
    return ROLE_PERMISSION_MATRIX[role as RbacRole];
  }
  return ROLE_PERMISSION_MATRIX['Laboratory Analyst'];
}

// Ephemeral fallback only when SESSION_SECRET & SQL_PASSWORD are not provided (tests/local)
const EPHEMERAL_FALLBACK_KEY = crypto.randomBytes(32);

function getServerMasterKey(): Buffer {
  const seed = process.env['SESSION_SECRET'] || process.env['SQL_PASSWORD'];
  if (seed && seed.length >= 8) {
    return crypto.scryptSync(seed, 'chromai-v4-master-salt', 32);
  }
  return EPHEMERAL_FALLBACK_KEY;
}

export function sha256Hex(input: string | Buffer): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function validatePasswordStrength(password: string): { valid: boolean; reason?: string } {
  if (typeof password !== 'string' || password.length < 10) {
    return { valid: false, reason: 'Password must be at least 10 characters long.' };
  }
  if (password.length > 128) {
    return { valid: false, reason: 'Password must be 128 characters or fewer.' };
  }
  if (!/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/[0-9]/.test(password)) {
    return {
      valid: false,
      reason: 'Password must include uppercase, lowercase, and at least one number.',
    };
  }
  return { valid: true };
}

export function encryptAtRest(plaintext: string): string {
  const key = getServerMasterKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('base64')}:${tag.toString('base64')}:${enc.toString('base64')}`;
}

export function decryptAtRest(payload: string): string {
  const parts = payload.split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') {
    throw new Error('Invalid encrypted payload format.');
  }
  const key = getServerMasterKey();
  const iv = Buffer.from(parts[1], 'base64');
  const tag = Buffer.from(parts[2], 'base64');
  const enc = Buffer.from(parts[3], 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8');
}

// --- RFC 6238 TOTP MFA (Pure Node Crypto, Base32) ---
const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

function base32Decode(str: string): Buffer {
  const clean = str.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export function generateTotpSecret(): string {
  return base32Encode(crypto.randomBytes(20));
}

export function buildTotpOtpAuthUri(email: string, secret: string): string {
  const label = encodeURIComponent(`ChromAI:${email}`);
  const issuer = encodeURIComponent('ChromAI');
  return `otpauth://totp/${label}?secret=${secret}&issuer=${issuer}&algorithm=SHA1&digits=6&period=30`;
}

export function computeTotpCode(secret: string, windowOffset = 0, nowMs = Date.now()): string {
  const key = base32Decode(secret);
  const counter = Math.floor(nowMs / 1000 / 30) + windowOffset;
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeBigUInt64BE(BigInt(counter));
  const hmac = crypto.createHmac('sha1', key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const codeInt =
    (((hmac[offset] & 0x7f) << 24) |
      ((hmac[offset + 1] & 0xff) << 16) |
      ((hmac[offset + 2] & 0xff) << 8) |
      (hmac[offset + 3] & 0xff)) %
    1000000;
  return String(codeInt).padStart(6, '0');
}

export function verifyTotpCode(secret: string, submittedCode: string, nowMs = Date.now()): boolean {
  const normalized = String(submittedCode || '').replace(/\s+/g, '');
  if (!/^\d{6}$/.test(normalized)) return false;
  for (const offset of [-1, 0, 1]) {
    const expected = computeTotpCode(secret, offset, nowMs);
    if (
      crypto.timingSafeEqual(Buffer.from(expected, 'utf8'), Buffer.from(normalized, 'utf8'))
    ) {
      return true;
    }
  }
  return false;
}

// --- Short-Lived HMAC-SHA256 Signed Download URLs (Part 6) ---
export function createSignedDownloadToken(
  fileId: string,
  ownerUserId: number,
  ttlSeconds = 180
): { token: string; expiresAt: string } {
  const exp = Math.floor(Date.now() / 1000) + Math.max(30, Math.min(ttlSeconds, 900));
  const payload = Buffer.from(JSON.stringify({ f: fileId, u: ownerUserId, exp }), 'utf8').toString(
    'base64url'
  );
  const sig = crypto
    .createHmac('sha256', getServerMasterKey())
    .update(payload)
    .digest('base64url');
  return {
    token: `${payload}.${sig}`,
    expiresAt: new Date(exp * 1000).toISOString(),
  };
}

export function verifySignedDownloadToken(
  token: string
): { valid: true; fileId: string; ownerUserId: number } | { valid: false; reason: string } {
  if (!token || typeof token !== 'string') return { valid: false, reason: 'Missing download token.' };
  const parts = token.split('.');
  if (parts.length !== 2) return { valid: false, reason: 'Malformed download token.' };
  const [payload, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', getServerMasterKey())
    .update(payload)
    .digest('base64url');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return { valid: false, reason: 'Invalid download token signature.' };
  }
  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      f?: string;
      u?: number;
      exp?: number;
    };
    if (!decoded.f || typeof decoded.u !== 'number' || typeof decoded.exp !== 'number') {
      return { valid: false, reason: 'Invalid token claims.' };
    }
    if (decoded.exp < Math.floor(Date.now() / 1000)) {
      return { valid: false, reason: 'Signed download URL has expired.' };
    }
    return { valid: true, fileId: decoded.f, ownerUserId: decoded.u };
  } catch {
    return { valid: false, reason: 'Unable to decode token payload.' };
  }
}

// --- Private File Storage Outside Static Public Directories (Part 6) ---
export const PRIVATE_STORAGE_ROOT = path.resolve(process.cwd(), 'storage', 'private');
export const MAX_PRIVATE_UPLOAD_BYTES = 15 * 1024 * 1024; // 15 MB

const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'text/csv',
  'text/plain',
  'text/tab-separated-values',
  'application/json',
  'application/xml',
  'text/xml',
  'application/octet-stream',
  'image/png',
  'image/jpeg',
  'image/webp',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
]);

const ALLOWED_EXTENSIONS = new Set([
  '.pdf',
  '.csv',
  '.tsv',
  '.txt',
  '.json',
  '.jdx',
  '.dx',
  '.mzml',
  '.xml',
  '.xlsx',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
]);

export function sanitizeOriginalFilename(name: string): string {
  const base = path.basename(String(name || 'file.dat'));
  const safe = base.replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^\.+/, '').slice(0, 96);
  return safe || 'scientific_file.dat';
}

export function validateUploadFile(
  originalName: string,
  mimeType: string,
  buffer: Buffer
): { valid: true; ext: string; normalizedMime: string } | { valid: false; error: string } {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    return { valid: false, error: 'Uploaded file is empty.' };
  }
  if (buffer.length > MAX_PRIVATE_UPLOAD_BYTES) {
    return {
      valid: false,
      error: `File exceeds maximum allowed size (${Math.round(MAX_PRIVATE_UPLOAD_BYTES / 1024 / 1024)} MB).`,
    };
  }
  const safeName = sanitizeOriginalFilename(originalName);
  const ext = path.extname(safeName).toLowerCase() || '.dat';
  if (!ALLOWED_EXTENSIONS.has(ext)) {
    return { valid: false, error: `Unsupported file extension "${ext}".` };
  }
  const normalizedMime = String(mimeType || 'application/octet-stream').split(';')[0].trim().toLowerCase();
  if (!ALLOWED_MIME_TYPES.has(normalizedMime)) {
    return { valid: false, error: `Unsupported MIME type "${normalizedMime}".` };
  }
  // Magic-byte verification for PDF & PNG/JPEG
  if (ext === '.pdf' && buffer.subarray(0, 5).toString('ascii') !== '%PDF-') {
    return { valid: false, error: 'File content does not match valid PDF magic bytes.' };
  }
  if (
    ext === '.png' &&
    !(buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47)
  ) {
    return { valid: false, error: 'File content does not match valid PNG header.' };
  }
  if ((ext === '.jpg' || ext === '.jpeg') && !(buffer[0] === 0xff && buffer[1] === 0xd8)) {
    return { valid: false, error: 'File content does not match valid JPEG header.' };
  }
  return { valid: true, ext, normalizedMime };
}

export function resolveSafePrivatePath(relPath: string): string {
  if (!relPath || typeof relPath !== 'string' || relPath.includes('\0')) {
    throw new Error('Path traversal attempt blocked.');
  }
  if (path.isAbsolute(relPath) || /(^|[\\/])\.\.([\\/]|$)/.test(relPath)) {
    throw new Error('Path traversal attempt blocked.');
  }
  const resolved = path.resolve(PRIVATE_STORAGE_ROOT, relPath);
  const rootWithSep = PRIVATE_STORAGE_ROOT.endsWith(path.sep)
    ? PRIVATE_STORAGE_ROOT
    : `${PRIVATE_STORAGE_ROOT}${path.sep}`;
  if (!resolved.startsWith(rootWithSep)) {
    throw new Error('Path traversal attempt blocked.');
  }
  return resolved;
}

export async function writePrivateFileBuffer(
  ownerUserId: number,
  category: 'chromatogram' | 'spectrum' | 'pdf_report' | 'attachment',
  ext: string,
  buffer: Buffer
): Promise<{ storedRelPath: string; sha256: string; sizeBytes: number }> {
  const safeCategory = category.replace(/[^a-z_]/g, '');
  const fileUuid = crypto.randomUUID();
  const safeExt = ext.replace(/[^.a-z0-9]/gi, '').slice(0, 10) || '.bin';
  const relPath = path.join(`u_${ownerUserId}`, safeCategory, `${fileUuid}${safeExt}`);
  const absPath = resolveSafePrivatePath(relPath);
  await fs.mkdir(path.dirname(absPath), { recursive: true });
  await fs.writeFile(absPath, buffer, { mode: 0o600 });
  return {
    storedRelPath: relPath,
    sha256: sha256Hex(buffer),
    sizeBytes: buffer.length,
  };
}

export async function readPrivateFileBuffer(storedRelPath: string): Promise<Buffer> {
  const absPath = resolveSafePrivatePath(storedRelPath);
  return fs.readFile(absPath);
}

export async function deletePrivateFileIfExists(storedRelPath: string): Promise<void> {
  try {
    const absPath = resolveSafePrivatePath(storedRelPath);
    await fs.unlink(absPath);
  } catch {
    // ignore missing file
  }
}

// --- Gemini AI Privacy Redaction & Payload Minimization (Part 5) ---
const PII_KEY_PATTERNS = [
  /email/i,
  /phone/i,
  /password/i,
  /secret/i,
  /token/i,
  /apikey/i,
  /api_key/i,
  /author/i,
  /analystname/i,
  /laboratoryname/i,
  /clientname/i,
  /patient/i,
  /address/i,
  /ssn/i,
  /owner/i,
  /userid/i,
];

const EMAIL_REGEX = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
const PHONE_REGEX = /\b(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{3}\)?[\s.-]?)\d{3}[\s.-]?\d{4}\b/g;
const SECRET_REGEX = /(?:AIza[0-9A-Za-z\-_]{20,}|sk-[0-9A-Za-z]{20,}|Bearer\s+[A-Za-z0-9._-]{20,})/g;

export function redactAndMinimizeForAi<T>(
  input: T,
  redactPii = true
): { sanitized: T; redactedFieldsCount: number; strippedKeys: string[] } {
  let redactedFieldsCount = 0;
  const strippedKeysSet = new Set<string>();

  const walk = (val: unknown, depth: number): unknown => {
    if (depth > 8) return '[TRUNCATED]';
    if (typeof val === 'string') {
      let out = val;
      if (redactPii) {
        const before = out;
        out = out
          .replace(EMAIL_REGEX, '[REDACTED_EMAIL]')
          .replace(PHONE_REGEX, '[REDACTED_PHONE]')
          .replace(SECRET_REGEX, '[REDACTED_SECRET]');
        if (out !== before) redactedFieldsCount++;
      }
      return out.length > 4000 ? `${out.slice(0, 4000)}…` : out;
    }
    if (Array.isArray(val)) {
      // Minimize overly dense raw detector arrays so full proprietary raw signals aren't sent unnecessarily
      if (val.length > 150 && val.every((x) => typeof x === 'number')) {
        strippedKeysSet.add('dense_numeric_array_summarized');
        return {
          _minimizedSeries: true,
          count: val.length,
          min: Math.min(...(val as number[])),
          max: Math.max(...(val as number[])),
        };
      }
      return val.slice(0, 120).map((item) => walk(item, depth + 1));
    }
    if (val && typeof val === 'object') {
      const result: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
        if (redactPii && PII_KEY_PATTERNS.some((re) => re.test(k))) {
          redactedFieldsCount++;
          strippedKeysSet.add(k);
          result[k] = '[REDACTED_IDENTIFIER]';
          continue;
        }
        result[k] = walk(v, depth + 1);
      }
      return result;
    }
    return val;
  };

  const sanitized = walk(input, 0) as T;
  return {
    sanitized,
    redactedFieldsCount,
    strippedKeys: Array.from(strippedKeysSet),
  };
}

// --- Sliding-Window Rate Limiter (Brute-Force & Abuse Protection) ---
interface RateBucket {
  count: number;
  resetAt: number;
}

const rateBuckets = new Map<string, RateBucket>();

export function createRateLimiter(options: {
  bucketName: string;
  windowMs: number;
  maxRequests: number;
  message?: string;
}) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${options.bucketName}:${ip}`;
    const now = Date.now();
    const existing = rateBuckets.get(key);
    if (!existing || existing.resetAt <= now) {
      rateBuckets.set(key, { count: 1, resetAt: now + options.windowMs });
      next();
      return;
    }
    existing.count += 1;
    if (existing.count > options.maxRequests) {
      const retrySec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retrySec));
      res.status(429).json({
        error:
          options.message ||
          `Too many requests. Please wait ${retrySec} seconds and try again.`,
      });
      return;
    }
    next();
  };
}

export function resetRateLimitBuckets(): void {
  rateBuckets.clear();
}

// --- Security Headers Middleware ---
export function securityHeadersMiddleware(req: Request, res: Response, next: NextFunction): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  res.setHeader('X-DNS-Prefetch-Control', 'off');
  if (req.secure || req.headers['x-forwarded-proto'] === 'https') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  if (req.path.startsWith('/api/')) {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
  }
  next();
}
