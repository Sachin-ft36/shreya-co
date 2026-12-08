declare const process: { env: Record<string, string | undefined> };

const SHIPROCKET_BASE = 'https://apiv2.shiprocket.in/v1/external';
const TOKEN_TTL_MS = 9 * 24 * 60 * 60 * 1000;

interface CachedAuth {
  token: string;
  expiresAt: number;
}

interface OrderItemInput {
  name: string;
  sku: string;
  metal?: string;
  size?: string;
  quantity: number;
  unitPriceInr: number;
}

interface OrderPayloadInput {
  orderId: string;
  totalInr?: number;
  paymentMethod?: string;
  giftWrap?: boolean;
  giftNote?: string;
  items: OrderItemInput[];
  address: {
    fullName: string;
    email: string;
    phone: string;
    street: string;
    landmark?: string;
    pincode: string;
    city: string;
    state: string;
  };
}

let cachedAuth: CachedAuth | null = null;

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' }
  });
}

function getCredentials(): { email: string; password: string; pickupLocation: string } | null {
  const email = process.env.SHIPROCKET_EMAIL?.trim();
  const password = process.env.SHIPROCKET_PASSWORD?.trim();
  if (!email || !password) return null;
  return {
    email,
    password,
    pickupLocation: process.env.SHIPROCKET_PICKUP_LOCATION?.trim() || 'Primary'
  };
}

