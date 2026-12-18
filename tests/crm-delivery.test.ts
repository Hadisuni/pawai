import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { deliverToCrm, type CrmOutcome } from '@/lib/server/crm';
import { buildCrmBody, type CrmSubmission } from '@/lib/server/crmPayload';
import type { CrmConfig } from '@/lib/server/crmConfig';

// One lead = one authenticated POST to <CRM>/api/contacts. The CRM upserts on
// (organization, externalId), so repeating a POST is safe and a retry is
// allowed, but only for failures that a repeat can fix. Whatever happens the
// caller (a form route that already answered the visitor) must never see a
// throw, and nothing that identifies the visitor, or the key, may reach the
// logs.

const KEY = `crm_${'k'.repeat(43)}`;
const config: CrmConfig = { baseUrl: 'https://crm.example.com', apiKey: KEY, organizationId: 'cmorg1234567890abcdefghij' };
const submission: CrmSubmission = {
  kind: 'contact',
  submissionId: '9d3c1f2a-1111-4222-8333-444455556666',
  name: 'Secret Person',
  email: 'secret.person@example.com',
  message: 'A private worry about my dog',
};

type Call = [string, RequestInit];
const noSleep = async () => {};

function reply(status: number, body: unknown = {}): Response {
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

/** A fetch that answers with the given responses in order, then repeats the last. */
function fetchReturning(...steps: Array<Response | Error>) {
  let index = 0;
  return vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () => {
    const step = steps[Math.min(index++, steps.length - 1)];
    if (step instanceof Error) throw step;
    return step.clone();
  });
}

function run(fetchImpl: ReturnType<typeof fetchReturning>): Promise<CrmOutcome> {
  return deliverToCrm(config, submission, { fetchImpl: fetchImpl as unknown as typeof fetch, sleep: noSleep });
}

let logged: string[] = [];
beforeEach(() => {
  logged = [];
  vi.spyOn(console, 'log').mockImplementation((line: unknown) => void logged.push(String(line)));
  vi.spyOn(console, 'error').mockImplementation((line: unknown) => void logged.push(String(line)));
});
afterEach(() => vi.restoreAllMocks());

describe('deliverToCrm: the request', () => {
  it('posts the built body to /api/contacts with the key as a bearer token', async () => {
    const fetchImpl = fetchReturning(reply(201, { id: 'c1' }));
    await run(fetchImpl);

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as Call;
    expect(url).toBe('https://crm.example.com/api/contacts');
    expect(init.method).toBe('POST');
    const headers = new Headers(init.headers);
    expect(headers.get('authorization')).toBe(`Bearer ${KEY}`);
    expect(headers.get('content-type')).toBe('application/json');
    expect(JSON.parse(init.body as string)).toEqual(buildCrmBody(submission, config.organizationId));
  });

  it('never follows a redirect (the key must not travel to another host) and bounds the wait', async () => {
    const fetchImpl = fetchReturning(reply(201));
    await run(fetchImpl);
    const [, init] = fetchImpl.mock.calls[0] as unknown as Call;
    expect(init.redirect).toBe('manual');
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });
});

describe('deliverToCrm: success', () => {
  it('reports a created contact (201)', async () => {
    expect(await run(fetchReturning(reply(201)))).toEqual({ ok: true, status: 201, created: true, attempts: 1 });
  });

  it('reports an updated contact (200), which is what a returning visitor gets', async () => {
    expect(await run(fetchReturning(reply(200)))).toEqual({ ok: true, status: 200, created: false, attempts: 1 });
  });
});

