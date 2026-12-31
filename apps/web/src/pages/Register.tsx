import type { PublicUser } from '@gbemi/validation';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { GoogleButton } from '../GoogleButton';
import { Card, Field, Form } from '../ui';

export function Register({ onUser }: { onUser: (user: PublicUser) => void }) {
  return (
    <Card title="Create your account">
      <GoogleButton onUser={onUser} />
      <Form
        submit="Create account"
        action={async (d) =>
          onUser(await api.register({ fullName: d.fullName!, email: d.email!, phone: d.phone!, password: d.password! }))
        }
      >
        <Field label="Full name" name="fullName" autoComplete="name" />
        <Field label="Email" name="email" type="email" autoComplete="email" />
        <Field label="Phone" name="phone" type="tel" autoComplete="tel" placeholder="0803 123 4567" />
        <Field label="Password (10 characters or more)" name="password" type="password" autoComplete="new-password" minLength={10} />
      </Form>
      <p className="mt-4 text-sm">
        Have an account? <Link className="text-sun underline" to="/login">Sign in</Link>
      </p>
    </Card>
  );
}
