import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The three public form routes (intake, contact, waitlist) hand every request
// they ACCEPT to the SUNAI CRM, and nothing else. What must hold:
//  - the CRM gets the lead, keyed on the visitor's email, in the PAWai org;
//  - a refused request (bad body, cross-site, rate limited) creates nothing;
//  - the CRM is invisible to the visitor: whatever it does, the answer is the
//    one the route gave before the integration existed;
//  - the CRM copy does not depend on n8n (either may be down on its own);
//  - unset variables mean "off", half-set ones are loud in the log but harmless.

vi.mock('@/lib/server/db', () => ({
  isDbConfigured: () => false,
  query: async () => {
    throw new Error('route tests must not reach SQL');
  },
}));
vi.mock('@/lib/server/auth', () => ({
  getSessionOwner: async () => null,
  createSessionForOwner: vi.fn(),
  SESSION_COOKIE: 'paw_session',
  SESSION_TTL_MS: 1000,
}));
vi.mock('@/lib/server/recordStore', () => ({ saveSummaryToRecord: vi.fn() }));
vi.mock('@/lib/server/email', () => ({
  isEmailConfigured: () => false,
  sendSummaryEmail: async () => ({ ok: false, error: 'not configured' }),
}));

// The platform hook is replaced by a collector so a test can wait for the
// background CRM write the way the platform would.
const pending = vi.hoisted(() => [] as Promise<unknown>[]);
vi.mock('@/lib/server/afterResponse', () => ({
  runAfterResponse: (task: () => Promise<unknown>) => {
    pending.push(task());
  },
}));

import { POST as intakePost } from '@/app/api/intake/route';
import { POST as contactPost } from '@/app/api/contact/route';
import { POST as waitlistPost } from '@/app/api/waitlist/route';
import { resetRateLimits } from '@/lib/server/requestGuard';

const CRM_URL = 'https://crm.example.com';
const KEY = `crm_${'k'.repeat(43)}`;
const ORG = 'cmorg1234567890abcdefghij';
const N8N_URL = 'https://n8n.invalid/webhook/test';
const BOOKING_URL = 'https://n8n.invalid/webhook/booking';

type Answer = () => Response | Promise<Response>;
let crmAnswer: Answer;
let n8nStatus: number;
const fetchMock = vi.fn(async (url: string | URL | Request) => {
  if (String(url).startsWith(CRM_URL)) return crmAnswer();
  return new Response('{}', { status: n8nStatus });
});

type Call = [string, RequestInit];
const crmCalls = () => fetchMock.mock.calls.filter(([url]) => String(url).startsWith(CRM_URL)) as unknown as Call[];
const otherCalls = () => fetchMock.mock.calls.filter(([url]) => !String(url).startsWith(CRM_URL));
const crmBody = (index = 0) => JSON.parse(crmCalls()[index][1].body as string);
async function settle() {
  await Promise.all(pending.splice(0));
}