describe('deliverToCrm: failures that a second try cannot fix are not retried', () => {
  it.each([
    [401, 'AUTHENTICATION_REQUIRED'],
    [403, 'NOT_AUTHORIZED'],
    [400, 'VALIDATION_ERROR'],
    [404, 'NOT_FOUND'],
  ])('HTTP %i is final', async (status, code) => {
    const fetchImpl = fetchReturning(reply(status, { error: { code, message: 'nope' } }));
    const outcome = await run(fetchImpl);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(outcome).toEqual({ ok: false, reason: 'http', status, code, attempts: 1 });
  });

  it('keeps only the paths of the fields the CRM objected to, never its messages', async () => {
    const fetchImpl = fetchReturning(
      reply(400, {
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid input',
          issues: [
            { path: 'email', message: 'invalid email secret.person@example.com' },
            { path: 'activity.title', message: 'required' },
          ],
        },
      }),
    );
    const outcome = await run(fetchImpl);
    expect(outcome).toMatchObject({ ok: false, reason: 'http', status: 400, issuePaths: ['email', 'activity.title'] });
    expect(JSON.stringify(outcome)).not.toContain('secret.person');
  });

  it('survives an error body that is not JSON', async () => {
    const outcome = await run(fetchReturning(new Response('<html>nope</html>', { status: 401 })));
    expect(outcome).toEqual({ ok: false, reason: 'http', status: 401, attempts: 1 });
  });

  it('treats a redirect as a failure instead of following it, without retrying', async () => {
    const fetchImpl = fetchReturning(new Response(null, { status: 308, headers: { location: 'https://elsewhere.example/api/contacts' } }));
    const outcome = await run(fetchImpl);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(outcome).toEqual({ ok: false, reason: 'redirect', status: 308, attempts: 1 });
  });
});

