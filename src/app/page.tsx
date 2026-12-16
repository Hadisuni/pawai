import type { Metadata } from 'next';
import Link from 'next/link';
import HomeCta from '@/components/HomeCta';
import Icon from '@/components/Icon';
import UrgencyScale from '@/components/UrgencyScale';

export const metadata: Metadata = {
  alternates: { canonical: '/' },
};

export default function Home() {
  return (
    <>
      {/* HERO */}
      <section className="hero" aria-labelledby="hero-h1">
        <div className="wrap hero__grid">
          <div>
            <p className="ey" data-r>Pet health guidance for dogs and cats, 24/7</p>
            <h1 id="hero-h1" data-r data-d="1">
              Know how urgent it is, and bring your vet the whole story
            </h1>
            <p className="hero__lead" data-r data-d="2">
              Answer a few guided questions about what you&apos;re seeing. PAWai gives you one of four urgency levels and a summary you can hand to your vet.
            </p>
            <div className="hero__cta" data-r data-d="3">
              <HomeCta />
              <Link href="/demo" className="btn btn--ghost btn--lg">
                <Icon name="play" size={16} />
                See the demo
              </Link>
            </div>
            <p className="hero__trust" data-r data-d="4">Free in early access. No account or card needed.</p>
          </div>

          {/* Example summary: the record the owner walks into the clinic with */}
          <article className="rec" data-r data-d="2" aria-label="Example of a vet-ready summary">
            <header className="rec__hd">
              <span className="rec__title">Vet-ready summary</span>
              <span className="rec__meta">Example</span>
            </header>
            <dl className="rec__pet">
              <div><dt>Patient</dt><dd>Bella, Labrador, 4 y, 24 kg</dd></div>
              <div><dt>Reason</dt><dd>Scratching left ear since yesterday</dd></div>
            </dl>
            <div className="rec__sec">
              <div className="rec__lbl">Urgency</div>
              <UrgencyScale level="sameday" />
            </div>
            <div className="rec__sec">
              <div className="rec__lbl">What the owner saw</div>
              <ol className="rec__tl">
                <li><time>Yesterday, 7 pm</time><span>Started scratching the left ear</span></li>
                <li><time>This morning</time><span>Head shaking, mild smell from the ear</span></li>
                <li><time>Today</time><span>Eating and playing as usual</span></li>
              </ol>
            </div>
            <footer className="rec__ft">Organized by PAWai. Not a diagnosis.</footer>
          </article>
        </div>
      </section>

      {/* FEATURES */}
      <section className="sec" id="features" aria-labelledby="feat-h2">
        <div className="wrap">
          <div className="sec__hd">
            <p className="ey" data-r>What PAWai does</p>
            <h2 id="feat-h2" data-r data-d="1">From a worried question to a summary your vet can read</h2>
            <p data-r data-d="2">It helps with a first worry and with long-running conditions, and keeps the details in one place.</p>
          </div>
          <div className="feats">
            <div className="feat" data-r id="symptom-checker">
              <div className="ic"><Icon name="search" /></div>
              <h3>Symptom checker</h3>
              <p>Describe what you&apos;re seeing in plain words. PAWai asks follow-up questions and ranks what might be going on.</p>
            </div>
            <div className="feat" data-r data-d="1">
              <div className="ic"><Icon name="gauge" /></div>
              <h3>A clear urgency level</h3>
              <p>Every conversation ends with one of four levels: routine, same-day, urgent or emergency. You know what to do next, not only what it might be.</p>
            </div>
            <div className="feat" data-r data-d="2" id="health-timeline">
              <div className="ic"><Icon name="record" /></div>
              <h3>A record that builds over time</h3>
              <p>Log weight, medicines and vaccinations as you go. Each conversation adds to the same record, so the notes stop being scattered.</p>
            </div>
            <div className="feat feat--wide" data-r data-d="1">
              <div>
                <p className="ey" style={{ marginBottom: 12 }}>Dogs and cats first</p>
                <h3>Made for the pets who share your home</h3>
                <p>PAWai starts with dogs and cats, the pets it knows best. Other species come later.</p>
                <div className="chips">
                  <span>Dogs</span><span>Cats</span><span>More species later</span>
                </div>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 13 }}>
                <div className="subg"><div className="lb"><Icon name="clipboard" size={16} />Vet-ready summary</div><div className="dc">Walk into the appointment with the whole story in order.</div></div>
                <div className="subg"><div className="lb"><Icon name="shield" size={16} />Honest by design</div><div className="dc">PAWai organizes information; it never diagnoses. Medical decisions always belong to your veterinarian.</div></div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* HOW IT WORKS */}
      <section className="sec how" id="how" aria-labelledby="how-h2">
        <div className="wrap">
          <div className="sec__hd">
            <p className="ey" data-r>How it works</p>
            <h2 id="how-h2" data-r data-d="1">From worry to a plan in three steps</h2>
          </div>
          <div className="steps">
            <div className="step" data-r>
              <div className="step__n" aria-hidden="true">1</div>
              <h3>Say what you&apos;re seeing</h3>
              <p>Describe it the way you&apos;d tell a friend. PAWai asks the follow-up questions, with no medical jargon.</p>
            </div>
            <div className="step" data-r data-d="1">
              <div className="step__n" aria-hidden="true">2</div>
              <h3>Get an urgency level</h3>
              <p>As you answer, PAWai keeps track of what matters and tells you how urgent it looks.</p>
              <UrgencyScale level="routine" compact />
            </div>
            <div className="step" data-r data-d="2">
              <div className="step__n" aria-hidden="true">3</div>
              <h3>Know your next move</h3>
              <p>Care at home, keep watching, or see a vet. Either way you have a summary of the whole conversation for the appointment.</p>
            </div>
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="cta" aria-labelledby="cta-h2">
        <div className="wrap">
          <div className="cta__card" data-r>
            <h2 id="cta-h2">
              Next time something seems off, start here
            </h2>
            <p>Free in early access. No account or card needed.</p>
            <div className="btns">
              <HomeCta />
              <Link href="/demo" className="btn btn--ghost btn--lg">See the demo</Link>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
