'use client';

import { useMemo, useState, type ReactElement } from 'react';
import Link from 'next/link';
import UrgencyScale, { type UrgencyId } from '@/components/UrgencyScale';

// The demo, organized by what each plan does. One pet (Bella) runs through
// every moment so the visitor sees one story, not a feature list. Plus
// moments are marked as coming with Plus: nothing here is charged or live.

type Plan = 'free' | 'plus';
type MomentId = 'check' | 'summary' | 'record' | 'send' | 'reminders' | 'share' | 'travel';

const MOMENTS: { id: MomentId; plan: Plan; title: string; line: string; soon?: boolean }[] = [
  { id: 'check', plan: 'free', title: 'Check how urgent it is', line: 'A few guided questions, then one of four urgency levels.' },
  { id: 'summary', plan: 'free', title: 'Get a vet-ready summary', line: 'What you saw, in order, ready to show at the front desk.' },
  { id: 'record', plan: 'free', title: 'Keep a record on this phone', line: 'Every check, weight and vaccine in one timeline.' },
  { id: 'send', plan: 'plus', title: 'Send the record to your vet', line: 'One link to the clinic before you arrive.' },
  { id: 'reminders', plan: 'plus', title: 'Reminders that reach you', line: 'Vaccines, medicines and weigh-ins by email.' },
  { id: 'share', plan: 'plus', title: 'Share with family and sitters', line: 'Everyone who cares for Bella sees the same record.' },
  { id: 'travel', plan: 'plus', title: 'Fly with your pet', line: 'Travel paperwork, checked against the record.', soon: true },
];

const QUESTIONS: { q: string; options: { label: string; pts: number }[] }[] = [
  { q: 'When did Bella start scratching her ear?', options: [{ label: 'Today', pts: 0 }, { label: 'Yesterday evening', pts: 1 }, { label: 'Over a week ago', pts: 1 }] },
  { q: 'Is there a smell or discharge?', options: [{ label: 'No', pts: 0 }, { label: 'A mild smell', pts: 2 }, { label: 'Pus or blood', pts: 4 }] },
  { q: 'Is she shaking her head or tilting it?', options: [{ label: 'No', pts: 0 }, { label: 'Sometimes', pts: 1 }, { label: 'Tilted and losing balance', pts: 6 }] },
];

function urgencyFrom(points: number): UrgencyId {
  if (points >= 6) return 'emergency';
  if (points >= 5) return 'urgent';
  if (points >= 2) return 'sameday';
  return 'routine';
}

const URGENCY_WORDS: Record<UrgencyId, string> = {
  routine: 'Book a routine visit if it doesn’t settle.',
  sameday: 'Have Bella seen by a vet today.',
  urgent: 'Have Bella seen within a few hours.',
  emergency: 'Go to an emergency clinic now.',
};

function CheckStage() {
  const [picks, setPicks] = useState<number[]>([1, 1, 1]);
  const points = picks.reduce((sum, p, i) => sum + QUESTIONS[i].options[p].pts, 0);
  const level = urgencyFrom(points);
  return (
    <div className="tour-check">
      <ol className="tour-check__qs">
        {QUESTIONS.map((item, qi) => (
          <li key={item.q}>
            <p>{item.q}</p>
            <div className="tour-check__opts" role="radiogroup" aria-label={item.q}>
              {item.options.map((o, oi) => (
                <button
                  key={o.label}
                  type="button"
                  role="radio"
                  aria-checked={picks[qi] === oi}
                  className={`tour-opt${picks[qi] === oi ? ' is-on' : ''}`}
                  onClick={() => setPicks((p) => p.map((v, i) => (i === qi ? oi : v)))}
                >
                  {o.label}
                </button>
              ))}
            </div>
          </li>
        ))}
      </ol>
      <div className="tour-check__out">
        <p className="rec__lbl">Urgency</p>
        <UrgencyScale level={level} />
        <p className="tour-check__advice">{URGENCY_WORDS[level]}</p>
        <p className="tour-note">Change an answer and watch the level move. Example only, not advice for your pet.</p>
      </div>
    </div>
  );
}

