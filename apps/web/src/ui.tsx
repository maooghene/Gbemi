import { useState, type FormEvent, type InputHTMLAttributes, type ReactNode } from 'react';

export function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="mx-auto max-w-sm px-4 py-10">
      <p className="text-sm font-semibold text-emerald-700">Gbèmí</p>
      <h1 className="mb-6 text-2xl font-bold">{title}</h1>
      {children}
    </main>
  );
}

export function Field({ label, ...input }: { label: string } & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="mb-4 block text-sm font-medium">
      {label}
      <input className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-base" required {...input} />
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
      {error && <p role="alert" className="mb-3 text-sm text-red-700">{error}</p>}
      <button disabled={busy} className="w-full rounded-lg bg-emerald-700 py-2.5 font-semibold text-white disabled:opacity-60">
        {busy ? 'Please wait…' : submit}
      </button>
    </form>
  );
}
