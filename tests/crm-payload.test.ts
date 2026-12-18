import { describe, expect, it } from 'vitest';
import { buildCrmBody, type CrmSubmission } from '@/lib/server/crmPayload';

// What PAWai tells the SUNAI CRM about a visitor. The CRM's upsert is a
// partial update keyed on (organization, externalId): a field that is
// ABSENT keeps what the CRM already holds, but an explicit null erases it.
// So the single most important property here is that nothing absent is ever
// sent as null or "" (the old n8n step did exactly that), and that contact
// metadata, which the CRM replaces wholesale, is only sent when it is the
// whole truth about the owner's pet.

const ORG = 'cmorg1234567890abcdefghij';
const PET = { name: 'Bella', species: 'dog', breed: 'Labrador', age: '4 y', sex: 'female', weight: '24 kg' };

type Intake = Extract<CrmSubmission, { kind: 'intake' }>;
const intake: Intake = {
  kind: 'intake',
  submissionId: '3f6c9a52-7d1e-4c55-9d0b-0a1b2c3d4e5f',
  ownerName: 'Ada Lovelace King',
  ownerEmail: '  Ada@Example.com ',
  pet: PET,
  concern: 'Vomiting',
  experience: 'Health Assessment',
  summary: 'Vet-ready summary text',
};
const contact: CrmSubmission = {
  kind: 'contact',
  submissionId: 'a1111111-2222-4333-8444-555555555555',
  name: 'Cher',
  email: 'cher@example.com',
  phone: ' +1 604 555 0100 ',
  message: ' Hello there ',
};
const waitlist: CrmSubmission = {
  kind: 'waitlist',
  submissionId: 'b1111111-2222-4333-8444-555555555555',
  name: 'Grace Hopper',
  email: 'grace@example.com',
  plan: 'monthly',
  planLabel: 'Monthly, CA$4.99/month',
};

/** Every value in a JSON document, however deep. */
function values(node: unknown): unknown[] {
  if (node === null || typeof node !== 'object') return [node];
  return Object.values(node).flatMap(values);
}

describe('buildCrmBody: a saved vet-ready summary', () => {
  it('becomes one contact plus one timeline entry carrying the summary', () => {
    expect(buildCrmBody(intake, ORG)).toEqual({
      organizationId: ORG,
      externalId: 'ada@example.com',
      email: 'Ada@Example.com',
      firstName: 'Ada',
      lastName: 'Lovelace King',
      source: 'pawai-website',
      metadata: { pawai: { pet: PET, mainConcern: 'Vomiting' } },
      activity: {
        externalId: 'pawai:intake:3f6c9a52-7d1e-4c55-9d0b-0a1b2c3d4e5f',
        type: 'FORM_SUBMITTED',
        title: 'Vet-ready summary saved: Vomiting',
        content: 'Vet-ready summary text',
        metadata: { kind: 'vet-ready-summary', pet: PET, experience: 'Health Assessment', concern: 'Vomiting' },
      },
    });
  });
});

describe('buildCrmBody: a welcome intake with no summary', () => {
  it('records the chosen care path and the pet in the timeline entry', () => {
    const body = buildCrmBody({ ...intake, summary: undefined }, ORG);
    expect(body.activity.title).toBe('Welcome intake: Health Assessment');
    expect(body.activity.content).toBe('Care path: Health Assessment\nPet: Bella (dog, Labrador, 4 y, female, 24 kg)');
    expect(body.activity.metadata).toMatchObject({ kind: 'welcome-intake' });
  });

  it('treats a whitespace-only summary as no summary', () => {
    const body = buildCrmBody({ ...intake, summary: '   \n ' }, ORG);
    expect(body.activity.title).toBe('Welcome intake: Health Assessment');
  });

  it('leaves out pet fields that were not given', () => {
    const body = buildCrmBody({ ...intake, summary: undefined, pet: { name: 'Rex', species: 'cat', breed: '  ' } }, ORG);
    expect(body.metadata).toEqual({ pawai: { pet: { name: 'Rex', species: 'cat' }, mainConcern: 'Vomiting' } });
    expect(body.activity.content).toBe('Care path: Health Assessment\nPet: Rex (cat)');
  });
});

describe('buildCrmBody: a contact form message', () => {
  it('maps name, phone and message, trimmed, and sends no contact metadata', () => {
    const body = buildCrmBody(contact, ORG);
    expect(body).toEqual({
      organizationId: ORG,
      externalId: 'cher@example.com',
      email: 'cher@example.com',
      firstName: 'Cher',
      phone: '+1 604 555 0100',
      source: 'pawai-website',
      activity: {
        externalId: 'pawai:contact:a1111111-2222-4333-8444-555555555555',
        type: 'FORM_SUBMITTED',
        title: 'Contact form message',
        content: 'Hello there',
        metadata: { kind: 'contact-form' },
      },
    });
  });
});