function SummaryStage() {
  return (
    <article className="rec" aria-label="Example vet-ready summary">
      <header className="rec__hd">
        <span className="rec__title">Vet-ready summary</span>
        <span className="rec__meta">Dec 17, 9:40 am</span>
      </header>
      <dl className="rec__pet">
        <div><dt>Patient</dt><dd>Bella, Labrador, 4 y, 24 kg</dd></div>
        <div><dt>Reason</dt><dd>Scratching left ear, mild smell</dd></div>
      </dl>
      <div className="rec__sec">
        <div className="rec__lbl">Urgency</div>
        <UrgencyScale level="sameday" />
      </div>
      <div className="rec__sec">
        <div className="rec__lbl">What the owner saw</div>
        <ol className="rec__tl">
          <li><time>Yesterday, 7 pm</time><span>Started scratching the left ear</span></li>
          <li><time>This morning</time><span>Head shaking, mild smell</span></li>
          <li><time>Now</time><span>Eating and playing as usual</span></li>
        </ol>
      </div>
      <p className="rec__ft">Prepared by the owner with PAWai. PAWai does not diagnose.</p>
    </article>
  );
}

function RecordStage() {
  const rows = [
    ['Dec 17', 'Vet-ready summary', 'Ear, same-day'],
    ['Dec 2', 'Weight', '24.1 kg'],
    ['Nov 18', 'Medication', 'Ear drops, 7 days'],
    ['Sep 3', 'Vaccine', 'Rabies, next due Sep 2027'],
  ];
  return (
    <div className="tour-list" aria-label="Example record timeline">
      <p className="tour-list__hd">Bella&apos;s record</p>
      <ul>
        {rows.map(([d, t, v]) => (
          <li key={d + t}>
            <time>{d}</time>
            <span>{t}</span>
            <span className="tour-list__v">{v}</span>
          </li>
        ))}
      </ul>
      <p className="tour-note">Free: saved on this device only.</p>
    </div>
  );
}

function SendStage() {
  const [sent, setSent] = useState(false);
  return (
    <div className="tour-mail" aria-label="Example of sending the record to a clinic">
      <dl>
        <div><dt>To</dt><dd>Front desk, Main Street Animal Hospital</dd></div>
        <div><dt>Subject</dt><dd>Bella (Labrador, 4 y): record before today&apos;s visit</dd></div>
      </dl>
      <p>
        Hi, Bella is booked for 3:30 today for her left ear. Her summary, weights, medicines and
        vaccines are in the record below.
      </p>
      <div className="tour-mail__link">Bella&apos;s record · opens for 7 days · read only</div>
      <button type="button" className={`btn ${sent ? 'btn--ghost' : 'btn--pri'} btn--sm`} onClick={() => setSent(true)} disabled={sent}>
        {sent ? 'Sent in the demo' : 'Send to the clinic'}
      </button>
      <p className="tour-note">Demo only: nothing is sent.</p>
    </div>
  );
}

