import { Link } from 'react-router-dom';
import { Logo } from '../Logo';
import { RoadMap } from '../RoadMap';

const steps = [
  ['Find your ride', 'Search by where you are, where you are going and the day. Compare every driver’s fare.'],
  ['Hold your seat', 'Pay a small booking fee to confirm. Pay the driver the rest when you meet.'],
  ['Board with your PIN', 'Join at the start or along the way, and get down where your booking ends.'],
];

export function Landing() {
  return (
    <div className="mx-auto max-w-6xl px-5">
      <header className="flex items-center justify-between py-5">
        <Logo />
        <nav className="flex items-center gap-4">
          <Link className="font-medium hover:text-sun" to="/login">Sign in</Link>
          <Link className="btn" to="/register">Get started</Link>
        </nav>
      </header>
      <main>
        <section className="grid items-center gap-10 py-10 md:grid-cols-2 md:py-20">
          <div>
            <h1 className="font-display text-4xl leading-tight font-medium sm:text-6xl">
              Your seat is waiting on the road ahead.
            </h1>
            <p className="mt-5 max-w-md text-lg text-muted">
              Gbèmí matches travellers with drivers going the same way, between cities.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link className="btn" to="/register">Find a ride</Link>
              <Link className="btn-quiet" to="/register">Drive with us</Link>
            </div>
          </div>
          <RoadMap className="w-full" />
        </section>
        <section className="grid gap-4 pb-16 md:grid-cols-3">
          {steps.map(([title, text], i) => (
            <article key={title} className="rounded-2xl border border-line bg-panel p-6">
              <p className="font-display text-3xl text-sun">{i + 1}</p>
              <h2 className="mt-3 text-lg font-bold">{title}</h2>
              <p className="mt-2 text-muted">{text}</p>
            </article>
          ))}
        </section>
      </main>
      <footer className="border-t border-line py-6 text-sm text-muted">Every driver is reviewed before publishing a trip.</footer>
    </div>
  );
}
