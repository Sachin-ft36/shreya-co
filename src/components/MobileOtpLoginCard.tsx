import React, { useEffect, useState } from 'react';
import { ArrowLeft, Check, Loader2, Lock, ShieldCheck, Smartphone, UserCircle2 } from 'lucide-react';
import { CustomerUser, requestMobileOtp, verifyMobileOtp } from '../utils/supabase';

interface MobileOtpLoginCardProps {
  onSuccess: (user: CustomerUser) => Promise<void>;
  onNotify?: (msg: string) => void;
  ctaLabel?: string;
}

/**
 * GoKwik-style 2-step Indian +91 Mobile OTP login card:
 * Step 1: Enter 10-digit mobile + updates opt-in -> Continue.
 * Step 2: Verify 4-digit OTP -> creates/loads synced customer session.
 */
export function MobileOtpLoginCard({
  onSuccess,
  onNotify,
  ctaLabel = 'Continue'
}: MobileOtpLoginCardProps) {
  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [otpToken, setOtpToken] = useState('');
  const [maskedPhone, setMaskedPhone] = useState('');
  const [step, setStep] = useState<'phone' | 'otp'>('phone');
  const [marketingOptIn, setMarketingOptIn] = useState(true);
  const [resendLeft, setResendLeft] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (resendLeft <= 0) return;
    const t = window.setTimeout(() => setResendLeft((s) => Math.max(0, s - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [resendLeft]);

  const phoneValid = /^[6-9]\d{9}$/.test(phone);
  const otpValid = /^\d{4,6}$/.test(otp);

  const handleSendOtp = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setError('');
    if (!phoneValid) {
      setError('Enter a valid 10-digit Indian mobile number.');
      return;
    }

    setBusy(true);
    try {
      const res = await requestMobileOtp(phone);
      setOtpToken(res.otpToken);
      setMaskedPhone(res.maskedPhone);
      setOtp('');
      setStep('otp');
      setResendLeft(30);
      onNotify?.(`OTP sent to +91 ${phone}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send OTP.');
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!otpValid) {
      setError('Enter the verification OTP sent to your mobile.');
      return;
    }

    setBusy(true);
    try {
      const user = await verifyMobileOtp({ phone, otp, otpToken, marketingOptIn });
      await onSuccess(user);
      onNotify?.(`Verified +91 ${phone}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'OTP verification failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="border border-[#2B1C1E]/18 bg-white p-5 space-y-4 shadow-xs">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center space-x-2.5">
            <UserCircle2 className="w-5 h-5 text-[#2B1C1E]/75 stroke-[1.5]" />
            <span className="text-sm font-medium text-[#2B1C1E]">
              {step === 'phone' ? 'Login to continue' : 'Verify mobile OTP'}
            </span>
          </div>
          {step === 'otp' && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setStep('phone');
                setOtp('');
                setError('');
              }}
              className="inline-flex items-center space-x-1 text-[10px] uppercase tracking-[0.16em] text-[#9A6058] hover:text-[#2B1C1E]"
            >
              <ArrowLeft className="w-3 h-3" />
              <span>Change</span>
            </button>
          )}
        </div>

        {error && (
          <p className="text-xs text-[#8B3A2B] bg-[#F7EBE9] border border-[#8B3A2B]/30 px-3 py-2">
            {error}
          </p>
        )}

        {step === 'phone' ? (
          <form onSubmit={handleSendOtp} className="space-y-4">
            <div className="relative pt-1">
              <label className="absolute left-3 -top-1.5 bg-white px-1.5 text-[10px] tracking-[0.08em] text-[#2B1C1E]/65">
                Enter Mobile Number
              </label>
              <div className="flex items-center border border-[#2B1C1E]/35 focus-within:border-[#2B1C1E] px-3.5 py-3 bg-white">
                <span className="ao-num text-sm font-medium text-[#2B1C1E] pr-2.5 border-r border-[#2B1C1E]/20 select-none">
                  +91
                </span>
                <input
                  type="tel"
                  inputMode="numeric"
                  autoComplete="tel-national"
                  maxLength={10}
                  value={phone}
                  onChange={(e) => {
                    setPhone(e.target.value.replace(/\D/g, '').slice(0, 10));
                    setError('');
                  }}
                  placeholder="10-digit mobile number"
                  className="ao-num flex-1 pl-3 text-sm text-[#2B1C1E] placeholder:text-[#2B1C1E]/35 focus:outline-none bg-transparent"
                />
                {phoneValid && <Check className="w-4 h-4 text-[#11643B] flex-shrink-0" />}
              </div>
            </div>

            <label className="flex items-center space-x-2.5 cursor-pointer text-xs text-[#2B1C1E]/80 select-none">
              <input
                type="checkbox"
                checked={marketingOptIn}
                onChange={(e) => setMarketingOptIn(e.target.checked)}
                className="w-4 h-4 accent-[#2B1C1E] rounded-xs"
              />
              <span>Send me order updates &amp; offers - (no spam)</span>
            </label>

            <button
              type="submit"
              disabled={busy || !phoneValid}
              className="w-full inline-flex items-center justify-center space-x-2 bg-[#2B1C1E] text-[#FAF1F0] py-3.5 text-[11px] uppercase tracking-[0.22em] font-medium hover:bg-[#9A6058] transition-colors disabled:opacity-45 disabled:hover:bg-[#2B1C1E]"
            >
              {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{ctaLabel}</span>
            </button>
          </form>
        ) : (
          <form onSubmit={handleVerifyOtp} className="space-y-4">
            <p className="text-xs text-[#2B1C1E]/70">
              Enter the OTP sent to <strong className="ao-num text-[#2B1C1E]">{maskedPhone || `+91 ${phone}`}</strong>
            </p>

            <div className="relative pt-1">
              <label className="absolute left-3 -top-1.5 bg-white px-1.5 text-[10px] tracking-[0.08em] text-[#2B1C1E]/65">
                Verification OTP
              </label>
              <div className="flex items-center border border-[#2B1C1E]/35 focus-within:border-[#2B1C1E] px-3.5 py-3 bg-white">
                <Smartphone className="w-4 h-4 text-[#9A6058] mr-2.5 flex-shrink-0" />
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  autoFocus
                  value={otp}
                  onChange={(e) => {
                    setOtp(e.target.value.replace(/\D/g, '').slice(0, 6));
                    setError('');
                  }}
                  placeholder="Enter 4-digit OTP"
                  className="ao-num flex-1 tracking-[0.35em] text-sm font-medium text-[#2B1C1E] placeholder:tracking-normal placeholder:font-normal placeholder:text-[#2B1C1E]/35 focus:outline-none bg-transparent"
                />
              </div>
            </div>

            <div className="flex items-center justify-between text-[11px]">
              <span className="text-[#2B1C1E]/60">Didn&apos;t receive SMS?</span>
              {resendLeft > 0 ? (
                <span className="ao-num text-[#2B1C1E]/50">Resend in {resendLeft}s</span>
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleSendOtp()}
                  className="text-[#9A6058] hover:text-[#2B1C1E] underline underline-offset-4 font-medium"
                >
                  Resend OTP
                </button>
              )}
            </div>

            <button
              type="submit"
              disabled={busy || !otpValid}
              className="w-full inline-flex items-center justify-center space-x-2 bg-[#2B1C1E] text-[#FAF1F0] py-3.5 text-[11px] uppercase tracking-[0.22em] font-medium hover:bg-[#9A6058] transition-colors disabled:opacity-45 disabled:hover:bg-[#2B1C1E]"
            >
              {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>Verify &amp; Continue</span>
            </button>
          </form>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-[10px] text-[#2B1C1E]/60">
        <span className="inline-flex items-center space-x-1">
          <ShieldCheck className="w-3.5 h-3.5 text-[#9A6058]" />
          <span>OTP Verified</span>
        </span>
        <span className="inline-flex items-center space-x-1">
          <Lock className="w-3.5 h-3.5 text-[#9A6058]" />
          <span>Secured Checkout</span>
        </span>
        <span>Cross-Device Sync</span>
      </div>
    </div>
  );
}