function RemindersStage() {
  const rows = [
    ['Dec 20', 'Ear drops, last day', 'Email + phone'],
    ['Jan 2', 'Monthly weigh-in', 'Email'],
    ['Mar 3', 'Heartworm test', 'Email, 2 weeks before'],
    ['Sep 3, 2027', 'Rabies booster', 'Email, 1 month before'],
  ];
  return (
    <div className="tour-list">
      <p className="tour-list__hd">Coming up for Bella</p>
      <ul>
        {rows.map(([d, t, v]) => (
          <li key={t}>
            <time>{d}</time>
            <span>{t}</span>
            <span className="tour-list__v">{v}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function ShareStage() {
  const people = [
    ['You', 'Owner', 'Can edit'],
    ['Sam', 'Family', 'Can edit'],
    ['Dana', 'Dog sitter, Dec 22 to 29', 'Can view'],
  ];
  return (
    <div className="tour-list">
      <p className="tour-list__hd">Who can see Bella&apos;s record</p>
      <ul>
        {people.map(([n, r, a]) => (
          <li key={n}>
            <span className="tour-avatar" aria-hidden="true">{n[0]}</span>
            <span>{n}<small>{r}</small></span>
            <span className="tour-list__v">{a}</span>
          </li>
        ))}
      </ul>
      <p className="tour-note">A sitter&apos;s access ends on the date you set.</p>
    </div>
  );
}

function TravelStage() {
  const steps = [
    ['done', 'Microchip number on record'],
    ['done', 'Rabies vaccine date, from the record'],
    ['open', 'Check the destination’s rules for pets'],
    ['open', 'Book a licensed vet to examine Bella and sign the health certificate'],
    ['open', 'Airline pet booking and carrier size'],
  ];
  return (
    <div className="tour-list">
      <p className="tour-list__hd">Flying with Bella · coming soon</p>
      <ul className="tour-steps">
        {steps.map(([state, label]) => (
          <li key={label} className={state === 'done' ? 'is-done' : undefined}>
            <span className="tour-tick" aria-hidden="true" />
            <span>{label}</span>
          </li>
        ))}
      </ul>
      <p className="tour-note">
        PAWai helps you get the paperwork ready. A licensed veterinarian examines Bella and signs the health
        certificate, and some countries require a government-accredited vet.
      </p>
    </div>
  );
}

const STAGES: Record<MomentId, () => ReactElement> = {
  check: CheckStage,
  summary: SummaryStage,
  record: RecordStage,
  send: SendStage,
  reminders: RemindersStage,
  share: ShareStage,
  travel: TravelStage,
};

export default function PlanTour() {
  const [active, setActive] = useState<MomentId>('check');
  const index = MOMENTS.findIndex((m) => m.id === active);
  const moment = MOMENTS[index];
  const Stage = STAGES[active];
  const groups = useMemo(
    () => (['free', 'plus'] as Plan[]).map((plan) => ({ plan, items: MOMENTS.filter((m) => m.plan === plan) })),
    [],
  );
  const next = MOMENTS[(index + 1) % MOMENTS.length];

  return (
    <div className="tour">
      <nav className="tour__nav" aria-label="Demo moments">
        {groups.map((g) => (
          <div key={g.plan} className="tour__group">
            <p className={`tour__plan tour__plan--${g.plan}`}>{g.plan === 'free' ? 'Free' : 'Plus · waitlist'}</p>
            <ol>
              {g.items.map((m) => (
                <li key={m.id}>
                  <button
                    type="button"
                    className={`tour__item${m.id === active ? ' is-on' : ''}`}
                    aria-current={m.id === active ? 'step' : undefined}
                    onClick={() => setActive(m.id)}
                  >
                    <span className="tour__num">{MOMENTS.findIndex((x) => x.id === m.id) + 1}</span>
                    <span className="tour__txt">
                      {m.title}
                      {m.soon && <em>Coming soon</em>}
                    </span>
                  </button>
                </li>
              ))}
            </ol>
          </div>
        ))}
      </nav>

      <section className="tour__stage" aria-live="polite" aria-label={moment.title}>
        <header className="tour__hd">
          <span className={`tour__badge tour__badge--${moment.plan}`}>{moment.plan === 'free' ? 'Free' : 'Plus'}</span>
          <h2>{moment.title}</h2>
          <p>{moment.line}</p>
        </header>
        <div className="tour__body" key={active}>
          <Stage />
        </div>
        <footer className="tour__ft">
          {moment.plan === 'free' ? (
            <Link href="/welcome" className="btn btn--ghost btn--sm">Try this free</Link>
          ) : (
            <Link href="/plus#waitlist" className="btn btn--ghost btn--sm">Join the Plus waitlist</Link>
          )}
          <button type="button" className="btn btn--pri btn--sm" onClick={() => setActive(next.id)}>
            {index === MOMENTS.length - 1 ? 'Start again' : `Next: ${next.title}`}
          </button>
        </footer>
      </section>
    </div>
  );
}
