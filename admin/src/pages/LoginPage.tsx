import { useState, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuthStore } from '../stores/auth';
import { Eye, EyeOff, AlertCircle, ArrowRight } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';

export function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const login = useAuthStore((s) => s.login);
  const navigate = useNavigate();
  const passwordRef = useRef<HTMLInputElement>(null);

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
    <div
      className="min-h-screen flex"
      style={{ background: 'linear-gradient(135deg, #b0276e 0%, #c4246a 25%, #9b45c7 50%, #1ab5c4 80%, #d43a78 100%)' }}
    >
      {/* ═══ LEFT — Logo & branding ═══ */}
      <div className="hidden lg:flex lg:w-1/2 relative items-center justify-center flex-col">
        {/* Subtle orbs */}
        <div className="absolute inset-0 overflow-hidden pointer-events-none">
          <div className="absolute -top-32 -left-32 w-[500px] h-[500px] rounded-full" style={{ background: 'radial-gradient(circle, rgba(194,24,91,0.3), transparent 60%)' }} />
          <div className="absolute top-20 right-0 w-[400px] h-[400px] rounded-full" style={{ background: 'radial-gradient(circle, rgba(0,150,220,0.35), transparent 55%)' }} />
          <div className="absolute bottom-10 left-1/4 w-[350px] h-[350px] rounded-full" style={{ background: 'radial-gradient(circle, rgba(156,39,176,0.25), transparent 55%)' }} />
        </div>

        <motion.div
          className="relative z-10 flex flex-col items-center"
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.6 }}
        >
          <img
            src="/wipro-logo.png"
            alt="Wipro"
            className="w-72 mb-8 drop-shadow-2xl"
            style={{ filter: 'brightness(1.15) drop-shadow(0 8px 24px rgba(0,0,0,0.2))' }}
          />
          <p className="text-white/50 tracking-wide text-center mt-4" style={{ fontSize: '24px', lineHeight: '1.4' }}>
            Museum Content<br />Management System
          </p>
        </motion.div>

      </div>

      {/* ═══ RIGHT — Login form ═══ */}
      <div className="flex-1 flex items-center justify-center relative">
        <div
          className="absolute inset-0 lg:rounded-l-[48px]"
          style={{ background: 'rgba(253, 250, 245, 0.97)' }}
        />

        <motion.div
          className="w-full max-w-lg px-12 relative z-10"
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, delay: 0.15 }}
        >
          {/* Mobile logo */}
          <div className="flex lg:hidden items-center gap-3 mb-10">
            <img src="/wipro-logo.png" alt="Wipro" className="h-10" />
          </div>

          <h2 className="font-bold mb-2" style={{ color: '#2a2520', fontSize: '36px' }}>Login</h2>
          <p className="mb-10" style={{ color: '#a89e8f', fontSize: '20px' }}>Sign in to continue to CMS</p>

          <form onSubmit={handleSubmit} className="space-y-7">
            {/* Username */}
            <div>
              <label className="block font-semibold mb-2" style={{ color: '#594f43', fontSize: '18px' }}>Username</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                className="w-full rounded-xl border-2 px-5 py-4 focus:outline-none focus:ring-2 transition-all"
                style={{ borderColor: '#f0ebe3', background: '#f8f5f0', color: '#2a2520', fontSize: '18px' }}
                onFocus={(e) => { e.target.style.borderColor = '#c2185b'; e.target.style.background = '#fff'; }}
                onBlur={(e) => { e.target.style.borderColor = '#f0ebe3'; e.target.style.background = '#f8f5f0'; }}
                placeholder="Enter your username"
              />
            </div>

            {/* Password */}
            <div>
              <label className="block font-semibold mb-2" style={{ color: '#594f43', fontSize: '18px' }}>Password</label>
              <div className="relative">
                <input
                  ref={passwordRef}
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  className="w-full rounded-xl border-2 px-5 py-4 pr-12 focus:outline-none focus:ring-2 transition-all"
                  style={{ borderColor: '#f0ebe3', background: '#f8f5f0', color: '#2a2520', fontSize: '18px' }}
                  onFocus={(e) => { e.target.style.borderColor = '#c2185b'; e.target.style.background = '#fff'; }}
                  onBlur={(e) => { e.target.style.borderColor = '#f0ebe3'; e.target.style.background = '#f8f5f0'; }}
                  placeholder="Enter your password"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-4 top-1/2 -translate-y-1/2 transition-colors"
                  style={{ color: '#a89e8f' }}
                  tabIndex={-1}
                >
                  {showPassword ? <EyeOff size={20} /> : <Eye size={20} />}
                </button>
              </div>
            </div>

            {/* Error */}
            <AnimatePresence>
              {error && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  className="overflow-hidden"
                >
                  <div className="flex items-center gap-2 rounded-lg px-4 py-3 bg-red-50 border border-red-200 text-red-600" style={{ fontSize: '16px' }}>
                    <AlertCircle size={18} className="shrink-0" />
                    <span>{error}</span>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Button */}
            <button
              type="submit"
              disabled={loading}
              className="w-full flex items-center justify-center gap-2 rounded-xl font-semibold text-white py-4.5 transition-all focus:outline-none focus:ring-2 focus:ring-pink-300 disabled:opacity-50 cursor-pointer group"
              style={{
                background: 'linear-gradient(135deg, #c2185b, #9c27b0)',
                boxShadow: '0 4px 20px rgba(194, 24, 91, 0.3)',
                fontSize: '20px',
                padding: '18px',
              }}
            >
              {loading ? (
                <div className="h-5 w-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
              ) : (
                <>
                  Login to CMS
                  <ArrowRight size={20} className="transition-transform group-hover:translate-x-0.5" />
                </>
              )}
            </button>
          </form>

          <p className="text-center mt-12" style={{ color: '#ddd5c8', fontSize: '14px' }}>
            Wipro Museum CMS &middot; Secure Access
          </p>
        </motion.div>
      </div>
    </div>
  );
}
