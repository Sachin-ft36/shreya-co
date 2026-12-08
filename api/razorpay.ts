declare const process: { env: Record<string, string | undefined> };

const RAZORPAY_API = 'https://api.razorpay.com/v1';

// Fallback prices for starter catalog items when DB has not been seeded yet.
const STARTER_PRICES: Record<number, number> = {
  201: 2499,
  202: 1999,
  203: 2799,
  204: 3499,
  205: 1799
};

interface CartItemInput {
  id: number;
  quantity: number;
  unitPriceInr?: number;
}

interface CreateOrderBody {
  action: 'create-order';
  receipt?: string;
  promoCode?: string;
  items: CartItemInput[];
}

interface VerifyPaymentBody {
  action: 'verify';
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' }
  });
}

function getRazorpayCredentials(): { keyId: string; keySecret: string } | null {
  const keyId = process.env.RAZORPAY_KEY_ID?.trim();
  const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim();
  if (!keyId || !keySecret) return null;
  return { keyId, keySecret };
}

function resolvePromoPct(code?: string): number {
  const normalized = (code || '').trim().toUpperCase();
  if (normalized === 'ATELIER10' || normalized === 'SHREYA10') return 10;
  if (normalized === 'WELCOME5') return 5;
  return 0;
}

async function fetchDbPrices(ids: number[]): Promise<Map<number, { price: number; inStock: boolean }>> {
  const map = new Map<number, { price: number; inStock: boolean }>();
  const rawUrl = process.env.VITE_SUPABASE_URL?.trim();
  const anonKey = process.env.VITE_SUPABASE_ANON_KEY?.trim();
  if (!rawUrl || !anonKey || ids.length === 0) return map;

  const baseUrl = rawUrl.replace(/\/rest\/v1\/?$/i, '').replace(/\/+$/, '');
  const idList = ids.map((n) => Math.trunc(n)).filter((n) => n > 0).join(',');
  if (!idList) return map;

  try {
    const res = await fetch(
      `${baseUrl}/rest/v1/products?select=id,base_price_inr,in_stock&id=in.(${idList})`,
      { headers: { apikey: anonKey } }
    );
    if (!res.ok) return map;
    const rows = (await res.json()) as Array<{ id: number; base_price_inr: number; in_stock: boolean | null }>;
    if (!Array.isArray(rows)) return map;
    for (const r of rows) {
      map.set(Number(r.id), { price: Number(r.base_price_inr), inStock: r.in_stock !== false });
    }
  } catch {
    // Fallback to starter prices below if DB lookup fails
  }
  return map;
}

export async function verifyRazorpaySignature(
  orderId: string,
  paymentId: string,
  signature: string,
  keySecret: string
): Promise<boolean> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(keySecret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const mac = await crypto.subtle.sign('HMAC', key, enc.encode(`${orderId}|${paymentId}`));
  const expected = Array.from(new Uint8Array(mac), (b) => b.toString(16).padStart(2, '0')).join('');
  const received = signature.trim().toLowerCase();
  if (expected.length !== received.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i += 1) {
    diff |= expected.charCodeAt(i) ^ received.charCodeAt(i);
  }
  return diff === 0;
}

export async function GET(): Promise<Response> {
  const creds = getRazorpayCredentials();
  return json({ configured: creds !== null });
}

export async function POST(request: Request): Promise<Response> {
  const creds = getRazorpayCredentials();
  if (!creds) {
    return json(
      {
        ok: false,
        code: 'RAZORPAY_NOT_CONFIGURED',
        error: 'Add RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in Vercel Environment Variables.'
      },
      503
    );
  }

  let body: CreateOrderBody | VerifyPaymentBody;
  try {
    body = (await request.json()) as CreateOrderBody | VerifyPaymentBody;
  } catch {
    return json({ ok: false, error: 'Invalid JSON request body.' }, 400);
  }

  if (body?.action === 'verify') {
    const orderId = String(body.razorpay_order_id || '').trim();
    const paymentId = String(body.razorpay_payment_id || '').trim();
    const signature = String(body.razorpay_signature || '').trim();
    if (!orderId || !paymentId || !signature) {
      return json({ verified: false, error: 'Missing Razorpay verification fields.' }, 400);
    }

    const verified = await verifyRazorpaySignature(orderId, paymentId, signature, creds.keySecret);
    if (!verified) {
      return json({ verified: false, error: 'Payment signature verification failed.' }, 400);
    }
    return json({ verified: true, razorpayOrderId: orderId, razorpayPaymentId: paymentId });
  }

  if (body?.action !== 'create-order' || !Array.isArray(body.items) || body.items.length === 0) {
    return json({ ok: false, error: 'Missing order items for Razorpay checkout.' }, 400);
  }

  const dbPrices = await fetchDbPrices(body.items.map((i) => Number(i.id)));
  let subtotalInr = 0;

  for (const item of body.items) {
    const qty = Math.max(1, Math.round(Number(item.quantity) || 1));
    const dbEntry = dbPrices.get(Number(item.id));
    if (dbEntry) {
      if (!dbEntry.inStock) {
        return json({ ok: false, error: 'One or more selected items are currently sold out.' }, 409);
      }
      subtotalInr += dbEntry.price * qty;
      continue;
    }

    const starterPrice = STARTER_PRICES[Number(item.id)];
    const fallbackPrice = starterPrice ?? Math.round(Number(item.unitPriceInr) || 0);
    if (fallbackPrice <= 0) {
      return json({ ok: false, error: 'Invalid item pricing detected.' }, 400);
    }
    subtotalInr += fallbackPrice * qty;
  }

  const promoPct = resolvePromoPct(body.promoCode);
  const discountInr = Math.round((subtotalInr * promoPct) / 100);
  const totalInr = Math.max(1, subtotalInr - discountInr);
  const amountPaise = totalInr * 100;

  const authHeader = `Basic ${btoa(`${creds.keyId}:${creds.keySecret}`)}`;

  try {
    const res = await fetch(`${RAZORPAY_API}/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: authHeader
      },
      body: JSON.stringify({
        amount: amountPaise,
        currency: 'INR',
        receipt: String(body.receipt || `sc-${Date.now()}`).slice(0, 40)
      })
    });

    const data = (await res.json().catch(() => ({}))) as {
      id?: string;
      amount?: number;
      currency?: string;
      error?: { description?: string };
    };

    if (!res.ok || !data.id) {
      return json(
        { ok: false, error: data.error?.description || `Razorpay order creation failed (${res.status})` },
        res.status >= 400 ? res.status : 502
      );
    }

    return json({
      ok: true,
      keyId: creds.keyId,
      razorpayOrderId: data.id,
      amountPaise: data.amount ?? amountPaise,
      amountInr: totalInr,
      currency: data.currency || 'INR'
    });
  } catch (err) {
    return json(
      { ok: false, error: err instanceof Error ? err.message : 'Unable to connect to Razorpay.' },
      502
    );
  }
}
