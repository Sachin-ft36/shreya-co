declare const process: { env: Record<string, string | undefined> };

type OtpProvider = '2factor' | 'fast2sms';

interface OtpTokenPayload {
  provider: OtpProvider;
  phone: string;
  exp: number;
  sessionId?: string;
  otpHash?: string;
}

const OTP_TTL_MS = 5 * 60 * 1000;

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' }
  });
}

function normalizeIndianPhone(raw: string): string | null {
  let digits = raw.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  return /^[6-9]\d{9}$/.test(digits) ? digits : null;
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function toBase64Url(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(b64: string): string {
  const padded = b64.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64.length + 3) % 4);
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

async function hmacHex(secret: string, message: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const mac = await crypto.subtle.sign('HMAC', key, enc.encode(message));
  return Array.from(new Uint8Array(mac), (b) => b.toString(16).padStart(2, '0')).join('');
}

function getSupabaseAdminConfig(): { url: string; anonKey: string; serviceRoleKey: string } | null {
  const rawUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
  const anonKey = (process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '').trim();
  const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!rawUrl || !anonKey || !serviceRoleKey) return null;
  return {
    url: rawUrl.replace(/\/rest\/v1\/?$/i, '').replace(/\/+$/, ''),
    anonKey,
    serviceRoleKey
  };
}

function getOtpProviderConfig():
  | { provider: '2factor'; apiKey: string; template?: string }
  | { provider: 'fast2sms'; apiKey: string; templateId?: string; senderId?: string }
  | null {
  const preferred = (process.env.OTP_PROVIDER || '').trim().toLowerCase();
  const twoFactorKey = (process.env.TWO_FACTOR_API_KEY || '').trim();
  const fast2SmsKey = (process.env.FAST2SMS_API_KEY || '').trim();

  if ((preferred === 'fast2sms' || (!preferred && !twoFactorKey)) && fast2SmsKey) {
    return {
      provider: 'fast2sms',
      apiKey: fast2SmsKey,
      templateId: process.env.FAST2SMS_TEMPLATE_ID?.trim(),
      senderId: process.env.FAST2SMS_SENDER_ID?.trim()
    };
  }
  if (twoFactorKey) {
    return {
      provider: '2factor',
      apiKey: twoFactorKey,
      template: process.env.TWO_FACTOR_TEMPLATE?.trim()
    };
  }
  return null;
}

function getSigningSecret(): string | null {
  return (
    process.env.OTP_SIGNING_SECRET?.trim() ||
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    null
  );
}

async function signOtpToken(payload: OtpTokenPayload, secret: string): Promise<string> {
  const encoded = toBase64Url(JSON.stringify(payload));
  const sig = await hmacHex(secret, encoded);
  return `${encoded}.${sig}`;
}

