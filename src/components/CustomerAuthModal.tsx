import React, { useState } from 'react';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  Heart,
  KeyRound,
  Loader2,
  LogOut,
  MapPin,
  Package,
  ShoppingBag,
  User,
  X
} from 'lucide-react';
import {
  customerSignIn,
  customerSignOut,
  customerSignUp,
  CustomerUser,
  isSupabaseConfigured
} from '../utils/supabase';

interface CustomerAuthModalProps {
  open: boolean;
  user: CustomerUser | null;
  ordersCount: number;
  cartCount: number;
  wishlistCount: number;
  addressesCount: number;
  onClose: () => void;
  onAuthenticated: (user: CustomerUser) => Promise<void>;
  onSignedOut: () => void;
  onOpenOrders: () => void;
  onOpenCart: () => void;
  onOpenWishlist: () => void;
  onNotify: (msg: string) => void;
}

interface PasswordInputProps {
  label: string;
  value: string;
  visible: boolean;
  placeholder: string;
  autoComplete: string;
  headerAction?: React.ReactNode;
  onChange: (val: string) => void;
  onToggleVisible: () => void;
}

function PasswordInput({
  label,
  value,
  visible,
  placeholder,
  autoComplete,
  headerAction,
  onChange,
  onToggleVisible
}: PasswordInputProps) {
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2">
        <label className="block text-[10px] uppercase tracking-[0.18em] text-[#2B1C1E]/65">
          {label}
        </label>
        {headerAction}
      </div>
      <div className="relative">
        <input
          type={visible ? 'text' : 'password'}
          required
          minLength={6}
          autoComplete={autoComplete}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className="w-full border border-[#2B1C1E]/25 bg-white pl-3.5 pr-10 py-2.5 text-xs focus:outline-none focus:border-[#2B1C1E]"
        />
        <button
          type="button"
          onClick={onToggleVisible}
          aria-label={visible ? 'Hide password' : 'Show password'}
          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#2B1C1E]/55 hover:text-[#2B1C1E] p-1"
        >
          {visible ? <EyeOff className="w-4 h-4 stroke-[1.5]" /> : <Eye className="w-4 h-4 stroke-[1.5]" />}
        </button>
      </div>
    </div>
  );
}

function evaluatePasswordStrength(pw: string) {
  const checks = [
    { label: '8+ chars', met: pw.length >= 8 },
    { label: 'A-z', met: /[A-Z]/.test(pw) && /[a-z]/.test(pw) },
    { label: '0-9', met: /\d/.test(pw) },
    { label: '@#$%', met: /[^A-Za-z0-9]/.test(pw) }
  ];
  const score = checks.filter((c) => c.met).length;
  return { checks, score };
}