describe('deliverToCrm: failures that a second try may fix are retried once', () => {
  it.each([429, 500, 502, 503, 504])('retries HTTP %i, and the retry is byte-for-byte the same request', async (status) => {
    const fetchImpl = fetchReturning(reply(status), reply(201));
    const outcome = await run(fetchImpl);
    expect(outcome).toEqual({ ok: true, status: 201, created: true, attempts: 2 });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    const [first, second] = fetchImpl.mock.calls as unknown as Call[];
    expect(second[1].body).toBe(first[1].body);
    expect(new Headers(second[1].headers).get('authorization')).toBe(`Bearer ${KEY}`);
  });

  it('gives up after the second attempt and says why', async () => {
    const fetchImpl = fetchReturning(reply(503, { error: { code: 'INTERNAL_ERROR', message: 'x' } }));
    expect(await run(fetchImpl)).toEqual({ ok: false, reason: 'http', status: 503, code: 'INTERNAL_ERROR', attempts: 2 });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('gives up on a body that is not valid JSON after retrying a 5xx', async () => {
    const outcome = await run(fetchReturning(new Response('{', { status: 500 })));
    expect(outcome).toEqual({ ok: false, reason: 'http', status: 500, attempts: 2 });
  });

  it('retries a network error, then reports it', async () => {
    const fetchImpl = fetchReturning(new TypeError('fetch failed'));
    expect(await run(fetchImpl)).toEqual({ ok: false, reason: 'network', attempts: 2 });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('names the system error code of a network failure, which is how a missing DNS record shows up', async () => {
    const dns = new TypeError('fetch failed', { cause: Object.assign(new Error('getaddrinfo ENOTFOUND crm.example.com'), { code: 'ENOTFOUND' }) });
    const outcome = await run(fetchReturning(dns));
    expect(outcome).toEqual({ ok: false, reason: 'network', errorCode: 'ENOTFOUND', attempts: 2 });
    expect(logged.join('\n')).toContain('ENOTFOUND');
    expect(logged.join('\n')).not.toContain('getaddrinfo');
  });

  it('recovers when the network error was momentary', async () => {
    const fetchImpl = fetchReturning(new TypeError('fetch failed'), reply(200));
    expect(await run(fetchImpl)).toEqual({ ok: true, status: 200, created: false, attempts: 2 });
  });

  it('waits a moment between the two attempts', async () => {
    const sleep = vi.fn<(ms: number) => Promise<void>>(async () => {});
    await deliverToCrm(config, submission, { fetchImpl: fetchReturning(reply(500), reply(201)) as unknown as typeof fetch, sleep });
    expect(sleep).toHaveBeenCalledTimes(1);
    expect(sleep.mock.calls[0][0]).toBeGreaterThan(0);
  });

  it('does not wait after a first success', async () => {
    const sleep = vi.fn<(ms: number) => Promise<void>>(async () => {});
    await deliverToCrm(config, submission, { fetchImpl: fetchReturning(reply(201)) as unknown as typeof fetch, sleep });
    expect(sleep).not.toHaveBeenCalled();
  });

  it('classifies a timeout apart from other network errors', async () => {
    const timeout = new DOMException('The operation timed out.', 'TimeoutError');
    expect(await run(fetchReturning(timeout))).toEqual({ ok: false, reason: 'timeout', attempts: 2 });
  });

  it('really gives up on a CRM that never answers', async () => {
    const hung = vi.fn(
      (_url: string, init: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => reject(init.signal?.reason ?? new DOMException('aborted', 'AbortError')));
        }),
    );
    const started = Date.now();
    const outcome = await deliverToCrm(config, submission, { fetchImpl: hung as unknown as typeof fetch, sleep: noSleep, timeoutMs: 25 });
    expect(outcome).toEqual({ ok: false, reason: 'timeout', attempts: 2 });
    expect(Date.now() - started).toBeLessThan(2000);
  });
});

describe('deliverToCrm: it never throws', () => {
  it('turns a fetch that throws synchronously into a plain failure', async () => {
    const explode = vi.fn(() => {
      throw new Error('boom: secret.person@example.com');
    });
    const outcome = await deliverToCrm(config, submission, { fetchImpl: explode as unknown as typeof fetch, sleep: noSleep });
    expect(outcome.ok).toBe(false);
  });

  it('survives a submission that cannot be turned into a body, without calling the CRM', async () => {
    const fetchImpl = fetchReturning(reply(201));
    const outcome = await deliverToCrm(config, { ...submission, email: undefined } as unknown as CrmSubmission, {
      fetchImpl: fetchImpl as unknown as typeof fetch,
      sleep: noSleep,
    });
    expect(outcome).toMatchObject({ ok: false, reason: 'internal' });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe('deliverToCrm: what reaches the logs', () => {
  const sensitive = ['secret.person', 'Secret Person', 'private worry', KEY, 'Bearer', config.organizationId];

  it('logs one line for a delivery, identifying it only by kind and a short reference', async () => {
    await run(fetchReturning(reply(201)));
    expect(logged).toHaveLength(1);
    expect(JSON.parse(logged[0])).toMatchObject({ level: 'info', scope: 'crm', kind: 'contact', status: 201, created: true, attempts: 1, ref: '9d3c1f2a' });
  });

  it('logs one error line for a failure with the status, code and attempt count', async () => {
    await run(fetchReturning(reply(401, { error: { code: 'AUTHENTICATION_REQUIRED', message: 'Authentication required' } })));
    expect(logged).toHaveLength(1);
    expect(JSON.parse(logged[0])).toMatchObject({
      level: 'error',
      scope: 'crm',
      kind: 'contact',
      reason: 'http',
      status: 401,
      code: 'AUTHENTICATION_REQUIRED',
      attempts: 1,
    });
  });

  it.each([
    ['success', () => fetchReturning(reply(201))],
    ['an auth failure', () => fetchReturning(reply(401, { error: { code: 'AUTHENTICATION_REQUIRED', message: 'secret.person@example.com' } }))],
    ['a network failure', () => fetchReturning(new TypeError(`fetch failed for https://crm.example.com with Bearer ${KEY}`))],
    [
      'a validation failure',
      () =>
        fetchReturning(
          reply(400, { error: { code: 'VALIDATION_ERROR', message: 'Secret Person', issues: [{ path: 'email', message: 'secret.person@example.com' }] } }),
        ),
    ],
    [
      'a crash',
      () =>
        vi.fn(() => {
          throw new Error(`boom ${KEY} secret.person@example.com`);
        }),
    ],
  ])('contains no visitor data, key or organization id after %s', async (_label, makeFetch) => {
    await deliverToCrm(config, submission, { fetchImpl: makeFetch() as unknown as typeof fetch, sleep: noSleep });
    const everything = logged.join('\n');
    expect(everything.length).toBeGreaterThan(0);
    for (const needle of sensitive) expect(everything).not.toContain(needle);
  });
});
