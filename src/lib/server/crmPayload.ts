// What PAWai tells the SUNAI CRM about a visitor: the body of one
// POST <CRM>/api/contacts.
//
// The CRM upserts on (organization, externalId) and treats the body as a
// PARTIAL update: a field that is absent keeps what the CRM already holds,
// while an explicit null or "" erases it. Two rules follow from that, and
// they are why this is a module of its own with its own tests:
//
//  1. Nothing absent is ever sent as null/"": a returning visitor who leaves
//     the phone box empty today must not lose the phone they gave last month
//     (the old n8n step sent explicit nulls and would have).
//  2. Contact metadata is REPLACED wholesale by the CRM, so it is only sent
//     when it is the whole truth about the person (the pet details of an
//     intake). A contact-form or waitlist submission sends none, and never
//     overwrites the pet details an earlier intake stored.
//
// The person is identified by their lowercased email (externalId); every
// submission is its own entry in their timeline, identified by its kind and a
// per-request id, so a retried delivery updates that entry instead of adding
// a second one.

export const CRM_SOURCE = 'pawai-website';

// Field limits of the CRM (src/lib/validation/contact.ts there).
const NAME_MAX = 120;
const PHONE_MAX = 40;
const TITLE_MAX = 300;
const CONTENT_MAX = 10_000;

export interface CrmPet {
  name: string;
  species: string;
  breed?: string;
  age?: string;
  sex?: string;
  weight?: string;
}

export type CrmSubmission =
  | {
      kind: 'intake';
      submissionId: string;
      ownerName: string;
      ownerEmail: string;
      pet: CrmPet;
      /** What the conversation was about, e.g. "Vomiting". */
      concern: string;
      /** The care path chosen on /welcome, e.g. "Health Assessment". */
      experience: string;
      /** The vet-ready summary text, when this intake carries one. */
      summary?: string;
    }
  | { kind: 'contact'; submissionId: string; name: string; email: string; phone?: string; message: string }
  | { kind: 'waitlist'; submissionId: string; name: string; email: string; plan: 'monthly' | 'yearly'; planLabel: string };

export interface CrmActivityBody {
  externalId: string;
  type: 'FORM_SUBMITTED';
  title: string;
  content: string;
  metadata: Record<string, unknown>;
}

export interface CrmContactBody {
  organizationId: string;
  externalId: string;
  email: string;
  firstName?: string;
  lastName?: string;
  phone?: string;
  source: string;
  metadata?: Record<string, unknown>;
  activity: CrmActivityBody;
}

/** A trimmed string, or undefined when there is nothing left of it. */
function text(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

/** `{ key: value }`, or `{}` when value is undefined, so absent stays absent. */
function present<K extends string, V>(key: K, value: V | undefined): { [P in K]?: V } {
  return value === undefined ? {} : ({ [key]: value } as { [P in K]?: V });
}

/** Cut to at most `max` UTF-16 units without leaving half of an emoji behind. */
function cut(value: string, max: number): string {
  if (value.length <= max) return value;
  const head = value.slice(0, max);
  const last = head.charCodeAt(head.length - 1);
  return last >= 0xd800 && last <= 0xdbff ? head.slice(0, -1) : head;
}

/** Like cut, but marks that something was left out. */
function clip(value: string, max: number): string {
  return value.length <= max ? value : `${cut(value, max - 1)}…`;
}

function splitName(name: string): { firstName?: string; lastName?: string } {
  const [first, ...rest] = name.trim().split(/\s+/);
  const firstName = text(first);
  const lastName = text(rest.join(' '));
  return {
    ...present('firstName', firstName && cut(firstName, NAME_MAX)),
    ...present('lastName', lastName && cut(lastName, NAME_MAX)),
  };
}

function cleanPet(pet: CrmPet): Record<string, string> {
  const fields = { name: pet.name, species: pet.species, breed: pet.breed, age: pet.age, sex: pet.sex, weight: pet.weight };
  const kept = Object.entries(fields).flatMap(([key, value]) => {
    const cleaned = text(value);
    return cleaned ? [[key, cleaned] as const] : [];
  });
  return Object.fromEntries(kept);
}

function petLine(pet: Record<string, string>): string {
  const details = [pet.species, pet.breed, pet.age, pet.sex, pet.weight].filter(Boolean).join(', ');
  return details ? `Pet: ${pet.name} (${details})` : `Pet: ${pet.name}`;
}

function intakeParts(submission: Extract<CrmSubmission, { kind: 'intake' }>) {
  const pet = cleanPet(submission.pet);
  const experience = text(submission.experience) ?? 'unspecified';
  const concern = text(submission.concern) ?? experience;
  const summary = text(submission.summary);
  const activity = summary
    ? {
        title: `Vet-ready summary saved: ${concern}`,
        content: summary,
        metadata: { kind: 'vet-ready-summary', pet, experience, concern },
      }
    : {
        title: `Welcome intake: ${experience}`,
        content: `Care path: ${experience}\n${petLine(pet)}`,
        metadata: { kind: 'welcome-intake', pet, experience, concern },
      };
  return {
    name: submission.ownerName,
    email: submission.ownerEmail,
    contactMetadata: { pawai: { pet, mainConcern: concern } },
    activity,
  };
}

function partsOf(submission: CrmSubmission) {
  switch (submission.kind) {
    case 'intake':
      return intakeParts(submission);
    case 'contact':
      return {
        name: submission.name,
        email: submission.email,
        phone: text(submission.phone),
        activity: {
          title: 'Contact form message',
          content: text(submission.message) ?? '',
          metadata: { kind: 'contact-form' },
        },
      };
    case 'waitlist':
      return {
        name: submission.name,
        email: submission.email,
        activity: {
          title: 'Joined the PAWai Plus waitlist',
          content: `Preferred plan: ${submission.planLabel}. No payment taken.`,
          metadata: { kind: 'plus-waitlist', plan: submission.plan },
        },
      };
  }
}

export function buildCrmBody(submission: CrmSubmission, organizationId: string): CrmContactBody {
  const parts = partsOf(submission);
  const email = parts.email.trim();
  const phone = 'phone' in parts ? parts.phone : undefined;
  const contactMetadata = 'contactMetadata' in parts ? parts.contactMetadata : undefined;

  return {
    organizationId,
    externalId: email.toLowerCase(),
    email,
    ...splitName(parts.name),
    ...present('phone', phone && cut(phone, PHONE_MAX)),
    source: CRM_SOURCE,
    ...present('metadata', contactMetadata),
    activity: {
      externalId: `pawai:${submission.kind}:${submission.submissionId}`,
      type: 'FORM_SUBMITTED',
      title: clip(parts.activity.title, TITLE_MAX),
      content: clip(parts.activity.content, CONTENT_MAX),
      metadata: parts.activity.metadata,
    },
  };
}
