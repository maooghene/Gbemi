import { useState, type FormEvent, type InputHTMLAttributes, type ReactNode } from 'react';
import { Logo } from './Logo';

export function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="mx-auto max-w-md px-5 py-10">
      <Logo />
      <div className="mt-8 rounded-3xl border border-line bg-panel p-6">
        <h1 className="mb-6 font-display text-3xl font-medium">{title}</h1>
        {children}
      </div>
    </main>
  );
}

export function Field({ label, ...input }: { label: string } & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="mb-4 block text-sm font-medium">
      {label}
      <input className="input" required {...input} />
    </label>
  );
}

/** A form that shows the error and blocks double submits. */
export function Form({ action, submit, children }: { action: (data: Record<string, string>) => Promise<void>; submit: string; children: ReactNode }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
    setBusy(true);
    setError('');
    try {
      await action(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit}>
      {children}
      {error && <p role="alert" className="mb-3 text-sm text-danger">{error}</p>}
      <button disabled={busy} className="btn w-full">
        {busy ? 'Please wait…' : submit}
      </button>
    </form>
  );
}
