import { describe, expect, it } from 'vitest';
import { readCrmConfig } from '@/lib/server/crmConfig';

// CRM_API_URL / CRM_API_KEY / CRM_ORGANIZATION_ID switch the SUNAI CRM
// forwarding on. The reader must make three states distinguishable: off
// (nothing set, deliberately silent), ready, and half-configured (which is
// a mistake somebody has to hear about, naming variables but never values).

const KEY = `crm_${'k'.repeat(43)}`;
const ready = {
  CRM_API_URL: 'https://crm.example.com',
  CRM_API_KEY: KEY,
  CRM_ORGANIZATION_ID: 'cmorg1234567890abcdefghij',
};

describe('readCrmConfig', () => {
  it('is off when none of the three variables is set', () => {
    expect(readCrmConfig({})).toEqual({ state: 'off' });
  });

  it('treats blank values like unset ones', () => {
    expect(readCrmConfig({ CRM_API_URL: '  ', CRM_API_KEY: '', CRM_ORGANIZATION_ID: ' ' })).toEqual({ state: 'off' });
  });

  it('is ready with all three, and keeps only the origin of the URL', () => {
    const state = readCrmConfig({ ...ready, CRM_API_URL: ' https://crm.example.com/ ' });
    expect(state).toEqual({
      state: 'ready',
      config: { baseUrl: 'https://crm.example.com', apiKey: KEY, organizationId: ready.CRM_ORGANIZATION_ID },
    });
  });

  it('accepts plain http only for a local development CRM', () => {
    expect(readCrmConfig({ ...ready, CRM_API_URL: 'http://localhost:3000' }).state).toBe('ready');
    expect(readCrmConfig({ ...ready, CRM_API_URL: 'http://127.0.0.1:3100' }).state).toBe('ready');
    expect(readCrmConfig({ ...ready, CRM_API_URL: 'http://crm.example.com' }).state).toBe('invalid');
  });

  it('names what is missing when only some variables are set, without echoing values', () => {
    const state = readCrmConfig({ CRM_API_URL: ready.CRM_API_URL, CRM_API_KEY: KEY });
    expect(state.state).toBe('invalid');
    if (state.state !== 'invalid') return;
    expect(state.problems).toEqual(['CRM_ORGANIZATION_ID is not set']);
    expect(JSON.stringify(state)).not.toContain(KEY);
  });

  it('rejects a key that is not a CRM key (wrong value pasted into the variable)', () => {
    const state = readCrmConfig({ ...ready, CRM_API_KEY: 'sk_live_not_a_crm_key' });
    expect(state).toEqual({ state: 'invalid', problems: ['CRM_API_KEY must be a CRM API key (it starts with "crm_")'] });
  });

  it.each([
    ['a path', 'https://crm.example.com/api'],
    ['credentials', 'https://user:pass@crm.example.com'],
    ['a query string', 'https://crm.example.com/?a=1'],
    ['not a URL', 'crm.example.com'],
  ])('rejects a URL with %s', (_label, url) => {
    const state = readCrmConfig({ ...ready, CRM_API_URL: url });
    expect(state).toEqual({
      state: 'invalid',
      problems: ['CRM_API_URL must be the CRM address only, like https://crm.example.com'],
    });
  });

  it.each(['has space', 'a'.repeat(65), 'x/../y', 'short'])('rejects the organization id %j', (id) => {
    const state = readCrmConfig({ ...ready, CRM_ORGANIZATION_ID: id });
    expect(state).toEqual({
      state: 'invalid',
      problems: ['CRM_ORGANIZATION_ID does not look like an organization id'],
    });
  });

  it('reports every problem at once, not just the first', () => {
    const state = readCrmConfig({ CRM_API_URL: 'nope', CRM_API_KEY: 'bad', CRM_ORGANIZATION_ID: 'x' });
    expect(state.state).toBe('invalid');
    if (state.state !== 'invalid') return;
    expect(state.problems).toHaveLength(3);
  });
});
