import {
  CartItem,
  OrderStatusStep,
  PlacedOrder,
  Product,
  SavedAddress,
  ShiprocketMeta,
  StoreCategory
} from '../types/storefront';

const ADMIN_SESSION_KEY = 'sc_admin_session_v1';
const CUSTOMER_SESSION_KEY = 'sc_customer_session_v1';

interface AuthSession {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  email: string;
  phone?: string;
  userId?: string;
  fullName?: string;
}

export interface CustomerUser {
  userId: string;
  email: string;
  phone?: string;
  fullName: string;
}

export interface CustomerProfileData {
  fullName: string;
  cart: CartItem[];
  wishlist: number[];
  addresses: SavedAddress[];
}

interface SupabaseProductRow {
  id: number;
  sku: string;
  name: string;
  subtitle: string;
  category: StoreCategory;
  base_price_inr: number;
  mrp_price_inr: number | null;
  rating: number | null;
  review_count: number | null;
  badge: string | null;
  weight_grams: number | null;
  carat_info: string | null;
  dimensions: string | null;
  hallmark: string | null;
  lead_time: string | null;
  description: string | null;
  image1: string;
  image2: string | null;
  image3: string | null;
  image4: string | null;
  sizes: string[] | null;
  size_label: string | null;
  in_stock: boolean | null;
  sort_order: number | null;
}

function getConfig(): { url: string; anonKey: string } | null {
  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
  const rawUrl = env?.VITE_SUPABASE_URL?.trim();
  const anonKey = env?.VITE_SUPABASE_ANON_KEY?.trim();
  if (!rawUrl || !anonKey) return null;
  return {
    url: rawUrl.replace(/\/rest\/v1\/?$/i, '').replace(/\/+$/, ''),
    anonKey
  };
}

export function isSupabaseConfigured(): boolean {
  return getConfig() !== null;
}

function loadSession(key: string): AuthSession | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AuthSession;
    return parsed?.accessToken ? parsed : null;
  } catch {
    return null;
  }
}

function saveSession(key: string, session: AuthSession | null): void {
  try {
    if (session) {
      localStorage.setItem(key, JSON.stringify(session));
    } else {
      localStorage.removeItem(key);
    }
  } catch {
    // ignore storage errors
  }
}

export function getStoredAdminEmail(): string | null {
  return loadSession(ADMIN_SESSION_KEY)?.email || null;
}

export function adminSignOut(): void {
  saveSession(ADMIN_SESSION_KEY, null);
}

function extractPhoneFromAuthEmail(email: string): string {
  const m = email.match(/^91([6-9]\d{9})@phone\.shreyaco\.internal$/i);
  return m ? `+91${m[1]}` : '';
}

export function getStoredCustomerUser(): CustomerUser | null {
  const s = loadSession(CUSTOMER_SESSION_KEY);
  if (!s?.userId) return null;
  const phone = s.phone || extractPhoneFromAuthEmail(s.email);
  const safeName =
    s.fullName ||
    (phone ? `Customer ${phone.slice(-4)}` : s.email.split('@')[0]);
  return { userId: s.userId, email: s.email, phone: phone || undefined, fullName: safeName };
}

export function customerSignOut(): void {
  saveSession(CUSTOMER_SESSION_KEY, null);
}

async function refreshSession(key: string, current: AuthSession): Promise<AuthSession> {
  const cfg = getConfig();
  if (!cfg) throw new Error('Supabase is not configured.');

  const res = await fetch(`${cfg.url}/auth/v1/token?grant_type=refresh_token`, {
    method: 'POST',
    headers: { apikey: cfg.anonKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ refresh_token: current.refreshToken })
  });

  if (!res.ok) {
    saveSession(key, null);
    throw new Error('Session expired. Please sign in again.');
  }

  const data = (await res.json()) as {
    access_token: string;
    refresh_token: string;
    expires_in?: number;
    user?: {
      id?: string;
      email?: string;
      phone?: string;
      user_metadata?: { full_name?: string; phone?: string };
    };
  };

  const next: AuthSession = {
    accessToken: data.access_token,
    refreshToken: data.refresh_token || current.refreshToken,
    expiresAt: Date.now() + (data.expires_in || 3600) * 1000,
    email: data.user?.email || current.email,
    phone: data.user?.user_metadata?.phone || data.user?.phone || current.phone,
    userId: data.user?.id || current.userId,
    fullName: data.user?.user_metadata?.full_name || current.fullName
  };
  saveSession(key, next);
  return next;
}

