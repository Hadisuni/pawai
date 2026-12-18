import { NextResponse } from 'next/server';
import { appOrigin } from '@/lib/server/origin';
import { isDbConfigured } from '@/lib/server/db';
import { saveSummaryToRecord } from '@/lib/server/recordStore';
import { isEmailConfigured, sendSummaryEmail } from '@/lib/server/email';
import { getSessionOwner } from '@/lib/server/auth';
import { guardJsonPost, optionalString, rateLimited } from '@/lib/server/requestGuard';
import { logError } from '@/lib/server/log';
import { scheduleCrmDelivery } from '@/lib/server/crm';

export interface IntakePayload {
  ownerName: string;
  ownerEmail: string;
  petName: string;
  species: string;
  breed?: string;
  age?: string;
  sex?: string;
  weight?: string;
  selectedExperience: string;
  /** What the conversation was about (e.g. "Vomiting") — lands in the sheet's Main Concern column. */
  concern?: string;
  /** Free text echoed back in the confirmation email — used to deliver the vet-ready summary. */
  message?: string;
}

export interface IntakeResponse {
  sessionId: string;
  ownerName: string;
  pet: { name: string; species: string; breed?: string; age?: string; sex?: string; weight?: string };
  selectedExperience: string;
  /** Private link to the durable record — present only when storage is configured. */
  recordUrl?: string;
}

const EXPERIENCE_LABELS: Record<string, string> = {
  health: 'Health Assessment',
  behavior: 'Behavior & Training',
  newpet: 'New Pet Guide',
  nutrition: 'Nutrition',
  wellness: 'Wellness',
};

