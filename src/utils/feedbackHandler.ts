import {
  FeedbackPayload,
  MAX_PAYLOAD_BYTES,
  formatLinearIssueBody,
  formatLinearIssueTitle,
  validateFeedbackPayload,
} from './feedback.js';

const LINEAR_GRAPHQL_URL = 'https://api.linear.app/graphql';
const LINEAR_TEAM_KEY = 'JER';
const LINEAR_TIMEOUT_MS = 8000;

interface RateLimiter {
  check(
    key: string,
    now?: number
  ): { allowed: true; remaining: number } | { allowed: false; retryAfterSeconds: number };
  reset(): void;
}

/**
 * Best-effort per-instance fixed-window rate limiter for Vercel Functions.
 * Caps stored IP buckets to prevent unbounded memory growth on long-lived warm instances.
 */
export function createFeedbackRateLimiter(options?: {
  windowMs?: number;
  maxRequests?: number;
  maxBuckets?: number;
}): RateLimiter {
  const windowMs = options?.windowMs ?? 60_000;
  const maxRequests = options?.maxRequests ?? 10;
  const maxBuckets = options?.maxBuckets ?? 1000;
  const buckets = new Map<string, { count: number; resetAt: number }>();

  function pruneExpired(now: number) {
    for (const [k, entry] of buckets) {
      if (entry.resetAt <= now) {
        buckets.delete(k);
      }
    }
    if (buckets.size >= maxBuckets) {
      for (const [k, entry] of buckets) {
        if (buckets.size < maxBuckets) break;
        if (entry.count < maxRequests) {
          buckets.delete(k);
        }
      }
    }
    while (buckets.size >= maxBuckets) {
      const oldestKey = buckets.keys().next().value;
      if (oldestKey === undefined) break;
      buckets.delete(oldestKey);
    }
  }

  return {
    check(key: string, now: number = Date.now()) {
      const existing = buckets.get(key);
      if (!existing || existing.resetAt <= now) {
        if (existing) {
          buckets.delete(key);
        }
        if (buckets.size >= maxBuckets) {
          pruneExpired(now);
        }
        buckets.set(key, { count: 1, resetAt: now + windowMs });
        return { allowed: true, remaining: Math.max(0, maxRequests - 1) };
      }

      if (existing.count >= maxRequests) {
        const retryAfterSeconds = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
        return { allowed: false, retryAfterSeconds };
      }

      existing.count += 1;
      return { allowed: true, remaining: Math.max(0, maxRequests - existing.count) };
    },
    reset() {
      buckets.clear();
    },
  };
}

const defaultRateLimiter = createFeedbackRateLimiter();
let cachedTeamId: string | null = null;

function jsonResponse(
  status: number,
  body: Record<string, unknown>,
  extraHeaders?: Record<string, string>
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...extraHeaders,
    },
  });
}

function isValidIpv4(value: string): boolean {
  const octets = value.split('.');
  if (octets.length !== 4) return false;
  for (const octet of octets) {
    if (!/^(?:0|[1-9]\d{0,2})$/.test(octet)) return false;
    if (Number(octet) > 255) return false;
  }
  return true;
}

function isValidIpv6(value: string): boolean {
  if (!value.includes(':') || value.length > 45 || value.includes(':::')) {
    return false;
  }
  const halves = value.split('::');
  if (halves.length > 2) return false;

  const hasDoubleColon = halves.length === 2;
  const leftGroups = halves[0] ? halves[0].split(':') : [];
  const rightGroups = halves[1] ? halves[1].split(':') : [];

  let embeddedIpv4 = false;
  if (rightGroups.length > 0 && rightGroups[rightGroups.length - 1].includes('.')) {
    const ipv4Candidate = rightGroups.pop()!;
    if (!isValidIpv4(ipv4Candidate)) return false;
    embeddedIpv4 = true;
  } else if (!hasDoubleColon && leftGroups.length > 0 && leftGroups[leftGroups.length - 1].includes('.')) {
    const ipv4Candidate = leftGroups.pop()!;
    if (!isValidIpv4(ipv4Candidate)) return false;
    embeddedIpv4 = true;
  }

  const allHexGroups = [...leftGroups, ...rightGroups];
  for (const group of allHexGroups) {
    if (!/^[0-9a-fA-F]{1,4}$/.test(group)) return false;
  }

  const totalGroups = allHexGroups.length + (embeddedIpv4 ? 2 : 0);
  return hasDoubleColon ? totalGroups < 8 : totalGroups === 8;
}

function normalizeIp(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 64) return null;

  if (trimmed.startsWith('[')) {
    const bracketed = /^\[([^\]]+)\](?::\d{1,5})?$/.exec(trimmed);
    if (!bracketed) return null;
    return isValidIpv6(bracketed[1]) ? bracketed[1].toLowerCase() : null;
  }

  if (isValidIpv4(trimmed)) {
    return trimmed;
  }

  const ipv4WithPort = /^([^:]+):(\d{1,5})$/.exec(trimmed);
  if (ipv4WithPort && isValidIpv4(ipv4WithPort[1])) {
    return ipv4WithPort[1];
  }

  if (isValidIpv6(trimmed)) {
    return trimmed.toLowerCase();
  }

  return null;
}

