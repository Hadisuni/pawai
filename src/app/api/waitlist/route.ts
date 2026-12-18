import { NextResponse } from 'next/server';
import { guardJsonPost } from '@/lib/server/requestGuard';
import { scheduleCrmDelivery } from '@/lib/server/crm';

export interface WaitlistPayload {
  name: string;
  email: string;
  /** Which billing the visitor would pick if PAWai Plus launched today. */
  plan: 'monthly' | 'yearly';
}

const PLAN_LABELS: Record<WaitlistPayload['plan'], string> = {
  monthly: 'Monthly, CA$4.99/month',
  yearly: 'Yearly, CA$39/year',
};

// PAWai Plus waitlist. No payment is taken anywhere: this only records
// interest. It reuses the existing n8n pipeline (N8N_WEBHOOK_URL) as a
// "contact" submission, so it lands in the same sheet/admin notification as
// the contact form, and is copied straight to the SUNAI CRM (lib/server/crm).
// Env-only by design, like api/intake.
export async function POST(req: Request) {
  const blocked = guardJsonPost(req, 'waitlist', { perIpLimit: 5 });
  if (blocked) return blocked;

  let body: Record<string, unknown>;
  try {
    const parsed: unknown = await req.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not an object');
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const email = typeof body.email === 'string' ? body.email.trim() : '';
  const plan = body.plan;

  if (!name || !email || (plan !== 'monthly' && plan !== 'yearly')) {
    return NextResponse.json({ error: 'name, email, and plan (monthly or yearly) are required' }, { status: 400 });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    return NextResponse.json({ error: 'email is not a valid email address' }, { status: 400 });
  }
  if (name.length > 100) {
    return NextResponse.json({ error: 'name is too long (max 100 characters)' }, { status: 400 });
  }

  // Every accepted signup is also copied straight to the SUNAI CRM, in the
  // background and independently of n8n. A no-op until the CRM_* variables
  // are set.
  scheduleCrmDelivery({
    kind: 'waitlist',
    submissionId: crypto.randomUUID(),
    name,
    email,
    plan,
    planLabel: PLAN_LABELS[plan],
  });

  const webhookUrl = process.env.N8N_WEBHOOK_URL;
  if (!webhookUrl) {
    console.error('[api/waitlist] N8N_WEBHOOK_URL is not configured, refusing to send');
    return NextResponse.json({ error: 'Waitlist is not configured' }, { status: 503 });
  }

  // Shaped for the PawAI Contact Form workflow's Normalize Submission node.
  const webhookBody = {
    name,
    email,
    message: `Joined the PAWai Plus waitlist. Preferred plan: ${PLAN_LABELS[plan]}. No payment taken.`,
    mainConcern: 'PAWai Plus waitlist',
    source: 'PAWai Plus Waitlist',
    submissionType: 'contact',
  };

  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (process.env.N8N_API_KEY) headers['Authorization'] = `Bearer ${process.env.N8N_API_KEY}`;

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
      console.error('[api/waitlist] n8n webhook responded with', res.status);
      return NextResponse.json({ error: 'Could not join the waitlist' }, { status: 502 });
    }
    return NextResponse.json({ success: true });
  } catch (err) {
    console.error('[api/waitlist] n8n webhook call failed:', err);
    return NextResponse.json({ error: 'Could not join the waitlist' }, { status: 502 });
  }
}
