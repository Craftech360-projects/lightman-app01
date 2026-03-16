import { useState, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuthStore } from '../stores/auth';
import { Eye, EyeOff, Mail, Lock, AlertCircle, ArrowRight } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';

export function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [emailFocused, setEmailFocused] = useState(false);
  const [passwordFocused, setPasswordFocused] = useState(false);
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
    <div className="min-h-screen flex items-center justify-center px-4 relative overflow-hidden"
      style={{ backgroundColor: '#0f0a1e' }}
    >
      {/* Background gradient mesh */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        <motion.div
          className="absolute -top-40 -left-40 w-[500px] h-[500px] rounded-full"
          style={{ background: 'radial-gradient(circle, rgba(139, 92, 246, 0.25), transparent 65%)' }}
          animate={{ x: [0, 30, 0], y: [0, -20, 0] }}
          transition={{ duration: 8, repeat: Infinity, ease: 'easeInOut' }}
        />
        <motion.div
          className="absolute -bottom-52 -right-52 w-[600px] h-[600px] rounded-full"
          style={{ background: 'radial-gradient(circle, rgba(99, 102, 241, 0.2), transparent 65%)' }}
          animate={{ x: [0, -40, 0], y: [0, 30, 0] }}
          transition={{ duration: 10, repeat: Infinity, ease: 'easeInOut' }}
        />
        <motion.div
          className="absolute top-1/4 right-1/5 w-80 h-80 rounded-full"
          style={{ background: 'radial-gradient(circle, rgba(168, 85, 247, 0.15), transparent 65%)' }}
          animate={{ x: [0, 20, 0], y: [0, 40, 0] }}
          transition={{ duration: 12, repeat: Infinity, ease: 'easeInOut' }}
        />
      </div>

      <motion.div
        className="w-full max-w-lg relative z-10"
        initial={{ opacity: 0, y: 24 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.6, ease: 'easeOut' }}
      >
        {/* Logo & branding */}
        <motion.div
          className="text-center mb-10"
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, delay: 0.15 }}
        >
          <motion.div
            className="inline-flex items-center justify-center h-20 w-20 rounded-2xl shadow-2xl mb-6"
            style={{
              background: 'linear-gradient(135deg, #8b5cf6, #6366f1, #a855f7)',
              boxShadow: '0 8px 32px rgba(139, 92, 246, 0.4)',
            }}
            whileHover={{ scale: 1.05, rotate: 2 }}
            transition={{ type: 'spring', stiffness: 300 }}
          >
            <span className="text-white text-3xl font-bold tracking-tight">W</span>
          </motion.div>
          <h1 className="text-4xl font-bold text-white tracking-wide">Wipro Museum</h1>
          <p className="text-gray-400 mt-2 text-base">Content Management System</p>
        </motion.div>

        {/* Login card */}
        <motion.form
          onSubmit={handleSubmit}
          className="rounded-3xl p-10 sm:p-12 space-y-7"
          style={{
            background: 'rgba(255, 255, 255, 0.06)',
            backdropFilter: 'blur(24px)',
            WebkitBackdropFilter: 'blur(24px)',
            border: '1px solid rgba(255, 255, 255, 0.1)',
            boxShadow: '0 8px 40px rgba(0, 0, 0, 0.3)',
          }}
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, delay: 0.3 }}
        >
          <div className="mb-1">
            <h2 className="text-2xl font-semibold text-white">Welcome back</h2>
            <p className="text-gray-400 text-base mt-1">Sign in to your account to continue</p>
          </div>

          {/* Email field */}
          <div>
            <label className="block text-base font-medium text-gray-300 mb-2">
              Email
            </label>
            <div className={`relative rounded-xl border transition-all duration-200 ${
              emailFocused
                ? 'border-violet-500 ring-2 ring-violet-500/30'
                : 'border-white/10 hover:border-white/20'
            }`}>
              <Mail
                size={18}
                className={`absolute left-4 top-1/2 -translate-y-1/2 transition-colors duration-200 ${
                  emailFocused ? 'text-violet-400' : 'text-gray-500'
                }`}
              />
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                onFocus={() => setEmailFocused(true)}
                onBlur={() => setEmailFocused(false)}
                required
                className="w-full rounded-xl text-white pl-11 pr-4 py-4 text-base focus:outline-none placeholder:text-gray-500"
                style={{ backgroundColor: 'rgba(255, 255, 255, 0.05)' }}
                placeholder="admin@lightman.local"
              />
            </div>
          </div>

          {/* Password field */}
          <div>
            <label className="block text-base font-medium text-gray-300 mb-2">
              Password
            </label>
            <div className={`relative rounded-xl border transition-all duration-200 ${
              passwordFocused
                ? 'border-violet-500 ring-2 ring-violet-500/30'
                : 'border-white/10 hover:border-white/20'
            }`}>
              <Lock
                size={18}
                className={`absolute left-4 top-1/2 -translate-y-1/2 transition-colors duration-200 ${
                  passwordFocused ? 'text-violet-400' : 'text-gray-500'
                }`}
              />
              <input
                ref={passwordRef}
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                onFocus={() => setPasswordFocused(true)}
                onBlur={() => setPasswordFocused(false)}
                required
                className="w-full rounded-xl text-white pl-11 pr-12 py-4 text-base focus:outline-none placeholder:text-gray-500"
                style={{ backgroundColor: 'rgba(255, 255, 255, 0.05)' }}
                placeholder="Enter your password"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-500 hover:text-gray-300 transition-colors p-0.5"
                tabIndex={-1}
              >
                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
          </div>

          {/* Error message */}
          <AnimatePresence>
            {error && (
              <motion.div
                initial={{ opacity: 0, y: -8, height: 0 }}
                animate={{ opacity: 1, y: 0, height: 'auto' }}
                exit={{ opacity: 0, y: -8, height: 0 }}
                transition={{ duration: 0.2 }}
                className="overflow-hidden"
              >
                <div className="flex items-start gap-3 rounded-xl px-4 py-3.5 text-base"
                  style={{
                    backgroundColor: 'rgba(239, 68, 68, 0.12)',
                    border: '1px solid rgba(239, 68, 68, 0.25)',
                    color: '#fca5a5',
                  }}
                >
                  <AlertCircle size={18} className="shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Submit button */}
          <motion.div whileTap={{ scale: 0.985 }} className="pt-1">
            <button
              type="submit"
              disabled={loading}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl font-semibold text-lg text-white py-4 px-6 transition-all focus:outline-none focus:ring-2 focus:ring-violet-500/40 disabled:opacity-50 disabled:pointer-events-none group"
              style={{
                background: 'linear-gradient(135deg, #8b5cf6, #6366f1)',
                boxShadow: '0 4px 20px rgba(139, 92, 246, 0.35)',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.boxShadow = '0 6px 28px rgba(139, 92, 246, 0.5)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.boxShadow = '0 4px 20px rgba(139, 92, 246, 0.35)';
              }}
            >
              {loading ? (
                <div className="h-5 w-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
              ) : (
                <>
                  <span>Sign In</span>
                  <ArrowRight
                    size={18}
                    className="transition-transform group-hover:translate-x-1"
                  />
                </>
              )}
            </button>
          </motion.div>
        </motion.form>

        {/* Footer */}
        <motion.p
          className="text-center text-gray-500 text-sm mt-8"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.6, duration: 0.4 }}
        >
          Wipro Museum CMS &middot; Secure Access
        </motion.p>
      </motion.div>
    </div>
  );
}
