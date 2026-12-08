import { Category, OrderStatusStep, PlacedOrder, Product, ShiprocketMeta } from '../types/storefront';

const ADMIN_SESSION_KEY = 'sc_admin_session_v1';

interface AdminSession {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  email: string;
}

interface SupabaseProductRow {
  id: number;
  sku: string;
  name: string;
  subtitle: string;
  category: Category;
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

function loadSession(): AdminSession | null {
  try {
    const raw = localStorage.getItem(ADMIN_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AdminSession;
    return parsed?.accessToken ? parsed : null;
  } catch {
    return null;
  }
}

function saveSession(session: AdminSession | null): void {
  try {
    if (session) {
      localStorage.setItem(ADMIN_SESSION_KEY, JSON.stringify(session));
    } else {
      localStorage.removeItem(ADMIN_SESSION_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export function getStoredAdminEmail(): string | null {
  return loadSession()?.email || null;
}

export function adminSignOut(): void {
  saveSession(null);
}

async function refreshAdminSession(current: AdminSession): Promise<AdminSession> {
  const cfg = getConfig();
  if (!cfg) throw new Error('Supabase is not configured.');

  const res = await fetch(`${cfg.url}/auth/v1/token?grant_type=refresh_token`, {
    method: 'POST',
    headers: { apikey: cfg.anonKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ refresh_token: current.refreshToken })
  });

  if (!res.ok) {
    saveSession(null);
    throw new Error('Admin session expired. Please sign in again.');
  }

  const data = (await res.json()) as {
    access_token: string;
    refresh_token: string;
    expires_in?: number;
    user?: { email?: string };
  };

  const next: AdminSession = {
    accessToken: data.access_token,
    refreshToken: data.refresh_token || current.refreshToken,
    expiresAt: Date.now() + (data.expires_in || 3600) * 1000,
    email: data.user?.email || current.email
  };
  saveSession(next);
  return next;
}

async function getValidAccessToken(): Promise<string> {
  let session = loadSession();
  if (!session) throw new Error('Please sign in to the owner dashboard.');
  if (Date.now() > session.expiresAt - 60_000) {
    session = await refreshAdminSession(session);
  }
  return session.accessToken;
}

export async function adminSignIn(email: string, password: string): Promise<string> {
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
    user?: { email?: string };
    error_description?: string;
    msg?: string;
  };

  if (!res.ok || !data.access_token) {
    throw new Error(data.error_description || data.msg || 'Invalid owner email or password.');
  }

  const resolvedEmail = data.user?.email || email.trim();
  saveSession({
    accessToken: data.access_token,
    refreshToken: data.refresh_token || '',
    expiresAt: Date.now() + (data.expires_in || 3600) * 1000,
    email: resolvedEmail
  });
  return resolvedEmail;
}

async function adminFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const cfg = getConfig();
  if (!cfg) throw new Error('Supabase is not configured.');

  let token = await getValidAccessToken();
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
    const current = loadSession();
    if (!current) throw new Error('Admin session expired. Please sign in again.');
    const refreshed = await refreshAdminSession(current);
    token = refreshed.accessToken;
    res = await makeRequest(token);
  }
  return res;
}

function rowToProduct(row: SupabaseProductRow): Product {
  return {
    id: Number(row.id),
    sku: row.sku,
    name: row.name,
    subtitle: row.subtitle || '',
    category: (row.category === 'All' ? 'Necklaces' : row.category) as Exclude<Category, 'All'>,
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

/** Saves placed customer orders centrally so the store owner sees every order in /admin. */
export async function saveOrderToDb(order: PlacedOrder): Promise<void> {
  const cfg = getConfig();
  if (!cfg) return;

  try {
    await fetch(`${cfg.url}/rest/v1/orders`, {
      method: 'POST',
      headers: {
        apikey: cfg.anonKey,
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates'
      },
      body: JSON.stringify({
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
      })
    });
  } catch {
    // Non-blocking: localStorage and Shiprocket still succeed if DB write fails.
  }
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

