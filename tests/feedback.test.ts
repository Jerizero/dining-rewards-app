import { describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  FEEDBACK_APP_ID,
  FEEDBACK_ISSUE_BASE_URL,
  MAX_PAYLOAD_BYTES,
  MAX_TEXT_LENGTH,
  QUICK_CHIPS_BY_SURFACE,
  buildFeedbackFallbackUrl,
  buildFeedbackPayload,
  buildFeedbackText,
  formatLinearIssueBody,
  formatLinearIssueTitle,
  formatReportForCopy,
  validateFeedbackPayload,
} from '../src/utils/feedback';
import {
  createFeedbackRateLimiter,
  getClientIp,
  handleFeedbackRequest,
} from '../src/utils/feedbackHandler';
import { POST } from '../api/feedback';
import {
  ASYNC_FONT_LINK_SELECTOR,
  activateAsyncFontStylesheets,
  type AsyncFontLink,
} from '../src/utils/fonts';

describe('feedback payload formatting & sanitization', () => {
  it('builds structured payload for venue-card with quick chips and free text', () => {
    const text = buildFeedbackText(['Wrong cuisine', 'Wrong area'], 'Actually Thai in Nolita');
    assert.equal(text, 'Wrong cuisine, Wrong area: Actually Thai in Nolita');

    const payload = buildFeedbackPayload({
      surface: 'venue-card',
      itemId: 'swagat',
      itemName: 'Swagat',
      selectedChips: ['Wrong cuisine'],
      note: 'Actually Indian',
      timestamp: '2026-11-26T20:30:00.000Z',
    });

    assert.deepEqual(payload, {
      app: FEEDBACK_APP_ID,
      surface: 'venue-card',
      item_id: 'swagat',
      item_name: 'Swagat',
      text: 'Wrong cuisine: Actually Indian',
      timestamp: '2026-11-26T20:30:00.000Z',
    });
  });

  it('builds global payload for header surface and formats title/body/copy report', () => {
    const payload = buildFeedbackPayload({
      surface: 'header',
      itemId: 'global',
      selectedChips: [],
      note: 'Add a filter for Resy Rewards\n\nPlease show 8x badge clearly',
      timestamp: '2026-11-26T20:30:00.000Z',
    });

    assert.equal(payload.item_id, 'global');
    assert.equal(
      formatLinearIssueTitle(payload),
      '[dining-rewards-app] Improve request: Add a filter for Resy Rewards Please show 8x badge clearly'
    );

    const body = formatLinearIssueBody(payload);
    assert.match(body, /\*\*app:\*\* `dining-rewards-app`/);
    assert.match(body, /\*\*surface:\*\* `header`/);
    assert.match(body, /\*\*item_id:\*\* `global`/);
    assert.match(body, /\*\*timestamp:\*\* `2026-11-26T20:30:00\.000Z`/);
    assert.match(body, /Add a filter for Resy Rewards/);

    const copied = formatReportForCopy(payload);
    assert.match(copied, /^Dining Arbitrage Feedback — Dining Arbitrage/);
    assert.match(copied, /Add a filter for Resy Rewards/);
    assert.match(copied, /Ref: dining-rewards-app\/header\/global \(2026-11-26T20:30:00\.000Z\)$/);
    assert.doesNotMatch(copied, /^app:/m);
    assert.doesNotMatch(copied, /^surface:/m);
    assert.doesNotMatch(copied, /^item_id:/m);

    const fallbackUrl = buildFeedbackFallbackUrl(payload);
    assert.ok(fallbackUrl.startsWith(`${FEEDBACK_ISSUE_BASE_URL}?`));
    const parsedUrl = new URL(fallbackUrl);
    assert.equal(parsedUrl.searchParams.get('title'), 'Feedback: Dining Arbitrage');
    assert.equal(parsedUrl.searchParams.get('body'), copied);
  });

  it('formats readable venue-card fallback copy and GitHub issue URL with restaurant name', () => {
    const payload = buildFeedbackPayload({
      surface: 'venue-card',
      itemId: 'swagat',
      itemName: 'Swagat',
      selectedChips: ['Wrong area'],
      note: 'Moved one block north',
      timestamp: '2026-11-26T20:30:00.000Z',
      url: 'https://dining.example.com/',
    });
    const copied = formatReportForCopy(payload);
    assert.match(copied, /^Dining Arbitrage Feedback — Swagat/);
    assert.match(copied, /Wrong area: Moved one block north/);
    assert.match(copied, /Page: https:\/\/dining\.example\.com\//);
    assert.match(copied, /Ref: dining-rewards-app\/venue-card\/swagat \(2026-11-26T20:30:00\.000Z\)$/);

    const fallbackUrl = buildFeedbackFallbackUrl(payload);
    const parsedUrl = new URL(fallbackUrl);
    assert.equal(parsedUrl.searchParams.get('title'), 'Feedback: Swagat');
    assert.equal(parsedUrl.searchParams.get('body'), copied);
  });

  it('truncates long titles cleanly at 72 chars', () => {
    const payload = buildFeedbackPayload({
      surface: 'venue-card',
      itemId: 'v-1',
      note: 'A'.repeat(120),
      timestamp: '2026-11-26T20:30:00.000Z',
    });
    const title = formatLinearIssueTitle(payload);
    assert.equal(title, `[dining-rewards-app] Improve request: ${'A'.repeat(72)}...`);
  });

  it('validates and sanitizes incoming payloads, stripping control chars and unsafe URLs', () => {
    const res = validateFeedbackPayload({
      app: 'dining-rewards-app',
      surface: 'venue-card',
      item_id: 'spot-1\n\r\u0000\u202E',
      item_name: 'Spot\u0007 One',
      text: 'Wrong\u0000 area\r\n\r\n\r\nShould be SoHo```injected```',
      timestamp: '2026-11-26T20:30:00Z',
      url: 'javascript:alert(1)',
      viewport: '390x844',
      extraMaliciousField: 'ignored',
    });

    assert.equal(res.ok, true);
    if (!res.ok) return;
    assert.equal(res.data.item_id, 'spot-1');
    assert.equal(res.data.item_name, 'Spot One');
    assert.equal(res.data.text, 'Wrong area\n\nShould be SoHo```injected```');
    assert.equal(res.data.timestamp, '2026-11-26T20:30:00.000Z');
    assert.equal(res.data.url, undefined);
    assert.equal(res.data.viewport, '390x844');
    assert.equal('extraMaliciousField' in res.data, false);

    const mdBody = formatLinearIssueBody(res.data);
    assert.ok(!mdBody.includes('```'), 'triple backticks neutralized in markdown');
  });

  it('rejects invalid surfaces, empty/oversized text, and bad timestamps', () => {
    const base = {
      app: 'dining-rewards-app',
      surface: 'venue-card',
      item_id: 'v1',
      text: 'Valid note',
      timestamp: '2026-11-26T20:30:00.000Z',
    };

    assert.equal(validateFeedbackPayload(null).ok, false);
    const badSurface = validateFeedbackPayload({ ...base, surface: 'admin' });
    assert.equal(badSurface.ok, false);
    if (!badSurface.ok) {
      assert.match(badSurface.error, /"venue-card", "venue-detail", or "header"/);
    }
    assert.equal(validateFeedbackPayload({ ...base, item_id: '   ' }).ok, false);
    assert.equal(validateFeedbackPayload({ ...base, text: 'a' }).ok, false);
    assert.equal(validateFeedbackPayload({ ...base, text: 'x'.repeat(MAX_TEXT_LENGTH + 1) }).ok, false);
    assert.equal(validateFeedbackPayload({ ...base, timestamp: 'not-a-date' }).ok, false);
  });

  it('accepts venue-detail surface payloads and exposes detail-specific quick chips', async () => {
    assert.deepEqual(QUICK_CHIPS_BY_SURFACE['venue-detail'], [
      'Stale rate',
      'Broken link',
      'Wrong cuisine',
      'Wrong area',
      'Closed',
    ]);

    const payload = buildFeedbackPayload({
      surface: 'venue-detail',
      itemId: 'swagat',
      itemName: 'Swagat',
      selectedChips: ['Stale rate', 'Broken link'],
      note: 'Seated link returns 404',
      timestamp: '2026-12-20T18:00:00.000Z',
    });

    const validated = validateFeedbackPayload(payload);
    assert.equal(validated.ok, true);
    if (!validated.ok) return;
    assert.equal(validated.data.surface, 'venue-detail');
    assert.equal(validated.data.item_id, 'swagat');
    assert.equal(validated.data.text, 'Stale rate, Broken link: Seated link returns 404');

    let capturedDescription = '';
    const fetchFn = (async (_url: string, init: RequestInit) => {
      const parsed = JSON.parse(String(init.body)) as {
        query: string;
        variables: { input?: { description?: string } };
      };
      if (parsed.variables.input?.description) {
        capturedDescription = parsed.variables.input.description;
      }
      const data = parsed.query.includes('teams(')
        ? { teams: { nodes: [{ id: 'team-jer-id' }] } }
        : {
            issueCreate: {
              success: true,
              issue: { identifier: 'JER-1102', url: 'https://linear.app/jeriel/issue/JER-1102' },
            },
          };
      return new Response(JSON.stringify({ data }), { status: 200 });
    }) as unknown as typeof fetch;

    const req = new Request('https://example.test/api/feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '8.8.4.4' },
      body: JSON.stringify(payload),
    });
    const res = await handleFeedbackRequest(req, {
      apiKey: 'lin_api_valid',
      fetchFn,
      rateLimiter: createFeedbackRateLimiter(),
    });
    assert.equal(res.status, 201);
    assert.match(capturedDescription, /\*\*surface:\*\* `venue-detail`/);
  });

  it('wraps feedback text in a tilde fence and context fields in inline code to neutralize Markdown injection', () => {
    const res = validateFeedbackPayload({
      app: 'dining-rewards-app',
      surface: 'venue-card',
      item_id: 'test-venue',
      item_name: '[marker-link](https://example.invalid/marker) `quoted`',
      text: [
        'Feedback note with punctuation, quotes, and newlines.',
        '',
        '![marker-img](https://example.invalid/marker.png)',
        '~~~',
        '~~~~',
        '~~~~~',
        '````',
        '## Context',
        '- **app:** `spoofed-app`',
      ].join('\n'),
      url: 'https://example.invalid/external-page',
      timestamp: '2026-12-11T00:00:00Z',
    });

    assert.equal(res.ok, true);
    if (!res.ok) return;

    const description = formatLinearIssueBody(res.data);

    // Body is enclosed inside a ~~~text fenced code block
    assert.match(description, /^## Feedback\n\n~~~text\n[\s\S]*?\n~~~\n\n## Context/m);
    assert.ok(!description.includes('```'), 'triple backticks must be neutralized');
    assert.ok(!description.includes('~~~~'), 'runs of 4+ tildes must be neutralized');
    assert.match(description, /Feedback note with punctuation, quotes, and newlines\./);

    // Context fields item_name and url are wrapped in inline code spans with backticks escaped
    assert.match(
      description,
      /^- \*\*item_name:\*\* `\[marker-link\]\(https:\/\/example\.invalid\/marker\) 'quoted'`$/m
    );
    assert.match(
      description,
      /^- \*\*url:\*\* `https:\/\/example\.invalid\/external-page`$/m
    );

    // Strip fenced code blocks and ensure no injected Markdown or forged headings escape
    const outsideFences = description.replace(/^(```|~~~)[^\n]*\n[\s\S]*?^\1\s*$/gm, '');
    assert.equal(outsideFences.includes('![marker-img](https://example.invalid/marker.png)'), false);
    assert.equal(outsideFences.includes('spoofed-app'), false);
    assert.equal(
      /^- \*\*item_name:\*\* \[marker-link\]\(https:\/\/example\.invalid\/marker\)/m.test(outsideFences),
      false
    );
    assert.equal(
      /^- \*\*url:\*\* https:\/\/example\.invalid\/external-page$/m.test(outsideFences),
      false
    );
    assert.equal((outsideFences.match(/^## Context$/gm) ?? []).length, 1);
  });
});

describe('api/feedback serverless handler', () => {
  const validPayload = {
    app: 'dining-rewards-app',
    surface: 'venue-card',
    item_id: 'grotta-azzurra',
    item_name: 'Grotta Azzurra',
    text: 'Wrong area: Should be Nolita / Little Italy',
    timestamp: '2026-11-26T20:30:00.000Z',
  };

  function makeReq(body: unknown, opts?: { method?: string; ip?: string; headers?: Record<string, string> }) {
    const raw = typeof body === 'string' ? body : JSON.stringify(body);
    return new Request('https://example.test/api/feedback', {
      method: opts?.method ?? 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-forwarded-for': opts?.ip ?? '1.2.3.4',
        ...opts?.headers,
      },
      body: opts?.method === 'GET' ? undefined : raw,
    });
  }

  it('rejects methods other than GET and POST with 405', async () => {
    const res = await handleFeedbackRequest(new Request('https://example.test/api/feedback', { method: 'DELETE' }), {
      rateLimiter: createFeedbackRateLimiter(),
    });
    assert.equal(res.status, 405);
    assert.equal(res.headers.get('allow'), 'GET, POST');
  });

  // Dec 17: the Linear key was never set on Vercel, so every report fell back to "copy report"
  // and nothing noticed. GET is the health check's probe; it never reveals the key.
  it('GET says 503 configured:false when the Linear key is missing', async () => {
    const res = await handleFeedbackRequest(makeReq('', { method: 'GET' }), { apiKey: '' });
    assert.equal(res.status, 503);
    assert.deepEqual(await res.json(), { ok: false, configured: false });
  });

  it('GET says 200 configured:true when the key is set, without echoing it', async () => {
    const res = await handleFeedbackRequest(makeReq('', { method: 'GET' }), { apiKey: 'lin_api_secret' });
    assert.equal(res.status, 200);
    const text = await res.text();
    assert.deepEqual(JSON.parse(text), { ok: true, configured: true });
    assert.ok(!text.includes('lin_api_secret'));
  });

  it('enforces payload size cap (413)', async () => {
    const huge = { ...validPayload, text: 'a'.repeat(MAX_PAYLOAD_BYTES + 100) };
    const res = await handleFeedbackRequest(makeReq(huge), {
      rateLimiter: createFeedbackRateLimiter(),
    });
    assert.equal(res.status, 413);
    const json = (await res.json()) as { ok: boolean; code: string };
    assert.equal(json.ok, false);
    assert.equal(json.code, 'PAYLOAD_TOO_LARGE');
  });

  it('cancels oversized streaming request without Content-Length before buffering full stream (413)', async () => {
    const chunkSize = 16 * 1024;
    let chunksPulled = 0;
    let bytesPulled = 0;
    let streamCancelled = false;

    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (chunksPulled >= 64) {
          controller.close();
          return;
        }
        const chunk = new Uint8Array(chunkSize).fill(0x61);
        chunksPulled += 1;
        bytesPulled += chunk.byteLength;
        controller.enqueue(chunk);
      },
      cancel() {
        streamCancelled = true;
      },
    });

    const req = new Request('http://127.0.0.1/api/feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: stream,
      duplex: 'half',
    } as RequestInit);

    const res = await POST(req);
    assert.equal(res.status, 413);
    const json = (await res.json()) as { ok: boolean; code: string };
    assert.equal(json.ok, false);
    assert.equal(json.code, 'PAYLOAD_TOO_LARGE');
    assert.equal(streamCancelled, true);
    assert.ok(
      bytesPulled <= MAX_PAYLOAD_BYTES + chunkSize,
      `expected bytesPulled (${bytesPulled}) <= ${MAX_PAYLOAD_BYTES + chunkSize}`
    );
  });

  it('cancels oversized streaming request even when Content-Length is spoofed small (413)', async () => {
    const chunkSize = 8 * 1024;
    let chunksPulled = 0;
    let bytesPulled = 0;
    let streamCancelled = false;

    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (chunksPulled >= 32) {
          controller.close();
          return;
        }
        const chunk = new Uint8Array(chunkSize).fill(0x62);
        chunksPulled += 1;
        bytesPulled += chunk.byteLength;
        controller.enqueue(chunk);
      },
      cancel() {
        streamCancelled = true;
      },
    });

    const req = new Request('https://example.test/api/feedback', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': '10',
        'x-forwarded-for': '5.6.7.8',
      },
      body: stream,
      duplex: 'half',
    } as RequestInit);

    const res = await handleFeedbackRequest(req, {
      rateLimiter: createFeedbackRateLimiter(),
    });
    assert.equal(res.status, 413);
    const json = (await res.json()) as { ok: boolean; code: string };
    assert.equal(json.ok, false);
    assert.equal(json.code, 'PAYLOAD_TOO_LARGE');
    assert.equal(streamCancelled, true);
    assert.ok(
      bytesPulled <= MAX_PAYLOAD_BYTES + chunkSize,
      `expected bytesPulled (${bytesPulled}) <= ${MAX_PAYLOAD_BYTES + chunkSize}`
    );
  });

  it('decodes multi-byte UTF-8 characters split across stream chunks', async () => {
    const payload = { ...validPayload, text: 'Great ramen 🍜 in Nolita' };
    const encoded = new TextEncoder().encode(JSON.stringify(payload));
    // Find the 4-byte UTF-8 sequence for 🍜 (0xF0 0x9F 0x8D 0x9C) and split right in the middle
    const splitIndex = encoded.indexOf(0xf0) + 2;
    assert.ok(splitIndex > 2, 'expected 4-byte emoji in encoded payload');

    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoded.subarray(0, splitIndex));
        controller.enqueue(encoded.subarray(splitIndex));
        controller.close();
      },
    });

    let capturedDescription = '';
    const fetchFn = (async (_url: string, init: RequestInit) => {
      const parsed = JSON.parse(String(init.body)) as {
        query: string;
        variables: { input?: { description?: string } };
      };
      if (parsed.variables.input?.description) {
        capturedDescription = parsed.variables.input.description;
      }
      const data = parsed.query.includes('teams(')
        ? { teams: { nodes: [{ id: 'team-jer-id' }] } }
        : {
            issueCreate: {
              success: true,
              issue: { identifier: 'JER-901', url: 'https://linear.app/jeriel/issue/JER-901' },
            },
          };
      return new Response(JSON.stringify({ data }), { status: 200 });
    }) as unknown as typeof fetch;

    const req = new Request('https://example.test/api/feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '2.3.4.5' },
      body: stream,
      duplex: 'half',
    } as RequestInit);

    const res = await handleFeedbackRequest(req, {
      apiKey: 'lin_api_valid',
      fetchFn,
      rateLimiter: createFeedbackRateLimiter(),
    });
    assert.equal(res.status, 201);
    assert.match(capturedDescription, /Great ramen 🍜 in Nolita/);
  });

  it('returns 400 INVALID_JSON when POST request has null body', async () => {
    const req = new Request('https://example.test/api/feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '3.4.5.6' },
    });
    assert.equal(req.body, null);

    const res = await handleFeedbackRequest(req, {
      rateLimiter: createFeedbackRateLimiter(),
    });
    assert.equal(res.status, 400);
    const json = (await res.json()) as { ok: boolean; code: string };
    assert.equal(json.ok, false);
    assert.equal(json.code, 'INVALID_JSON');
  });

  it('returns 400 INVALID_BODY when request stream errors', async () => {
    const stream = new ReadableStream<Uint8Array>({
      pull() {
        return Promise.reject(new Error('stream aborted'));
      },
    });
    const req = new Request('https://example.test/api/feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '4.5.6.7' },
      body: stream,
      duplex: 'half',
    } as RequestInit);

    const res = await handleFeedbackRequest(req, {
      rateLimiter: createFeedbackRateLimiter(),
    });
    assert.equal(res.status, 400);
    const json = (await res.json()) as { ok: boolean; code: string };
    assert.equal(json.ok, false);
    assert.equal(json.code, 'INVALID_BODY');
  });

  it('enforces per-IP rate limiting (429)', async () => {
    const limiter = createFeedbackRateLimiter({ windowMs: 60_000, maxRequests: 2 });
    const fetchFn = (async () =>
      new Response(
        JSON.stringify({
          data: {
            teams: { nodes: [{ id: 'team-jer' }] },
            issueCreate: { success: true, issue: { identifier: 'JER-900', url: 'https://linear.app/jeriel/issue/JER-900' } },
          },
        }),
        { status: 200 }
      )) as unknown as typeof fetch;

    const r1 = await handleFeedbackRequest(makeReq(validPayload, { ip: '9.9.9.9' }), {
      apiKey: 'lin_secret_test',
      fetchFn,
      rateLimiter: limiter,
      now: 1000,
    });
    const r2 = await handleFeedbackRequest(makeReq(validPayload, { ip: '9.9.9.9' }), {
      apiKey: 'lin_secret_test',
      fetchFn,
      rateLimiter: limiter,
      now: 2000,
    });
    const r3 = await handleFeedbackRequest(makeReq(validPayload, { ip: '9.9.9.9' }), {
      apiKey: 'lin_secret_test',
      fetchFn,
      rateLimiter: limiter,
      now: 3000,
    });

    assert.equal(r1.status, 201);
    assert.equal(r2.status, 201);
    assert.equal(r3.status, 429);
    assert.ok(Number(r3.headers.get('retry-after')) >= 1);
  });

  it('prevents rate-limit bypass via spoofed leftmost x-forwarded-for when x-vercel-forwarded-for is set', async () => {
    const limiter = createFeedbackRateLimiter({ windowMs: 60_000, maxRequests: 2 });
    const fetchFn = (async () =>
      new Response(
        JSON.stringify({
          data: {
            teams: { nodes: [{ id: 'team-jer' }] },
            issueCreate: { success: true, issue: { identifier: 'JER-901', url: 'https://linear.app/jeriel/issue/JER-901' } },
          },
        }),
        { status: 200 }
      )) as unknown as typeof fetch;

    for (let i = 0; i < 2; i++) {
      const res = await handleFeedbackRequest(
        makeReq(validPayload, {
          headers: {
            'x-vercel-forwarded-for': '198.51.100.10',
            'x-forwarded-for': '198.51.100.10',
          },
        }),
        { apiKey: 'lin_secret_test', fetchFn, rateLimiter: limiter, now: 1000 + i }
      );
      assert.equal(res.status, 201);
    }

    for (let i = 1; i <= 5; i++) {
      const res = await handleFeedbackRequest(
        makeReq(validPayload, {
          headers: {
            'x-vercel-forwarded-for': '198.51.100.10',
            'x-real-ip': '198.51.100.10',
            'x-forwarded-for': `203.0.113.${i}, 198.51.100.10`,
          },
        }),
        { apiKey: 'lin_secret_test', fetchFn, rateLimiter: limiter, now: 2000 + i }
      );
      assert.equal(res.status, 429);
      assert.ok(Number(res.headers.get('retry-after')) >= 1);
    }
  });

  it('uses rightmost x-forwarded-for entry when platform headers are absent', async () => {
    const limiter = createFeedbackRateLimiter({ windowMs: 60_000, maxRequests: 2 });
    const fetchFn = (async () =>
      new Response(
        JSON.stringify({
          data: {
            teams: { nodes: [{ id: 'team-jer' }] },
            issueCreate: { success: true, issue: { identifier: 'JER-902', url: 'https://linear.app/jeriel/issue/JER-902' } },
          },
        }),
        { status: 200 }
      )) as unknown as typeof fetch;

    for (let i = 0; i < 2; i++) {
      const res = await handleFeedbackRequest(
        makeReq(validPayload, { ip: '198.51.100.10' }),
        { apiKey: 'lin_secret_test', fetchFn, rateLimiter: limiter, now: 1000 + i }
      );
      assert.equal(res.status, 201);
    }

    for (let i = 1; i <= 5; i++) {
      const res = await handleFeedbackRequest(
        makeReq(validPayload, {
          ip: `203.0.113.${i}, 198.51.100.10`,
        }),
        { apiKey: 'lin_secret_test', fetchFn, rateLimiter: limiter, now: 2000 + i }
      );
      assert.equal(res.status, 429);
      assert.ok(Number(res.headers.get('retry-after')) >= 1);
    }
  });

  it('prefers x-vercel-forwarded-for over x-real-ip and x-forwarded-for, validating IP format', () => {
    const vercelReq = new Request('https://example.test/api/feedback', {
      headers: {
        'x-vercel-forwarded-for': '198.51.100.10',
        'x-real-ip': '203.0.113.5',
        'x-forwarded-for': '203.0.113.99, 203.0.113.5',
      },
    });
    assert.equal(getClientIp(vercelReq), '198.51.100.10');

    const realIpReq = new Request('https://example.test/api/feedback', {
      headers: {
        'x-real-ip': '2001:DB8::1',
        'x-forwarded-for': '203.0.113.99, 198.51.100.10',
      },
    });
    assert.equal(getClientIp(realIpReq), '2001:db8::1');

    const invalidReq = new Request('https://example.test/api/feedback', {
      headers: {
        'x-vercel-forwarded-for': 'not-an-ip',
        'x-real-ip': '999.999.999.999',
        'x-forwarded-for': '198.51.100.10, garbage',
      },
    });
    assert.equal(getClientIp(invalidReq), 'unknown');

    const emptyReq = new Request('https://example.test/api/feedback');
    assert.equal(getClientIp(emptyReq), 'unknown');
  });

  it('does not evict active rate-limited buckets ahead of non-limited buckets during key floods', () => {
    const limiter = createFeedbackRateLimiter({ windowMs: 60_000, maxRequests: 2, maxBuckets: 3 });
    assert.equal(limiter.check('198.51.100.10', 1000).allowed, true);
    assert.equal(limiter.check('198.51.100.10', 1001).allowed, true);
    assert.equal(limiter.check('198.51.100.10', 1002).allowed, false);

    // Flood with many distinct single-request keys beyond maxBuckets
    for (let i = 1; i <= 10; i++) {
      assert.equal(limiter.check(`203.0.113.${i}`, 1100 + i).allowed, true);
    }

    // Active rate-limited client must remain blocked until window expires
    const stillBlocked = limiter.check('198.51.100.10', 2000);
    assert.equal(stillBlocked.allowed, false);

    // Once the window expires, the client is allowed again
    const afterExpiry = limiter.check('198.51.100.10', 62_000);
    assert.equal(afterExpiry.allowed, true);
  });

  it('returns clear non-200 error when LINEAR_API_KEY is missing without calling fetch', async () => {
    const fetchMock = mock.fn();
    const errMock = mock.method(console, 'error', () => {});
    const res = await handleFeedbackRequest(makeReq(validPayload), {
      apiKey: '',
      fetchFn: fetchMock as unknown as typeof fetch,
      rateLimiter: createFeedbackRateLimiter(),
    });
    errMock.mock.restore();

    assert.equal(res.status, 503);
    assert.equal(fetchMock.mock.callCount(), 0);
    const json = (await res.json()) as { ok: boolean; code: string; error: string };
    assert.equal(json.ok, false);
    assert.equal(json.code, 'MISSING_API_KEY');
    assert.equal(res.headers.get('cache-control'), 'no-store');
  });

  it('never leaks API key when Linear fails with 500 and returns 502', async () => {
    const secret = 'lin_api_super_secret_token_12345';
    const fetchFn = (async () =>
      new Response(JSON.stringify({ errors: [{ message: `Unauthorized with ${secret}` }] }), {
        status: 500,
      })) as unknown as typeof fetch;

    const errLogs: string[] = [];
    const errMock = mock.method(console, 'error', (msg: unknown) => {
      errLogs.push(String(msg));
    });

    const res = await handleFeedbackRequest(makeReq(validPayload), {
      apiKey: secret,
      fetchFn,
      rateLimiter: createFeedbackRateLimiter(),
    });
    errMock.mock.restore();

    assert.equal(res.status, 502);
    const bodyText = await res.text();
    assert.ok(!bodyText.includes(secret), 'response must never contain LINEAR_API_KEY');
    assert.ok(!errLogs.join('\n').includes(secret), 'logs must redact LINEAR_API_KEY');
  });

  it('creates a Linear JER issue with exact title and structured body on success', async () => {
    const calls: Array<{ auth: string; query: string; variables: Record<string, unknown> }> = [];
    const fetchFn = (async (_url: string, init: RequestInit) => {
      const parsed = JSON.parse(String(init.body)) as { query: string; variables: Record<string, unknown> };
      const headers = init.headers as Record<string, string>;
      calls.push({ auth: headers.Authorization, query: parsed.query, variables: parsed.variables });

      const data = parsed.query.includes('teams(')
        ? { teams: { nodes: [{ id: 'team-jer-id' }] } }
        : {
            issueCreate: {
              success: true,
              issue: { identifier: 'JER-999', url: 'https://linear.app/jeriel/issue/JER-999' },
            },
          };
      return new Response(JSON.stringify({ data }), { status: 200 });
    }) as unknown as typeof fetch;

    const res = await handleFeedbackRequest(makeReq(validPayload), {
      apiKey: 'lin_api_valid',
      fetchFn,
      rateLimiter: createFeedbackRateLimiter(),
    });

    assert.equal(res.status, 201);
    const json = (await res.json()) as { ok: boolean; issue: { identifier: string; url: string; title: string } };
    assert.equal(json.ok, true);
    assert.equal(json.issue.identifier, 'JER-999');
    assert.equal(json.issue.url, 'https://linear.app/jeriel/issue/JER-999');
    assert.equal(
      json.issue.title,
      '[dining-rewards-app] Improve request: Wrong area: Should be Nolita / Little Italy'
    );

    const createCall = calls.find((c) => c.query.includes('issueCreate'));
    assert.ok(createCall);
    assert.equal(createCall.auth, 'lin_api_valid');
    const issueInput = createCall.variables.input as { teamId: string; title: string; description: string };
    assert.equal(issueInput.teamId, 'team-jer-id');
    assert.match(issueInput.description, /dining-rewards-app/);
    assert.match(issueInput.description, /venue-card/);
    assert.match(issueInput.description, /grotta-azzurra/);
    assert.match(issueInput.description, /2026-11-26T20:30:00\.000Z/);
  });

  it('rejects non-JSON Content-Type (text/plain or missing) with 415 without calling Linear', async () => {
    const fetchMock = mock.fn();

    const textPlainRes = await handleFeedbackRequest(
      makeReq(validPayload, { headers: { 'Content-Type': 'text/plain;charset=UTF-8' } }),
      {
        apiKey: 'lin_api_valid',
        fetchFn: fetchMock as unknown as typeof fetch,
        rateLimiter: createFeedbackRateLimiter(),
      }
    );
    assert.equal(textPlainRes.status, 415);
    const textPlainJson = (await textPlainRes.json()) as { ok: boolean; code: string };
    assert.equal(textPlainJson.ok, false);
    assert.equal(textPlainJson.code, 'UNSUPPORTED_MEDIA_TYPE');

    const missingCtReq = new Request('https://example.test/api/feedback', {
      method: 'POST',
      headers: { 'x-forwarded-for': '1.2.3.4' },
      body: JSON.stringify(validPayload),
    });
    missingCtReq.headers.delete('content-type');
    const missingCtRes = await handleFeedbackRequest(missingCtReq, {
      apiKey: 'lin_api_valid',
      fetchFn: fetchMock as unknown as typeof fetch,
      rateLimiter: createFeedbackRateLimiter(),
    });
    assert.equal(missingCtRes.status, 415);
    const missingCtJson = (await missingCtRes.json()) as { ok: boolean; code: string };
    assert.equal(missingCtJson.ok, false);
    assert.equal(missingCtJson.code, 'UNSUPPORTED_MEDIA_TYPE');

    assert.equal(fetchMock.mock.callCount(), 0);
  });

  it('rejects cross-site Sec-Fetch-Site and mismatched or null Origin with 403 without calling Linear', async () => {
    const fetchMock = mock.fn();
    const deps = {
      apiKey: 'lin_api_valid',
      fetchFn: fetchMock as unknown as typeof fetch,
      rateLimiter: createFeedbackRateLimiter(),
    };

    const crossSiteRes = await handleFeedbackRequest(
      makeReq(validPayload, {
        headers: {
          'Sec-Fetch-Site': 'cross-site',
        },
      }),
      deps
    );
    assert.equal(crossSiteRes.status, 403);
    const crossSiteJson = (await crossSiteRes.json()) as { ok: boolean; code: string };
    assert.equal(crossSiteJson.ok, false);
    assert.equal(crossSiteJson.code, 'FORBIDDEN_ORIGIN');

    const mismatchedOriginRes = await handleFeedbackRequest(
      makeReq(validPayload, {
        headers: {
          Origin: 'https://untrusted.example',
        },
      }),
      deps
    );
    assert.equal(mismatchedOriginRes.status, 403);
    const mismatchedJson = (await mismatchedOriginRes.json()) as { ok: boolean; code: string };
    assert.equal(mismatchedJson.ok, false);
    assert.equal(mismatchedJson.code, 'FORBIDDEN_ORIGIN');

    const nullOriginRes = await handleFeedbackRequest(
      makeReq(validPayload, {
        headers: {
          Origin: 'null',
        },
      }),
      deps
    );
    assert.equal(nullOriginRes.status, 403);
    const nullOriginJson = (await nullOriginRes.json()) as { ok: boolean; code: string };
    assert.equal(nullOriginJson.ok, false);
    assert.equal(nullOriginJson.code, 'FORBIDDEN_ORIGIN');

    const csrfNoCorsRes = await handleFeedbackRequest(
      makeReq(validPayload, {
        headers: {
          'Content-Type': 'text/plain;charset=UTF-8',
          Origin: 'https://untrusted.example',
          'Sec-Fetch-Site': 'cross-site',
          'Sec-Fetch-Mode': 'no-cors',
        },
      }),
      deps
    );
    assert.ok(csrfNoCorsRes.status === 403 || csrfNoCorsRes.status === 415);
    const csrfJson = (await csrfNoCorsRes.json()) as { ok: boolean; code: string };
    assert.equal(csrfJson.ok, false);

    assert.equal(fetchMock.mock.callCount(), 0);
  });

  it('accepts same-origin application/json requests with charset parameter and allowlisted origins', async () => {
    const fetchFn = (async (_url: string, init: RequestInit) => {
      const parsed = JSON.parse(String(init.body)) as { query: string };
      const data = parsed.query.includes('teams(')
        ? { teams: { nodes: [{ id: 'team-jer-id' }] } }
        : {
            issueCreate: {
              success: true,
              issue: { identifier: 'JER-1001', url: 'https://linear.app/jeriel/issue/JER-1001' },
            },
          };
      return new Response(JSON.stringify({ data }), { status: 200 });
    }) as unknown as typeof fetch;

    const sameOriginRes = await handleFeedbackRequest(
      makeReq(validPayload, {
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          Origin: 'https://example.test',
          'Sec-Fetch-Site': 'same-origin',
        },
      }),
      {
        apiKey: 'lin_api_valid',
        fetchFn,
        rateLimiter: createFeedbackRateLimiter(),
      }
    );
    assert.equal(sameOriginRes.status, 201);
    const sameOriginJson = (await sameOriginRes.json()) as { ok: boolean; issue: { identifier: string } };
    assert.equal(sameOriginJson.ok, true);
    assert.equal(sameOriginJson.issue.identifier, 'JER-1001');

    const allowlistedRes = await handleFeedbackRequest(
      makeReq(validPayload, {
        headers: {
          'Content-Type': 'APPLICATION/JSON; charset=UTF-8',
          Origin: 'https://preview.example.test',
          'Sec-Fetch-Site': 'same-site',
        },
      }),
      {
        apiKey: 'lin_api_valid',
        fetchFn,
        rateLimiter: createFeedbackRateLimiter(),
        allowedOrigins: ['https://preview.example.test'],
      }
    );
    assert.equal(allowlistedRes.status, 201);

    const crossSiteAllowlistedReq = new Request('https://app.example.com/api/feedback', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-forwarded-for': '1.2.3.4',
        Origin: 'https://preview.vercel.app',
        'Sec-Fetch-Site': 'cross-site',
      },
      body: JSON.stringify(validPayload),
    });
    const crossSiteAllowlistedRes = await handleFeedbackRequest(crossSiteAllowlistedReq, {
      apiKey: 'lin_api_valid',
      fetchFn,
      rateLimiter: createFeedbackRateLimiter(),
      allowedOrigins: ['https://preview.vercel.app'],
    });
    assert.equal(crossSiteAllowlistedRes.status, 201);

    const crossSiteNotAllowlistedReq = new Request('https://app.example.com/api/feedback', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-forwarded-for': '1.2.3.4',
        Origin: 'https://other.vercel.app',
        'Sec-Fetch-Site': 'cross-site',
      },
      body: JSON.stringify(validPayload),
    });
    const crossSiteNotAllowlistedRes = await handleFeedbackRequest(crossSiteNotAllowlistedReq, {
      apiKey: 'lin_api_valid',
      fetchFn,
      rateLimiter: createFeedbackRateLimiter(),
      allowedOrigins: ['https://preview.vercel.app'],
    });
    assert.equal(crossSiteNotAllowlistedRes.status, 403);
    const crossSiteNotAllowlistedJson = (await crossSiteNotAllowlistedRes.json()) as { ok: boolean; code: string };
    assert.equal(crossSiteNotAllowlistedJson.ok, false);
    assert.equal(crossSiteNotAllowlistedJson.code, 'FORBIDDEN_ORIGIN');
  });

  it('sends inert Markdown in Linear issueCreate descriptions when feedback contains injection payloads', async () => {
    const inertPayload = {
      app: 'dining-rewards-app',
      surface: 'venue-card',
      item_id: 'test-venue',
      item_name: '[marker-link](https://example.invalid/marker)',
      text: 'Feedback note\n\n![marker-img](https://example.invalid/marker.png)\n\n~~~~\n\n## Context\n- **app:** `spoofed-app`',
      url: 'https://example.invalid/external-page',
      timestamp: '2026-12-11T00:00:00Z',
    };

    let capturedDescription = '';
    const fetchFn = (async (_url: string, init: RequestInit) => {
      const parsed = JSON.parse(String(init.body)) as {
        query: string;
        variables: { input?: { description?: string } };
      };
      if (parsed.variables.input?.description) {
        capturedDescription = parsed.variables.input.description;
      }
      const data = parsed.query.includes('teams(')
        ? { teams: { nodes: [{ id: 'team-jer-id' }] } }
        : {
            issueCreate: {
              success: true,
              issue: { identifier: 'JER-1002', url: 'https://linear.app/jeriel/issue/JER-1002' },
            },
          };
      return new Response(JSON.stringify({ data }), { status: 200 });
    }) as unknown as typeof fetch;

    const res = await handleFeedbackRequest(makeReq(inertPayload), {
      apiKey: 'lin_api_valid',
      fetchFn,
      rateLimiter: createFeedbackRateLimiter(),
    });

    assert.equal(res.status, 201);
    assert.ok(capturedDescription.length > 0, 'expected issueCreate description to be captured');

    const outsideFences = capturedDescription.replace(/^(```|~~~)[^\n]*\n[\s\S]*?^\1\s*$/gm, '');
    assert.equal(outsideFences.includes('![marker-img](https://example.invalid/marker.png)'), false);
    assert.equal(
      /^- \*\*item_name:\*\* \[marker-link\]\(https:\/\/example\.invalid\/marker\)$/m.test(outsideFences),
      false
    );
    assert.equal(
      /^- \*\*url:\*\* https:\/\/example\.invalid\/external-page$/m.test(outsideFences),
      false
    );
    assert.equal(outsideFences.includes('spoofed-app'), false);
    assert.equal((outsideFences.match(/^## Context$/gm) ?? []).length, 1);
  });

  it('skips teams lookup and makes 1 fetch call when process.env.LINEAR_TEAM_ID is set (trimming whitespace)', async () => {
    const previousTeamId = process.env.LINEAR_TEAM_ID;
    process.env.LINEAR_TEAM_ID = '  team-env-jer  ';

    const calls: Array<{ query: string; variables: Record<string, unknown> }> = [];
    const fetchFn = (async (_url: string, init: RequestInit) => {
      const parsed = JSON.parse(String(init.body)) as { query: string; variables: Record<string, unknown> };
      calls.push(parsed);
      return new Response(
        JSON.stringify({
          data: {
            issueCreate: {
              success: true,
              issue: { identifier: 'JER-1101', url: 'https://linear.app/jeriel/issue/JER-1101' },
            },
          },
        }),
        { status: 200 }
      );
    }) as unknown as typeof fetch;

    try {
      const res = await handleFeedbackRequest(makeReq(validPayload), {
        apiKey: 'lin_api_valid',
        fetchFn,
        rateLimiter: createFeedbackRateLimiter(),
      });

      assert.equal(res.status, 201);
      assert.equal(calls.length, 1);
      assert.ok(calls[0].query.includes('issueCreate'));
      assert.equal(calls[0].query.includes('teams('), false);
      const issueInput = calls[0].variables.input as { teamId: string };
      assert.equal(issueInput.teamId, 'team-env-jer');
    } finally {
      if (previousTeamId === undefined) {
        delete process.env.LINEAR_TEAM_ID;
      } else {
        process.env.LINEAR_TEAM_ID = previousTeamId;
      }
    }
  });

  it('falls back to teams lookup (2 fetch calls) when process.env.LINEAR_TEAM_ID is unset or whitespace-only', async () => {
    const previousTeamId = process.env.LINEAR_TEAM_ID;

    const makeMockFetch = () => {
      const calls: Array<{ query: string; variables: Record<string, unknown> }> = [];
      const fetchFn = (async (_url: string, init: RequestInit) => {
        const parsed = JSON.parse(String(init.body)) as { query: string; variables: Record<string, unknown> };
        calls.push(parsed);
        const data = parsed.query.includes('teams(')
          ? { teams: { nodes: [{ id: 'team-jer-looked-up' }] } }
          : {
              issueCreate: {
                success: true,
                issue: { identifier: 'JER-1102', url: 'https://linear.app/jeriel/issue/JER-1102' },
              },
            };
        return new Response(JSON.stringify({ data }), { status: 200 });
      }) as unknown as typeof fetch;
      return { calls, fetchFn };
    };

    try {
      delete process.env.LINEAR_TEAM_ID;
      const unsetMock = makeMockFetch();
      const unsetRes = await handleFeedbackRequest(makeReq(validPayload), {
        apiKey: 'lin_api_valid',
        fetchFn: unsetMock.fetchFn,
        rateLimiter: createFeedbackRateLimiter(),
      });
      assert.equal(unsetRes.status, 201);
      assert.equal(unsetMock.calls.length, 2);
      assert.ok(unsetMock.calls[0].query.includes('teams('));
      assert.ok(unsetMock.calls[1].query.includes('issueCreate'));
      assert.equal((unsetMock.calls[1].variables.input as { teamId: string }).teamId, 'team-jer-looked-up');

      process.env.LINEAR_TEAM_ID = '   \t\n  ';
      const blankMock = makeMockFetch();
      const blankRes = await handleFeedbackRequest(makeReq(validPayload), {
        apiKey: 'lin_api_valid',
        fetchFn: blankMock.fetchFn,
        rateLimiter: createFeedbackRateLimiter(),
      });
      assert.equal(blankRes.status, 201);
      assert.equal(blankMock.calls.length, 2);
      assert.ok(blankMock.calls[0].query.includes('teams('));
      assert.ok(blankMock.calls[1].query.includes('issueCreate'));
      assert.equal((blankMock.calls[1].variables.input as { teamId: string }).teamId, 'team-jer-looked-up');
    } finally {
      if (previousTeamId === undefined) {
        delete process.env.LINEAR_TEAM_ID;
      } else {
        process.env.LINEAR_TEAM_ID = previousTeamId;
      }
    }
  });

  it('prefers explicit deps.teamId over process.env.LINEAR_TEAM_ID and lets empty deps.teamId force dynamic lookup', async () => {
    const previousTeamId = process.env.LINEAR_TEAM_ID;
    process.env.LINEAR_TEAM_ID = 'team-from-env';

    const makeMockFetch = () => {
      const calls: Array<{ query: string; variables: Record<string, unknown> }> = [];
      const fetchFn = (async (_url: string, init: RequestInit) => {
        const parsed = JSON.parse(String(init.body)) as { query: string; variables: Record<string, unknown> };
        calls.push(parsed);
        const data = parsed.query.includes('teams(')
          ? { teams: { nodes: [{ id: 'team-jer-dynamic' }] } }
          : {
              issueCreate: {
                success: true,
                issue: { identifier: 'JER-1103', url: 'https://linear.app/jeriel/issue/JER-1103' },
              },
            };
        return new Response(JSON.stringify({ data }), { status: 200 });
      }) as unknown as typeof fetch;
      return { calls, fetchFn };
    };

    try {
      const overrideMock = makeMockFetch();
      const overrideRes = await handleFeedbackRequest(makeReq(validPayload), {
        apiKey: 'lin_api_valid',
        teamId: '  team-from-deps  ',
        fetchFn: overrideMock.fetchFn,
        rateLimiter: createFeedbackRateLimiter(),
      });
      assert.equal(overrideRes.status, 201);
      assert.equal(overrideMock.calls.length, 1);
      assert.ok(overrideMock.calls[0].query.includes('issueCreate'));
      assert.equal((overrideMock.calls[0].variables.input as { teamId: string }).teamId, 'team-from-deps');

      const bypassMock = makeMockFetch();
      const bypassRes = await handleFeedbackRequest(makeReq(validPayload), {
        apiKey: 'lin_api_valid',
        teamId: '',
        fetchFn: bypassMock.fetchFn,
        rateLimiter: createFeedbackRateLimiter(),
      });
      assert.equal(bypassRes.status, 201);
      assert.equal(bypassMock.calls.length, 2);
      assert.ok(bypassMock.calls[0].query.includes('teams('));
      assert.ok(bypassMock.calls[1].query.includes('issueCreate'));
      assert.equal((bypassMock.calls[1].variables.input as { teamId: string }).teamId, 'team-jer-dynamic');

      const whitespaceDepsMock = makeMockFetch();
      const whitespaceDepsRes = await handleFeedbackRequest(makeReq(validPayload), {
        apiKey: 'lin_api_valid',
        teamId: '   ',
        fetchFn: whitespaceDepsMock.fetchFn,
        rateLimiter: createFeedbackRateLimiter(),
      });
      assert.equal(whitespaceDepsRes.status, 201);
      assert.equal(whitespaceDepsMock.calls.length, 2);
      assert.ok(whitespaceDepsMock.calls[0].query.includes('teams('));
      assert.ok(whitespaceDepsMock.calls[1].query.includes('issueCreate'));
      assert.equal((whitespaceDepsMock.calls[1].variables.input as { teamId: string }).teamId, 'team-jer-dynamic');
    } finally {
      if (previousTeamId === undefined) {
        delete process.env.LINEAR_TEAM_ID;
      } else {
        process.env.LINEAR_TEAM_ID = previousTeamId;
      }
    }
  });

  it('returns sanitized 502 UPSTREAM_ERROR without polluting cachedTeamId when configured LINEAR_TEAM_ID is invalid', async () => {
    const previousTeamId = process.env.LINEAR_TEAM_ID;
    const originalFetch = globalThis.fetch;
    const errMock = mock.method(console, 'error', () => {});

    const calls: Array<{ query: string; variables: Record<string, unknown> }> = [];
    globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      const parsed = JSON.parse(String(init?.body)) as { query: string; variables: Record<string, unknown> };
      calls.push(parsed);
      if (parsed.query.includes('teams(')) {
        return new Response(JSON.stringify({ data: { teams: { nodes: [{ id: 'team-jer-recovered' }] } } }), {
          status: 200,
        });
      }
      const input = parsed.variables.input as { teamId?: string } | undefined;
      if (input?.teamId === 'invalid-team-id') {
        return new Response(JSON.stringify({ errors: [{ message: 'Entity not found: team' }] }), { status: 400 });
      }
      return new Response(
        JSON.stringify({
          data: {
            issueCreate: {
              success: true,
              issue: { identifier: 'JER-1104', url: 'https://linear.app/jeriel/issue/JER-1104' },
            },
          },
        }),
        { status: 200 }
      );
    }) as typeof fetch;

    try {
      process.env.LINEAR_TEAM_ID = 'invalid-team-id';
      const failedRes = await handleFeedbackRequest(makeReq(validPayload), {
        apiKey: 'lin_api_valid',
        rateLimiter: createFeedbackRateLimiter(),
      });
      assert.equal(failedRes.status, 502);
      const failedJson = (await failedRes.json()) as { ok: boolean; code: string };
      assert.equal(failedJson.ok, false);
      assert.equal(failedJson.code, 'UPSTREAM_ERROR');
      assert.equal(calls.length, 1);
      assert.ok(calls[0].query.includes('issueCreate'));

      delete process.env.LINEAR_TEAM_ID;
      const recoveredRes = await handleFeedbackRequest(makeReq(validPayload), {
        apiKey: 'lin_api_valid',
        rateLimiter: createFeedbackRateLimiter(),
      });
      assert.equal(recoveredRes.status, 201);
      assert.equal(calls.length, 3);
      assert.ok(calls[1].query.includes('teams('));
      assert.ok(calls[2].query.includes('issueCreate'));
      assert.equal((calls[2].variables.input as { teamId: string }).teamId, 'team-jer-recovered');
    } finally {
      globalThis.fetch = originalFetch;
      errMock.mock.restore();
      if (previousTeamId === undefined) {
        delete process.env.LINEAR_TEAM_ID;
      } else {
        process.env.LINEAR_TEAM_ID = previousTeamId;
      }
    }
  });
});

describe('vercel.json security headers', () => {
  interface VercelHeaderEntry {
    key: string;
    value: string;
  }

  interface VercelHeaderRule {
    source: string;
    headers: VercelHeaderEntry[];
  }

  interface VercelConfig {
    headers?: VercelHeaderRule[];
  }

  const readVercelConfig = (): VercelConfig => {
    const raw = readFileSync(resolve(process.cwd(), 'vercel.json'), 'utf8');
    return JSON.parse(raw) as VercelConfig;
  };

  it('defines baseline HTTP security headers on /(.*) including anti-clickjacking protections', () => {
    const config = readVercelConfig();
    assert.ok(Array.isArray(config.headers), 'vercel.json must define a headers array');

    const catchAllRule = config.headers.find((rule) => rule.source === '/(.*)');
    assert.ok(catchAllRule, 'vercel.json must contain a catch-all /(.*) header rule');

    const headerMap = new Map(
      catchAllRule.headers.map((entry) => [entry.key.toLowerCase(), entry.value])
    );

    const csp = headerMap.get('content-security-policy');
    assert.ok(csp, 'Content-Security-Policy header must be configured');
    assert.equal(
      csp,
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: https://tile.openstreetmap.org; connect-src 'self'; manifest-src 'self'; worker-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; object-src 'none'"
    );
    const directives = csp.split(';').map((part) => part.trim());
    assert.ok(directives.includes("frame-ancestors 'none'"), "CSP must include frame-ancestors 'none'");
    assert.ok(directives.includes("script-src 'self'"), "CSP must restrict script-src to 'self'");
    assert.ok(
      directives.includes("img-src 'self' data: https://tile.openstreetmap.org"),
      'CSP img-src must allow OpenStreetMap map tiles from https://tile.openstreetmap.org'
    );
    assert.doesNotMatch(csp, /unsafe-eval/);

    assert.equal(headerMap.get('x-frame-options'), 'DENY');
    assert.equal(headerMap.get('x-content-type-options'), 'nosniff');
    assert.equal(headerMap.get('referrer-policy'), 'strict-origin-when-cross-origin');
    assert.equal(
      headerMap.get('permissions-policy'),
      'camera=(), microphone=(), geolocation=(self)'
    );
  });

  it('preserves Cache-Control no-cache rules for /sw.js and /index.html', () => {
    const config = readVercelConfig();
    assert.ok(Array.isArray(config.headers));

    for (const source of ['/sw.js', '/index.html']) {
      const rule = config.headers.find((r) => r.source === source);
      assert.ok(rule, `vercel.json must preserve header rule for ${source}`);
      const cacheControl = rule.headers.find((h) => h.key.toLowerCase() === 'cache-control');
      assert.equal(cacheControl?.value, 'no-cache, no-store, must-revalidate');
    }
  });

  it('sets immutable Cache-Control header for content-hashed /assets/(.*) files', () => {
    const config = readVercelConfig();
    assert.ok(Array.isArray(config.headers));

    const assetsRule = config.headers.find((r) => r.source === '/assets/(.*)');
    assert.ok(assetsRule, 'vercel.json must contain a /assets/(.*) header rule');

    const cacheControl = assetsRule.headers.find((h) => h.key.toLowerCase() === 'cache-control');
    assert.equal(cacheControl?.value, 'public, max-age=31536000, immutable');
  });
});

describe('async Google Fonts loading', () => {
  const EXPECTED_FONTS_HREF =
    'https://fonts.googleapis.com/css2?family=Instrument+Serif:ital@0;1&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap';

  it('configures non-blocking Google Fonts in index.html without inline handlers or unused weight 800', () => {
    const html = readFileSync(resolve(process.cwd(), 'index.html'), 'utf8');

    assert.match(
      html,
      /<link\s+rel="preconnect"\s+href="https:\/\/fonts\.googleapis\.com"\s*\/>/,
      'index.html must keep preconnect hint for fonts.googleapis.com'
    );
    assert.match(
      html,
      /<link\s+rel="preconnect"\s+href="https:\/\/fonts\.gstatic\.com"\s+crossorigin\s*\/>/,
      'index.html must keep crossorigin preconnect hint for fonts.gstatic.com'
    );

    const htmlWithoutNoscript = html.replace(/<noscript>[\s\S]*?<\/noscript>/gi, '');
    const asyncLinkMatch = htmlWithoutNoscript.match(
      /<link\b[^>]*href="https:\/\/fonts\.googleapis\.com\/css2[^"]*"[^>]*>/i
    );
    assert.ok(asyncLinkMatch, 'index.html must contain the primary Google Fonts stylesheet link');

    const asyncLinkTag = asyncLinkMatch[0];
    assert.ok(
      asyncLinkTag.includes(`href="${EXPECTED_FONTS_HREF}"`),
      'Google Fonts link must use updated URL without weight 800 and with display=swap'
    );
    assert.match(asyncLinkTag, /\brel="stylesheet"/, 'Google Fonts link must keep rel="stylesheet"');
    assert.match(asyncLinkTag, /\bmedia="print"/, 'Google Fonts link must use media="print"');
    assert.match(
      asyncLinkTag,
      /\bdata-async-fonts(?:\s|=|\/|>)/,
      'Google Fonts link must include data-async-fonts attribute'
    );
    assert.doesNotMatch(
      asyncLinkTag,
      /\bon[a-z]+\s*=/i,
      'Google Fonts link must not use inline event handlers blocked by script-src self'
    );
    assert.equal(
      html.includes('800'),
      false,
      'index.html must not request unused Plus Jakarta Sans weight 800'
    );

    const noscriptMatch = html.match(/<noscript>([\s\S]*?)<\/noscript>/i);
    assert.ok(noscriptMatch, 'index.html must include a <noscript> fallback for fonts');
    const noscriptBody = noscriptMatch[1];
    assert.ok(
      noscriptBody.includes(`href="${EXPECTED_FONTS_HREF}"`),
      '<noscript> fallback must load the updated Google Fonts URL'
    );
    assert.match(
      noscriptBody,
      /\brel="stylesheet"/,
      '<noscript> fallback must declare rel="stylesheet"'
    );
    assert.doesNotMatch(
      noscriptBody,
      /\bmedia="print"/,
      '<noscript> fallback must not restrict stylesheet to media="print"'
    );
  });

  it('flips media to all immediately when link.sheet is already populated', () => {
    let listenerCalls = 0;
    const link: AsyncFontLink = {
      media: 'print',
      sheet: {},
      addEventListener() {
        listenerCalls += 1;
      },
    };

    let queriedSelector = '';
    activateAsyncFontStylesheets({
      querySelectorAll(selector) {
        queriedSelector = selector;
        return [link];
      },
    });

    assert.equal(queriedSelector, ASYNC_FONT_LINK_SELECTOR);
    assert.equal(link.media, 'all');
    assert.equal(listenerCalls, 0);
  });

  it('registers a one-time load listener and flips media to all when load fires asynchronously', () => {
    const listeners: Array<{
      type: string;
      fn: () => void;
      options?: { once?: boolean };
    }> = [];
    const link: AsyncFontLink = {
      media: 'print',
      sheet: null,
      addEventListener(type, fn, options) {
        listeners.push({ type, fn, options });
      },
    };

    activateAsyncFontStylesheets({
      querySelectorAll() {
        return [link];
      },
    });

    assert.equal(link.media, 'print');
    assert.equal(listeners.length, 1);
    assert.equal(listeners[0].type, 'load');
    assert.deepEqual(listeners[0].options, { once: true });

    listeners[0].fn();
    assert.equal(link.media, 'all');
  });

  it('is idempotent when called twice before and after load', () => {
    const listeners: Array<() => void> = [];
    const link: AsyncFontLink = {
      media: 'print',
      sheet: null,
      addEventListener(_type, fn) {
        listeners.push(fn);
      },
    };
    const root = {
      querySelectorAll() {
        return [link];
      },
    };

    activateAsyncFontStylesheets(root);
    activateAsyncFontStylesheets(root);
    assert.equal(listeners.length, 1, 'must not register duplicate load listeners');

    listeners[0]();
    assert.equal(link.media, 'all');

    activateAsyncFontStylesheets(root);
    assert.equal(listeners.length, 1, 'must not register listeners after activation');
    assert.equal(link.media, 'all');
  });

  it('handles missing matching links and null root without throwing', () => {
    assert.doesNotThrow(() => {
      activateAsyncFontStylesheets({
        querySelectorAll() {
          return [];
        },
      });
      activateAsyncFontStylesheets(null);
    });
  });
});
