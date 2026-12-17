import type { Metadata } from 'next';
import DemoCinema from '@/components/demo/DemoCinema';
import PlanTour from '@/components/demo/PlanTour';
import DemoCta from '@/components/DemoCta';

export const metadata: Metadata = {
  title: 'PAWai interactive demo',
  description:
    'Walk through PAWai with one dog: the free urgency check, summary and record, then what PAWai Plus adds, from sending the record to your vet to travel paperwork.',
  alternates: { canonical: '/demo' },
};

export default function DemoPage() {
  return (
    <>
      <section className="hero" aria-labelledby="demo-hero-h1" style={{ paddingBottom: 40 }}>
        <div className="wrap" style={{ maxWidth: 820 }}>
          <p className="ey" data-r>Demo · one dog, seven moments</p>
          <h1 id="demo-hero-h1" data-r data-d="1" style={{ fontSize: 'clamp(2.2rem,4.5vw,3.6rem)' }}>
            Bella is scratching her ear. Here&apos;s everything PAWai does next.
          </h1>
          <p className="hero__lead" data-r data-d="2">
            The first three moments are free. The rest come with PAWai Plus. Tap any moment, change the answers, and see what you would get.
          </p>
        </div>
      </section>

      <section className="sec" aria-label="PAWai demo by plan" style={{ paddingTop: 0 }}>
        <div className="wrap">
          <PlanTour />
        </div>
      </section>

      <section className="sec" aria-labelledby="demo-stories-h2">
        <div className="wrap">
          <div className="sec__hd">
            <h2 id="demo-stories-h2" data-r>Watch three full conversations</h2>
            <p data-r data-d="1">Luna, Milo and Max: the questions PAWai asks and how the urgency changes. For education only. PAWai never diagnoses or prescribes.</p>
          </div>
          <DemoCinema />
        </div>
      </section>

      <section className="cta" aria-labelledby="demo-cta-h2">
        <div className="wrap">
          <div className="cta__card" data-r>
            <h2 id="demo-cta-h2">Try it with your own pet</h2>
            <p>The urgency check, summary and record are free, with no card. Plus is on a waitlist.</p>
            <div className="btns">
              <DemoCta />
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
