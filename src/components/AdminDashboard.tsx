import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Edit3,
  ImagePlus,
  Loader2,
  Lock,
  LogOut,
  MessageSquare,
  Package,
  Plus,
  Printer,
  RefreshCw,
  ShoppingBag,
  Trash2,
  Truck,
  Upload
} from 'lucide-react';
import { PRODUCTS as DEFAULT_PRODUCTS } from '../data/catalog';
import {
  OrderStatusStep,
  PlacedOrder,
  Product,
  StoreCategory
} from '../types/storefront';
import { fetchShiprocketTracking, syncOrderToShiprocket } from '../utils/shiprocket';
import {
  adminSignIn,
  adminSignOut,
  deleteAdminProduct,
  fetchAdminProducts,
  fetchAllOrdersAdmin,
  getStoredAdminEmail,
  isSupabaseConfigured,
  saveAdminProduct,
  seedDefaultProducts,
  updateOrderInDb,
  uploadProductImage,
  verifyIsStoreAdmin
} from '../utils/supabase';
import { getWhatsAppOrderUrl, printShippingLabel } from '../utils/whatsapp';

interface AdminDashboardProps {
  onExit: () => void;
  onProductsChanged: (nextProducts: Product[]) => void;
  onNotify: (msg: string) => void;
}

type AdminTab = 'products' | 'orders';

interface ProductFormState {
  id?: number;
  name: string;
  subtitle: string;
  category: StoreCategory;
  sku: string;
  basePriceInr: string;
  mrpPriceInr: string;
  badge: string;
  weightGrams: string;
  caratInfo: string;
  dimensions: string;
  sizesInput: string;
  description: string;
  image1: string;
  image2: string;
  image3: string;
  image4: string;
  inStock: boolean;
}

const EMPTY_FORM: ProductFormState = {
  name: '',
  subtitle: 'Anti-Tarnish · Daily Wear',
  category: 'Necklaces',
  sku: '',
  basePriceInr: '',
  mrpPriceInr: '',
  badge: 'New Drop',
  weightGrams: '6.5',
  caratInfo: 'Anti-Tarnish · Stainless Steel',
  dimensions: 'Standard Fit',
  sizesInput: 'One Size',
  description: '',
  image1: '',
  image2: '',
  image3: '',
  image4: '',
  inStock: true
};

const ORDER_STAGES = [
  'Order Confirmed',
  'Anti-Tarnish Quality Check',
  'Express Dispatch',
  'Delivered to Doorstep'
];

function toFormState(p: Product): ProductFormState {
  return {
    id: p.id,
    name: p.name,
    subtitle: p.subtitle,
    category: p.category,
    sku: p.sku,
    basePriceInr: String(p.basePriceInr),
    mrpPriceInr: p.mrpPriceInr ? String(p.mrpPriceInr) : '',
    badge: p.badge || '',
    weightGrams: String(p.weightGrams || 6.5),
    caratInfo: p.caratInfo,
    dimensions: p.dimensions,
    sizesInput: p.sizes.join(', '),
    description: p.description,
    image1: p.image1,
    image2: p.image2 || '',
    image3: p.image3 || '',
    image4: p.image4 || '',
    inStock: p.inStock !== false
  };
}

function generateSku(category: StoreCategory): string {
  const prefixMap: Record<StoreCategory, string> = {
    Rings: 'RG',
    Necklaces: 'NK',
    Earrings: 'ER',
    Bracelets: 'BR'
  };
  return `SC-${prefixMap[category]}-${Math.floor(100 + Math.random() * 899)}`;
}

