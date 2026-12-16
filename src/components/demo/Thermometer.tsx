'use client';

import { TIER_META, type Tier } from '@/lib/careJourney';
import UrgencyScale from '@/components/UrgencyScale';

// The demo's triage panel shows the same four-step urgency scale as the
// summary on the home page. `reduceMotion` is still accepted from the caller;
// the scale has no animation to reduce.

export default function Thermometer({
  tier,
}: {
  tier: Tier;
  reduceMotion: boolean;
}) {
  return (
    <div className="cinema-thermo" role="status" aria-live="polite" aria-atomic="true">
      <div className="cinema-thermo__hd">
        <span className="cinema-thermo__title">Urgency</span>
        <span className={`cinema-thermo__badge cinema-thermo__badge--${tier}`}>
          {TIER_META[tier].short}
        </span>
      </div>
      <UrgencyScale level={tier} compact />
      <p className="cinema-thermo__sr">
        Urgency now: {TIER_META[tier].label}
      </p>
    </div>
  );
}
