// The signature element: PAWai's four urgency levels as one small instrument.
// Used only where the urgency read itself is the subject (the summary in the
// hero, step 2 of how it works, the demo triage panel).
export const URGENCY_LEVELS = [
  { id: 'routine', label: 'Routine' },
  { id: 'sameday', label: 'Same-day' },
  { id: 'urgent', label: 'Urgent' },
  { id: 'emergency', label: 'Emergency' },
] as const;

export type UrgencyId = (typeof URGENCY_LEVELS)[number]['id'];

export default function UrgencyScale({ level, compact = false }: { level: UrgencyId; compact?: boolean }) {
  const active = URGENCY_LEVELS.findIndex((l) => l.id === level);
  return (
    <div
      className={`urg${compact ? ' urg--compact' : ''}`}
      role="img"
      aria-label={`Urgency: ${URGENCY_LEVELS[active].label}, level ${active + 1} of 4`}
    >
      <div className="urg__bar">
        {URGENCY_LEVELS.map((l, i) => (
          <span key={l.id} className={`urg__seg urg__seg--${l.id}${i === active ? ' is-on' : ''}`} />
        ))}
      </div>
      {!compact && (
        <div className="urg__labels" aria-hidden="true">
          {URGENCY_LEVELS.map((l, i) => (
            <span key={l.id} className={i === active ? 'is-on' : undefined}>{l.label}</span>
          ))}
        </div>
      )}
    </div>
  );
}
