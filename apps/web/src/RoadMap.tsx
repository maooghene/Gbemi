/** Our own drawing of the corridor: a car picking its way from Lagos to Ibadan through Sagamu. */
const route = 'M28 185 C90 190 110 112 180 112 C250 112 270 40 332 40';
const still = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export function RoadMap({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 360 220" className={className} role="img" aria-label="A car travelling from Lagos through Sagamu to Ibadan">
      <g fill="none" stroke="var(--color-road)" strokeLinecap="round" opacity="0.45">
        <path d="M-10 70 C80 50 140 60 180 112 S260 200 372 190" strokeWidth="7" />
        <path d="M150 -10 C150 70 210 140 200 232" strokeWidth="4" />
        <circle cx="158" cy="92" r="20" strokeWidth="3" />
        <circle cx="204" cy="132" r="20" strokeWidth="3" />
      </g>
      <path d={route} fill="none" stroke="var(--color-road)" strokeWidth="12" strokeLinecap="round" />
      <path d={route} fill="none" stroke="var(--color-sun)" strokeWidth="5" strokeLinecap="round" pathLength="1" strokeDasharray="1" strokeDashoffset={still ? 0 : 1}>
        {!still && <animate attributeName="stroke-dashoffset" values="1;0;0" keyTimes="0;0.85;1" dur="7s" repeatCount="indefinite" />}
      </path>
      {[
        ['Lagos', 28, 185, 24],
        ['Sagamu', 180, 112, -18],
        ['Ibadan', 332, 40, 26],
      ].map(([name, x, y, dy]) => (
        <g key={name}>
          <circle cx={x} cy={y} r="7" fill="var(--color-night)" stroke="var(--color-cream)" strokeWidth="3" />
          <text x={x} y={Number(y) + Number(dy)} textAnchor="middle" fill="var(--color-cream)" fontSize="13" fontWeight="600">{name}</text>
        </g>
      ))}
      <g transform={still ? 'translate(180 112)' : undefined}>
        <rect x="-13" y="-7.5" width="26" height="15" rx="6" fill="var(--color-cream)" />
        <rect x="1" y="-5.5" width="6" height="11" rx="2" fill="var(--color-night)" />
        {!still && (
          <animateMotion path={route} rotate="auto" dur="7s" repeatCount="indefinite" keyPoints="0;1;1" keyTimes="0;0.85;1" calcMode="linear" />
        )}
      </g>
    </svg>
  );
}
