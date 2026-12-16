import type { Metadata } from 'next';
import DemoCinema from '@/components/demo/DemoCinema';
import DemoCta from '@/components/DemoCta';
import Icon from '@/components/Icon';

export const metadata: Metadata = {
  title: 'PAWai interactive demo',
  description:
    'See how PAWai reads urgency, history and evidence, then prepares a record for the clinic. Three care stories: Luna, Milo and Max.',
  alternates: { canonical: '/demo' },
};

export default function DemoPage() {
  return (
    <>
      <section className="hero" aria-labelledby="demo-hero-h1" style={{ paddingBottom: 56 }}>
        <div className="wrap" style={{ textAlign: 'center', maxWidth: 760, margin: '0 auto' }}>
          <p className="ey" data-r>Interactive demo</p>
          <h1 id="demo-hero-h1" data-r data-d="1" style={{ fontSize: 'clamp(2.2rem,4.5vw,3.6rem)' }}>
            See how PAWai reads urgency, history, and evidence
          </h1>
          <p className="hero__lead" data-r data-d="2" style={{ margin: '0 auto' }}>
            Three short stories show the questions it asks, how the urgency level changes, and the record it prepares for the clinic.
            For education only. PAWai never diagnoses or prescribes.
          </p>
        </div>
      </section>

      <section className="sec" aria-label="PAWai cinema demo" style={{ paddingTop: 0 }}>
        <div className="wrap">
          <DemoCinema />
        </div>
      </section>

      <section className="sec how" aria-labelledby="demo-feat-h2">
        <div className="wrap">
          <div className="sec__hd">
            <h2 id="demo-feat-h2" data-r>
              What happens in every conversation
            </h2>
          </div>
          <div className="feats">
            <div className="feat" data-r>
              <div className="ic"><Icon name="search" /></div>
              <h3>Asks follow-up questions</h3>
              <p>
                Each question depends on the last answer, so a limp and an upset stomach lead to
                different questions.
              </p>
            </div>
            <div className="feat" data-r data-d="1">
              <div className="ic"><Icon name="gauge" /></div>
              <h3>Flags urgency signals</h3>
              <p>
                PAWai watches for warning signs as you answer and updates the urgency level as it
                learns more.
              </p>
            </div>
            <div className="feat" data-r data-d="2">
              <div className="ic"><Icon name="clipboard" /></div>
              <h3>Prepares the vet before the visit</h3>
              <p>A summary you can bring to the appointment, with history and notes in order.</p>
            </div>
          </div>
        </div>
      </section>

      <section className="cta" aria-labelledby="demo-cta-h2">
        <div className="wrap">
          <div className="cta__card" data-r>
            <h2 id="demo-cta-h2">Ready to try it with your own pet?</h2>
            <p>PAWai is more useful once it knows your pet. Free, no card needed.</p>
            <div className="btns">
              <DemoCta />
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