function extractRightmostIp(headerValue: string | null): string | null {
  if (!headerValue) return null;
  const entries = headerValue.split(',');
  for (let i = entries.length - 1; i >= 0; i--) {
    const candidate = entries[i].trim();
    if (!candidate) continue;
    return normalizeIp(candidate);
  }
  return null;
}

export function getClientIp(request: Request): string {
  const vercelIp = extractRightmostIp(request.headers.get('x-vercel-forwarded-for'));
  if (vercelIp) return vercelIp;

  const realIp = normalizeIp(request.headers.get('x-real-ip') ?? '');
  if (realIp) return realIp;

  const forwardedIp = extractRightmostIp(request.headers.get('x-forwarded-for'));
  if (forwardedIp) return forwardedIp;

  return 'unknown';
}

function redactSecret(text: string, secret: string): string {
  if (!secret) return text;
  return text.split(secret).join('[REDACTED]');
}

async function callLinearGraphQL(
  apiKey: string,
  fetchFn: typeof fetch,
  query: string,
  variables: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const res = await fetchFn(LINEAR_GRAPHQL_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: apiKey,
    },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(LINEAR_TIMEOUT_MS),
  });

  const parsed = (await res.json().catch(() => null)) as {
    data?: Record<string, unknown>;
    errors?: Array<{ message?: string }>;
  } | null;

  if (!res.ok || !parsed || parsed.errors?.length || !parsed.data) {
    const firstErr = parsed?.errors?.[0]?.message || `HTTP ${res.status}`;
    throw new Error(`Linear API error (${res.status}): ${redactSecret(String(firstErr), apiKey).slice(0, 200)}`);
  }

  return parsed.data;
}

async function createLinearFeedbackIssue(
  payload: FeedbackPayload,
  deps: { apiKey: string; fetchFn?: typeof fetch; teamId?: string }
): Promise<{ identifier: string; url: string; title: string }> {
  const fetchFn = deps.fetchFn ?? fetch;
  const allowModuleCache = !deps.fetchFn;

  const configuredTeamId = deps.teamId?.trim() || null;
  let teamId = configuredTeamId ?? (allowModuleCache ? cachedTeamId : null);
  if (!teamId) {
    const teamData = await callLinearGraphQL(
      deps.apiKey,
      fetchFn,
      'query($key: String!) { teams(filter: { key: { eq: $key } }) { nodes { id } } }',
      { key: LINEAR_TEAM_KEY }
    );
    const nodes = (teamData.teams as { nodes?: Array<{ id?: string }> } | undefined)?.nodes;
    teamId = nodes?.[0]?.id ?? null;
    if (!teamId) {
      throw new Error(`Linear team ${LINEAR_TEAM_KEY} not found`);
    }
    if (allowModuleCache) {
      cachedTeamId = teamId;
    }
  }

  const title = formatLinearIssueTitle(payload);
  const description = formatLinearIssueBody(payload);

  const issueData = await callLinearGraphQL(
    deps.apiKey,
    fetchFn,
    'mutation($input: IssueCreateInput!) { issueCreate(input: $input) { success issue { identifier url } } }',
    { input: { teamId, title, description } }
  );

  const created = issueData.issueCreate as
    | { success?: boolean; issue?: { identifier?: string; url?: string } }
    | undefined;
  const identifier = created?.issue?.identifier;
  const url = created?.issue?.url;

  if (!created?.success || !identifier || !url) {
    throw new Error('Linear issueCreate did not return an issue identifier and URL');
  }

  return { identifier, url, title };
}

function extractMediaType(contentType: string | null): string {
  if (!contentType) return '';
  return contentType.split(';')[0]?.trim().toLowerCase() ?? '';
}

function parseOrigin(value: string): string | null {
  try {
    const parsed = new URL(value.trim());
    return parsed.origin === 'null' ? null : parsed.origin;
  } catch {
    return null;
  }
}

function isAllowedOrigin(request: Request, allowedOrigins?: readonly string[]): boolean {
  const secFetchSite = request.headers.get('sec-fetch-site')?.trim().toLowerCase();
  const originHeader = request.headers.get('origin');

  if (originHeader !== null) {
    const requestOrigin = parseOrigin(originHeader);
    if (!requestOrigin) {
      return false;
    }

    const expectedOrigin = parseOrigin(request.url);
    if (expectedOrigin && requestOrigin === expectedOrigin) {
      return true;
    }

    if (allowedOrigins?.length) {
      for (const candidate of allowedOrigins) {
        const normalized = parseOrigin(candidate);
        if (normalized && normalized === requestOrigin) {
          return true;
        }
      }
    }

    return false;
  }

  if (secFetchSite === 'cross-site') {
    return false;
  }

  return true;
}

interface FeedbackHandlerDeps {
  apiKey?: string;
  fetchFn?: typeof fetch;
  rateLimiter?: RateLimiter;
  now?: number;
  teamId?: string;
  allowedOrigins?: readonly string[];
}

type BoundedReadResult =
  | { ok: true; text: string }
  | { ok: false; reason: 'too_large' | 'read_error' };

