import { NextResponse } from 'next/server';
import { guardJsonPost, optionalString } from '@/lib/server/requestGuard';
import { scheduleCrmDelivery } from '@/lib/server/crm';

export interface ContactPayload {
  name: string;
  email: string;
  phone?: string;
  message: string;
}

// Env-only by design: no hardcoded production fallback (see api/intake).
export async function POST(req: Request) {
  const blocked = guardJsonPost(req, 'contact', { perIpLimit: 5 });
  if (blocked) return blocked;

  let body: Record<string, unknown>;
  try {
    const parsed: unknown = await req.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not an object');
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const name = optionalString(body.name);
  const email = optionalString(body.email);
  const phone = optionalString(body.phone);
  const message = optionalString(body.message);
  if (name === null || email === null || phone === null || message === null) {
    return NextResponse.json({ error: 'fields must be strings' }, { status: 400 });
  }
  if (!name?.trim() || !email?.trim() || !message?.trim()) {
    return NextResponse.json({ error: 'name, email, and message are required' }, { status: 400 });
  }
  // Same relay hardening as api/intake: shape + size caps.
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) || email.trim().length > 254) {
    return NextResponse.json({ error: 'email is not a valid email address' }, { status: 400 });
  }
  if (name.length > 100 || (phone?.length ?? 0) > 40 || message.length > 6000) {
    return NextResponse.json({ error: 'field too long' }, { status: 400 });
  }

  const payload: ContactPayload = {
    name: name.trim(),
    email: email.trim(),
    phone: phone?.trim(),
    message: message.trim(),
  };

  // Every accepted message is copied to the SUNAI CRM, in the background and
  // independently of n8n. A no-op until the CRM_* variables are set.
  scheduleCrmDelivery({
    kind: 'contact',
    submissionId: crypto.randomUUID(),
    name: payload.name,
    email: payload.email,
    phone: payload.phone,
    message: payload.message,
  });

  const webhookUrl = process.env.BOOKING_WEBHOOK_URL;
  if (!webhookUrl) {
    console.error('[api/contact] BOOKING_WEBHOOK_URL is not configured — refusing to send');
    return NextResponse.json({ error: 'Contact service is not configured' }, { status: 503 });
  }

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    // Same shared secret as intake/waitlist, so the n8n webhook can require it.
    if (process.env.N8N_API_KEY) headers['Authorization'] = `Bearer ${process.env.N8N_API_KEY}`;
    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (!res.ok) {
      console.error('[api/contact] n8n webhook responded with', res.status);
      return NextResponse.json({ error: 'Failed to submit message' }, { status: 502 });
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error('[api/contact] n8n webhook call failed:', err);
    return NextResponse.json({ error: 'Failed to submit message' }, { status: 502 });
  }
}