async function getValidTokenForKey(key: string): Promise<string> {
  let session = loadSession(key);
  if (!session) throw new Error('Please sign in first.');
  if (Date.now() > session.expiresAt - 60_000) {
    session = await refreshSession(key, session);
  }
  return session.accessToken;
}

async function signInWithPassword(
  key: string,
  email: string,
  password: string,
  fallbackError: string
): Promise<AuthSession> {
  const cfg = getConfig();
  if (!cfg) throw new Error('Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY first.');

  const res = await fetch(`${cfg.url}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: cfg.anonKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: email.trim(), password })
  });

  const data = (await res.json().catch(() => ({}))) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    user?: { id?: string; email?: string; user_metadata?: { full_name?: string } };
    error_description?: string;
    msg?: string;
  };

  if (!res.ok || !data.access_token) {
    throw new Error(data.error_description || data.msg || fallbackError);
  }

  const session: AuthSession = {
    accessToken: data.access_token,
    refreshToken: data.refresh_token || '',
    expiresAt: Date.now() + (data.expires_in || 3600) * 1000,
    email: data.user?.email || email.trim(),
    userId: data.user?.id,
    fullName: data.user?.user_metadata?.full_name || ''
  };
  saveSession(key, session);
  return session;
}

async function authFetch(key: string, path: string, init: RequestInit = {}): Promise<Response> {
  const cfg = getConfig();
  if (!cfg) throw new Error('Supabase is not configured.');

  let token = await getValidTokenForKey(key);
  const makeRequest = (authToken: string) =>
    fetch(`${cfg.url}${path}`, {
      ...init,
      headers: {
        apikey: cfg.anonKey,
        Authorization: `Bearer ${authToken}`,
        ...(init.headers || {})
      }
    });

  let res = await makeRequest(token);
  if (res.status === 401) {
    const current = loadSession(key);
    if (!current) throw new Error('Session expired. Please sign in again.');
    const refreshed = await refreshSession(key, current);
    token = refreshed.accessToken;
    res = await makeRequest(token);
  }
  return res;
}

const adminFetch = (path: string, init: RequestInit = {}) => authFetch(ADMIN_SESSION_KEY, path, init);
const customerFetch = (path: string, init: RequestInit = {}) =>
  authFetch(CUSTOMER_SESSION_KEY, path, init);

export async function adminSignIn(email: string, password: string): Promise<string> {
  const session = await signInWithPassword(
    ADMIN_SESSION_KEY,
    email,
    password,
    'Invalid owner email or password.'
  );
  return session.email;
}

/** Ensures only a store admin (not a regular shopper account) can manage /admin. */
export async function verifyIsStoreAdmin(): Promise<boolean> {
  try {
    const res = await adminFetch('/rest/v1/store_admins?select=email&limit=1');
    if (res.status === 404) return true; // Table not migrated yet; keep backward compat.
    if (!res.ok) return false;
    const rows = (await res.json()) as Array<{ email: string }>;
    return Array.isArray(rows) && rows.length > 0;
  } catch {
    return false;
  }
}

/** Sends a 4-digit SMS OTP to a 10-digit Indian mobile via /api/otp. */
export async function requestMobileOtp(phone: string): Promise<{
  otpToken: string;
  expiresInSeconds: number;
  maskedPhone: string;
}> {
  const res = await fetch('/api/otp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'send', phone })
  });

  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    otpToken?: string;
    expiresInSeconds?: number;
    maskedPhone?: string;
    error?: string;
  };

  if (!res.ok || !data.ok || !data.otpToken) {
    throw new Error(
      data.error ||
        (res.status === 404
          ? 'OTP API (/api/otp) runs on Vercel deployment.'
          : 'Unable to send OTP right now. Please retry.')
    );
  }

  return {
    otpToken: data.otpToken,
    expiresInSeconds: data.expiresInSeconds || 300,
    maskedPhone: data.maskedPhone || `+91 ******${phone.slice(-4)}`
  };
}

/** Verifies SMS OTP via /api/otp and stores a synced Supabase customer session. */
export async function verifyMobileOtp(params: {
  phone: string;
  otp: string;
  otpToken: string;
  marketingOptIn: boolean;
}): Promise<CustomerUser> {
  const res = await fetch('/api/otp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'verify', ...params })
  });

  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    phone?: string;
    error?: string;
    session?: {
      access_token: string;
      refresh_token: string;
      expires_in?: number;
      user?: {
        id?: string;
        email?: string;
        phone?: string;
        user_metadata?: { full_name?: string; phone?: string };
      };
    };
  };

  if (!res.ok || !data.ok || !data.session?.access_token) {
    throw new Error(data.error || 'OTP verification failed.');
  }

  const s = data.session;
  const normalizedPhone = data.phone || s.user?.user_metadata?.phone || s.user?.phone || `+91${params.phone}`;
  const email = s.user?.email || `91${params.phone}@phone.shreyaco.internal`;
  const fullName =
    s.user?.user_metadata?.full_name || `Customer ${normalizedPhone.slice(-4)}`;

  const user: CustomerUser = {
    userId: s.user?.id || '',
    email,
    phone: normalizedPhone,
    fullName
  };

  saveSession(CUSTOMER_SESSION_KEY, {
    accessToken: s.access_token,
    refreshToken: s.refresh_token || '',
    expiresAt: Date.now() + (s.expires_in || 3600) * 1000,
    email,
    phone: normalizedPhone,
    userId: user.userId,
    fullName
  });

  return user;
}

function rowToProduct(row: SupabaseProductRow): Product {
  return {
    id: Number(row.id),
    sku: row.sku,
    name: row.name,
    subtitle: row.subtitle || '',
    category: row.category,
    basePriceInr: Number(row.base_price_inr),
    mrpPriceInr: row.mrp_price_inr ? Number(row.mrp_price_inr) : undefined,
    rating: row.rating ? Number(row.rating) : 4.9,
    reviewCount: row.review_count ?? 24,
    badge: row.badge || undefined,
    weightGrams: row.weight_grams ? Number(row.weight_grams) : 6.5,
    caratInfo: row.carat_info || 'Anti-Tarnish · Stainless Steel',
    dimensions: row.dimensions || 'Standard Fit',
    hallmark: row.hallmark || 'Anti-Tarnish · Water Resistant',
    leadTime: row.lead_time || 'Dispatches Pan-India in 2 days',
    description: row.description || '',
    image1: row.image1,
    image2: row.image2 || row.image1,
    image3: row.image3 || undefined,
    image4: row.image4 || undefined,
    sizes: Array.isArray(row.sizes) && row.sizes.length > 0 ? row.sizes : ['One Size'],
    sizeLabel: row.size_label || 'Size',
    inStock: row.in_stock !== false
  };
}

function productToRow(product: Omit<Product, 'id'> & { id?: number }, sortOrder = 0) {
  return {
    ...(product.id ? { id: product.id } : {}),
    sku: product.sku,
    name: product.name,
    subtitle: product.subtitle,
    category: product.category,
    base_price_inr: Math.round(product.basePriceInr),
    mrp_price_inr: product.mrpPriceInr ? Math.round(product.mrpPriceInr) : null,
    rating: product.rating ?? 4.9,
    review_count: product.reviewCount ?? 24,
    badge: product.badge?.trim() || null,
    weight_grams: product.weightGrams || 6.5,
    carat_info: product.caratInfo || 'Anti-Tarnish · Stainless Steel',
    dimensions: product.dimensions || 'Standard Fit',
    hallmark: product.hallmark || 'Anti-Tarnish · Water Resistant',
    lead_time: product.leadTime || 'Dispatches Pan-India in 2 days',
    description: product.description || '',
    image1: product.image1,
    image2: product.image2 || product.image1,
    image3: product.image3 || null,
    image4: product.image4 || null,
    sizes: product.sizes.length > 0 ? product.sizes : ['One Size'],
    size_label: product.sizeLabel || 'Size',
    in_stock: product.inStock !== false,
    sort_order: sortOrder
  };
}

/** Fetches live catalog from Supabase; returns null when unconfigured or empty. */
export async function fetchLiveProducts(): Promise<Product[] | null> {
  const cfg = getConfig();
  if (!cfg) return null;

  try {
    const res = await fetch(`${cfg.url}/rest/v1/products?select=*&order=sort_order.asc,id.desc`, {
      headers: { apikey: cfg.anonKey }
    });
    if (!res.ok) return null;
    const rows = (await res.json()) as SupabaseProductRow[];
    if (!Array.isArray(rows) || rows.length === 0) return null;
    return rows.map(rowToProduct);
  } catch {
    return null;
  }
}

export async function fetchAdminProducts(): Promise<Product[]> {
  const res = await adminFetch('/rest/v1/products?select=*&order=sort_order.asc,id.desc');
  if (!res.ok) throw new Error('Unable to load products from Supabase.');
  const rows = (await res.json()) as SupabaseProductRow[];
  return Array.isArray(rows) ? rows.map(rowToProduct) : [];
}

export async function saveAdminProduct(
  draft: Omit<Product, 'id'> & { id?: number },
  isNew: boolean
): Promise<Product> {
  const payload = productToRow(draft);
  const path = isNew
    ? '/rest/v1/products'
    : `/rest/v1/products?id=eq.${encodeURIComponent(String(draft.id))}`;
  const res = await adminFetch(path, {
    method: isNew ? 'POST' : 'PATCH',
    headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' },
    body: JSON.stringify(payload)
  });

  const data = (await res.json().catch(() => [])) as SupabaseProductRow[] & { message?: string };
  if (!res.ok || !Array.isArray(data) || !data[0]) {
    throw new Error(data?.message || 'Unable to save product.');
  }
  return rowToProduct(data[0]);
}

export async function deleteAdminProduct(id: number): Promise<void> {
  const res = await adminFetch(`/rest/v1/products?id=eq.${encodeURIComponent(String(id))}`, {
    method: 'DELETE'
  });
  if (!res.ok) throw new Error('Unable to delete product.');
}

export async function seedDefaultProducts(defaults: Product[]): Promise<Product[]> {
  const rows = defaults.map((prod, idx) => productToRow(prod, idx));
  const res = await adminFetch('/rest/v1/products?on_conflict=id', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Prefer: 'resolution=merge-duplicates,return=representation'
    },
    body: JSON.stringify(rows)
  });
  const data = (await res.json().catch(() => [])) as SupabaseProductRow[] & { message?: string };
  if (!res.ok || !Array.isArray(data)) {
    throw new Error(data?.message || 'Unable to import default products.');
  }
  return data.map(rowToProduct);
}

/** Uploads an image file to Supabase Storage and returns its public CDN URL. */
export async function uploadProductImage(file: File): Promise<string> {
  const cfg = getConfig();
  if (!cfg) throw new Error('Supabase is not configured.');

  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '-').toLowerCase();
  const objectPath = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}-${safeName}`;
  const res = await adminFetch(`/storage/v1/object/product-images/${objectPath}`, {
    method: 'POST',
    headers: {
      'Content-Type': file.type || 'image/jpeg',
      'x-upsert': 'true'
    },
    body: file
  });

  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { message?: string };
    throw new Error(err.message || 'Image upload failed.');
  }

  return `${cfg.url}/storage/v1/object/public/product-images/${objectPath}`;
}