/** Single-Store Owner Admin Panel (/admin) for managing products, photos, stock & orders. */
export function AdminDashboard({
  onExit,
  onProductsChanged,
  onNotify
}: AdminDashboardProps) {
  const configured = isSupabaseConfigured();
  const [adminEmail, setAdminEmail] = useState<string | null>(() => getStoredAdminEmail());
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [authError, setAuthError] = useState('');
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  const [tab, setTab] = useState<AdminTab>('products');
  const [products, setProducts] = useState<Product[]>([]);
  const [orders, setOrders] = useState<PlacedOrder[]>([]);
  const [loading, setLoading] = useState(false);

  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<ProductFormState>(EMPTY_FORM);
  const [isSaving, setIsSaving] = useState(false);
  const [uploadingSlot, setUploadingSlot] = useState<string | null>(null);
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [busyStockId, setBusyStockId] = useState<number | null>(null);
  const [stockFilter, setStockFilter] = useState<'all' | 'in_stock' | 'out_of_stock'>('all');

  const loadDashboardData = async () => {
    if (!configured || !getStoredAdminEmail()) return;
    setLoading(true);
    try {
      const isAdmin = await verifyIsStoreAdmin();
      if (!isAdmin) {
        adminSignOut();
        setAdminEmail(null);
        setAuthError('Access restricted: this account is not a store owner.');
        return;
      }
      const [prodList, orderList] = await Promise.all([
        fetchAdminProducts(),
        fetchAllOrdersAdmin()
      ]);
      setProducts(prodList);
      if (prodList.length > 0) {
        onProductsChanged(prodList);
      }
      setOrders(orderList);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to load dashboard';
      onNotify(msg);
      if (msg.toLowerCase().includes('sign in') || msg.toLowerCase().includes('expired')) {
        setAdminEmail(null);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (adminEmail && configured) {
      void loadDashboardData();
    }
  }, [adminEmail, configured]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setIsLoggingIn(true);
    try {
      const email = await adminSignIn(loginEmail, loginPassword);
      setAdminEmail(email);
      setLoginPassword('');
      onNotify('Signed in to Owner Panel');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Login failed.');
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleSignOut = () => {
    adminSignOut();
    setAdminEmail(null);
    setProducts([]);
    setOrders([]);
  };

  const handleImageFile = async (
    slot: 'image1' | 'image2' | 'image3' | 'image4',
    file?: File
  ) => {
    if (!file) return;
    setUploadingSlot(slot);
    try {
      const url = await uploadProductImage(file);
      setForm((prev) => ({
        ...prev,
        [slot]: url,
        ...(slot === 'image1' && !prev.image2 ? { image2: url } : {})
      }));
      onNotify('Photo uploaded');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploadingSlot(null);
    }
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    const price = Number(form.basePriceInr);
    if (!form.name.trim() || !Number.isFinite(price) || price <= 0) {
      onNotify('Enter product name and valid selling price');
      return;
    }
    if (!form.image1.trim()) {
      onNotify('Upload or paste at least Primary Photo (Image 1)');
      return;
    }

    const sizes = form.sizesInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const payload: Omit<Product, 'id'> & { id?: number } = {
      ...(form.id ? { id: form.id } : {}),
      sku: form.sku.trim() || generateSku(form.category),
      name: form.name.trim(),
      subtitle: form.subtitle.trim() || 'Anti-Tarnish · Daily Wear',
      category: form.category,
      basePriceInr: Math.round(price),
      mrpPriceInr: Number(form.mrpPriceInr) > price ? Math.round(Number(form.mrpPriceInr)) : undefined,
      badge: form.badge.trim() || undefined,
      weightGrams: Number(form.weightGrams) || 6.5,
      caratInfo: form.caratInfo.trim() || 'Anti-Tarnish · Stainless Steel',
      dimensions: form.dimensions.trim() || 'Standard Fit',
      hallmark: 'Anti-Tarnish · Water Resistant',
      leadTime: 'Dispatches Pan-India in 2 days',
      description:
        form.description.trim() ||
        'Crafted for everyday aesthetic layering with hypoallergenic, skin-safe anti-tarnish finish.',
      image1: form.image1.trim(),
      image2: form.image2.trim() || form.image1.trim(),
      image3: form.image3.trim() || undefined,
      image4: form.image4.trim() || undefined,
      sizes: sizes.length > 0 ? sizes : ['One Size'],
      sizeLabel: form.category === 'Rings' ? 'Ring Size' : 'Size',
      inStock: form.inStock
    };

    setIsSaving(true);
    try {
      const saved = await saveAdminProduct(payload, !form.id);
      const next = form.id
        ? products.map((p) => (p.id === saved.id ? saved : p))
        : [saved, ...products];
      setProducts(next);
      onProductsChanged(next);
      setFormOpen(false);
      setForm(EMPTY_FORM);
      onNotify(form.id ? `Updated ${saved.name}` : `Published ${saved.name} to live website`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to save product');
    } finally {
      setIsSaving(false);
    }
  };

  const handleSetStock = async (prod: Product, nextInStock: boolean) => {
    if ((prod.inStock !== false) === nextInStock) return;
    setBusyStockId(prod.id);
    try {
      const saved = await saveAdminProduct({ ...prod, inStock: nextInStock }, false);
      const next = products.map((p) => (p.id === saved.id ? saved : p));
      setProducts(next);
      onProductsChanged(next);
      onNotify(`${saved.name} marked ${saved.inStock ? 'In Stock' : 'Out of Stock'}`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Stock update failed');
    } finally {
      setBusyStockId(null);
    }
  };

  const handleDeleteProduct = async (prod: Product) => {
    if (!window.confirm(`Delete "${prod.name}" from your live website?`)) return;
    try {
      await deleteAdminProduct(prod.id);
      const next = products.filter((p) => p.id !== prod.id);
      setProducts(next);
      if (next.length > 0) onProductsChanged(next);
      onNotify(`Removed ${prod.name}`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Delete failed');
    }
  };

  const handleImportDefaults = async () => {
    setLoading(true);
    try {
      const imported = await seedDefaultProducts(DEFAULT_PRODUCTS);
      setProducts(imported);
      onProductsChanged(imported);
      onNotify(`Imported ${imported.length} products into database`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Import failed');
    } finally {
      setLoading(false);
    }
  };

  const handlePushShiprocket = async (order: PlacedOrder) => {
    setBusyOrderId(order.orderId);
    const meta = await syncOrderToShiprocket(order);
    await updateOrderInDb(order.orderId, { shiprocket: meta }).catch(() => {});
    setOrders((prev) =>
      prev.map((o) => (o.orderId === order.orderId ? { ...o, shiprocket: meta } : o))
    );
    setBusyOrderId(null);
    onNotify(meta.synced ? `Order ${order.orderId} pushed to Shiprocket` : meta.error || 'Sync failed');
  };

  const handleRefreshTrack = async (order: PlacedOrder) => {
    if (!order.shiprocket) return;
    setBusyOrderId(order.orderId);
    const res = await fetchShiprocketTracking(order.shiprocket);
    if (res.ok && res.patch) {
      const nextMeta = { ...order.shiprocket, ...res.patch };
      await updateOrderInDb(order.orderId, {
        shiprocket: nextMeta,
        statusStep: res.statusStep
      }).catch(() => {});
      setOrders((prev) =>
        prev.map((o) =>
          o.orderId === order.orderId
            ? { ...o, shiprocket: nextMeta, statusStep: res.statusStep ?? o.statusStep }
            : o
        )
      );
      onNotify(`Tracking synced: ${nextMeta.status}`);
    } else {
      onNotify(res.error || 'Unable to refresh tracking');
    }
    setBusyOrderId(null);
  };

  const handleStageChange = async (order: PlacedOrder, nextStep: OrderStatusStep) => {
    setOrders((prev) =>
      prev.map((o) => (o.orderId === order.orderId ? { ...o, statusStep: nextStep } : o))
    );
    await updateOrderInDb(order.orderId, { statusStep: nextStep }).catch(() => {});
    onNotify(`Updated ${order.orderId} to ${ORDER_STAGES[nextStep]}`);
  };

  return (
    <div className="min-h-screen bg-[#FAF1F0] text-[#2B1C1E]">
      {/* Top Owner Bar */}
      <header className="border-b border-[#2B1C1E]/15 bg-[#FDF8F7] px-5 md:px-10 py-4 flex flex-wrap items-center justify-between gap-4 sticky top-0 z-30">
        <div className="flex items-center space-x-3">
          <img src="/shreya-logo-seal.png" alt="Shreya & Co." className="w-8 h-8 object-contain" />
          <div>
            <span className="font-serif text-lg tracking-[0.2em] uppercase block">
              SHREYA &amp; CO. · Owner Admin
            </span>
            <span className="text-[10px] uppercase tracking-[0.2em] text-[#9A6058]">
              Single-Store Catalog &amp; Order Manager
            </span>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {adminEmail && (
            <span className="hidden sm:inline text-xs text-[#2B1C1E]/70">{adminEmail}</span>
          )}
          <button
            type="button"
            onClick={onExit}
            className="inline-flex items-center space-x-1.5 border border-[#2B1C1E]/25 px-3.5 py-2 text-[10px] uppercase tracking-[0.18em] hover:border-[#2B1C1E]"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Website</span>
          </button>
          {adminEmail && (
            <button
              type="button"
              onClick={handleSignOut}
              className="inline-flex items-center space-x-1.5 bg-[#2B1C1E] text-[#FAF1F0] px-3.5 py-2 text-[10px] uppercase tracking-[0.18em] hover:bg-[#9A6058]"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
          )}
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-5 md:px-10 py-8 md:py-12">
        {!configured ? (
          <div className="max-w-xl mx-auto bg-[#FDF8F7] border border-[#2B1C1E]/15 p-7 space-y-4">
            <div className="flex items-center space-x-2 text-[#9A6058]">
              <Lock className="w-4 h-4" />
              <span className="text-[10px] uppercase tracking-[0.24em]">Setup Required</span>
            </div>
            <h1 className="font-serif text-2xl">Connect Supabase to Activate Owner Panel</h1>
            <p className="text-xs text-[#2B1C1E]/75 leading-relaxed">
              Run <code className="bg-[#F3E4E2] px-1.5 py-0.5">supabase/schema.sql</code> in your
              Supabase SQL Editor, create one owner user in Authentication (and turn off public
              signup), then add these two Environment Variables in Vercel:
            </p>
            <ul className="text-xs font-mono-spec bg-[#FAF1F0] border border-[#2B1C1E]/15 p-3.5 space-y-1">
              <li>VITE_SUPABASE_URL</li>
              <li>VITE_SUPABASE_ANON_KEY</li>
            </ul>
          </div>
        ) : !adminEmail ? (
          <form
            onSubmit={handleLogin}
            className="max-w-md mx-auto bg-[#FDF8F7] border border-[#2B1C1E]/18 p-8 space-y-5 shadow-sm"
          >
            <div className="space-y-1">
              <span className="text-[10px] uppercase tracking-[0.25em] text-[#9A6058] block">
                Private Storefront Access
              </span>
              <h1 className="font-serif text-3xl font-light">Owner Sign In</h1>
              <p className="text-xs text-[#2B1C1E]/65">
                Sign in to add products, upload photos, update prices, and view customer orders.
              </p>
            </div>

            {authError && (
              <p className="text-xs text-[#8B3A2B] bg-[#F7EBE9] border border-[#8B3A2B]/30 px-3 py-2">
                {authError}
              </p>
            )}

            <div className="space-y-1.5">
              <label className="text-[10px] uppercase tracking-[0.2em] block">Owner Email</label>
              <input
                type="email"
                required
                value={loginEmail}
                onChange={(e) => setLoginEmail(e.target.value)}
                placeholder="owner@shreyaandco.com"
                className="w-full border border-[#2B1C1E]/25 bg-white px-3.5 py-2.5 text-sm focus:outline-none focus:border-[#2B1C1E]"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-[10px] uppercase tracking-[0.2em] block">Password</label>
              <input
                type="password"
                required
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full border border-[#2B1C1E]/25 bg-white px-3.5 py-2.5 text-sm focus:outline-none focus:border-[#2B1C1E]"
              />
            </div>

            <button
              type="submit"
              disabled={isLoggingIn}
              className="w-full bg-[#2B1C1E] text-[#FAF1F0] py-3.5 text-[11px] uppercase tracking-[0.22em] font-medium hover:bg-[#9A6058] transition-colors disabled:opacity-60"
            >
              {isLoggingIn ? 'Signing In...' : 'Open Owner Dashboard'}
            </button>
          </form>
        ) : (
          <div className="space-y-6">
            {/* Tabs + Quick Action */}
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#2B1C1E]/15 pb-4">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setTab('products')}
                  className={`inline-flex items-center space-x-2 px-4 py-2.5 text-[11px] uppercase tracking-[0.2em] border transition-colors ${
                    tab === 'products'
                      ? 'bg-[#2B1C1E] text-[#FAF1F0] border-[#2B1C1E]'
                      : 'border-[#2B1C1E]/20 bg-[#FDF8F7] hover:border-[#2B1C1E]'
                  }`}
                >
                  <ShoppingBag className="w-3.5 h-3.5" />
                  <span>Products ({products.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTab('orders')}
                  className={`inline-flex items-center space-x-2 px-4 py-2.5 text-[11px] uppercase tracking-[0.2em] border transition-colors ${
                    tab === 'orders'
                      ? 'bg-[#2B1C1E] text-[#FAF1F0] border-[#2B1C1E]'
                      : 'border-[#2B1C1E]/20 bg-[#FDF8F7] hover:border-[#2B1C1E]'
                  }`}
                >
                  <Package className="w-3.5 h-3.5" />
                  <span>Customer Orders ({orders.length})</span>
                </button>
              </div>

              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => void loadDashboardData()}
                  disabled={loading}
                  className="inline-flex items-center space-x-1.5 border border-[#2B1C1E]/25 px-3 py-2 text-[10px] uppercase tracking-[0.18em] hover:border-[#2B1C1E]"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                  <span>Refresh</span>
                </button>
                {tab === 'products' && (
                  <button
                    type="button"
                    onClick={() => {
                      setForm(EMPTY_FORM);
                      setFormOpen(true);
                    }}
                    className="inline-flex items-center space-x-1.5 bg-[#2B1C1E] text-[#FAF1F0] px-4 py-2 text-[10px] uppercase tracking-[0.2em] font-medium hover:bg-[#9A6058]"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add New Product</span>
                  </button>
                )}
              </div>
            </div>

            {/* PRODUCTS TAB */}
            {tab === 'products' && (
              <div className="space-y-6">
                {formOpen && (
                  <form
                    onSubmit={handleSaveProduct}
                    className="bg-[#FDF8F7] border border-[#2B1C1E]/20 p-6 md:p-8 space-y-5"
                  >
                    <div className="flex items-center justify-between border-b border-[#2B1C1E]/10 pb-3">
                      <h2 className="font-serif text-2xl font-light">
                        {form.id ? `Edit: ${form.name}` : 'Add New Product to Store'}
                      </h2>
                      <button
                        type="button"
                        onClick={() => {
                          setFormOpen(false);
                          setForm(EMPTY_FORM);
                        }}
                        className="text-xs uppercase tracking-[0.18em] text-[#2B1C1E]/65 hover:text-[#2B1C1E]"
                      >
                        Cancel
                      </button>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                      <div className="md:col-span-2 space-y-1">
                        <label className="text-[10px] uppercase tracking-[0.18em] block">
                          Product Name *
                        </label>
                        <input
                          required
                          value={form.name}
                          onChange={(e) => setForm({ ...form, name: e.target.value })}
                          placeholder="e.g. Pearl Drop Hoop Earrings"
                          className="w-full border border-[#2B1C1E]/25 bg-white px-3 py-2 text-sm"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="text-[10px] uppercase tracking-[0.18em] block">
                          Category *
                        </label>
                        <select
                          value={form.category}
                          onChange={(e) =>
                            setForm({ ...form, category: e.target.value as StoreCategory })
                          }
                          className="w-full border border-[#2B1C1E]/25 bg-white px-3 py-2 text-sm"
                        >
                          <option value="Rings">Rings</option>
                          <option value="Necklaces">Necklaces</option>
                          <option value="Earrings">Earrings</option>
                          <option value="Bracelets">Bracelets</option>
                        </select>
                      </div>

                      <div className="space-y-1">
                        <label className="text-[10px] uppercase tracking-[0.18em] block">
                          Selling Price (₹) *
                        </label>
                        <input
                          type="number"
                          min={1}
                          required
                          value={form.basePriceInr}
                          onChange={(e) => setForm({ ...form, basePriceInr: e.target.value })}
                          placeholder="e.g. 899"
                          className="w-full border border-[#2B1C1E]/25 bg-white px-3 py-2 text-sm"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="text-[10px] uppercase tracking-[0.18em] block">
                          Original MRP (₹)
                        </label>
                        <input
                          type="number"
                          min={0}
                          value={form.mrpPriceInr}
                          onChange={(e) => setForm({ ...form, mrpPriceInr: e.target.value })}
                          placeholder="e.g. 1499"
                          className="w-full border border-[#2B1C1E]/25 bg-white px-3 py-2 text-sm"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="text-[10px] uppercase tracking-[0.18em] block">
                          SKU Code (Optional)
                        </label>
                        <input
                          value={form.sku}
                          onChange={(e) => setForm({ ...form, sku: e.target.value })}
                          placeholder="Auto-generated if empty"
                          className="w-full border border-[#2B1C1E]/25 bg-white px-3 py-2 text-sm"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="text-[10px] uppercase tracking-[0.18em] block">
                          Subtitle
                        </label>
                        <input
                          value={form.subtitle}
                          onChange={(e) => setForm({ ...form, subtitle: e.target.value })}
                          placeholder="Anti-Tarnish · Everyday Wear"
                          className="w-full border border-[#2B1C1E]/25 bg-white px-3 py-2 text-sm"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="text-[10px] uppercase tracking-[0.18em] block">
                          Sizes (Comma Separated)
                        </label>
                        <input
                          value={form.sizesInput}
                          onChange={(e) => setForm({ ...form, sizesInput: e.target.value })}
                          placeholder="One Size or 6, 7, 8"
                          className="w-full border border-[#2B1C1E]/25 bg-white px-3 py-2 text-sm"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="text-[10px] uppercase tracking-[0.18em] block">
                          Tag / Badge
                        </label>
                        <input
                          value={form.badge}
                          onChange={(e) => setForm({ ...form, badge: e.target.value })}
                          placeholder="Bestseller / New Drop"
                          className="w-full border border-[#2B1C1E]/25 bg-white px-3 py-2 text-sm"
                        />
                      </div>

                      <div className="md:col-span-3 space-y-1">
                        <label className="text-[10px] uppercase tracking-[0.18em] block">
                          Description
                        </label>
                        <textarea
                          rows={2}
                          value={form.description}
                          onChange={(e) => setForm({ ...form, description: e.target.value })}
                          placeholder="Short description about styling, anti-tarnish finish, and fit..."
                          className="w-full border border-[#2B1C1E]/25 bg-white px-3 py-2 text-sm"
                        />
                      </div>
                    </div>

                    {/* Photo Uploads (Up to 4 photos) */}
                    <div className="space-y-2 border-t border-[#2B1C1E]/10 pt-4">
                      <span className="text-[10px] uppercase tracking-[0.2em] text-[#9A6058] block">
                        Product Photos (Upload directly from Phone / PC or paste URL)
                      </span>
                      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
                        {(['image1', 'image2', 'image3', 'image4'] as const).map((slot, idx) => (
                          <div
                            key={slot}
                            className="border border-[#2B1C1E]/15 bg-white p-3 space-y-2"
                          >
                            <div className="flex items-center justify-between text-[10px] uppercase tracking-[0.15em]">
                              <span>
                                Photo {idx + 1} {idx === 0 ? '*' : ''}
                              </span>
                              <label className="cursor-pointer inline-flex items-center space-x-1 text-[#9A6058] hover:text-[#2B1C1E]">
                                {uploadingSlot === slot ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Upload className="w-3.5 h-3.5" />
                                )}
                                <span>Upload</span>
                                <input
                                  type="file"
                                  accept="image/*"
                                  className="hidden"
                                  onChange={(e) => void handleImageFile(slot, e.target.files?.[0])}
                                />
                              </label>
                            </div>
                            {form[slot] ? (
                              <img
                                src={form[slot]}
                                alt={`Preview ${idx + 1}`}
                                className="w-full h-24 object-cover bg-[#F3E4E2]"
                              />
                            ) : (
                              <div className="w-full h-24 bg-[#FAF1F0] flex items-center justify-center text-[#2B1C1E]/30">
                                <ImagePlus className="w-5 h-5" />
                              </div>
                            )}
                            <input
                              value={form[slot]}
                              onChange={(e) => setForm({ ...form, [slot]: e.target.value })}
                              placeholder="Or paste image URL..."
                              className="w-full border border-[#2B1C1E]/20 px-2 py-1 text-[11px]"
                            />
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
                      <div className="flex items-center gap-2.5">
                        <label
                          htmlFor="admin-form-stock"
                          className="text-[10px] uppercase tracking-[0.18em] text-[#2B1C1E]/75"
                        >
                          Stock Status:
                        </label>
                        <select
                          id="admin-form-stock"
                          value={form.inStock ? 'in_stock' : 'out_of_stock'}
                          onChange={(e) =>
                            setForm({ ...form, inStock: e.target.value === 'in_stock' })
                          }
                          className="border border-[#2B1C1E]/25 bg-white px-3 py-1.5 text-xs font-medium focus:outline-none focus:border-[#2B1C1E]"
                        >
                          <option value="in_stock">In Stock (Available)</option>
                          <option value="out_of_stock">Out of Stock</option>
                        </select>
                      </div>

                      <button
                        type="submit"
                        disabled={isSaving || uploadingSlot !== null}
                        className="inline-flex items-center space-x-2 bg-[#2B1C1E] text-[#FAF1F0] px-6 py-3 text-[11px] uppercase tracking-[0.2em] font-medium hover:bg-[#9A6058] disabled:opacity-50"
                      >
                        {isSaving ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Check className="w-3.5 h-3.5" />
                        )}
                        <span>{form.id ? 'Save Changes' : 'Publish Live Now'}</span>
                      </button>
                    </div>
                  </form>
                )}

                {products.length === 0 ? (
                  <div className="bg-[#FDF8F7] border border-[#2B1C1E]/15 p-10 text-center space-y-4">
                    <p className="font-serif text-xl">Your database catalog is empty</p>
                    <p className="text-xs text-[#2B1C1E]/65 max-w-md mx-auto">
                      Import your starter Shreya &amp; Co. collection into the database with one
                      click, or click Add New Product above.
                    </p>
                    <button
                      type="button"
                      onClick={() => void handleImportDefaults()}
                      className="bg-[#2B1C1E] text-[#FAF1F0] px-5 py-3 text-[10px] uppercase tracking-[0.2em] hover:bg-[#9A6058]"
                    >
                      Import Default Catalog ({DEFAULT_PRODUCTS.length} Items)
                    </button>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {/* Quick Stock Filter Bar */}
                    <div className="flex flex-wrap items-center gap-2 text-[10px] uppercase tracking-[0.18em]">
                      {(
                        [
                          { id: 'all', label: `All (${products.length})` },
                          {
                            id: 'in_stock',
                            label: `In Stock (${products.filter((p) => p.inStock !== false).length})`
                          },
                          {
                            id: 'out_of_stock',
                            label: `Out of Stock (${products.filter((p) => p.inStock === false).length})`
                          }
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setStockFilter(opt.id)}
                          className={`px-3 py-1.5 border transition-colors ${
                            stockFilter === opt.id
                              ? 'bg-[#2B1C1E] text-[#FAF1F0] border-[#2B1C1E]'
                              : 'border-[#2B1C1E]/20 bg-[#FDF8F7] text-[#2B1C1E]/75 hover:border-[#2B1C1E]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {products
                        .filter((p) =>
                          stockFilter === 'all'
                            ? true
                            : stockFilter === 'in_stock'
                            ? p.inStock !== false
                            : p.inStock === false
                        )
                        .map((prod) => (
                          <div
                            key={prod.id}
                            className="bg-[#FDF8F7] border border-[#2B1C1E]/15 p-4 flex items-center gap-4"
                          >
                            <img
                              src={prod.image1}
                              alt={prod.name}
                              className="w-20 h-24 object-cover border border-[#2B1C1E]/10 bg-[#ECD8D6] flex-shrink-0"
                            />
                            <div className="flex-grow min-w-0 space-y-1">
                              <div className="flex items-center gap-2">
                                <span className="font-mono-spec text-[9px] text-[#9A6058]">
                                  {prod.sku} · {prod.category}
                                </span>
                                <span
                                  className={`text-[9px] uppercase tracking-[0.14em] px-2 py-0.5 ${
                                    prod.inStock === false
                                      ? 'bg-[#F7EBE9] text-[#8B3A2B] font-medium'
                                      : 'bg-[#E8F8EE] text-[#11643B]'
                                  }`}
                                >
                                  {prod.inStock === false ? 'Out of Stock' : 'In Stock'}
                                </span>
                              </div>
                              <h3 className="font-serif text-lg truncate">{prod.name}</h3>
                              <p className="ao-num text-xs font-medium">
                                ₹{prod.basePriceInr.toLocaleString('en-IN')}
                                {prod.mrpPriceInr ? (
                                  <span className="line-through text-[#2B1C1E]/45 ml-2">
                                    ₹{prod.mrpPriceInr.toLocaleString('en-IN')}
                                  </span>
                                ) : null}
                              </p>
                              <div className="flex flex-wrap items-center gap-2 pt-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setForm(toFormState(prod));
                                    setFormOpen(true);
                                    window.scrollTo({ top: 0, behavior: 'smooth' });
                                  }}
                                  className="inline-flex items-center space-x-1 border border-[#2B1C1E]/25 px-2.5 py-1 text-[10px] uppercase tracking-[0.14em] hover:border-[#2B1C1E]"
                                >
                                  <Edit3 className="w-3 h-3" />
                                  <span>Edit</span>
                                </button>
                                <select
                                  aria-label={`Stock status for ${prod.name}`}
                                  disabled={busyStockId === prod.id}
                                  value={prod.inStock === false ? 'out_of_stock' : 'in_stock'}
                                  onChange={(e) =>
                                    void handleSetStock(prod, e.target.value === 'in_stock')
                                  }
                                  className={`border px-2 py-1 text-[10px] uppercase tracking-[0.12em] font-medium focus:outline-none disabled:opacity-50 ${
                                    prod.inStock === false
                                      ? 'border-[#8B3A2B]/40 bg-[#F7EBE9] text-[#8B3A2B]'
                                      : 'border-[#11643B]/35 bg-[#E8F8EE] text-[#11643B]'
                                  }`}
                                >
                                  <option value="in_stock">In Stock</option>
                                  <option value="out_of_stock">Out of Stock</option>
                                </select>
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteProduct(prod)}
                                  className="inline-flex items-center space-x-1 border border-[#8B3A2B]/35 text-[#8B3A2B] px-2.5 py-1 text-[10px] uppercase tracking-[0.14em] hover:bg-[#F7EBE9]"
                                >
                                  <Trash2 className="w-3 h-3" />
                                  <span>Delete</span>
                                </button>
                              </div>
                            </div>
                          </div>
                        ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* ORDERS TAB */}
            {tab === 'orders' && (
              <div className="space-y-4">
                {orders.length === 0 ? (
                  <div className="bg-[#FDF8F7] border border-[#2B1C1E]/15 p-10 text-center space-y-2">
                    <Package className="w-7 h-7 text-[#9A6058] mx-auto stroke-[1.3]" />
                    <p className="font-serif text-xl">No customer orders logged yet</p>
                    <p className="text-xs text-[#2B1C1E]/65">
                      Every new checkout order will automatically appear here and push to Shiprocket.
                    </p>
                  </div>
                ) : (
                  orders.map((order) => (
                    <article
                      key={order.orderId}
                      className="bg-[#FDF8F7] border border-[#2B1C1E]/15 p-5 space-y-4"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#2B1C1E]/10 pb-3">
                        <div>
                          <div className="flex items-center gap-2.5">
                            <span className="font-mono-spec text-xs font-semibold">
                              {order.orderId}
                            </span>
                            <span className="text-[10px] uppercase tracking-[0.16em] bg-[#F3E4E2] px-2 py-0.5 text-[#9A6058]">
                              {order.cancelled ? 'Cancelled' : ORDER_STAGES[order.statusStep]}
                            </span>
                          </div>
                          <p className="text-xs text-[#2B1C1E]/70 mt-1">
                            {order.placedAt} · {order.paymentSummary}
                          </p>
                        </div>

                        <div className="text-right">
                          <span className="ao-num text-base font-semibold block">
                            ₹{order.totalInr.toLocaleString('en-IN')}
                          </span>
                          {order.shiprocket?.synced ? (
                            <span className="font-mono-spec text-[10px] text-[#11643B]">
                              Shiprocket #{order.shiprocket.shipmentId ?? order.shiprocket.shiprocketOrderId}
                              {order.shiprocket.awbCode ? ` · AWB ${order.shiprocket.awbCode}` : ''}
                            </span>
                          ) : (
                            <span className="text-[10px] text-[#8B3A2B]">Not pushed to Shiprocket</span>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                        <div>
                          <span className="text-[9px] uppercase tracking-[0.18em] text-[#9A6058] block mb-1">
                            Items ({order.items.reduce((s, i) => s + i.quantity, 0)})
                          </span>
                          {order.items.map((item) => (
                            <p key={item.key} className="text-[#2B1C1E]/85">
                              {item.name} ({item.metal}, {item.size}) × {item.quantity}
                            </p>
                          ))}
                        </div>
                        <div>
                          <span className="text-[9px] uppercase tracking-[0.18em] text-[#9A6058] block mb-1">
                            Customer &amp; Delivery Address
                          </span>
                          <p className="font-medium">
                            {order.address.fullName} · {order.address.phone}
                          </p>
                          <p className="text-[#2B1C1E]/70">
                            {order.address.street}, {order.address.city}, {order.address.state} -{' '}
                            {order.address.pincode}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#2B1C1E]/10">
                        <div className="flex items-center gap-2 text-[10px] uppercase tracking-[0.14em]">
                          <span>Stage:</span>
                          <select
                            disabled={order.cancelled}
                            value={order.statusStep}
                            onChange={(e) =>
                              void handleStageChange(
                                order,
                                Number(e.target.value) as OrderStatusStep
                              )
                            }
                            className="border border-[#2B1C1E]/25 bg-white px-2.5 py-1 text-xs"
                          >
                            {ORDER_STAGES.map((label, idx) => (
                              <option key={label} value={idx}>
                                {label}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="flex flex-wrap gap-2">
                          {order.shiprocket?.synced ? (
                            <button
                              type="button"
                              disabled={busyOrderId === order.orderId}
                              onClick={() => void handleRefreshTrack(order)}
                              className="inline-flex items-center space-x-1 border border-[#2B1C1E]/25 px-3 py-1.5 text-[10px] uppercase tracking-[0.15em]"
                            >
                              <RefreshCw className="w-3 h-3" />
                              <span>Sync Track</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={busyOrderId === order.orderId}
                              onClick={() => void handlePushShiprocket(order)}
                              className="inline-flex items-center space-x-1 bg-[#2B1C1E] text-[#FAF1F0] px-3 py-1.5 text-[10px] uppercase tracking-[0.15em]"
                            >
                              <Truck className="w-3 h-3" />
                              <span>Send to Shiprocket</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => printShippingLabel(order)}
                            className="inline-flex items-center space-x-1 border border-[#2B1C1E]/25 px-3 py-1.5 text-[10px] uppercase tracking-[0.15em]"
                          >
                            <Printer className="w-3 h-3" />
                            <span>Box Label</span>
                          </button>
                          <a
                            href={getWhatsAppOrderUrl(order)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center space-x-1 bg-[#25D366] text-white px-3 py-1.5 text-[10px] uppercase tracking-[0.15em]"
                          >
                            <MessageSquare className="w-3 h-3" />
                            <span>WhatsApp</span>
                          </a>
                        </div>
                      </div>
                    </article>
                  ))
                )}
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