describe('buildCrmBody: a PAWai Plus waitlist signup', () => {
  it('records the preferred plan in the timeline, not on the contact', () => {
    const body = buildCrmBody(waitlist, ORG);
    expect(body.firstName).toBe('Grace');
    expect(body.lastName).toBe('Hopper');
    expect(body.activity.title).toBe('Joined the PAWai Plus waitlist');
    expect(body.activity.content).toBe('Preferred plan: Monthly, CA$4.99/month. No payment taken.');
    expect(body.activity.metadata).toEqual({ kind: 'plus-waitlist', plan: 'monthly' });
    expect('metadata' in body).toBe(false);
  });
});

describe('buildCrmBody: the partial-update rules of the CRM', () => {
  it.each([
    ['intake', intake],
    ['intake without summary', { ...intake, summary: undefined }],
    ['contact', contact],
    ['contact without phone', { ...contact, phone: undefined }],
    ['waitlist', waitlist],
  ] as Array<[string, CrmSubmission]>)('never sends null, undefined or empty values (%s)', (_label, submission) => {
    const sent = JSON.parse(JSON.stringify(buildCrmBody(submission, ORG)));
    for (const value of values(sent)) {
      expect(value).not.toBeNull();
      expect(value).not.toBe('');
    }
    // and not as keys holding undefined in the object itself either
    for (const value of values(buildCrmBody(submission, ORG))) expect(value).not.toBeUndefined();
  });

  it('a name with one word sets only the first name', () => {
    const body = buildCrmBody(contact, ORG);
    expect('lastName' in body).toBe(false);
  });

  it('only a pet-bearing submission carries contact metadata (the CRM replaces it wholesale)', () => {
    expect('metadata' in buildCrmBody(intake, ORG)).toBe(true);
    expect('metadata' in buildCrmBody(contact, ORG)).toBe(false);
    expect('metadata' in buildCrmBody(waitlist, ORG)).toBe(false);
  });
});

describe('buildCrmBody: identity and idempotency', () => {
  it('identifies the person by their lowercased, trimmed email, whatever the casing', () => {
    const a = buildCrmBody({ ...contact, email: 'Cher@Example.COM ' }, ORG);
    const b = buildCrmBody({ ...contact, email: 'cher@example.com' }, ORG);
    expect(a.externalId).toBe('cher@example.com');
    expect(a.externalId).toBe(b.externalId);
  });

  it('gives each submission its own timeline id, and the same one on a redelivery', () => {
    const first = buildCrmBody(contact, ORG).activity.externalId;
    const again = buildCrmBody(contact, ORG).activity.externalId;
    const other = buildCrmBody({ ...contact, submissionId: 'c1111111-2222-4333-8444-555555555555' }, ORG).activity.externalId;
    expect(again).toBe(first);
    expect(other).not.toBe(first);
  });

  it('keeps kinds apart so an intake id can never collide with a contact id', () => {
    const same = 'd1111111-2222-4333-8444-555555555555';
    const ids = [
      buildCrmBody({ ...intake, submissionId: same }, ORG),
      buildCrmBody({ ...contact, submissionId: same }, ORG),
      buildCrmBody({ ...waitlist, submissionId: same }, ORG),
    ].map((b) => b.activity.externalId);
    expect(new Set(ids).size).toBe(3);
  });

  it('does not touch the organization it was given', () => {
    expect(buildCrmBody(contact, 'org_other_000001').organizationId).toBe('org_other_000001');
  });
});

describe('buildCrmBody: the CRM field limits', () => {
  it('clips a name to 120 characters per part', () => {
    const body = buildCrmBody({ ...contact, name: `${'A'.repeat(300)} ${'B'.repeat(300)}` }, ORG);
    expect(body.firstName).toHaveLength(120);
    expect(body.lastName).toHaveLength(120);
  });

  it('clips a long message to the 10 000 character content limit, marking the cut', () => {
    const body = buildCrmBody({ ...contact, message: 'x'.repeat(20_000) }, ORG);
    expect(body.activity.content).toHaveLength(10_000);
    expect(body.activity.content.endsWith('…')).toBe(true);
  });

  it('keeps the title within 300 characters even for a very long concern', () => {
    const body = buildCrmBody({ ...intake, concern: 'c'.repeat(1000) }, ORG);
    expect(body.activity.title.length).toBeLessThanOrEqual(300);
  });

  it('clips a phone number to 40 characters', () => {
    const body = buildCrmBody({ ...contact, phone: '9'.repeat(80) }, ORG);
    expect(body.phone).toHaveLength(40);
  });

  it('never cuts an emoji in half', () => {
    // 9 998 filler characters then astral characters: the cut point falls inside a surrogate pair.
    const body = buildCrmBody({ ...contact, message: `${'x'.repeat(9_998)}🐕🐕🐕` }, ORG);
    const content = body.activity.content;
    expect(content.length).toBeLessThanOrEqual(10_000);
    // no lone high surrogate anywhere in the text that is sent
    expect(/[\ud800-\udbff](?![\udc00-\udfff])/.test(content)).toBe(false);
  });
});