type Handler = (req: Request) => Promise<Response>;
function send(handler: Handler, route: string, body: unknown, headers: Record<string, string> = {}): Promise<Response> {
  return handler(
    new Request(`http://localhost/api/${route}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', host: 'localhost', ...headers },
      body: JSON.stringify(body),
    }),
  );
}

const intakeBody = {
  ownerName: 'Ada Lovelace',
  ownerEmail: 'Ada@Example.com',
  petName: 'Max',
  species: 'dog',
  breed: 'Beagle',
  selectedExperience: 'health',
  concern: 'Vomiting',
  message: 'Vet-ready summary text',
};
const contactBody = { name: 'Cher Sarkisian', email: 'cher@example.com', phone: '+1 604 555 0100', message: 'Hello there' };
const waitlistBody = { name: 'Grace Hopper', email: 'grace@example.com', plan: 'yearly' };

// [route, handler, body, what the visitor gets back, private strings that must stay out of logs]
const routes = [
  ['intake', intakePost, intakeBody, { ownerName: 'Ada Lovelace' }, ['ada@example.com', 'Ada Lovelace', 'Vet-ready summary text', 'Max']],
  ['contact', contactPost, contactBody, { success: true }, ['cher@example.com', 'Cher Sarkisian', 'Hello there', '604 555']],
  ['waitlist', waitlistPost, waitlistBody, { success: true }, ['grace@example.com', 'Grace Hopper']],
] as const;

let logged: string[] = [];
beforeEach(() => {
  pending.length = 0;
  logged = [];
  fetchMock.mockClear();
  crmAnswer = () => new Response('{"data":{}}', { status: 201 });
  n8nStatus = 200;
  resetRateLimits();
  vi.stubGlobal('fetch', fetchMock);
  vi.stubEnv('N8N_WEBHOOK_URL', N8N_URL);
  vi.stubEnv('BOOKING_WEBHOOK_URL', BOOKING_URL);
  vi.stubEnv('CRM_API_URL', CRM_URL);
  vi.stubEnv('CRM_API_KEY', KEY);
  vi.stubEnv('CRM_ORGANIZATION_ID', ORG);
  for (const method of ['log', 'error', 'warn'] as const) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => void logged.push(args.map(String).join(' ')));
  }
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('an accepted submission reaches the CRM', () => {
  it('intake: creates the contact in the PAWai org keyed on the lowercased email, and ties it to the visitor-facing session id', async () => {
    const res = await send(intakePost, 'intake', intakeBody);
    expect(res.status).toBe(200);
    const { sessionId } = await res.json();
    await settle();

    expect(crmCalls()).toHaveLength(1);
    const [url, init] = crmCalls()[0];
    expect(url).toBe(`${CRM_URL}/api/contacts`);
    expect(new Headers(init.headers).get('authorization')).toBe(`Bearer ${KEY}`);
    expect(crmBody()).toMatchObject({
      organizationId: ORG,
      externalId: 'ada@example.com',
      email: 'Ada@Example.com',
      firstName: 'Ada',
      lastName: 'Lovelace',
      source: 'pawai-website',
      metadata: { pawai: { pet: { name: 'Max', species: 'dog', breed: 'Beagle' }, mainConcern: 'Vomiting' } },
      activity: {
        externalId: `pawai:intake:${sessionId}`,
        type: 'FORM_SUBMITTED',
        title: 'Vet-ready summary saved: Vomiting',
        content: 'Vet-ready summary text',
      },
    });
  });

  it('intake without a summary is recorded as a welcome intake', async () => {
    await send(intakePost, 'intake', { ...intakeBody, message: undefined, concern: undefined });
    await settle();
    expect(crmBody().activity).toMatchObject({ title: 'Welcome intake: Health Assessment' });
  });

  it('contact: records the message, phone and name', async () => {
    const res = await send(contactPost, 'contact', contactBody);
    expect(res.status).toBe(200);
    await settle();
    expect(crmCalls()).toHaveLength(1);
    expect(crmBody()).toMatchObject({
      organizationId: ORG,
      externalId: 'cher@example.com',
      firstName: 'Cher',
      lastName: 'Sarkisian',
      phone: '+1 604 555 0100',
      activity: { title: 'Contact form message', content: 'Hello there' },
    });
    expect(crmBody().activity.externalId).toMatch(/^pawai:contact:[0-9a-f-]{36}$/);
  });

  it('waitlist: records the preferred plan and that nothing was charged', async () => {
    const res = await send(waitlistPost, 'waitlist', waitlistBody);
    expect(res.status).toBe(200);
    await settle();
    expect(crmCalls()).toHaveLength(1);
    expect(crmBody()).toMatchObject({
      organizationId: ORG,
      externalId: 'grace@example.com',
      firstName: 'Grace',
      lastName: 'Hopper',
      activity: { title: 'Joined the PAWai Plus waitlist', content: 'Preferred plan: Yearly, CA$39/year. No payment taken.' },
    });
  });

  it('writes to the CRM at the same time as the n8n call, not after it', async () => {
    let releaseN8n: (() => void) | undefined;
    fetchMock.mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          releaseN8n = () => resolve(new Response('{}', { status: 200 }));
        }),
    );
    const request = send(contactPost, 'contact', contactBody);
    await vi.waitFor(() => expect(crmCalls()).toHaveLength(1));
    releaseN8n?.();
    expect((await request).status).toBe(200);
    await settle();
  });
});

describe('a refused request creates nothing in the CRM', () => {
  it.each([
    ['a field of the wrong type', () => send(intakePost, 'intake', { ...intakeBody, petName: 42 })],
    ['a missing required field', () => send(contactPost, 'contact', { ...contactBody, message: '' })],
    ['an unknown plan', () => send(waitlistPost, 'waitlist', { ...waitlistBody, plan: 'weekly' })],
    ['a bad email address', () => send(contactPost, 'contact', { ...contactBody, email: 'not-an-email' })],
    ['a cross-site post', () => send(intakePost, 'intake', intakeBody, { origin: 'https://evil.example' })],
    [
      'a non-JSON content type',
      () =>
        intakePost(
          new Request('http://localhost/api/intake', {
            method: 'POST',
            headers: { 'content-type': 'text/plain' },
            body: JSON.stringify(intakeBody),
          }),
        ),
    ],
  ])('%s', async (_label, attempt) => {
    const res = await attempt();
    expect(res.status).toBeGreaterThanOrEqual(400);
    await settle();
    expect(crmCalls()).toHaveLength(0);
  });

  it('a request over the per-address rate limit', async () => {
    for (let i = 0; i < 3; i++) {
      expect((await send(intakePost, 'intake', intakeBody, { 'x-forwarded-for': `10.0.0.${i}` })).status).toBe(200);
    }
    const over = await send(intakePost, 'intake', intakeBody, { 'x-forwarded-for': '10.0.0.99' });
    expect(over.status).toBe(429);
    await settle();
    expect(crmCalls()).toHaveLength(3);
  });
});

describe('the CRM is invisible to the visitor', () => {
  const failures: Array<[string, Answer]> = [
    ['a rejected key (401)', () => new Response('{"error":{"code":"AUTHENTICATION_REQUIRED"}}', { status: 401 })],
    ['a server error (500)', () => new Response('{}', { status: 500 })],
    [
      'an unreachable CRM',
      () => {
        throw new TypeError('fetch failed');
      },
    ],
  ];
  const table = routes.flatMap(([name, handler, body, expected]) =>
    failures.map(([label, answer]) => [name, label, handler, body, expected, answer] as const),
  );

  it.each(table)('%s still answers normally when the CRM fails with %s', async (name, _label, handler, body, expected, answer) => {
    crmAnswer = answer;
    const res = await send(handler, name, body);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject(expected);
    await settle();
    expect(otherCalls()).toHaveLength(1);
  });
});

describe('the CRM copy and the n8n copy are independent', () => {
  it.each(routes)('%s: when n8n fails the CRM still gets the lead', async (name, handler, body) => {
    n8nStatus = 500;
    const res = await send(handler, name, body);
    expect(res.status).toBe(502);
    await settle();
    expect(crmCalls()).toHaveLength(1);
  });
});

describe('switching the integration on and off', () => {
  it.each(routes)('%s: with no CRM variables it works exactly as before and says so in the log', async (name, handler, body, expected) => {
    vi.stubEnv('CRM_API_URL', '');
    vi.stubEnv('CRM_API_KEY', '');
    vi.stubEnv('CRM_ORGANIZATION_ID', '');
    const res = await send(handler, name, body);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject(expected);
    await settle();
    expect(crmCalls()).toHaveLength(0);
    expect(otherCalls()).toHaveLength(1);
    expect(logged.some((line) => line.includes('"scope":"crm"') && line.includes('skipped'))).toBe(true);
  });

  it('half-configured: nothing is sent, the visitor is unaffected, and the log names the missing variable but no value', async () => {
    vi.stubEnv('CRM_ORGANIZATION_ID', '');
    const res = await send(contactPost, 'contact', contactBody);
    expect(res.status).toBe(200);
    await settle();
    expect(crmCalls()).toHaveLength(0);
    const crmLog = logged.filter((line) => line.includes('"scope":"crm"')).join('\n');
    expect(crmLog).toContain('CRM_ORGANIZATION_ID');
    expect(crmLog).not.toContain(KEY);
  });
});

describe('what the logs hold', () => {
  it.each(routes)('%s: no visitor data, key or organization id after a delivery', async (name, handler, body, _expected, privateStrings) => {
    await send(handler, name, body);
    await settle();
    const everything = logged.join('\n');
    expect(everything).toContain('"scope":"crm"');
    for (const needle of [...privateStrings, KEY, ORG]) expect(everything).not.toContain(needle);
  });
});
