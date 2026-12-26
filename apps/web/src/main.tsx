import type { PublicUser } from '@gbemi/validation';
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link, Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import { api } from './api';
import './index.css';
import { Admin } from './pages/Admin';
import { Driver } from './pages/Driver';
import { Bookings } from './pages/Bookings';
import { Rides } from './pages/Rides';
import { Trips } from './pages/Trips';
import { Reviews } from './pages/Reviews';
import { Login } from './pages/Login';
import { Register } from './pages/Register';
import { Verify } from './pages/Verify';
import { Card } from './ui';

function App() {
  const [user, setUser] = useState<PublicUser | null | undefined>(undefined);
  const [error, setError] = useState('');
  const navigate = useNavigate();

  useEffect(() => {
    api.restore().then(setUser, (e: Error) => setError(e.message));
  }, []);

  if (error) return <Card title="Something went wrong"><p>{error}</p></Card>;
  if (user === undefined) return <Card title="Loading…">{null}</Card>;

  if (!user) {
    return (
      <Routes>
        <Route path="/login" element={<Login onUser={setUser} />} />
        <Route path="/register" element={<Register onUser={setUser} />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    );
  }
  if (!user.emailVerified || !user.phoneVerified) return <Verify user={user} onUser={setUser} />;

  const isAdmin = user.roles.includes('PLATFORM_ADMIN');

  const canReview = isAdmin || user.roles.includes('VERIFICATION_OFFICER');

  const home = (
    <Card title={`Welcome, ${user.fullName}`}>
      <p className="mb-4">Your email and phone are verified.</p>
      <p className="mb-4">
        <Link className="text-emerald-700 underline" to="/rides">Find a ride</Link>
      </p>
      <p className="mb-4">
        <Link className="text-emerald-700 underline" to="/bookings">My bookings</Link>
      </p>
      <p className="mb-4">
        <Link className="text-emerald-700 underline" to="/drive">Drive with Gbèmí</Link>
      </p>
      <p className="mb-4">
        <Link className="text-emerald-700 underline" to="/trips">My trips (drivers)</Link>
      </p>
      {canReview && (
        <p className="mb-4">
          <Link className="text-emerald-700 underline" to="/reviews">Review drivers</Link>
        </p>
      )}
      {isAdmin && (
        <p className="mb-4">
          <Link className="text-emerald-700 underline" to="/admin">Manage routes and fares</Link>
        </p>
      )}
      <button
        className="rounded-lg border border-stone-300 px-4 py-2"
        onClick={() => api.logout().then(() => { setUser(null); navigate('/login'); }, (e: Error) => setError(e.message))}
      >
        Sign out
      </button>
    </Card>
  );

  return (
    <Routes>
      {isAdmin && <Route path="/admin" element={<Admin />} />}
      {canReview && <Route path="/reviews" element={<Reviews />} />}
      <Route path="/drive" element={<Driver />} />
      <Route path="/trips" element={<Trips />} />
      <Route path="/rides" element={<Rides />} />
      <Route path="/bookings" element={<Bookings />} />
      <Route path="*" element={home} />
    </Routes>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
);