/** Saves placed customer orders centrally so both owner (/admin) and customer (any device) see them. */
export async function saveOrderToDb(order: PlacedOrder): Promise<void> {
  const cfg = getConfig();
  if (!cfg) return;

  const customer = loadSession(CUSTOMER_SESSION_KEY);
  const headers: Record<string, string> = {
    apikey: cfg.anonKey,
    'Content-Type': 'application/json',
    Prefer: 'resolution=merge-duplicates'
  };
  if (customer?.accessToken) {
    headers.Authorization = `Bearer ${customer.accessToken}`;
  }

  const baseRow = {
    order_id: order.orderId,
    placed_at: order.placedAt,
    status_step: order.statusStep,
    cancelled: Boolean(order.cancelled),
    total_inr: Math.round(order.totalInr),
    payment_method: order.paymentMethod,
    customer_name: order.address.fullName,
    customer_phone: order.address.phone,
    customer_email: order.address.email,
    pincode: order.address.pincode,
    payload: order,
    shiprocket: order.shiprocket || null
  };

  try {
    const bodyWithUser = customer?.userId ? { ...baseRow, user_id: customer.userId } : baseRow;
    const res = await fetch(`${cfg.url}/rest/v1/orders`, {
      method: 'POST',
      headers,
      body: JSON.stringify(bodyWithUser)
    });

    // Backward-compatible fallback if orders.user_id SQL migration hasn't been executed yet.
    if (!res.ok && customer?.userId) {
      await fetch(`${cfg.url}/rest/v1/orders`, {
        method: 'POST',
        headers: {
          apikey: cfg.anonKey,
          'Content-Type': 'application/json',
          Prefer: 'resolution=merge-duplicates'
        },
        body: JSON.stringify(baseRow)
      });
    }
  } catch {
    // Non-blocking: localStorage and Shiprocket still succeed if DB write fails.
  }
}

