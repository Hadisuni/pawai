'use client';

import { useState, type FormEvent } from 'react';

type Status = 'idle' | 'submitting' | 'success' | 'error';
type Plan = 'monthly' | 'yearly';

export default function PlusWaitlistForm() {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [plan, setPlan] = useState<Plan>('yearly');
  const [status, setStatus] = useState<Status>('idle');
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim() || !email.trim()) {
      setError('Please add your name and email.');
      return;
    }
    setError(null);
    setStatus('submitting');
    try {
      const res = await fetch('/api/waitlist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, email, plan }),
      });
      if (!res.ok) throw new Error('Request failed');
      setStatus('success');
    } catch {
      setStatus('error');
    }
  }

  if (status === 'success') {
    return (
      <div className="welcome-form">
        <p className="welcome-form__success" role="status">
          You&apos;re on the list. We&apos;ll email you before PAWai Plus opens. Nothing has been charged.
        </p>
      </div>
    );
  }

  return (
    <form className="welcome-form" onSubmit={handleSubmit} aria-label="Join the PAWai Plus waitlist">
      <div className="welcome-form__row">
        <div className="welcome-form__field">
          <label htmlFor="wl-name">Your name</label>
          <input id="wl-name" type="text" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required />
        </div>
        <div className="welcome-form__field">
          <label htmlFor="wl-email">Email</label>
          <input id="wl-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
        </div>
      </div>

      <fieldset className="plan-pick">
        <legend>If it opened today, which would you pick?</legend>
        <label className={`plan-pick__opt${plan === 'yearly' ? ' is-on' : ''}`}>
          <input type="radio" name="plan" value="yearly" checked={plan === 'yearly'} onChange={() => setPlan('yearly')} />
          <span>Yearly, CA$39</span>
          <small>About CA$3.25 a month</small>
        </label>
        <label className={`plan-pick__opt${plan === 'monthly' ? ' is-on' : ''}`}>
          <input type="radio" name="plan" value="monthly" checked={plan === 'monthly'} onChange={() => setPlan('monthly')} />
          <span>Monthly, CA$4.99</span>
          <small>Cancel any time</small>
        </label>
      </fieldset>

      {error && <p className="welcome-form__error" role="alert">{error}</p>}
      {status === 'error' && (
        <p className="welcome-form__error" role="alert">
          Something went wrong. Please try again in a moment.
        </p>
      )}

      <button
        type="submit"
        className="btn btn--pri btn--lg"
        disabled={status === 'submitting'}
        style={{ width: '100%', justifyContent: 'center' }}
      >
        {status === 'submitting' ? 'Joining…' : 'Join the waitlist'}
      </button>

      <p className="welcome-form__note">
        No card needed and nothing is charged. We only use your email to tell you when Plus opens.
      </p>
    </form>
  );
}
