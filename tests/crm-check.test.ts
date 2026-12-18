import { execFile } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

// `npm run crm:check` is how the owner proves the three CRM variables work
// BEFORE (or without) a real visitor: one read-only GET against the CRM that
// creates nothing. It must tell a wrong key from a wrong organization from a
// wrong address, in plain words, and must never print the key or any contact.

const script = path.resolve(process.cwd(), 'scripts/crm-check.mjs');
const KEY = `crm_${'k'.repeat(43)}`;
const ORG = 'cmorg1234567890abcdefghij';

interface Seen {
  method?: string;
  url?: string;
  authorization?: string;
}
let servers: Server[] = [];
afterEach(async () => {
  await Promise.all(servers.map((server) => new Promise((resolve) => server.close(resolve))));
  servers = [];
});

async function fakeCrm(respond: (res: ServerResponse, req: IncomingMessage) => void): Promise<{ url: string; seen: Seen[] }> {
  const seen: Seen[] = [];
  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    seen.push({ method: req.method, url: req.url, authorization: req.headers.authorization });
    respond(res, req);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  servers.push(server);
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, seen };
}

const json = (status: number, body: unknown) => (res: ServerResponse) => {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
};

function check(env: Record<string, string>, cwd = mkdtempSync(path.join(tmpdir(), 'crm-check-'))): Promise<{ code: number; output: string }> {
  return new Promise((resolve) => {
    // An explicit, minimal environment: a real key in the developer's shell must never leak into a test.
    // (Next's typings make NODE_ENV mandatory in ProcessEnv, which a child process does not need.)
    const childEnv = { PATH: process.env.PATH ?? '', ...env } as unknown as NodeJS.ProcessEnv;
    execFile(process.execPath, [script], { env: childEnv, cwd, timeout: 20_000 }, (error, stdout, stderr) => {
      const code = error ? (typeof error.code === 'number' ? error.code : 1) : 0;
      resolve({ code, output: `${stdout}${stderr}` });
    });
  });
}

describe('crm-check: a working setup', () => {
  it('passes, asks the CRM only to read, and prints a count but no contact data and no key', async () => {
    const crm = await fakeCrm(json(200, { data: { items: [{ email: 'private.person@example.com' }], page: 1, pageSize: 1, total: 7, totalPages: 7 } }));
    const { code, output } = await check({ CRM_API_URL: crm.url, CRM_API_KEY: KEY, CRM_ORGANIZATION_ID: ORG });

    expect(code).toBe(0);
    expect(output).toMatch(/7/);
    expect(output).not.toContain('private.person');
    expect(output).not.toContain(KEY);
    expect(crm.seen).toHaveLength(1);
    expect(crm.seen[0].method).toBe('GET');
    expect(crm.seen[0].url).toBe(`/api/contacts?organizationId=${ORG}&pageSize=1`);
    expect(crm.seen[0].authorization).toBe(`Bearer ${KEY}`);
  });

  it('reads .env.local from the working folder, and a real environment variable wins over the file', async () => {
    const crm = await fakeCrm(json(200, { data: { items: [], total: 0 } }));
    const dir = mkdtempSync(path.join(tmpdir(), 'crm-check-env-'));
    writeFileSync(path.join(dir, '.env.local'), `CRM_API_URL=${crm.url}\nCRM_API_KEY=crm_wrong_key_in_file\nCRM_ORGANIZATION_ID=${ORG}\n`);
    const { code } = await check({ CRM_API_KEY: KEY }, dir);
    expect(code).toBe(0);
    expect(crm.seen[0].authorization).toBe(`Bearer ${KEY}`);
  });
});

