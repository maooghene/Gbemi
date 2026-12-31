import type { PublicUser } from '@gbemi/validation';
import { Link } from 'react-router-dom';
import { Logo } from '../Logo';
import { RoadMap } from '../RoadMap';

export function Home({ user, onSignOut }: { user: PublicUser; onSignOut: () => void }) {
  const isAdmin = user.roles.includes('PLATFORM_ADMIN');
  const tiles = [
    ['/safety', 'Safety and SOS', 'Emergency button, contacts and reports'],
    ['/fleet', 'Fleet', 'Run several vehicles, or join a fleet'],
    ['/bookings', 'My bookings', 'Your seats and boarding PINs'],
    ['/drive', 'Drive with Gbèmí', 'Your vehicle and documents'],
    ['/trips', 'My trips (drivers)', 'Publish trips and see passengers'],
    ...(isAdmin || user.roles.includes('VERIFICATION_OFFICER') ? [['/reviews', 'Review drivers', 'Applications waiting for you']] : []),
    ...(isAdmin ? [['/admin', 'Manage routes and fares', 'Routes, prices and booking rules']] : []),
  ] as [string, string, string][];

  return (
    <div className="mx-auto max-w-3xl px-5 pb-12">
      <header className="flex items-center justify-between py-5">
        <Logo />
        <button className="btn-quiet" onClick={onSignOut}>Sign out</button>
      </header>
      <section className="overflow-hidden rounded-3xl border border-line bg-panel p-6">
        <p className="text-muted">Welcome, {user.fullName.split(' ')[0]}</p>
        <h1 className="font-display text-3xl font-medium">Where are you going?</h1>
        <RoadMap className="mx-auto mt-2 w-full max-w-md" />
        <Link className="btn mt-4 w-full" to="/rides">Find a ride</Link>
      </section>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {tiles.map(([to, title, text]) => (
          <Link key={to} to={to} aria-label={title} className="rounded-2xl border border-line bg-panel p-5 transition hover:border-sun">
            <span className="flex items-center justify-between font-bold">
              {title} <span aria-hidden className="text-sun">→</span>
            </span>
            <span className="mt-1 block text-sm text-muted">{text}</span>
          </Link>
        ))}
      </div>
    </div>
  );
}