async function readBoundedText(request: Request, maxBytes: number): Promise<BoundedReadResult> {
  if (!request.body) {
    return { ok: true, text: '' };
  }

  let reader: ReadableStreamDefaultReader<Uint8Array>;
  try {
    reader = request.body.getReader();
  } catch {
    return { ok: false, reason: 'read_error' };
  }

  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;

      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => {});
        return { ok: false, reason: 'too_large' };
      }
      chunks.push(value);
    }
  } catch {
    await reader.cancel().catch(() => {});
    return { ok: false, reason: 'read_error' };
  } finally {
    reader.releaseLock();
  }

  if (totalBytes === 0) {
    return { ok: true, text: '' };
  }

  const combined = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return { ok: true, text: new TextDecoder().decode(combined) };
}

function readEnvVar(name: string): string {
  const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
  return proc?.env?.[name] ?? '';
}

export async function handleFeedbackRequest(
  request: Request,
  deps: FeedbackHandlerDeps = {}
): Promise<Response> {
  // GET answers whether reports can be filed, so the hourly health check notices a missing
  // key before a person hits "Could not submit directly" (Dec 17: the key was never set on Vercel).
  if (request.method === 'GET') {
    const configured = Boolean((deps.apiKey !== undefined ? deps.apiKey : readEnvVar('LINEAR_API_KEY')).trim());
    return jsonResponse(configured ? 200 : 503, { ok: configured, configured });
  }

  if (request.method !== 'POST') {
    return jsonResponse(
      405,
      { ok: false, error: 'Method not allowed. Use POST.', code: 'METHOD_NOT_ALLOWED' },
      { Allow: 'GET, POST' }
    );
  }

  if (!isAllowedOrigin(request, deps.allowedOrigins)) {
    return jsonResponse(403, {
      ok: false,
      error: 'Cross-origin feedback requests are not allowed.',
      code: 'FORBIDDEN_ORIGIN',
    });
  }

  if (extractMediaType(request.headers.get('content-type')) !== 'application/json') {
    return jsonResponse(415, {
      ok: false,
      error: 'Content-Type must be application/json.',
      code: 'UNSUPPORTED_MEDIA_TYPE',
    });
  }

  const rateLimiter = deps.rateLimiter ?? defaultRateLimiter;
  const rateCheck = rateLimiter.check(getClientIp(request), deps.now);
  if (!rateCheck.allowed) {
    return jsonResponse(
      429,
      { ok: false, error: 'Too many feedback submissions. Please wait a moment.', code: 'RATE_LIMITED' },
      { 'Retry-After': String(rateCheck.retryAfterSeconds) }
    );
  }

  const declaredLength = Number(request.headers.get('content-length') || '0');
  if (Number.isFinite(declaredLength) && declaredLength > MAX_PAYLOAD_BYTES) {
    return jsonResponse(413, {
      ok: false,
      error: 'Feedback payload is too large.',
      code: 'PAYLOAD_TOO_LARGE',
    });
  }

  const bodyResult = await readBoundedText(request, MAX_PAYLOAD_BYTES);
  if (!bodyResult.ok) {
    if (bodyResult.reason === 'too_large') {
      return jsonResponse(413, {
        ok: false,
        error: 'Feedback payload is too large.',
        code: 'PAYLOAD_TOO_LARGE',
      });
    }
    return jsonResponse(400, {
      ok: false,
      error: 'Unable to read request body.',
      code: 'INVALID_BODY',
    });
  }
  const rawBody = bodyResult.text;

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawBody);
  } catch {
    return jsonResponse(400, {
      ok: false,
      error: 'Invalid JSON payload.',
      code: 'INVALID_JSON',
    });
  }

  const validated = validateFeedbackPayload(parsedJson);
  if (!validated.ok) {
    return jsonResponse(400, {
      ok: false,
      error: validated.error,
      code: 'VALIDATION_ERROR',
    });
  }

  const apiKey = (deps.apiKey !== undefined ? deps.apiKey : readEnvVar('LINEAR_API_KEY')).trim();
  if (!apiKey) {
    console.error('[ERROR] feedback not filed to Linear: LINEAR_API_KEY is not configured');
    return jsonResponse(503, {
      ok: false,
      error: 'Direct submission is not configured on this server.',
      code: 'MISSING_API_KEY',
    });
  }

  const resolvedTeamId = (deps.teamId !== undefined ? deps.teamId : readEnvVar('LINEAR_TEAM_ID')).trim();

  try {
    const issue = await createLinearFeedbackIssue(validated.data, {
      apiKey,
      fetchFn: deps.fetchFn,
      teamId: resolvedTeamId || undefined,
    });
    return jsonResponse(201, {
      ok: true,
      issue,
    });
  } catch (err: unknown) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    const safeMsg = redactSecret(rawMsg, apiKey).slice(0, 240);
    console.error(`[ERROR] feedback failed to file to Linear: ${safeMsg}`);
    return jsonResponse(502, {
      ok: false,
      error: 'Could not reach Linear to save your report.',
      code: 'UPSTREAM_ERROR',
    });
  }
}