describe('crm-check: telling the problems apart', () => {
  it('a rejected key: says the key is wrong, revoked or expired and how to make a new one', async () => {
    const crm = await fakeCrm(json(401, { error: { code: 'AUTHENTICATION_REQUIRED', message: 'Authentication required' } }));
    const { code, output } = await check({ CRM_API_URL: crm.url, CRM_API_KEY: KEY, CRM_ORGANIZATION_ID: ORG });
    expect(code).toBe(1);
    expect(output).toMatch(/rejected the API key/i);
    expect(output).toMatch(/api-key/);
    expect(output).not.toContain(KEY);
  });

  it('a key without access to the organization: points at the organization id, not the key', async () => {
    const crm = await fakeCrm(json(403, { error: { code: 'NOT_AUTHORIZED', message: 'Not authorized' } }));
    const { code, output } = await check({ CRM_API_URL: crm.url, CRM_API_KEY: KEY, CRM_ORGANIZATION_ID: ORG });
    expect(code).toBe(1);
    expect(output).toMatch(/CRM_ORGANIZATION_ID/);
    expect(output).toMatch(/no access|not a member|another organization/i);
  });

  it('an address that is not the CRM API (404)', async () => {
    const crm = await fakeCrm(json(404, { error: 'nope' }));
    const { code, output } = await check({ CRM_API_URL: crm.url, CRM_API_KEY: KEY, CRM_ORGANIZATION_ID: ORG });
    expect(code).toBe(1);
    expect(output).toMatch(/CRM_API_URL/);
  });

  it('a redirect: refuses to follow it with the key and says where to look', async () => {
    const crm = await fakeCrm((res) => {
      res.writeHead(308, { location: 'https://elsewhere.example/api/contacts' });
      res.end();
    });
    const { code, output } = await check({ CRM_API_URL: crm.url, CRM_API_KEY: KEY, CRM_ORGANIZATION_ID: ORG });
    expect(code).toBe(1);
    expect(output).toMatch(/redirect/i);
    expect(crm.seen).toHaveLength(1);
  });

  it('a CRM error (500): says to try again, not that the setup is wrong', async () => {
    const crm = await fakeCrm(json(500, { error: { code: 'INTERNAL_ERROR', message: 'Something went wrong' } }));
    const { code, output } = await check({ CRM_API_URL: crm.url, CRM_API_KEY: KEY, CRM_ORGANIZATION_ID: ORG });
    expect(code).toBe(1);
    expect(output).toMatch(/500/);
  });

  it('an address nobody answers on', async () => {
    const crm = await fakeCrm(json(200, {}));
    const closed = crm.url;
    await Promise.all(servers.map((server) => new Promise((resolve) => server.close(resolve))));
    servers = [];
    const { code, output } = await check({ CRM_API_URL: closed, CRM_API_KEY: KEY, CRM_ORGANIZATION_ID: ORG });
    expect(code).toBe(1);
    expect(output).toMatch(/could not reach/i);
    expect(output).not.toContain(KEY);
  });
});

describe('crm-check: finding the organization id from the key alone', () => {
  const organizations = [
    { id: ORG, name: 'PAWai', slug: 'pawai', createdAt: '2026-12-01T00:00:00.000Z' },
    { id: 'cmother9876543210zyxwvuts', name: 'Another Org', slug: 'another' },
  ];

  it('lists the organizations the key belongs to, with their ids, and still counts as an incomplete setup', async () => {
    const crm = await fakeCrm(json(200, { data: organizations }));
    const { code, output } = await check({ CRM_API_URL: crm.url, CRM_API_KEY: KEY });

    expect(code).toBe(2);
    expect(output).toContain('CRM_ORGANIZATION_ID is not set');
    expect(output).toContain(`CRM_ORGANIZATION_ID=${ORG}`);
    expect(output).toContain('PAWai');
    expect(output).toContain('cmother9876543210zyxwvuts');
    expect(output).not.toContain(KEY);
    expect(crm.seen).toEqual([{ method: 'GET', url: '/api/organizations', authorization: `Bearer ${KEY}` }]);
  });

  it('says so, instead of listing, when the key is rejected', async () => {
    const crm = await fakeCrm(json(401, { error: { code: 'AUTHENTICATION_REQUIRED', message: 'Authentication required' } }));
    const { code, output } = await check({ CRM_API_URL: crm.url, CRM_API_KEY: KEY });
    expect(code).toBe(1);
    expect(output).toMatch(/rejected the API key/i);
  });

  it('says so when the key belongs to no organization at all', async () => {
    const crm = await fakeCrm(json(200, { data: [] }));
    const { code, output } = await check({ CRM_API_URL: crm.url, CRM_API_KEY: KEY });
    expect(code).toBe(2);
    expect(output).toMatch(/no organization/i);
  });
});

describe('crm-check: a setup that is incomplete never touches the network', () => {
  it('names each missing variable', async () => {
    const crm = await fakeCrm(json(200, {}));
    const { code, output } = await check({ CRM_API_URL: crm.url });
    expect(code).toBe(2);
    expect(output).toContain('CRM_API_KEY is not set');
    expect(output).toContain('CRM_ORGANIZATION_ID is not set');
    expect(crm.seen).toHaveLength(0);
  });

  it.each([
    ['a key that is not a CRM key', { CRM_API_KEY: 'sk_live_wrong' }, 'CRM_API_KEY'],
    ['an address with a path', { CRM_API_URL: 'https://crm.example.com/api' }, 'CRM_API_URL'],
    ['plain http to a real host', { CRM_API_URL: 'http://crm.example.com' }, 'CRM_API_URL'],
    ['an organization id that is just a slug', { CRM_ORGANIZATION_ID: 'pawai' }, 'CRM_ORGANIZATION_ID'],
  ])('rejects %s', async (_label, override, variable) => {
    const { code, output } = await check({ CRM_API_URL: 'https://crm.example.com', CRM_API_KEY: KEY, CRM_ORGANIZATION_ID: ORG, ...override });
    expect(code).toBe(2);
    expect(output).toContain(variable);
    expect(output).not.toContain('sk_live_wrong');
  });
});
