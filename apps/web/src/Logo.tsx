import { Link } from 'react-router-dom';

export function Logo() {
  return (
    <Link to="/" className="inline-flex items-center gap-2 font-display text-2xl font-semibold text-cream">
      <span aria-hidden className="inline-block h-3 w-3 rounded-full bg-sun ring-4 ring-sun/25" />
      Gbèmí
    </Link>
  );
}
