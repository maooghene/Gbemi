import { documentLabels, documentTypes, type DocumentType, type ReviewInput, type ReviewItem } from '@gbemi/validation';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';

function Application({ item, onDone }: { item: ReviewItem; onDone: () => void }) {
  const [pictures, setPictures] = useState<Partial<Record<DocumentType, string>>>({});
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function run(task: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await task();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong');
    } finally {
      setBusy(false);
    }
  }
  const view = (type: DocumentType) =>
    run(async () => {
      const file = await api.reviews.document(item.userId, type);
      setPictures((p) => ({ ...p, [type]: `data:${file.mimeType};base64,${file.base64}` }));
    });
  const decide = (decision: ReviewInput['decision']) =>
    run(async () => {
      await api.reviews.decide(item.userId, { decision, note });
      onDone();
    });
  const button = 'rounded-2xl px-3 py-2 text-sm font-semibold disabled:opacity-60';

  return (
    <article className="mb-4 rounded-2xl border border-line bg-panel p-4">
      <h2 className="font-semibold">{item.fullName}</h2>
      <p className="text-sm">{item.phone} · {item.email}</p>
      <p className="text-sm">{item.colour} {item.vehicleMake} {item.vehicleModel}, {item.plate}, {item.seats} seats</p>
      <p className="mb-3 text-sm">Identity check: {item.identitySimulated ? 'SIMULATED, not real' : 'passed'}</p>
      {documentTypes.map((type) => (
        <div key={type} className="mb-2">
          <button className="text-sm text-sun underline" disabled={busy} onClick={() => view(type)}>
            View {documentLabels[type]} (expires {item.documents.find((d) => d.type === type)?.expiresOn})
          </button>
          {pictures[type] && <img className="mt-2 max-h-96 rounded" src={pictures[type]} alt={documentLabels[type]} />}
        </div>
      ))}
      <p className="mt-3 mb-2 text-sm">Check that it is a commercial vehicle and the details match the papers.</p>
      <label className="block text-sm font-medium">
        Note to driver (needed unless approving)
        <textarea className="input" value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      {error && <p role="alert" className="my-2 text-sm text-danger">{error}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <button className={`${button} bg-sun text-night`} disabled={busy} onClick={() => decide('APPROVE')}>Approve</button>
        <button className={`${button} border border-line`} disabled={busy} onClick={() => decide('REQUEST_CHANGES')}>Ask for changes</button>
        <button className={`${button} border border-danger text-danger`} disabled={busy} onClick={() => decide('REJECT')}>Reject</button>
      </div>
    </article>
  );
}

export function Reviews() {
  const [items, setItems] = useState<ReviewItem[]>();
  const [error, setError] = useState('');
  const load = useCallback(() => {
    api.reviews.list().then(setItems, (e: Error) => setError(e.message));
  }, []);
  useEffect(load, [load]);

  return (
    <main className="mx-auto max-w-xl px-4 py-8">
      <Link className="text-sm text-sun underline" to="/">← Home</Link>
      <h1 className="my-4 font-display text-3xl font-medium">Driver reviews</h1>
      {error && <p role="alert" className="mb-4 text-sm text-danger">{error}</p>}
      {items?.length === 0 && <p>Nothing is waiting for review.</p>}
      {items?.map((item) => <Application key={item.userId} item={item} onDone={load} />)}
    </main>
  );
}
