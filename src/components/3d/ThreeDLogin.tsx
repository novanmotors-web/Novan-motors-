import React, { useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  Mail,
  ShieldCheck,
  User,
} from 'lucide-react';
import { BrandLogo } from '../common/BrandLogo.tsx';
import { ThreeDButton } from './ThreeDButton.tsx';
import type { LanguageCode } from '../../types/erp.ts';

interface ThreeDLoginProps {
  title: string;
  subtitle: string;
  signInTitle: string;
  signInSubtitle: string;
  googleLabel: string;
  language: LanguageCode;
  onChangeLanguage: (lang: LanguageCode) => void;
  loading: boolean;
  error: string | null;
  signedInUserEmail?: string | null;
  onGoogleLogin: () => Promise<void>;
  onCredentialLogin: (identifier: string, password: string) => Promise<void>;
  onForgotPassword: (email: string) => Promise<void>;
  onLogout: () => Promise<void>;
}

export const ThreeDLogin: React.FC<ThreeDLoginProps> = ({
  title,
  subtitle,
  signInTitle,
  signInSubtitle,
  googleLabel,
  language,
  onChangeLanguage,
  loading,
  error,
  signedInUserEmail,
  onGoogleLogin,
  onCredentialLogin,
  onForgotPassword,
  onLogout,
}) => {
  const prefersReduced = useReducedMotion();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [forgotMode, setForgotMode] = useState(false);
  const [resetEmail, setResetEmail] = useState('');
  const [resetMessage, setResetMessage] = useState<string | null>(null);
  const [resetError, setResetError] = useState<string | null>(null);

  const handleCredSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!identifier.trim() || !password || submitting) return;
    setSubmitting(true);
    try {
      await onCredentialLogin(identifier.trim(), password);
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setResetError(null);
    setResetMessage(null);
    if (!resetEmail.trim()) {
      setResetError('Enter your registered email address.');
      return;
    }
    setSubmitting(true);
    try {
      await onForgotPassword(resetEmail.trim());
      setResetMessage('Password reset instructions sent if this email is registered with Firebase Auth.');
    } catch (err) {
      setResetError(err instanceof Error ? err.message : 'Unable to send reset email.');
    } finally {
      setSubmitting(false);
    }
  };

  const isBusy = loading || submitting;

  return (
    <div className="relative min-h-screen overflow-hidden novan-maroon-bg flex flex-col justify-between p-5 sm:p-8 lg:p-10 perspective-scene">
      {/* Subtle 3D Architectural Grid Floor (CSS only, zero WebGL) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-[42vh] opacity-25"
        style={{
          backgroundImage:
            'linear-gradient(to right, rgba(212,175,117,0.22) 1px, transparent 1px), linear-gradient(to bottom, rgba(212,175,117,0.22) 1px, transparent 1px)',
          backgroundSize: '56px 56px',
          transform: 'perspective(620px) rotateX(68deg) scale(1.4)',
          transformOrigin: 'center bottom',
          maskImage: 'linear-gradient(to top, rgba(0,0,0,0.85), transparent 90%)',
          WebkitMaskImage: 'linear-gradient(to top, rgba(0,0,0,0.85), transparent 90%)',
        }}
      />

      {/* Rotating Metallic Gold 3D Rings */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden"
      >
        <div
          className={`novan-ring-orbit w-[560px] h-[560px] sm:w-[760px] sm:h-[760px] absolute ${
            prefersReduced ? '' : 'animate-novan-ring-a'
          }`}
        />
        <div
          className={`novan-ring-orbit w-[420px] h-[420px] sm:w-[580px] sm:h-[580px] absolute border-[#EAD2A2]/30 ${
            prefersReduced ? '' : 'animate-novan-ring-b'
          }`}
        />
      </div>

      {/* Floating 3D Geometric Plates */}
      <div
        aria-hidden="true"
        className={`pointer-events-none hidden md:block absolute top-[18%] left-[8%] w-24 h-24 rounded-2xl border border-[#D4AF75]/35 bg-gradient-to-br from-[#801C3A]/45 to-transparent backdrop-blur-sm shadow-2xl ${
          prefersReduced ? '' : 'animate-novan-float'
        }`}
      />
      <div
        aria-hidden="true"
        className={`pointer-events-none hidden md:block absolute bottom-[20%] right-[9%] w-28 h-28 rounded-3xl border border-[#EAD2A2]/30 bg-gradient-to-tr from-[#D4AF75]/20 to-transparent backdrop-blur-sm shadow-2xl ${
          prefersReduced ? '' : 'animate-novan-float-alt'
        }`}
      />
      <div
        aria-hidden="true"
        className={`pointer-events-none hidden lg:block absolute top-[26%] right-[16%] w-14 h-14 rotate-45 rounded-xl border border-[#D4AF75]/40 bg-[#5B1026]/40 shadow-xl ${
          prefersReduced ? '' : 'animate-novan-float-alt'
        }`}
      />

      {/* Top Bar */}
      <header className="relative z-10 flex items-center justify-between gap-4 max-w-6xl w-full mx-auto">
        <div className="flex items-center gap-2.5 text-xs text-[#EAD2A2]/90">
          <span className="font-display font-bold text-white tracking-wide whitespace-nowrap">
            NOVAN MOTORS
          </span>
          <span aria-hidden="true">·</span>
          <span className="hidden sm:inline">India</span>
          <span className="hidden sm:inline" aria-hidden="true">·</span>
          <span className="hidden sm:inline">INR (₹)</span>
        </div>

        <div className="flex items-center gap-1 bg-[#2C0612]/70 border border-[#D4AF75]/35 rounded-xl p-1 backdrop-blur-md">
          <Globe className="w-3.5 h-3.5 text-[#D4AF75] ml-2 mr-1" />
          <button
            type="button"
            onClick={() => onChangeLanguage('en')}
            className={`px-2.5 py-1 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
              language === 'en'
                ? 'bg-gradient-to-r from-[#EAD2A2] to-[#D4AF75] text-[#2B0612] font-semibold'
                : 'text-[#F3E6E9] hover:text-white'
            }`}
          >
            English
          </button>
          <button
            type="button"
            onClick={() => onChangeLanguage('bn')}
            className={`px-2.5 py-1 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
              language === 'bn'
                ? 'bg-gradient-to-r from-[#EAD2A2] to-[#D4AF75] text-[#2B0612] font-semibold'
                : 'text-[#F3E6E9] hover:text-white'
            }`}
          >
            বাংলা
          </button>
        </div>
      </header>

      {/* Main 3D Split Experience */}
      <main className="relative z-10 max-w-5xl w-full mx-auto my-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
        {/* Left: Animated Branding Emblem */}
        <motion.section
          initial={prefersReduced ? false : { opacity: 0, x: -24 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
          className="lg:col-span-6 flex flex-col items-center lg:items-start text-center lg:text-left"
        >
          <motion.div
            animate={
              prefersReduced
                ? undefined
                : { y: [0, -8, 0] }
            }
            transition={{ duration: 5.5, repeat: Infinity, ease: 'easeInOut' }}
            className="relative mb-6"
          >
            <div
              aria-hidden="true"
              className="absolute -inset-4 rounded-full bg-gradient-to-tr from-[#D4AF75]/35 via-transparent to-[#EAD2A2]/25 blur-xl"
            />
            <div className="relative rounded-full p-2.5 border border-[#D4AF75]/45 bg-[#2B0612]/55 shadow-[0_24px_60px_-14px_rgba(0,0,0,0.65)]">
              <BrandLogo width={128} height={128} />
            </div>
          </motion.div>

          <h1 className="text-3xl sm:text-4xl lg:text-[42px] font-bold tracking-tight leading-tight text-balance novan-gold-text">
            {title}
          </h1>
          <p className="mt-3 text-sm sm:text-base text-[#F2E4E8]/90 max-w-md leading-relaxed">
            {subtitle}
          </p>

          <div className="mt-6 flex flex-wrap items-center justify-center lg:justify-start gap-x-4 gap-y-2 text-xs text-[#EAD2A2]/80">
            <span>EV Manufacturing</span>
            <span aria-hidden="true">·</span>
            <span>GST Billing</span>
            <span aria-hidden="true">·</span>
            <span>Multi-Warehouse Control</span>
          </div>
        </motion.section>

        {/* Right: 3D Glassmorphism Login Card */}
        <motion.section
          initial={prefersReduced ? false : { opacity: 0, y: 24, rotateX: 8 }}
          animate={{ opacity: 1, y: 0, rotateX: 0 }}
          transition={{ duration: 0.45, delay: 0.08, ease: [0.16, 1, 0.3, 1] }}
          className="lg:col-span-6 w-full max-w-md mx-auto lg:ml-auto lg:mr-0"
        >
          <div className="novan-glass-login rounded-3xl p-6 sm:p-8 text-white relative overflow-hidden">
            {/* Golden rim highlight */}
            <div
              aria-hidden="true"
              className="absolute inset-x-8 top-0 h-px bg-gradient-to-r from-transparent via-[#EAD2A2]/80 to-transparent"
            />

            {!forgotMode ? (
              <div className="space-y-5">
                <div>
                  <h2 className="text-xl font-bold text-white tracking-tight">
                    {signInTitle}
                  </h2>
                  <p className="text-xs text-[#EADCE0]/85 mt-1 leading-relaxed">
                    {signInSubtitle}
                  </p>
                </div>

                {error && (
                  <div
                    role="alert"
                    className="p-3.5 bg-[#2B040E]/85 border border-red-400/50 rounded-xl flex items-start gap-2.5 text-red-100 text-xs"
                  >
                    <AlertCircle className="w-4 h-4 text-red-300 shrink-0 mt-0.5" />
                    <div className="space-y-2 flex-1">
                      <p className="leading-snug">{error}</p>
                      {signedInUserEmail && (
                        <button
                          type="button"
                          onClick={() => void onLogout()}
                          className="inline-flex items-center gap-1.5 font-medium text-[#EAD2A2] underline hover:text-white"
                        >
                          <LogOut className="w-3.5 h-3.5" />
                          Switch Account ({signedInUserEmail})
                        </button>
                      )}
                    </div>
                  </div>
                )}

                <form onSubmit={(e) => void handleCredSubmit(e)} className="space-y-3.5">
                  <div>
                    <label
                      htmlFor="login-identifier"
                      className="block text-xs font-medium text-[#F0DFB7] mb-1.5"
                    >
                      Login User ID / Email
                    </label>
                    <div className="relative">
                      <User className="w-4 h-4 text-[#D4AF75] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="login-identifier"
                        type="text"
                        autoComplete="username"
                        required
                        value={identifier}
                        onChange={(e) => setIdentifier(e.target.value)}
                        placeholder="user@novanmotors.com"
                        className="w-full pl-10 pr-4 py-2.5 text-sm bg-white/10 text-white placeholder-[#E6D4D9]/55 border border-[#D4AF75]/35 rounded-xl focus:outline-none focus:border-[#EAD2A2] focus:ring-2 focus:ring-[#D4AF75]/35"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label
                        htmlFor="login-password"
                        className="text-xs font-medium text-[#F0DFB7]"
                      >
                        Password
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setForgotMode(true);
                          setResetEmail(identifier.includes('@') ? identifier : '');
                          setResetMessage(null);
                          setResetError(null);
                        }}
                        className="text-xs font-medium text-[#EAD2A2] hover:text-white transition-colors"
                      >
                        Forgot Password?
                      </button>
                    </div>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-[#D4AF75] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="login-password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="current-password"
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Enter password"
                        className="w-full pl-10 pr-11 py-2.5 text-sm bg-white/10 text-white placeholder-[#E6D4D9]/55 border border-[#D4AF75]/35 rounded-xl focus:outline-none focus:border-[#EAD2A2] focus:ring-2 focus:ring-[#D4AF75]/35"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-[#EAD2A2]/80 hover:text-white rounded-lg"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <ThreeDButton
                    type="submit"
                    variant="gold"
                    size="lg"
                    loading={isBusy}
                    icon={<KeyRound className="w-4 h-4 shrink-0" />}
                    className="w-full mt-1"
                  >
                    {isBusy ? 'Authenticating...' : 'Secure Login'}
                  </ThreeDButton>
                </form>

                <div className="flex items-center gap-3 text-[11px] text-[#EAD2A2]/75">
                  <div className="h-px flex-1 bg-[#D4AF75]/25" />
                  <span>or</span>
                  <div className="h-px flex-1 bg-[#D4AF75]/25" />
                </div>

                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void onGoogleLogin()}
                  className="w-full flex items-center justify-center gap-2.5 px-4 py-2.5 text-sm font-semibold text-white bg-white/12 hover:bg-white/18 border border-[#D4AF75]/40 rounded-xl transition-all duration-150 disabled:opacity-60"
                >
                  {loading ? (
                    <Loader2 className="w-4 h-4 animate-spin text-[#EAD2A2]" />
                  ) : (
                    <ShieldCheck className="w-4 h-4 text-[#EAD2A2] shrink-0" />
                  )}
                  <span>{loading ? 'Verifying ERP Access...' : googleLabel}</span>
                </button>

                <p className="text-[11px] text-[#E6D4D9]/70 leading-relaxed pt-2 border-t border-white/10">
                  Access is restricted to active company personnel. Role-based permissions
                  and warehouse boundaries are verified on every request.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                <button
                  type="button"
                  onClick={() => setForgotMode(false)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#EAD2A2] hover:text-white"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Back to Sign In
                </button>

                <div>
                  <h2 className="text-lg font-bold text-white">Reset Password</h2>
                  <p className="text-xs text-[#EADCE0]/85 mt-1">
                    Enter your registered Firebase Authentication email to receive a password reset link.
                  </p>
                </div>

                {resetError && (
                  <div
                    role="alert"
                    className="p-3 bg-[#2B040E]/85 border border-red-400/50 rounded-xl text-xs text-red-100 flex items-start gap-2"
                  >
                    <AlertCircle className="w-4 h-4 text-red-300 shrink-0 mt-0.5" />
                    <span>{resetError}</span>
                  </div>
                )}

                {resetMessage && (
                  <div className="p-3 bg-emerald-950/80 border border-emerald-400/40 rounded-xl text-xs text-emerald-100 flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0 mt-0.5" />
                    <span>{resetMessage}</span>
                  </div>
                )}

                <form onSubmit={(e) => void handleResetSubmit(e)} className="space-y-3.5">
                  <div>
                    <label
                      htmlFor="reset-email"
                      className="block text-xs font-medium text-[#F0DFB7] mb-1.5"
                    >
                      Registered Email Address
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-[#D4AF75] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="reset-email"
                        type="email"
                        required
                        value={resetEmail}
                        onChange={(e) => setResetEmail(e.target.value)}
                        placeholder="user@novanmotors.com"
                        className="w-full pl-10 pr-4 py-2.5 text-sm bg-white/10 text-white placeholder-[#E6D4D9]/55 border border-[#D4AF75]/35 rounded-xl focus:outline-none focus:border-[#EAD2A2]"
                      />
                    </div>
                  </div>

                  <ThreeDButton
                    type="submit"
                    variant="gold"
                    size="lg"
                    loading={submitting}
                    className="w-full"
                  >
                    Send Reset Link
                  </ThreeDButton>
                </form>
              </div>
            )}
          </div>
        </motion.section>
      </main>

      <footer className="relative z-10 text-center text-xs text-[#EAD2A2]/65">
        NOVAN MOTORS Enterprise Resource Planning · India
      </footer>
    </div>
  );
};
