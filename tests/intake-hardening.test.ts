import { beforeEach, describe, expect, it, vi } from 'vitest';

// /api/intake hardening: the email in the body is never proof of identity
// (no session is minted, nothing is written to an account unless the caller
// is already signed in as that owner), cross-site and non-JSON posts are
// refused, and one address can't be mailed through this route over and over.

let dbConfigured = true;
vi.mock('@/lib/server/db', () => ({
  isDbConfigured: () => dbConfigured,
  query: async () => {
    throw new Error('intake tests must not reach SQL directly');
  },
}));

let sessionOwner: { ownerId: string; email: string; name: string | null } | null = null;
const { createSessionForOwner, saveSummaryToRecord } = vi.hoisted(() => ({
  createSessionForOwner: vi.fn(),
  saveSummaryToRecord: vi.fn(async () => ({ recordToken: 'record-token-pet-a-0001', ownerId: 'owner-1' })),
}));
vi.mock('@/lib/server/auth', () => ({
  getSessionOwner: async () => sessionOwner,
  createSessionForOwner,
  SESSION_COOKIE: 'paw_session',
  SESSION_TTL_MS: 1000,
}));

vi.mock('@/lib/server/recordStore', () => ({ saveSummaryToRecord }));

vi.mock('@/lib/server/email', () => ({
  isEmailConfigured: () => false,
  sendSummaryEmail: async () => ({ ok: false, error: 'not configured' }),
}));

import { POST as intakePost } from '@/app/api/intake/route';
import { resetRateLimits } from '@/lib/server/requestGuard';

const fetchMock = vi.fn(async () => new Response('{}', { status: 200 }));

function intake(body: Record<string, unknown>, headers: Record<string, string> = {}): Promise<Response> {
  return intakePost(
    new Request('http://localhost/api/intake', {
      method: 'POST',
      headers: { 'content-type': 'application/json', host: 'localhost', ...headers },
      body: JSON.stringify(body),
    }),
  );
}

const victim = {
  ownerName: 'Attacker',
  ownerEmail: 'victim@example.com',
  petName: 'Max',
  species: 'dog',
  selectedExperience: 'health',
  message: 'Vet-ready summary text',
};

beforeEach(() => {
  dbConfigured = true;
  sessionOwner = null;
  createSessionForOwner.mockClear();
  saveSummaryToRecord.mockClear();
  fetchMock.mockClear();
  resetRateLimits();
  vi.stubGlobal('fetch', fetchMock);
  process.env.N8N_WEBHOOK_URL = 'https://n8n.invalid/webhook/test';
});

describe('/api/intake identity (SEC-001)', () => {
  it('does not sign in or write to an account for an unauthenticated caller', async () => {
    const res = await intake(victim);
    expect(res.status).toBe(200);
    expect(res.headers.get('set-cookie')).toBeNull();
    expect(createSessionForOwner).not.toHaveBeenCalled();
    expect(saveSummaryToRecord).not.toHaveBeenCalled();
    const data = await res.json();
    expect(data.recordUrl).toBeUndefined();
  });

  it('does not write when signed in as a different owner', async () => {
    sessionOwner = { ownerId: 'owner-2', email: 'someone@example.com', name: null };
    const res = await intake(victim);
    expect(res.status).toBe(200);
    expect(saveSummaryToRecord).not.toHaveBeenCalled();
    expect((await res.json()).recordUrl).toBeUndefined();
  });

  it('saves to the record for the signed-in owner, without minting a new session', async () => {
    sessionOwner = { ownerId: 'owner-1', email: 'Victim@Example.com', name: 'Real Owner' };
    const res = await intake(victim);
    expect(res.status).toBe(200);
    expect(saveSummaryToRecord).toHaveBeenCalledTimes(1);
    expect(res.headers.get('set-cookie')).toBeNull();
    expect((await res.json()).recordUrl).toMatch(/\/record\/record-token-pet-a-0001$/);
  });
});

describe('/api/intake front door', () => {
  it('refuses a cross-site post', async () => {
    const res = await intake(victim, { origin: 'https://evil.example' });
    expect(res.status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refuses a text/plain body (form-encoded CSRF trick)', async () => {
    const res = await intakePost(
      new Request('http://localhost/api/intake', {
        method: 'POST',
        headers: { 'content-type': 'text/plain' },
        body: JSON.stringify(victim),
      }),
    );
    expect(res.status).toBe(415);
  });

  it('rejects non-string fields with 400 instead of crashing', async () => {
    const res = await intake({ ...victim, petName: 42 });
    expect(res.status).toBe(400);
  });

  it('caps how often one address can be mailed through intake', async () => {
    for (let i = 0; i < 3; i++) {
      expect((await intake(victim, { 'x-forwarded-for': `10.0.0.${i}` })).status).toBe(200);
    }
    const fourth = await intake(victim, { 'x-forwarded-for': '10.0.0.99' });
    expect(fourth.status).toBe(429);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('caps requests per client IP', async () => {
    for (let i = 0; i < 10; i++) {
      await intake({ ...victim, ownerEmail: `owner${i}@example.com` }, { 'x-forwarded-for': '10.1.1.1' });
    }
    const over = await intake({ ...victim, ownerEmail: 'owner99@example.com' }, { 'x-forwarded-for': '10.1.1.1' });
    expect(over.status).toBe(429);
  });

  it('treats an inherited property name as a plain label, not a function', async () => {
    const res = await intake({ ...victim, selectedExperience: 'constructor', message: undefined });
    expect(res.status).toBe(200);
    const sent = JSON.parse((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body as string);
    expect(sent.message).toBe('Selected care path on /welcome: constructor');
  });
});
