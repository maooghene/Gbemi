import type { Contact, PanicAlert } from '@gbemi/validation';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { whereAmI } from '../location';
import { Field, Form } from '../ui';

export function Safety() {
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [alert, setAlert] = useState<PanicAlert | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [reported, setReported] = useState(false);
  const fail = (e: unknown) => setError(e instanceof Error ? e.message : 'Something went wrong');

  useEffect(() => {
    api.safety.contacts().then(setContacts, fail);
    api.safety.current().then(setAlert, fail);
  }, []);

  // Keep the shared page up to date while this screen is open.
  useEffect(() => {
    if (!alert) return;
    const timer = setInterval(async () => {
      const at = await whereAmI();
      if (at.latitude !== undefined) await api.safety.locate(alert.id, at).catch(() => {});
    }, 30_000);
    return () => clearInterval(timer);
  }, [alert]);

  async function panic() {
    if (!confirm('Send an emergency alert?')) return;
    setBusy(true);
    setError('');
    try {
      // Send at once, then add the location when the browser finds it.
      const sent = await api.safety.panic({});
      setAlert(sent);
      const at = await whereAmI();
      if (at.latitude !== undefined) await api.safety.locate(sent.id, at);
    } catch (e) {
      fail(e);
    }
    setBusy(false);
  }

  return (
    <main className="mx-auto max-w-xl px-4 py-8">
      <Link className="text-sm text-sun underline" to="/">← Home</Link>
      <h1 className="my-4 font-display text-3xl font-medium">Safety</h1>

      <a className="btn-quiet mb-3 w-full" href="tel:112">Call 112</a>
      <button className="w-full rounded-3xl bg-danger py-8 text-2xl font-bold text-night disabled:opacity-60" disabled={busy} onClick={panic}>
        SOS: send alert
      </button>
      <p className="mt-2 text-sm text-muted">This alerts people. It cannot send help by itself. In danger, call 112.</p>
      {error && <p role="alert" className="mt-3 text-danger">{error}. Call 112.</p>}

      {alert && (
        <section role="status" className="mt-4 rounded-2xl border-2 border-danger p-4">
          <p className="font-bold">Your alert is recorded for the Gbèmí team.</p>
          {alert.smsSent ? (
            <p>Your contacts have been sent a text.</p>
          ) : (
            <p className="font-bold text-danger">
              {alert.contacts ? 'No text has been sent to your contacts. Call them yourself.' : 'You have no emergency contacts, so no one else was told.'}
            </p>
          )}
          <p className="mt-2 break-all">Link to send them: <a className="text-sun underline" href={alert.path}>{window.location.origin + alert.path}</a></p>
          <p className="mt-2 text-sm">Keep this page open so your location stays up to date.</p>
          <button className="btn mt-3" onClick={() => api.safety.safe(alert.id).then(() => setAlert(null), fail)}>I am safe now</button>
        </section>
      )}

      <h2 className="mt-8 mb-2 text-lg font-bold">Emergency contacts</h2>
      {contacts.map((c) => (
        <p key={c.id} className="mb-2 flex justify-between">
          <span>{c.name}, {c.phone}</span>
          <button className="text-danger underline" onClick={() => api.safety.removeContact(c.id).then(setContacts, fail)}>Remove</button>
        </p>
      ))}
      {contacts.length < 3 && (
        <Form key={contacts.length} submit="Add contact" action={async (d) => setContacts(await api.safety.addContact({ name: d.name!, phone: d.phone! }))}>
          <Field label="Name" name="name" />
          <Field label="Phone" name="phone" type="tel" />
        </Form>
      )}

      <h2 className="mt-8 mb-2 text-lg font-bold">Report a problem</h2>
      <p className="mb-2 text-sm text-muted">For things that can wait, such as bad driving or behaviour.</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const form = e.currentTarget;
          setReported(false);
          setError('');
          api.safety.report(String(new FormData(form).get('note'))).then(() => {
            form.reset();
            setReported(true);
          }, fail);
        }}
      >
        <textarea className="input mb-3" name="note" aria-label="What happened" minLength={10} required />
        <button className="btn-quiet w-full">Send report</button>
      </form>
      {reported && <p role="status" className="mt-2">Report sent to the Gbèmí team.</p>}
    </main>
  );
}
