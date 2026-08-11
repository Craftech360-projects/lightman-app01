import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuthStore } from '../stores/auth';
import { useToastStore } from '../stores/toast';
import { Button } from '../components/ui/Button';
import { Field } from '../components/ui/Controls';

export function ChangePasswordPage() {
  const navigate = useNavigate();
  const { token, logout, setToken } = useAuthStore();
  const addToast = useToastStore((s) => s.addToast);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (newPassword.length < 8) {
      setError('New password must be at least 8 characters');
      return;
    }

    if (newPassword !== confirmPassword) {
      setError('Passwords do not match');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/auth/change-password', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          current_password: currentPassword,
          new_password: newPassword,
        }),
      });

      const json = await res.json();

      if (!res.ok || !json.success) {
        throw new Error(json.error || 'Failed to change password');
      }

      const { token: newToken, user } = json.data;
      setToken(newToken, user);
      addToast('success', 'Password changed successfully');
      navigate('/', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to change password');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="min-h-screen flex items-center justify-center"
      style={{ background: 'var(--surface-1)', padding: 24 }}
    >
      <div style={{ width: 360, maxWidth: '100%' }}>
        <div style={{ textAlign: 'center', marginBottom: 24 }}>
          <span className="logo-plate">
            <img src="/wipro-logo.png" alt="Wipro" style={{ height: 30, width: 'auto' }} />
          </span>
        </div>

        <div className="card" style={{ padding: 24 }}>
          <h1>Change Password</h1>
          <p className="t2" style={{ marginTop: 4, marginBottom: 20 }}>
            You must change your password before continuing.
          </p>

          <form onSubmit={handleSubmit} className="grid" style={{ gap: 12 }}>
            <Field label="Current Password">
              <input
                className="input"
                type="password"
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                required
                autoFocus
              />
            </Field>

            <Field label="New Password">
              <input
                className="input"
                type="password"
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                required
                minLength={8}
              />
            </Field>

            <Field label="Confirm New Password">
              <input
                className="input"
                type="password"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
                minLength={8}
              />
            </Field>

            {error && (
              <div className="sm" role="alert" style={{ color: 'var(--bad)' }}>
                {error}
              </div>
            )}

            <Button
              type="submit"
              loading={loading}
              disabled={loading}
              style={{ justifyContent: 'center', marginTop: 2 }}
            >
              Change Password
            </Button>

            <button
              type="button"
              onClick={logout}
              className="btn"
              style={{
                justifyContent: 'center',
                border: 'none',
                background: 'transparent',
                color: 'var(--text-2)',
              }}
            >
              Log out instead
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