export async function fetchCustomerProfile(): Promise<CustomerProfileData | null> {
  const session = loadSession(CUSTOMER_SESSION_KEY);
  if (!session?.userId) return null;

  const res = await customerFetch(
    `/rest/v1/customer_profiles?user_id=eq.${encodeURIComponent(session.userId)}&select=full_name,cart,wishlist,addresses`
  );
  if (!res.ok) return null;
  const rows = (await res.json()) as Array<{
    full_name?: string;
    cart?: CartItem[];
    wishlist?: number[];
    addresses?: SavedAddress[];
  }>;
  const row = rows[0];
  if (!row) return null;

  return {
    fullName: row.full_name || session.fullName || '',
    cart: Array.isArray(row.cart) ? row.cart : [],
    wishlist: Array.isArray(row.wishlist) ? row.wishlist : [],
    addresses: Array.isArray(row.addresses) ? row.addresses : []
  };
}

export async function upsertCustomerProfile(data: CustomerProfileData): Promise<void> {
  const session = loadSession(CUSTOMER_SESSION_KEY);
  if (!session?.userId) return;

  await customerFetch('/rest/v1/customer_profiles?on_conflict=user_id', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Prefer: 'resolution=merge-duplicates'
    },
    body: JSON.stringify({
      user_id: session.userId,
      full_name: data.fullName,
      cart: data.cart,
      wishlist: data.wishlist,
      addresses: data.addresses,
      updated_at: new Date().toISOString()
    })
  });
}

