import type { PublicUser } from '@gbemi/validation';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { GoogleButton } from '../GoogleButton';
import { Card, Field, Form } from '../ui';

export function Login({ onUser }: { onUser: (user: PublicUser) => void }) {
  return (
    <Card title="Sign in">
      <GoogleButton onUser={onUser} />
      <Form submit="Sign in" action={async (d) => onUser(await api.login({ email: d.email!, password: d.password! }))}>
        <Field label="Email" name="email" type="email" autoComplete="email" />
        <Field label="Password" name="password" type="password" autoComplete="current-password" />
      </Form>
      <p className="mt-4 text-sm">
        New here? <Link className="text-sun underline" to="/register">Create an account</Link>
      </p>
    </Card>
  );
}