function generateStrongPassword(): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const symbols = '@#$%&*!';
  const all = upper + lower + digits + symbols;
  const pick = (pool: string) => {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    return pool[arr[0] % pool.length];
  };
  const chars = [pick(upper), pick(lower), pick(digits), pick(symbols)];
  while (chars.length < 12) chars.push(pick(all));
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    const j = arr[0] % (i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

/** Cross-device Flipkart/Amazon style customer account modal (Sign In, Sign Up & Account Hub). */
export function CustomerAuthModal({
  open,
  user,
  ordersCount,
  cartCount,
  wishlistCount,
  addressesCount,
  onClose,
  onAuthenticated,
  onSignedOut,
  onOpenOrders,
  onOpenCart,
  onOpenWishlist,
  onNotify
}: CustomerAuthModalProps) {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [busy, setBusy] = useState(false);

  if (!open) return null;

  const configured = isSupabaseConfigured();
  const strength = evaluatePasswordStrength(password);

  const handleSuggestStrong = () => {
    const generated = generateStrongPassword();
    setPassword(generated);
    setConfirmPassword(generated);
    setShowPassword(true);
    setError('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');

    if (!configured) {
      setError('Customer accounts require Supabase configuration.');
      return;
    }

    if (mode === 'signup' && !fullName.trim()) {
      setError('Please enter your full name.');
      return;
    }
    if (mode === 'signin' && password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    if (mode === 'signup') {
      if (strength.score < 4) {
        setError(
          'Use a strong password (8+ chars, uppercase, lowercase, number & symbol) or click Suggest Strong.'
        );
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
    }

    setBusy(true);
    try {
      if (mode === 'signin') {
        const loggedIn = await customerSignIn(email, password);
        setPassword('');
        setConfirmPassword('');
        await onAuthenticated(loggedIn);
        onNotify(`Welcome back, ${loggedIn.fullName.split(' ')[0]}`);
        onClose();
      } else {
        const res = await customerSignUp(fullName, email, password);
        if (res.confirmationRequired) {
          setInfo(
            'Account created! Please check your email confirmation link, then sign in here.'
          );
          setMode('signin');
          setPassword('');
          setConfirmPassword('');
        } else if (res.signedIn && res.user) {
          setPassword('');
          setConfirmPassword('');
          await onAuthenticated(res.user);
          onNotify(`Account created — synced across devices!`);
          onClose();
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#2B1C1E]/72 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-[#FAF1F0] max-w-md w-full border border-[#2B1C1E]/20 p-6 md:p-8 relative my-auto ao-panel-enter shadow-xl"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close account modal"
          className="absolute top-5 right-5 text-[#2B1C1E]/70 hover:text-[#2B1C1E] p-1"
        >
          <X className="w-5 h-5 stroke-[1.4]" />
        </button>

        {user ? (
          <div className="space-y-6">
            <div className="flex items-center space-x-3.5 border-b border-[#2B1C1E]/12 pb-5">
              <div className="w-11 h-11 rounded-full bg-[#2B1C1E] text-[#FAF1F0] flex items-center justify-center flex-shrink-0">
                <User className="w-5 h-5 stroke-[1.4]" />
              </div>
              <div className="min-w-0">
                <h2 className="font-serif text-2xl font-light truncate">{user.fullName}</h2>
                <p className="text-xs text-[#2B1C1E]/65 truncate">{user.email}</p>
                <span className="inline-flex items-center space-x-1 text-[10px] text-[#11643B] mt-1">
                  <CheckCircle2 className="w-3 h-3" />
                  <span>Orders, Bag &amp; Addresses synced across all devices</span>
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenOrders();
                }}
                className="border border-[#2B1C1E]/15 bg-[#FDF8F7] p-4 text-left hover:border-[#2B1C1E] transition-colors space-y-1.5"
              >
                <Package className="w-4 h-4 text-[#9A6058]" />
                <span className="block text-[10px] uppercase tracking-[0.18em] text-[#2B1C1E]/65">
                  Order History
                </span>
                <span className="ao-num font-serif text-xl block">{ordersCount} Orders</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenCart();
                }}
                className="border border-[#2B1C1E]/15 bg-[#FDF8F7] p-4 text-left hover:border-[#2B1C1E] transition-colors space-y-1.5"
              >
                <ShoppingBag className="w-4 h-4 text-[#9A6058]" />
                <span className="block text-[10px] uppercase tracking-[0.18em] text-[#2B1C1E]/65">
                  Shopping Bag
                </span>
                <span className="ao-num font-serif text-xl block">{cartCount} Items</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenWishlist();
                }}
                className="border border-[#2B1C1E]/15 bg-[#FDF8F7] p-4 text-left hover:border-[#2B1C1E] transition-colors space-y-1.5"
              >
                <Heart className="w-4 h-4 text-[#9A6058]" />
                <span className="block text-[10px] uppercase tracking-[0.18em] text-[#2B1C1E]/65">
                  Saved Pieces
                </span>
                <span className="ao-num font-serif text-xl block">{wishlistCount} Saved</span>
              </button>

              <div className="border border-[#2B1C1E]/15 bg-[#FDF8F7] p-4 space-y-1.5">
                <MapPin className="w-4 h-4 text-[#9A6058]" />
                <span className="block text-[10px] uppercase tracking-[0.18em] text-[#2B1C1E]/65">
                  Address Book
                </span>
                <span className="ao-num font-serif text-xl block">{addressesCount} Saved</span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                customerSignOut();
                onSignedOut();
                onClose();
              }}
              className="w-full inline-flex items-center justify-center space-x-2 border border-[#2B1C1E]/30 py-3 text-[10px] uppercase tracking-[0.22em] hover:bg-[#2B1C1E] hover:text-[#FAF1F0] transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <span className="text-[10px] uppercase tracking-[0.26em] text-[#9A6058] block mb-1">
                Shreya &amp; Co. Account
              </span>
              <h2 className="font-serif text-3xl font-light">
                {mode === 'signin' ? 'Sign In' : 'Create Account'}
              </h2>
              <p className="text-xs text-[#2B1C1E]/65 mt-1">
                Sync your Shopping Bag, Saved Addresses &amp; Order History across phone, tablet, and
                laptop.
              </p>
            </div>

            <div className="grid grid-cols-2 border border-[#2B1C1E]/20 bg-[#FDF8F7] p-1 text-[10px] uppercase tracking-[0.18em]">
              <button
                type="button"
                onClick={() => {
                  setMode('signin');
                  setError('');
                  setConfirmPassword('');
                }}
                className={`py-2 transition-colors ${
                  mode === 'signin' ? 'bg-[#2B1C1E] text-[#FAF1F0] font-medium' : 'text-[#2B1C1E]/70'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('signup');
                  setError('');
                  setConfirmPassword('');
                }}
                className={`py-2 transition-colors ${
                  mode === 'signup' ? 'bg-[#2B1C1E] text-[#FAF1F0] font-medium' : 'text-[#2B1C1E]/70'
                }`}
              >
                Create Account
              </button>
            </div>

            {error && (
              <p className="text-xs text-[#8B3A2B] bg-[#F7EBE9] border border-[#8B3A2B]/30 px-3 py-2">
                {error}
              </p>
            )}
            {info && (
              <p className="text-xs text-[#11643B] bg-[#E8F8EE] border border-[#11643B]/25 px-3 py-2">
                {info}
              </p>
            )}

            {mode === 'signup' && (
              <div className="space-y-1">
                <label className="block text-[10px] uppercase tracking-[0.18em] text-[#2B1C1E]/65">
                  Full Name *
                </label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="First and last name"
                  className="w-full border border-[#2B1C1E]/25 bg-white px-3.5 py-2.5 text-xs focus:outline-none focus:border-[#2B1C1E]"
                />
              </div>
            )}

            <div className="space-y-1">
              <label className="block text-[10px] uppercase tracking-[0.18em] text-[#2B1C1E]/65">
                Email Address *
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Enter your email (e.g. name@gmail.com)"
                className="w-full border border-[#2B1C1E]/25 bg-white px-3.5 py-2.5 text-xs focus:outline-none focus:border-[#2B1C1E]"
              />
            </div>

            <PasswordInput
              label="Password *"
              value={password}
              visible={showPassword}
              autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
              placeholder={mode === 'signup' ? '8+ chars with A-z, 0-9 & @#$' : 'Enter your password'}
              headerAction={
                mode === 'signup' ? (
                  <button
                    type="button"
                    onClick={handleSuggestStrong}
                    className="inline-flex items-center space-x-1 text-[10px] uppercase tracking-[0.14em] text-[#9A6058] hover:text-[#2B1C1E] font-medium"
                  >
                    <KeyRound className="w-3 h-3" />
                    <span>Suggest Strong</span>
                  </button>
                ) : undefined
              }
              onChange={setPassword}
              onToggleVisible={() => setShowPassword((prev) => !prev)}
            />

            {mode === 'signup' && (
              <>
                <div className="space-y-1.5">
                  <div className="grid grid-cols-4 gap-1.5">
                    {[1, 2, 3, 4].map((level) => (
                      <div
                        key={level}
                        className={`h-1 transition-colors ${
                          strength.score >= level
                            ? strength.score === 4
                              ? 'bg-[#11643B]'
                              : strength.score >= 2
                              ? 'bg-[#BC8379]'
                              : 'bg-[#8B3A2B]'
                            : 'bg-[#2B1C1E]/12'
                        }`}
                      />
                    ))}
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[10px]">
                    <div className="flex flex-wrap gap-1.5">
                      {strength.checks.map((c) => (
                        <span
                          key={c.label}
                          className={`px-1.5 py-0.5 border ${
                            c.met
                              ? 'border-[#11643B]/30 bg-[#E8F8EE] text-[#11643B]'
                              : 'border-[#2B1C1E]/15 text-[#2B1C1E]/50'
                          }`}
                        >
                          {c.met ? '✓ ' : ''}
                          {c.label}
                        </span>
                      ))}
                    </div>
                    {password.length > 0 && (
                      <span
                        className={`uppercase tracking-[0.14em] font-medium ${
                          strength.score === 4 ? 'text-[#11643B]' : 'text-[#8B3A2B]'
                        }`}
                      >
                        {strength.score === 4 ? 'Strong' : strength.score >= 2 ? 'Medium' : 'Weak'}
                      </span>
                    )}
                  </div>
                </div>

                <PasswordInput
                  label="Confirm Password *"
                  value={confirmPassword}
                  visible={showConfirmPassword}
                  autoComplete="new-password"
                  placeholder="Re-enter password"
                  onChange={setConfirmPassword}
                  onToggleVisible={() => setShowConfirmPassword((prev) => !prev)}
                />
              </>
            )}

            <button
              type="submit"
              disabled={busy}
              className="w-full inline-flex items-center justify-center space-x-2 bg-[#2B1C1E] text-[#FAF1F0] py-3.5 text-[11px] uppercase tracking-[0.22em] font-medium hover:bg-[#9A6058] transition-colors disabled:opacity-60"
            >
              {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{mode === 'signin' ? 'Sign In & Sync Account' : 'Create Account'}</span>
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