export async function fetchCustomerOrders(): Promise<PlacedOrder[]> {
  if (!loadSession(CUSTOMER_SESSION_KEY)) return [];
  const res = await customerFetch(
    '/rest/v1/orders?select=payload,status_step,cancelled,shiprocket&order=created_at.desc'
  );
  if (!res.ok) return [];
  const rows = (await res.json()) as Array<{
    payload: PlacedOrder;
    status_step: OrderStatusStep;
    cancelled: boolean;
    shiprocket: ShiprocketMeta | null;
  }>;
  return rows.map((row) => ({
    ...row.payload,
    statusStep: row.status_step,
    cancelled: row.cancelled,
    shiprocket: row.shiprocket ?? row.payload.shiprocket
  }));
}

export async function cancelCustomerOrderInDb(orderId: string): Promise<void> {
  if (!loadSession(CUSTOMER_SESSION_KEY)) return;
  await customerFetch(`/rest/v1/orders?order_id=eq.${encodeURIComponent(orderId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ cancelled: true })
  }).catch(() => {});
}

export async function fetchAllOrdersAdmin(): Promise<PlacedOrder[]> {
  const res = await adminFetch(
    '/rest/v1/orders?select=payload,status_step,cancelled,shiprocket&order=created_at.desc'
  );
  if (!res.ok) throw new Error('Unable to load orders.');
  const rows = (await res.json()) as Array<{
    payload: PlacedOrder;
    status_step: OrderStatusStep;
    cancelled: boolean;
    shiprocket: ShiprocketMeta | null;
  }>;
  return rows.map((row) => ({
    ...row.payload,
    statusStep: row.status_step,
    cancelled: row.cancelled,
    shiprocket: row.shiprocket ?? row.payload.shiprocket
  }));
}

export async function updateOrderInDb(
  orderId: string,
  patch: { statusStep?: OrderStatusStep; cancelled?: boolean; shiprocket?: ShiprocketMeta }
): Promise<void> {
  const body: Record<string, unknown> = {};
  if (patch.statusStep !== undefined) body.status_step = patch.statusStep;
  if (patch.cancelled !== undefined) body.cancelled = patch.cancelled;
  if (patch.shiprocket !== undefined) body.shiprocket = patch.shiprocket;

  await adminFetch(`/rest/v1/orders?order_id=eq.${encodeURIComponent(orderId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
}

