import type { Metadata } from 'next';
import Link from 'next/link';
import PlusWaitlistForm from '@/components/PlusWaitlistForm';

export const metadata: Metadata = {
  title: 'PAWai Plus · waitlist',
  description: 'PAWai Plus keeps your pet’s history, reminders and vet-ready records in one place. Triage stays free.',
  alternates: { canonical: '/plus' },
  // Not public yet: prices and features are a proposal while the waitlist runs.
  robots: { index: false, follow: false },
};

const FREE = [
  'Urgency check with all four levels, from routine to emergency',
  'Chat about what you are seeing',
  'Vet-ready summary after every check',
  'Your pet’s record on this device',
  'Emergency steps and when to go now',
  'Articles and the evidence library',
];

const PLUS: Array<{ title: string; soon?: boolean }> = [
  { title: 'Send the record to your vet with one secure link' },
  { title: 'Reminders by email for vaccines, medicines and weigh-ins' },
  { title: 'Share the record with family and pet sitters' },
  { title: 'Several pets, synced on every device' },
  { title: 'More time with the voice care assistant' },
  { title: 'Flying with your pet: travel paperwork help', soon: true },
];

const FAQ: Array<[string, string]> = [
  [
    'Will the urgency check stay free?',
    'Yes. Knowing whether to go to a vet now should never sit behind a payment, so triage and emergency steps stay free for everyone.',
  ],
  [
    'Is PAWai Plus veterinary advice?',
    'No. PAWai organizes information and helps you prepare for your vet. It does not diagnose or prescribe. Plus adds records and reminders, not medical advice.',
  ],
  [
    'Does PAWai issue travel health certificates?',
    'No. A licensed veterinarian examines your pet and signs the certificate, and some countries require a government-accredited vet. Plus will help you get the paperwork and records ready for that visit.',
  ],
  [
    'Am I paying anything by joining?',
    'No. The waitlist takes no card and charges nothing. We will email you before Plus opens, and you decide then.',
  ],
];

export default function PlusPage() {
  return (
    <>
      <section className="hero" aria-labelledby="plus-h1">
        <div className="wrap" style={{ maxWidth: 760, margin: '0 auto', textAlign: 'center' }}>
          <p className="ey" data-r>PAWai Plus · waitlist</p>
          <h1 id="plus-h1" data-r data-d="1" style={{ fontSize: 'clamp(2rem,4vw,3rem)' }}>
            Keep your pet&apos;s whole story in one place.
          </h1>
          <p className="hero__lead" data-r data-d="2" style={{ margin: '0 auto' }}>
            PAWai is free. Plus opens after the free plan launches and adds the things that save you time around a vet
            visit: the record goes to the clinic, reminders come to you, and family sees the same history.
          </p>
        </div>
      </section>

      <section className="sec" aria-label="Free and Plus compared">
        <div className="wrap plans">
          <article className="plan" data-r>
            <h2 className="plan__name">Free</h2>
            <p className="plan__price">CA$0</p>
            <ul className="plan__list">
              {FREE.map((item) => <li key={item}>{item}</li>)}
            </ul>
            <Link href="/welcome" className="btn btn--ghost btn--md" style={{ justifyContent: 'center' }}>
              Start free
            </Link>
          </article>

          <article className="plan plan--plus" data-r data-d="1">
            <h2 className="plan__name">Plus</h2>
            <p className="plan__price">
              CA$4.99<span>/month</span>
            </p>
            <p className="plan__alt">or CA$39 a year</p>
            <p className="plan__lead">Everything in Free, and:</p>
            <ul className="plan__list">
              {PLUS.map((item) => (
                <li key={item.title}>
                  {item.title}
                  {item.soon && <span className="plan__soon">Coming soon</span>}
                </li>
              ))}
            </ul>
            <a href="#waitlist" className="btn btn--pri btn--md" style={{ justifyContent: 'center' }}>
              Join the waitlist
            </a>
          </article>
        </div>
      </section>

      <section className="sec" id="waitlist" aria-labelledby="waitlist-h2">
        <div className="wrap" style={{ maxWidth: 560, margin: '0 auto' }}>
          <h2 id="waitlist-h2" style={{ fontFamily: 'var(--font-d)', fontSize: '1.6rem', marginBottom: 8, color: 'var(--tx1)' }}>
            Be first when Plus opens
          </h2>
          <p style={{ color: 'var(--tx2)', marginBottom: 24 }}>
            Leave your email and tell us which plan you would pick. That helps us decide what to build first.
          </p>
          <PlusWaitlistForm />
        </div>
      </section>

      <section className="sec" aria-labelledby="plus-faq-h2">
        <div className="wrap" style={{ maxWidth: 760, margin: '0 auto' }}>
          <h2 id="plus-faq-h2" style={{ fontFamily: 'var(--font-d)', fontSize: '1.4rem', marginBottom: 18, color: 'var(--tx1)' }}>
            Questions
          </h2>
          <dl className="plan-faq">
            {FAQ.map(([q, a]) => (
              <div key={q}>
                <dt>{q}</dt>
                <dd>{a}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>
    </>
  );
}