// Env-only by design: no hardcoded production fallback. If N8N_WEBHOOK_URL is
// missing the route fails loudly (503) instead of silently posting user PII
// to a URL baked into source. The client shows an honest "service
// unavailable" message and the visitor's summary stays on their device.
export async function POST(req: Request) {
  const blocked = guardJsonPost(req, 'intake');
  if (blocked) return blocked;

  let body: Record<string, unknown>;
  try {
    const parsed: unknown = await req.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not an object');
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  // Every field must be a string when present: a number or object here used
  // to throw on .trim() and surface as an unhandled 500.
  const fields = ['ownerName', 'ownerEmail', 'petName', 'species', 'breed', 'age', 'sex', 'weight', 'selectedExperience', 'concern', 'message'] as const;
  const values: Partial<Record<(typeof fields)[number], string>> = {};
  for (const field of fields) {
    const value = optionalString(body[field]);
    if (value === null) {
      return NextResponse.json({ error: `${field} must be a string` }, { status: 400 });
    }
    if (value !== undefined) values[field] = value;
  }
  const { ownerName, ownerEmail, petName, species, breed, age, sex, weight, selectedExperience, concern, message } = values;
  if (!ownerName?.trim() || !ownerEmail?.trim() || !petName?.trim() || !species?.trim() || !selectedExperience?.trim()) {
    return NextResponse.json(
      { error: 'ownerName, ownerEmail, petName, species, and selectedExperience are required' },
      { status: 400 },
    );
  }

  // This route relays content into an email pipeline under PAWai's sender
  // identity — validate shape and cap sizes so it can't be used to deliver
  // arbitrary payloads to arbitrary addresses.
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ownerEmail.trim()) || ownerEmail.trim().length > 254) {
    return NextResponse.json({ error: 'ownerEmail is not a valid email address' }, { status: 400 });
  }
  const LIMITS: Array<[string | undefined, number, string]> = [
    [ownerName, 100, 'ownerName'],
    [petName, 60, 'petName'],
    [species, 40, 'species'],
    [breed, 80, 'breed'],
    [age, 40, 'age'],
    [sex, 40, 'sex'],
    [weight, 40, 'weight'],
    [selectedExperience, 40, 'selectedExperience'],
    [concern, 120, 'concern'],
    [message, 6000, 'message'],
  ];
  for (const [value, max, field] of LIMITS) {
    if (typeof value === 'string' && value.length > max) {
      return NextResponse.json({ error: `${field} is too long (max ${max} characters)` }, { status: 400 });
    }
  }

  // This route can make n8n (or Resend) email the address in the body, so cap
  // how often any one address can be mailed through it, on top of the
  // per-IP limit in guardJsonPost.
  if (rateLimited(`intake:to:${ownerEmail.trim().toLowerCase()}`, 3, 60 * 60 * 1000)) {
    return NextResponse.json({ error: 'Too many requests. Please try again later.' }, { status: 429 });
  }

  const experienceKey = selectedExperience.trim();
  const experienceLabel = Object.hasOwn(EXPERIENCE_LABELS, experienceKey) ? EXPERIENCE_LABELS[experienceKey] : experienceKey;

  const payload: IntakePayload = {
    ownerName: ownerName.trim(),
    ownerEmail: ownerEmail.trim(),
    petName: petName.trim(),
    species: species.trim(),
    breed: breed?.trim(),
    age: age?.trim(),
    sex: sex?.trim(),
    weight: weight?.trim(),
    selectedExperience: selectedExperience.trim(),
  };

  const summaryText = message?.trim();
  const concernLabel = concern?.trim() || experienceLabel;

  // The id the visitor gets back as sessionId is also the identity of this
  // submission in the CRM timeline, so a retried CRM write updates one entry
  // instead of adding a second.
  const sessionId = crypto.randomUUID();

  // Every accepted lead is copied to the SUNAI CRM, in the background and
  // independently of n8n and email: either side may be down on its own, and
  // nothing the CRM does can change this response. A no-op until the CRM_*
  // variables are set.
  scheduleCrmDelivery({
    kind: 'intake',
    submissionId: sessionId,
    ownerName: payload.ownerName,
    ownerEmail: payload.ownerEmail,
    pet: { name: payload.petName, species: payload.species, breed: payload.breed, age: payload.age, sex: payload.sex, weight: payload.weight },
    concern: concernLabel,
    experience: experienceLabel,
    summary: summaryText,
  });

  // Phase 0 persistence. A summary is written to the durable record ONLY
  // for a visitor who is already signed in as the owner named in the body.
  // The email address in the body is never proof of identity: earlier this
  // route upserted the owner for whatever email arrived and minted a
  // session for it, which let anyone sign in as anyone (SEC-001). Visitors
  // who aren't signed in keep the summary on their device and get it by
  // email; they reach the durable record through the magic-link sign-in.
  let recordUrl: string | undefined;
  if (summaryText && isDbConfigured()) {
    try {
      const owner = await getSessionOwner();
      if (owner && owner.email.toLowerCase() === payload.ownerEmail.toLowerCase()) {
        const { recordToken } = await saveSummaryToRecord({
          ownerEmail: payload.ownerEmail,
          // Display name changes only through an authenticated path.
          ownerName: undefined,
          pet: {
            name: payload.petName,
            species: payload.species,
            breed: payload.breed,
            age: payload.age,
            sex: payload.sex,
            weight: payload.weight,
          },
          concern: concernLabel,
          summaryText,
        });
        recordUrl = `${appOrigin()}/record/${recordToken}`;
      }
    } catch (err) {
      logError('api/intake', 'record persistence failed', err);
    }
  }

  const response: IntakeResponse = {
    sessionId,
    ownerName: payload.ownerName,
    pet: { name: payload.petName, species: payload.species, breed: payload.breed, age: payload.age, sex: payload.sex, weight: payload.weight },
    selectedExperience: payload.selectedExperience,
    recordUrl,
  };

  // Phase 0 email: when RESEND_API_KEY is set, the app sends the user-facing
  // summary email itself instead of relying on the n8n → Gmail pipeline.
  // While both are live, disable the visitor-email node in the n8n workflow
  // to avoid a duplicate email (the sheet/admin branch should stay on).
  let userEmailSent = false;
  if (summaryText && isEmailConfigured()) {
    const sent = await sendSummaryEmail({
      to: payload.ownerEmail,
      ownerName: payload.ownerName,
      petName: payload.petName,
      concern: concernLabel,
      summaryText,
      recordUrl,
    });
    if (sent.ok) {
      userEmailSent = true;
    } else {
      // Fall through to the n8n path so delivery still has a chance.
      console.error('[api/intake] Resend send failed:', sent.error);
    }
  }

  // n8n forward: still the data pipeline (sheet row + admin notification),
  // and still the visitor email when Resend isn't configured. Its failure is
  // fatal only when nothing else delivered the user-facing email.
  const webhookUrl = process.env.N8N_WEBHOOK_URL;
  if (!webhookUrl) {
    if (userEmailSent) {
      console.warn('[api/intake] N8N_WEBHOOK_URL not configured — skipping sheet/admin forward');
      return NextResponse.json<IntakeResponse>(response);
    }
    console.error('[api/intake] N8N_WEBHOOK_URL is not configured — refusing to send');
    return NextResponse.json({ error: 'Email service is not configured' }, { status: 503 });
  }

  // Shaped to match PawAI Contact Form's Normalize Submission node field names
  // (ownerName/ownerEmail/petName/.../mainConcern/message), not the IntakePayload shape above.
  const webhookBody = {
    ownerName: payload.ownerName,
    ownerEmail: payload.ownerEmail,
    petName: payload.petName,
    species: payload.species,
    breed: payload.breed,
    age: payload.age,
    sex: payload.sex,
    weight: payload.weight,
    mainConcern: concernLabel,
    message: summaryText || `Selected care path on /welcome: ${experienceLabel}`,
    source: summaryText ? 'Vet-Ready Summary Save' : 'Welcome Intake Form',
  };

  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (process.env.N8N_API_KEY) {
      headers['Authorization'] = `Bearer ${process.env.N8N_API_KEY}`;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify(webhookBody),
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (!res.ok) {
      console.error('[api/intake] n8n webhook responded with', res.status);
      if (userEmailSent) return NextResponse.json<IntakeResponse>(response);
      // Honest failure: the UI must never claim "emailed" when nothing sent.
      return NextResponse.json({ error: 'Email service is unavailable' }, { status: 502 });
    }

    return NextResponse.json<IntakeResponse>(response);
  } catch (err) {
    console.error('[api/intake] n8n webhook call failed:', err);
    if (userEmailSent) return NextResponse.json<IntakeResponse>(response);
    return NextResponse.json({ error: 'Email service is unavailable' }, { status: 502 });
  }
}