async function getShiprocketToken(forceRefresh = false): Promise<string> {
  if (!forceRefresh && cachedAuth && Date.now() < cachedAuth.expiresAt) {
    return cachedAuth.token;
  }
  const creds = getCredentials();
  if (!creds) {
    throw new Error('SHIPROCKET_NOT_CONFIGURED');
  }

  const res = await fetch(`${SHIPROCKET_BASE}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: creds.email, password: creds.password })
  });

  const data = (await res.json().catch(() => ({}))) as { token?: string; message?: string };
  if (!res.ok || !data.token) {
    throw new Error(data.message || `Shiprocket auth failed (${res.status})`);
  }

  cachedAuth = { token: data.token, expiresAt: Date.now() + TOKEN_TTL_MS };
  return data.token;
}

async function shiprocketFetch(path: string, init: RequestInit = {}): Promise<Response> {
  let token = await getShiprocketToken(false);
  let res = await fetch(`${SHIPROCKET_BASE}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...(init.headers || {})
    }
  });

  // Shiprocket tokens can be revoked early; refresh once on 401.
  if (res.status === 401) {
    cachedAuth = null;
    token = await getShiprocketToken(true);
    res = await fetch(`${SHIPROCKET_BASE}${path}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        ...(init.headers || {})
      }
    });
  }

  return res;
}

function formatIstDateTime(date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).formatToParts(date);

  const pick = (type: string) => parts.find((p) => p.type === type)?.value || '00';
  return `${pick('year')}-${pick('month')}-${pick('day')} ${pick('hour')}:${pick('minute')}`;
}

function extractShiprocketError(data: Record<string, unknown>, fallback: string): string {
  if (typeof data.message === 'string' && data.message.trim()) return data.message;
  if (data.errors && typeof data.errors === 'object') {
    const first = Object.values(data.errors as Record<string, unknown>).flat()[0];
    if (typeof first === 'string' && first.trim()) return first;
  }
  return fallback;
}

export async function POST(request: Request): Promise<Response> {
  const creds = getCredentials();
  if (!creds) {
    return json(
      {
        synced: false,
        code: 'SHIPROCKET_NOT_CONFIGURED',
        error: 'Add SHIPROCKET_EMAIL and SHIPROCKET_PASSWORD in Vercel Environment Variables.'
      },
      503
    );
  }

  let body: OrderPayloadInput;
  try {
    body = (await request.json()) as OrderPayloadInput;
  } catch {
    return json({ synced: false, error: 'Invalid JSON request body.' }, 400);
  }

  if (!body?.orderId || !Array.isArray(body.items) || body.items.length === 0 || !body.address) {
    return json({ synced: false, error: 'Missing required orderId, items, or address.' }, 400);
  }

  const phone = String(body.address.phone || '').replace(/\D/g, '').slice(-10);
  const pincode = String(body.address.pincode || '').replace(/\D/g, '');
  if (phone.length !== 10 || pincode.length !== 6) {
    return json({ synced: false, error: 'Valid 10-digit phone and 6-digit pincode are required.' }, 400);
  }

  const nameParts = String(body.address.fullName || '').trim().split(/\s+/);
  const firstName = nameParts[0] || 'Customer';
  const lastName = nameParts.slice(1).join(' ') || '.';

  const orderItems = body.items.map((item) => {
    const units = Math.max(1, Math.round(Number(item.quantity) || 1));
    const sellingPrice = Math.max(0, Number(item.unitPriceInr) || 0);
    const variant = [item.metal, item.size].filter(Boolean).join(', ');
    return {
      name: variant ? `${item.name} (${variant})` : item.name,
      sku: item.sku || `SC-${units}`,
      units,
      selling_price: sellingPrice,
      discount: 0,
      tax: 0
    };
  });

  // Shiprocket validates sub_total strictly against sum(units * selling_price).
  const itemSubTotal = orderItems.reduce((sum, it) => sum + it.units * it.selling_price, 0);
  const totalDiscount =
    typeof body.totalInr === 'number' ? Math.max(0, Math.round(itemSubTotal - body.totalInr)) : 0;

  const commentParts = ['Fashion Jewellery - Handle With Care'];
  if (body.giftWrap) {
    commentParts.push(body.giftNote ? `Gift Note: ${body.giftNote}` : 'Gift Box Requested');
  }

  const shiprocketPayload: Record<string, unknown> = {
    order_id: String(body.orderId),
    order_date: formatIstDateTime(),
    pickup_location: creds.pickupLocation,
    comment: commentParts.join(' | '),
    billing_customer_name: firstName,
    billing_last_name: lastName,
    billing_address: String(body.address.street || '').trim(),
    billing_address_2: String(body.address.landmark || '').trim(),
    billing_city: String(body.address.city || '').trim(),
    billing_pincode: pincode,
    billing_state: String(body.address.state || '').trim(),
    billing_country: 'India',
    billing_email: String(body.address.email || '').trim(),
    billing_phone: phone,
    shipping_is_billing: true,
    order_items: orderItems,
    payment_method: body.paymentMethod === 'cod' ? 'COD' : 'Prepaid',
    shipping_charges: 0,
    giftwrap_charges: 0,
    transaction_charges: 0,
    total_discount: totalDiscount,
    sub_total: itemSubTotal,
    length: 12,
    breadth: 10,
    height: 5,
    weight: 0.25
  };

  try {
    const res = await shiprocketFetch('/orders/create/adhoc', {
      method: 'POST',
      body: JSON.stringify(shiprocketPayload)
    });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;

    if (!res.ok || !data.order_id) {
      return json(
        {
          synced: false,
          error: extractShiprocketError(data, `Shiprocket order creation failed (${res.status})`)
        },
        res.status >= 400 ? res.status : 502
      );
    }

    return json({
      synced: true,
      shiprocketOrderId: Number(data.order_id),
      shipmentId: data.shipment_id ? Number(data.shipment_id) : undefined,
      status: typeof data.status === 'string' ? data.status : 'NEW',
      awbCode: typeof data.awb_code === 'string' && data.awb_code ? data.awb_code : null,
      courierName: typeof data.courier_name === 'string' && data.courier_name ? data.courier_name : null
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to reach Shiprocket';
    return json({ synced: false, error: message }, 502);
  }
}

export async function GET(request: Request): Promise<Response> {
  if (!getCredentials()) {
    return json({ ok: false, code: 'SHIPROCKET_NOT_CONFIGURED', error: 'Shiprocket not configured.' }, 503);
  }

  const url = new URL(request.url);
  const awb = url.searchParams.get('awb')?.trim();
  const shipmentId = url.searchParams.get('shipmentId')?.trim();

  if (!awb && !shipmentId) {
    return json({ ok: false, error: 'Provide awb or shipmentId query parameter.' }, 400);
  }

  const endpoint = awb
    ? `/courier/track/awb/${encodeURIComponent(awb)}`
    : `/courier/track/shipment/${encodeURIComponent(shipmentId!)}`;

  try {
    const res = await shiprocketFetch(endpoint, { method: 'GET' });
    const data = (await res.json().catch(() => ({}))) as {
      tracking_data?: {
        current_status?: string;
        track_url?: string;
        etd?: string;
        shipment_track?: Array<{ awb_code?: string; courier_name?: string; current_status?: string }>;
      };
      message?: string;
    };

    if (!res.ok) {
      return json({ ok: false, error: data.message || `Tracking lookup failed (${res.status})` }, res.status);
    }

    const td = data.tracking_data;
    const track = td?.shipment_track?.[0];
    return json({
      ok: true,
      status: track?.current_status || td?.current_status || 'NEW',
      awbCode: track?.awb_code || awb || null,
      courierName: track?.courier_name || null,
      trackUrl: td?.track_url || null,
      etd: td?.etd || null
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to fetch Shiprocket tracking';
    return json({ ok: false, error: message }, 502);
  }
}
