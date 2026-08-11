import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuthStore } from '../stores/auth';
import { Eye, EyeOff, ArrowRight } from 'lucide-react';
import { Field } from '../components/ui/Controls';

/**
 * Login — the one page every session starts on, and the only one besides
 * ReceptionEditor that renders outside MainLayout.
 *
 * The split-screen layout and the Wipro lockup are kept deliberately: branding
 * is preserved by instruction, so this is not Curato's 360px centred card. What
 * changed is everything around them — the five-stop magenta gradient, three
 * radial orbs, 27 hex literals and the two onFocus/onBlur handlers that wrote
 * hex straight into e.target.style are gone, replaced by tokens and `.input`,
 * whose :focus rule does the same job in CSS.
 */
export function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const login = useAuthStore((s) => s.login);
  const navigate = useNavigate();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await login(email, password);
      navigate('/');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex" style={{ background: 'var(--bg)' }}>
      {/* ═══ LEFT — brand panel ═══ */}
      <div
        className="hidden lg:flex lg:w-1/2 items-center justify-center flex-col"
        style={{ background: 'var(--surface-1)', borderRight: '1px solid var(--border)' }}
      >
        <span className="logo-plate" style={{ padding: '18px 22px' }}>
          <img src="/wipro-logo.png" alt="Wipro" style={{ width: 208, height: 'auto' }} />
        </span>
        <p className="t2" style={{ marginTop: 24, fontSize: 18, lineHeight: 1.5, textAlign: 'center' }}>
          Museum Content<br />Management System
        </p>
      </div>

      {/* ═══ RIGHT — sign-in form ═══ */}
      <div className="flex-1 flex items-center justify-center" style={{ padding: 24 }}>
        <div style={{ width: 360, maxWidth: '100%' }}>
          {/* Mobile lockup — the left panel is hidden below lg. The responsive
              class goes on a wrapper, NOT on .logo-plate: that class is
              unlayered and sets display:inline-flex, which would beat the
              layered `lg:hidden` utility and leave the logo visible at every
              width (the same cascade trap as .btn.mobile-menu-btn). */}
          <div className="lg:hidden" style={{ marginBottom: 28 }}>
            <span className="logo-plate">
              <img src="/wipro-logo.png" alt="Wipro" style={{ height: 34, width: 'auto' }} />
            </span>
          </div>

          <h1>Login</h1>
          <p className="t2" style={{ marginTop: 4, marginBottom: 22 }}>Sign in to continue to CMS</p>

          <form onSubmit={handleSubmit} className="grid" style={{ gap: 12 }}>
            <Field label="Username">
              <input
                className="input"
                type="email"
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                placeholder="Enter your username"
              />
            </Field>

            <Field label="Password">
              <span style={{ position: 'relative', display: 'block' }}>
                <input
                  className="input"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  placeholder="Enter your password"
                  style={{ paddingRight: 36 }}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  tabIndex={-1}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  style={{
                    position: 'absolute',
                    right: 8,
                    top: '50%',
                    transform: 'translateY(-50%)',
                    background: 'none',
                    border: 'none',
                    cursor: 'pointer',
                    color: 'var(--text-2)',
                    display: 'inline-flex',
                  }}
                >
                  {showPassword ? <EyeOff /> : <Eye />}
                </button>
              </span>
            </Field>

            {error && (
              <div className="sm" role="alert" style={{ color: 'var(--bad)' }}>
                {error}
              </div>
            )}

            <button
              type="submit"
              className="btn primary"
              disabled={loading}
              style={{ justifyContent: 'center', marginTop: 2 }}
            >
              {loading ? (
                <span className="spin" style={{ borderTopColor: 'var(--invert-text)' }} />
              ) : (
                <>
                  Login to CMS
                  <ArrowRight />
                </>
              )}
            </button>
          </form>

          <p className="xs t2" style={{ textAlign: 'center', marginTop: 28 }}>
            Wipro Museum CMS &middot; Secure Access
          </p>
        </div>
      </div>
    </div>
  );
}
