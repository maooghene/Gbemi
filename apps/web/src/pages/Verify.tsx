import type { Channel, PublicUser } from '@gbemi/validation';
import { useState } from 'react';
import { api } from '../api';
import { Card, Field, Form } from '../ui';

export function Verify({ user, onUser }: { user: PublicUser; onUser: (user: PublicUser) => void }) {
  const channel: Channel = user.emailVerified ? 'phone' : 'email';
  const [note, setNote] = useState('');

  async function resend() {
    try {
      await api.resend(channel);
      setNote('A new code is on its way.');
    } catch (e) {
      setNote(e instanceof Error ? e.message : 'Could not send a code');
    }
  }

  return (
    <Card title={`Verify your ${channel}`}>
      <p className="mb-4 text-sm">Enter the 6-digit code for {channel === 'email' ? user.email : user.phone}.</p>
      <Form key={channel} submit="Verify" action={async (d) => { onUser(await api.verify(channel, d.code!)); setNote(''); }}>
        <Field label="Code" name="code" inputMode="numeric" pattern="\d{6}" maxLength={6} autoComplete="one-time-code" />
      </Form>
      <button className="mt-4 text-sm text-emerald-700 underline" onClick={resend}>Send a new code</button>
      {note && <p className="mt-2 text-sm">{note}</p>}
    </Card>
  );
}