async function verifyOtpToken(token: string, secret: string): Promise<OtpTokenPayload | null> {
  const [encoded, sig] = token.split('.');
  if (!encoded || !sig) return null;
  const expectedSig = await hmacHex(secret, encoded);
  if (!timingSafeEqual(sig, expectedSig)) return null;
  try {
    const parsed = JSON.parse(fromBase64Url(encoded)) as OtpTokenPayload;
    if (!parsed?.phone || !parsed?.exp || Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

function generateFourDigitOtp(): string {
  const arr = new Uint32Array(1);
  crypto.getRandomValues(arr);
  return String(1000 + (arr[0] % 9000));
}

async function mintSupabasePhoneSession(
  phone10: string,
  marketingOptIn: boolean
): Promise<{
  access_token: string;
  refresh_token: string;
  expires_in?: number;
  user?: { id?: string; email?: string; phone?: string; user_metadata?: Record<string, unknown> };
}> {
  const sb = getSupabaseAdminConfig();
  if (!sb) {
    throw new Error('Add SUPABASE_SERVICE_ROLE_KEY in Vercel Environment Variables.');
  }

  const e164 = `+91${phone10}`;
  const syntheticEmail = `91${phone10}@phone.shreyaco.internal`;
  const adminHeaders = {
    apikey: sb.serviceRoleKey,
    Authorization: `Bearer ${sb.serviceRoleKey}`,
    'Content-Type': 'application/json'
  };

  // Create customer account if new; ignore duplicate error if phone already exists.
  await fetch(`${sb.url}/auth/v1/admin/users`, {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({
      email: syntheticEmail,
      email_confirm: true,
      phone: e164,
      phone_confirm: true,
      user_metadata: {
        phone: e164,
        full_name: `Customer ${phone10.slice(-4)}`,
        marketing_opt_in: marketingOptIn
      }
    })
  });

  const linkRes = await fetch(`${sb.url}/auth/v1/admin/generate_link`, {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({
      type: 'magiclink',
      email: syntheticEmail
    })
  });

  const linkData = (await linkRes.json().catch(() => ({}))) as {
    properties?: { hashed_token?: string };
    msg?: string;
    error_description?: string;
  };

  const hashedToken = linkData.properties?.hashed_token;
  if (!linkRes.ok || !hashedToken) {
    throw new Error(linkData.error_description || linkData.msg || 'Unable to generate customer session.');
  }

  const verifyRes = await fetch(`${sb.url}/auth/v1/verify`, {
    method: 'POST',
    headers: {
      apikey: sb.anonKey,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      type: 'email',
      token_hash: hashedToken
    })
  });

  const sessionData = (await verifyRes.json().catch(() => ({}))) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    user?: { id?: string; email?: string; phone?: string; user_metadata?: Record<string, unknown> };
    error_description?: string;
    msg?: string;
  };

  if (!verifyRes.ok || !sessionData.access_token) {
    throw new Error(
      sessionData.error_description || sessionData.msg || 'Unable to verify customer session.'
    );
  }

  return {
    access_token: sessionData.access_token,
    refresh_token: sessionData.refresh_token || '',
    expires_in: sessionData.expires_in,
    user: sessionData.user
  };
}

export async function GET(): Promise<Response> {
  const otpCfg = getOtpProviderConfig();
  const sbCfg = getSupabaseAdminConfig();
  return json({
    configured: otpCfg !== null && sbCfg !== null,
    provider: otpCfg?.provider || null,
    supabaseAdminConfigured: sbCfg !== null
  });
}

export async function POST(request: Request): Promise<Response> {
  const otpCfg = getOtpProviderConfig();
  const sbCfg = getSupabaseAdminConfig();
  const signingSecret = getSigningSecret();

  if (!otpCfg || !sbCfg || !signingSecret) {
    return json(
      {
        ok: false,
        code: 'OTP_NOT_CONFIGURED',
        error:
          'Add TWO_FACTOR_API_KEY (or FAST2SMS_API_KEY) and SUPABASE_SERVICE_ROLE_KEY in Vercel Environment Variables.'
      },
      503
    );
  }

  let body: {
    action?: 'send' | 'verify';
    phone?: string;
    otp?: string;
    otpToken?: string;
    marketingOptIn?: boolean;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return json({ ok: false, error: 'Invalid JSON request.' }, 400);
  }

  const phone10 = normalizeIndianPhone(body.phone || '');
  if (!phone10) {
    return json({ ok: false, error: 'Enter a valid 10-digit Indian mobile number.' }, 400);
  }

  if (body.action === 'send') {
    const exp = Date.now() + OTP_TTL_MS;

    if (otpCfg.provider === '2factor') {
      const tpl = otpCfg.template ? `/${encodeURIComponent(otpCfg.template)}` : '';
      const res = await fetch(
        `https://2factor.in/API/V1/${encodeURIComponent(otpCfg.apiKey)}/SMS/+91${phone10}/AUTOGEN3${tpl}`
      );
      const data = (await res.json().catch(() => ({}))) as { Status?: string; Details?: string };
      if (!res.ok || data.Status !== 'Success' || !data.Details) {
        return json(
          { ok: false, error: data.Details || 'Could not send OTP right now. Please retry.' },
          502
        );
      }

      const otpToken = await signOtpToken(
        { provider: '2factor', phone: phone10, sessionId: data.Details, exp },
        signingSecret
      );
      return json({
        ok: true,
        otpToken,
        expiresInSeconds: Math.floor(OTP_TTL_MS / 1000),
        maskedPhone: `+91 ******${phone10.slice(-4)}`
      });
    }

    // Fast2SMS route (uses approved DLT template if configured, else Quick SMS route)
    const otp = generateFourDigitOtp();
    const fastBody =
      otpCfg.templateId && otpCfg.senderId
        ? {
            route: 'dlt',
            sender_id: otpCfg.senderId,
            message: otpCfg.templateId,
            variables_values: otp,
            flash: 0,
            numbers: phone10
          }
        : {
            route: 'q',
            message: `Your Shreya & Co. verification OTP is ${otp}. Valid for 5 minutes.`,
            language: 'english',
            flash: 0,
            numbers: phone10
          };

    const res = await fetch('https://www.fast2sms.com/dev/bulkV2', {
      method: 'POST',
      headers: {
        authorization: otpCfg.apiKey,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(fastBody)
    });
    const data = (await res.json().catch(() => ({}))) as { return?: boolean; message?: string | string[] };
    if (!res.ok || !data.return) {
      const msg = Array.isArray(data.message) ? data.message[0] : data.message;
      return json({ ok: false, error: msg || 'Could not send SMS OTP. Please retry.' }, 502);
    }

    const otpHash = await hmacHex(signingSecret, `${phone10}:${otp}`);
    const otpToken = await signOtpToken(
      { provider: 'fast2sms', phone: phone10, otpHash, exp },
      signingSecret
    );
    return json({
      ok: true,
      otpToken,
      expiresInSeconds: Math.floor(OTP_TTL_MS / 1000),
      maskedPhone: `+91 ******${phone10.slice(-4)}`
    });
  }

  if (body.action === 'verify') {
    const cleanOtp = (body.otp || '').replace(/\D/g, '');
    if (cleanOtp.length < 4 || cleanOtp.length > 6) {
      return json({ ok: false, error: 'Enter the verification OTP sent to your mobile.' }, 400);
    }

    const tokenPayload = await verifyOtpToken(body.otpToken || '', signingSecret);
    if (!tokenPayload || tokenPayload.phone !== phone10) {
      return json({ ok: false, error: 'OTP expired or invalid. Please request a new OTP.' }, 401);
    }

    if (tokenPayload.provider === '2factor') {
      if (otpCfg.provider !== '2factor' || !tokenPayload.sessionId) {
        return json({ ok: false, error: 'Invalid OTP session. Please request a new OTP.' }, 401);
      }
      const res = await fetch(
        `https://2factor.in/API/V1/${encodeURIComponent(otpCfg.apiKey)}/SMS/VERIFY/${encodeURIComponent(
          tokenPayload.sessionId
        )}/${encodeURIComponent(cleanOtp)}`
      );
      const data = (await res.json().catch(() => ({}))) as { Status?: string; Details?: string };
      if (!res.ok || data.Status !== 'Success') {
        return json({ ok: false, error: data.Details || 'Incorrect OTP. Please try again.' }, 401);
      }
    } else {
      const expectedHash = await hmacHex(signingSecret, `${phone10}:${cleanOtp}`);
      if (!tokenPayload.otpHash || !timingSafeEqual(expectedHash, tokenPayload.otpHash)) {
        return json({ ok: false, error: 'Incorrect OTP. Please try again.' }, 401);
      }
    }

    try {
      const session = await mintSupabasePhoneSession(phone10, body.marketingOptIn !== false);
      return json({
        ok: true,
        phone: `+91${phone10}`,
        session
      });
    } catch (err) {
      return json(
        { ok: false, error: err instanceof Error ? err.message : 'Unable to complete sign-in.' },
        500
      );
    }
  }

  return json({ ok: false, error: 'Unsupported action.' }, 400);
}

