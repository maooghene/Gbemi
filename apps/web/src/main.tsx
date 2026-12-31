import type { PublicUser } from '@gbemi/validation';
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import { api } from './api';
import './index.css';
import { Admin } from './pages/Admin';
import { Driver } from './pages/Driver';
import { Bookings } from './pages/Bookings';
import { Rides } from './pages/Rides';
import { Trips } from './pages/Trips';
import { Reviews } from './pages/Reviews';
import { Fleet } from './pages/Fleet';
import { Safety } from './pages/Safety';
import { Track } from './pages/Track';
import { Home } from './pages/Home';
import { Landing } from './pages/Landing';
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
        <Route path="/" element={<Landing />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    );
  }
  if (!user.emailVerified || !user.phoneVerified) return <Verify user={user} onUser={setUser} />;

  const isAdmin = user.roles.includes('PLATFORM_ADMIN');

  const canReview = isAdmin || user.roles.includes('VERIFICATION_OFFICER');

  const signOut = () =>
    api.logout().then(
      () => {
        setUser(null);
        navigate('/');
      },
      (e: Error) => setError(e.message),
    );
  const home = <Home user={user} onSignOut={signOut} />;

  return (
    <Routes>
      {isAdmin && <Route path="/admin" element={<Admin />} />}
      {canReview && <Route path="/reviews" element={<Reviews />} />}
      <Route path="/drive" element={<Driver />} />
      <Route path="/trips" element={<Trips />} />
      <Route path="/rides" element={<Rides />} />
      <Route path="/bookings" element={<Bookings />} />
      <Route path="/safety" element={<Safety />} />
      <Route path="/fleet" element={<Fleet />} />
      <Route path="*" element={home} />
    </Routes>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <Routes>
        {/* Shared links open for anyone, signed in or not. */}
        <Route path="/track/:token" element={<Track />} />
        <Route path="*" element={<App />} />
      </Routes>
    </BrowserRouter>
  </StrictMode>,
);
