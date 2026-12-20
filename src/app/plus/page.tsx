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

type Cell = 'yes' | 'no' | 'soon';

// Rows mirror what the demo and the app actually offer. Plus rows are plans
// on the waitlist, not live features, so they read "Planned" / "Coming soon".
const ROWS: Array<{ feature: string; free: Cell; plus: Cell }> = [
  { feature: 'Urgency check with four levels, from routine to emergency', free: 'yes', plus: 'yes' },
  { feature: 'Chat about what you are seeing', free: 'yes', plus: 'yes' },
  { feature: 'Vet-ready summary after every check', free: 'yes', plus: 'yes' },
  { feature: 'Your pet’s record, to print or save as PDF for your vet', free: 'yes', plus: 'yes' },
  { feature: 'Emergency steps and when to go now', free: 'yes', plus: 'yes' },
  { feature: 'Articles and the evidence library', free: 'yes', plus: 'yes' },
  { feature: 'Send the record to your vet with one secure link', free: 'no', plus: 'soon' },
  { feature: 'Reminders by email for vaccines, medicines and weigh-ins', free: 'no', plus: 'soon' },
  { feature: 'Share the record with family and pet sitters', free: 'no', plus: 'soon' },
  { feature: 'Several pets, synced on every device', free: 'no', plus: 'soon' },
  { feature: 'More time with the voice care assistant', free: 'no', plus: 'soon' },
  { feature: 'Flying with your pet: travel paperwork help', free: 'no', plus: 'soon' },
];

const CELL_TEXT: Record<Cell, string> = { yes: 'Included', no: 'Not included', soon: 'Planned' };

function PlanCell({ value }: { value: Cell }) {
  return (
    <td className={`plan-table__cell plan-table__cell--${value}`}>
      <span aria-hidden="true">{value === 'yes' ? '✓' : value === 'soon' ? 'Planned' : '–'}</span>
      <span className="sr-only">{CELL_TEXT[value]}</span>
    </td>
  );
}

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

      <section className="sec" aria-labelledby="compare-h2">
        <div className="wrap" style={{ maxWidth: 820, margin: '0 auto' }}>
          <h2 id="compare-h2" style={{ fontFamily: 'var(--font-d)', fontSize: '1.4rem', marginBottom: 12, color: 'var(--tx1)' }}>
            Free and Plus, side by side
          </h2>
          <p style={{ color: 'var(--tx2)', marginBottom: 20 }}>
            Free covers everything you need to decide whether to see a vet, and to arrive prepared. Plus is for
            keeping your pet&apos;s history in one place: the record goes to your clinic, reminders come to you, and
            family sees the same history. The urgency check stays free.
          </p>
          <table className="plan-table">
            <caption className="sr-only">What is in Free and what Plus adds</caption>
            <thead>
              <tr>
                <th scope="col">What you get</th>
                <th scope="col">
                  Free<small>CA$0</small>
                </th>
                <th scope="col">
                  Plus<small>CA$4.99/month or CA$39/year</small>
                </th>
              </tr>
            </thead>
            <tbody>
              {ROWS.map((row) => (
                <tr key={row.feature}>
                  <th scope="row">{row.feature}</th>
                  <PlanCell value={row.free} />
                  <PlanCell value={row.plus} />
                </tr>
              ))}
            </tbody>
          </table>
          <p className="plan-table__note">Plus prices are a proposal. Nothing is charged while the waitlist runs.</p>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginTop: 20 }}>
            <Link href="/welcome" className="btn btn--ghost btn--md">Start free</Link>
            <a href="#waitlist" className="btn btn--pri btn--md">Join the Plus waitlist</a>
          </div>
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
