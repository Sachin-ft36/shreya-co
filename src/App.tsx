import { useEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { AdminDashboard } from './components/AdminDashboard';
import { AtelierLoader } from './components/AtelierLoader';
import { AtelierModal } from './components/AtelierModal';
import { CartDrawer } from './components/CartDrawer';
import { CheckoutModal } from './components/CheckoutModal';
import { CollectionsGrid } from './components/CollectionsGrid';
import { CustomerAuthModal } from './components/CustomerAuthModal';
import { Footer } from './components/Footer';
import { Header } from './components/Header';
import { HeritageSection } from './components/HeritageSection';
import { HeroSection } from './components/HeroSection';
import { JournalModal } from './components/JournalModal';
import { JournalSection } from './components/JournalSection';
import { MobileNavDrawer } from './components/MobileNavDrawer';
import { OrdersModal } from './components/OrdersModal';
import { QuickViewModal } from './components/QuickViewModal';
import { SearchModal } from './components/SearchModal';
import { TrustStrip } from './components/TrustStrip';
import { WishlistDrawer } from './components/WishlistDrawer';
import { HERO_SLIDES, JOURNAL_ARTICLES, PRODUCTS } from './data/catalog';
import {
  AtelierDossierTab,
  CartItem,
  Category,
  CurrencyCode,
  DeliveryAddress,
  HeroSlide,
  JournalArticle,
  MetalFinish,
  OrderStatusStep,
  PaymentMeta,
  PaymentMethod,
  PlacedOrder,
  Product,
  SalonLocation,
  SavedAddress,
  ShiprocketMeta,
  SortOption
} from './types/storefront';
import { resolvePromoDiscount } from './utils/delivery';
import { getAdjustedPriceInr } from './utils/pricing';
import {
  cancelCustomerOrderInDb,
  CustomerUser,
  fetchCustomerOrders,
  fetchCustomerProfile,
  fetchLiveProducts,
  getStoredCustomerUser,
  upsertCustomerProfile
} from './utils/supabase';

const EMPTY_DELIVERY_ADDRESS: DeliveryAddress = {
  fullName: '',
  email: '',
  phone: '',
  street: '',
  landmark: '',
  pincode: '',
  city: '',
  state: '',
  addressType: 'Home'
};

const BASE_DOCUMENT_TITLE =
  'SHREYA & CO. — Fine Jewellery, Accessories & Lifestyle | Prayagraj & Mumbai Atelier';

export default function App() {
  // Single-store Owner Admin route check (/admin or #admin)
  const [isAdminRoute, setIsAdminRoute] = useState<boolean>(
    () =>
      typeof window !== 'undefined' &&
      (window.location.pathname.startsWith('/admin') || window.location.hash === '#admin')
  );
  const [products, setProducts] = useState<Product[]>(PRODUCTS);

  // Navigation & Scroll State
  const [isScrolled, setIsScrolled] = useState(false);
  const [scrollProgress, setScrollProgress] = useState(0);
  const [activeSection, setActiveSection] = useState<string>('collections');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Currency State
  const [currency, setCurrency] = useState<CurrencyCode>('INR');

  // Hero Editorial Lookbook State
  const [heroSlideIdx, setHeroSlideIdx] = useState(0);
  const [heroPaused, setHeroPaused] = useState(false);

  // Catalog Filtering, Sorting & Per-Card Metal Selection (All active first)
  const [selectedCategory, setSelectedCategory] = useState<Category>('All');
  const [sortBy, setSortBy] = useState<SortOption>('curated');
  const [cardMetals, setCardMetals] = useState<Record<number, MetalFinish>>({});

  // Persistent Commerce State (Cart & Wishlist) — Empty by default (No dummy data)
  const [cartItems, setCartItems] = useState<CartItem[]>(() => {
    try {
      localStorage.removeItem('sc_cart_v3');
      const saved = localStorage.getItem('sc_cart_v4');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore storage failure
    }
    return [];
  });

  const [wishlist, setWishlist] = useState<number[]>(() => {
    try {
      localStorage.removeItem('sc_wishlist_v3');
      const saved = localStorage.getItem('sc_wishlist_v4');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore
    }
    return [];
  });

  // Drawers, Checkout & Orders Modals
  const [cartOpen, setCartOpen] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [buyNowItems, setBuyNowItems] = useState<CartItem[] | null>(null);
  const [ordersOpen, setOrdersOpen] = useState(false);
  const [giftWrap, setGiftWrap] = useState(true);
  const [giftNote, setGiftNote] = useState('');
  const [clientCode, setClientCode] = useState('');
  const [appliedDiscountPct, setAppliedDiscountPct] = useState(0);

  const [savedAddress, setSavedAddress] = useState<DeliveryAddress>(() => {
    try {
      const saved = localStorage.getItem('sc_address_v1');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed.fullName === 'string') return parsed;
      }
    } catch {
      // ignore
    }
    return { ...EMPTY_DELIVERY_ADDRESS };
  });

  const [savedAddresses, setSavedAddresses] = useState<SavedAddress[]>(() => {
    try {
      const listRaw = localStorage.getItem('sc_addresses_v1');
      if (listRaw) {
        const parsed = JSON.parse(listRaw);
        if (Array.isArray(parsed)) return parsed;
      }
      // Migrate existing single saved address into the multi-address book if valid
      const legacyRaw = localStorage.getItem('sc_address_v1');
      if (legacyRaw) {
        const legacy = JSON.parse(legacyRaw) as DeliveryAddress;
        if (legacy?.fullName && legacy?.pincode && legacy?.street) {
          return [{ ...legacy, id: `addr-${Date.now()}` }];
        }
      }
    } catch {
      // ignore
    }
    return [];
  });

  const [orders, setOrders] = useState<PlacedOrder[]>(() => {
    try {
      const saved = localStorage.getItem('sc_orders_v1');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore
    }
    return [];
  });

  const [wishlistOpen, setWishlistOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [customerUser, setCustomerUser] = useState<CustomerUser | null>(() =>
    getStoredCustomerUser()
  );
  const customerHydratedRef = useRef(false);

  // Quick View / Product Dossier State
  const [quickViewItem, setQuickViewItem] = useState<Product | null>(null);
  const [qvMetal, setQvMetal] = useState<MetalFinish>('18k Yellow Gold');
  const [qvSize, setQvSize] = useState<string>('');
  const [qvImageIdx, setQvImageIdx] = useState<0 | 1>(0);
  const [qvTab, setQvTab] = useState<'specs' | 'provenance'>('specs');
  const [showSizeGuide, setShowSizeGuide] = useState(false);

  // Editorial Journal Reader & Atelier Modals
  const [activeArticle, setActiveArticle] = useState<JournalArticle | null>(null);
  const [atelierModal, setAtelierModal] = useState<AtelierDossierTab>(null);
  const [appointmentSalon, setAppointmentSalon] =
    useState<SalonLocation>('Mumbai · Kala Ghoda');
  const [appointmentDate, setAppointmentDate] = useState('2026-11-24');
  const [appointmentSubmitted, setAppointmentSubmitted] = useState(false);

  // Newsletter Dispatch
  const [dispatchEmail, setDispatchEmail] = useState('');
  const [dispatchSubscribed, setDispatchSubscribed] = useState(false);

  // Toast Notification
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  // Load live catalog from Supabase if configured
  useEffect(() => {
    void fetchLiveProducts().then((live) => {
      if (live && live.length > 0) setProducts(live);
    });
  }, []);

  const syncCustomerAccountData = async (user: CustomerUser) => {
    setCustomerUser(user);
    const [profile, remoteOrders] = await Promise.all([
      fetchCustomerProfile(),
      fetchCustomerOrders()
    ]);

    const mergedCart = (() => {
      const map = new Map<string, CartItem>();
      for (const item of profile?.cart || []) map.set(item.key, item);
      for (const local of cartItems) {
        const existing = map.get(local.key);
        map.set(
          local.key,
          existing ? { ...existing, quantity: Math.max(existing.quantity, local.quantity) } : local
        );
      }
      return Array.from(map.values());
    })();

    const mergedWishlist = Array.from(new Set([...(profile?.wishlist || []), ...wishlist]));

    const mergedAddresses = (() => {
      const seen = new Set<string>();
      const out: SavedAddress[] = [];
      for (const addr of [...(profile?.addresses || []), ...savedAddresses]) {
        const fp = `${addr.phone.replace(/\D/g, '').slice(-10)}|${addr.pincode}|${addr.street.trim().toLowerCase()}`;
        if (!seen.has(fp)) {
          seen.add(fp);
          out.push(addr);
        }
      }
      return out;
    })();

    const mergedOrders = (() => {
      const map = new Map<string, PlacedOrder>();
      for (const local of orders) map.set(local.orderId, local);
      for (const remote of remoteOrders) map.set(remote.orderId, remote);
      return Array.from(map.values());
    })();

    setCartItems(mergedCart);
    setWishlist(mergedWishlist);
    setSavedAddresses(mergedAddresses);
    setOrders(mergedOrders);
    customerHydratedRef.current = true;

    void upsertCustomerProfile({
      fullName: profile?.fullName || user.fullName,
      cart: mergedCart,
      wishlist: mergedWishlist,
      addresses: mergedAddresses
    }).catch(() => {});
  };

  useEffect(() => {
    if (customerUser && !customerHydratedRef.current) {
      void syncCustomerAccountData(customerUser);
    }
    // Hydrate existing cloud customer data once on startup when session exists.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!customerUser || !customerHydratedRef.current) return;
    const timer = window.setTimeout(() => {
      void upsertCustomerProfile({
        fullName: customerUser.fullName,
        cart: cartItems,
        wishlist,
        addresses: savedAddresses
      }).catch(() => {});
    }, 450);
    return () => window.clearTimeout(timer);
  }, [customerUser, cartItems, wishlist, savedAddresses]);

  useEffect(() => {
    const syncRoute = () => {
      setIsAdminRoute(
        window.location.pathname.startsWith('/admin') || window.location.hash === '#admin'
      );
    };
    window.addEventListener('popstate', syncRoute);
    window.addEventListener('hashchange', syncRoute);
    return () => {
      window.removeEventListener('popstate', syncRoute);
      window.removeEventListener('hashchange', syncRoute);
    };
  }, []);

  const openAdminPanel = () => {
    window.history.pushState({}, '', '/admin');
    setIsAdminRoute(true);
    window.scrollTo({ top: 0 });
  };

  const exitAdminPanel = () => {
    window.history.pushState({}, '', '/');
    setIsAdminRoute(false);
  };

  // Persist Cart, Wishlist, Orders & Address safely
  useEffect(() => {
    try {
      localStorage.setItem('sc_cart_v4', JSON.stringify(cartItems));
    } catch {
      // noop
    }
  }, [cartItems]);

  useEffect(() => {
    try {
      localStorage.setItem('sc_wishlist_v4', JSON.stringify(wishlist));
    } catch {
      // noop
    }
  }, [wishlist]);

  useEffect(() => {
    try {
      localStorage.setItem('sc_orders_v1', JSON.stringify(orders));
    } catch {
      // noop
    }
  }, [orders]);

  useEffect(() => {
    try {
      localStorage.setItem('sc_address_v1', JSON.stringify(savedAddress));
    } catch {
      // noop
    }
  }, [savedAddress]);

  useEffect(() => {
    try {
      localStorage.setItem('sc_addresses_v1', JSON.stringify(savedAddresses));
    } catch {
      // noop
    }
  }, [savedAddresses]);

  // Dynamic SEO Document Title sync when viewing a piece or monograph
  useEffect(() => {
    if (quickViewItem) {
      document.title = `${quickViewItem.name} (${quickViewItem.sku}) | SHREYA & CO.`;
    } else if (activeArticle) {
      document.title = `${activeArticle.title} | SHREYA & CO. Journal`;
    } else {
      document.title = BASE_DOCUMENT_TITLE;
    }
  }, [quickViewItem, activeArticle]);

  // Scroll tracking & active section detection
  useEffect(() => {
    const handleScroll = () => {
      const scrollY = window.scrollY;
      setIsScrolled(scrollY > 36);
      const docHeight = document.documentElement.scrollHeight - window.innerHeight;
      setScrollProgress(docHeight > 0 ? Math.min(100, (scrollY / docHeight) * 100) : 0);

      const sectionIds = ['collections', 'heritage', 'journal'];
      for (const id of sectionIds) {
        const el = document.getElementById(id);
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        if (rect.top <= 240 && rect.bottom >= 160) {
          setActiveSection(id);
          break;
        }
      }
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    handleScroll();
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  // Hero Lookbook: 1 newest in-stock piece per populated category (Bracelets, Necklaces, Rings, Earrings -> 01..04)
  const heroSlides = useMemo<HeroSlide[]>(() => {
    const inStock = products.filter((p) => p.inStock !== false);
    const pool = inStock.length > 0 ? inStock : products;
    const categoryOrder = ['Bracelets', 'Necklaces', 'Rings', 'Earrings'] as const;

    const perCategory: Product[] = [];
    for (const cat of categoryOrder) {
      const candidates = pool.filter((p) => p.category === cat);
      if (candidates.length === 0) continue;
      const featured =
        candidates.find((p) => (p.badge || '').toLowerCase().includes('new') || p.id > 205) ||
        candidates[0];
      perCategory.push(featured);
    }

    if (perCategory.length <= 1) return HERO_SLIDES;

    return perCategory.map((prod, idx) => {
      const preset = HERO_SLIDES.find((s) => s.productId === prod.id);
      const tag = prod.badge?.toLowerCase().includes('new') ? prod.badge : 'New Arrival';
      return {
        id: `plate-0${idx + 1}-${prod.id}`,
        plateNumber: `0${idx + 1}`,
        productId: prod.id,
        eyebrow: `${tag} · ${prod.category}`,
        title: prod.name,
        specLine: preset?.specLine || prod.subtitle || prod.description,
        image: prod.image1,
        alt: `Shreya & Co. — ${prod.name}`
      };
    });
  }, [products]);

  const safeHeroSlideIdx = heroSlides.length > 0 ? heroSlideIdx % heroSlides.length : 0;
  const currentHeroSlide = heroSlides[safeHeroSlideIdx];
  const currentHeroProduct =
    products.find((p) => p.id === currentHeroSlide?.productId) || products[0];

  // Gentle Hero Lookbook Auto-Rotation (pauses on hover/interaction)
  useEffect(() => {
    if (heroPaused || heroSlides.length <= 1) return;
    const timer = window.setInterval(() => {
      setHeroSlideIdx((prev) => (prev + 1) % heroSlides.length);
    }, 6800);
    return () => window.clearInterval(timer);
  }, [heroPaused, heroSlides.length]);

  // Keyboard shortcuts (Escape closes overlays, Cmd/Ctrl+K opens Search)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
        return;
      }
      if (e.key === 'Escape') {
        setMobileMenuOpen(false);
        setCartOpen(false);
        setCheckoutOpen(false);
        setOrdersOpen(false);
        setWishlistOpen(false);
        setSearchOpen(false);
        setAccountOpen(false);
        setQuickViewItem(null);
        setActiveArticle(null);
        setAtelierModal(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Lock body scroll when any overlay/drawer is open
  useEffect(() => {
    const hasOverlay =
      mobileMenuOpen ||
      cartOpen ||
      checkoutOpen ||
      ordersOpen ||
      wishlistOpen ||
      searchOpen ||
      accountOpen ||
      Boolean(quickViewItem) ||
      Boolean(activeArticle) ||
      Boolean(atelierModal);
    document.body.style.overflow = hasOverlay ? 'hidden' : '';
    return () => {
      document.body.style.overflow = '';
    };
  }, [
    mobileMenuOpen,
    cartOpen,
    checkoutOpen,
    ordersOpen,
    wishlistOpen,
    searchOpen,
    accountOpen,
    quickViewItem,
    activeArticle,
    atelierModal
  ]);

  const triggerToast = (msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
    }, 3400);
  };

  const openQuickView = (product: Product, preferredMetal?: MetalFinish) => {
    setQuickViewItem(product);
    setQvMetal(preferredMetal || cardMetals[product.id] || '18k Yellow Gold');
    setQvSize(product.sizes[0]);
    setQvImageIdx(0);
    setQvTab('specs');
    setShowSizeGuide(false);
  };

  const addToCart = (
    product: Product,
    metal: MetalFinish = cardMetals[product.id] || '18k Yellow Gold',
    size: string = product.sizes[0],
    quantity = 1
  ) => {
    if (product.inStock === false) {
      triggerToast(`${product.name} is currently out of stock`);
      return;
    }
    const unitPriceInr = getAdjustedPriceInr(product.basePriceInr, metal);
    const key = `${product.id}|${metal}|${size}`;
    setCartItems((prev) => {
      const existing = prev.find((item) => item.key === key);
      if (existing) {
        return prev.map((item) =>
          item.key === key ? { ...item, quantity: item.quantity + quantity } : item
        );
      }
      return [
        ...prev,
        {
          key,
          id: product.id,
          name: product.name,
          sku: product.sku,
          metal,
          size,
          unitPriceInr,
          quantity,
          image: product.image1
        }
      ];
    });
    triggerToast(`Added ${product.name} to bag`);
  };

  const handleBuyNow = (
    product: Product,
    metal: MetalFinish = cardMetals[product.id] || '18k Yellow Gold',
    size: string = product.sizes[0],
    quantity = 1
  ) => {
    if (product.inStock === false) {
      triggerToast(`${product.name} is currently out of stock`);
      return;
    }
    const unitPriceInr = getAdjustedPriceInr(product.basePriceInr, metal);
    const key = `${product.id}|${metal}|${size}`;
    setBuyNowItems([
      {
        key,
        id: product.id,
        name: product.name,
        sku: product.sku,
        metal,
        size,
        unitPriceInr,
        quantity,
        image: product.image1
      }
    ]);
    setCartOpen(false);
    setCheckoutOpen(true);
  };

  const updateCartQty = (key: string, delta: number) => {
    setCartItems((prev) =>
      prev
        .map((item) => (item.key === key ? { ...item, quantity: item.quantity + delta } : item))
        .filter((item) => item.quantity > 0)
    );
  };

  const removeCartItem = (key: string) => {
    setCartItems((prev) => prev.filter((item) => item.key !== key));
    triggerToast('Removed piece from shopping bag');
  };

  const moveCartItemToWishlist = (item: CartItem) => {
    setWishlist((prev) => (prev.includes(item.id) ? prev : [...prev, item.id]));
    setCartItems((prev) => prev.filter((x) => x.key !== item.key));
    triggerToast(`Moved ${item.name} to saved pieces`);
  };

  const toggleWishlist = (id: number) => {
    const product = products.find((p) => p.id === id);
    setWishlist((prev) => {
      const exists = prev.includes(id);
      triggerToast(
        exists
          ? `Removed ${product?.name || 'piece'} from saved pieces`
          : `Saved ${product?.name || 'piece'} to saved pieces`
      );
      return exists ? prev.filter((item) => item !== id) : [...prev, id];
    });
  };

  const jumpToCollectionCategory = (cat: Category) => {
    setSelectedCategory(cat);
    const el = document.getElementById('collections');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  // Derived Filtered & Sorted Products
  const filteredProducts = useMemo(() => {
    const base =
      selectedCategory === 'All'
        ? [...products]
        : products.filter((p) => p.category === selectedCategory);
    if (sortBy === 'price-asc') {
      base.sort((a, b) => a.basePriceInr - b.basePriceInr);
    } else if (sortBy === 'price-desc') {
      base.sort((a, b) => b.basePriceInr - a.basePriceInr);
    }
    return base;
  }, [products, selectedCategory, sortBy]);

  // Derived Search Results
  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return { products: products.slice(0, 4), articles: [] as JournalArticle[] };
    return {
      products: products.filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.subtitle.toLowerCase().includes(q) ||
          p.category.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q) ||
          p.caratInfo.toLowerCase().includes(q)
      ),
      articles: JOURNAL_ARTICLES.filter(
        (a) =>
          a.title.toLowerCase().includes(q) ||
          a.excerpt.toLowerCase().includes(q) ||
          a.author.toLowerCase().includes(q)
      )
    };
  }, [products, searchQuery]);

  // Derived Cart & Checkout Totals
  const totalCartCount = cartItems.reduce((acc, item) => acc + item.quantity, 0);
  const cartSubtotalInr = cartItems.reduce((acc, item) => acc + item.unitPriceInr * item.quantity, 0);
  const cartDiscountInr = Math.round((cartSubtotalInr * appliedDiscountPct) / 100);
  const cartTotalInr = Math.max(0, cartSubtotalInr - cartDiscountInr);

  const activeCheckoutItems = buyNowItems ?? cartItems;
  const checkoutSubtotalInr = activeCheckoutItems.reduce(
    (acc, item) => acc + item.unitPriceInr * item.quantity,
    0
  );
  const checkoutDiscountInr = Math.round((checkoutSubtotalInr * appliedDiscountPct) / 100);
  const checkoutTotalInr = Math.max(0, checkoutSubtotalInr - checkoutDiscountInr);

  const applyPromoCode = (overrideCode?: string) => {
    const raw = overrideCode !== undefined ? overrideCode : clientCode;
    if (!raw.trim()) {
      setAppliedDiscountPct(0);
      return;
    }
    const result = resolvePromoDiscount(raw);
    if (result.valid) {
      setAppliedDiscountPct(result.pct);
      triggerToast(`Privilege code ${result.normalized} applied (${result.pct}% off)`);
    } else {
      triggerToast('Code unrecognized — try ATELIER10 or WELCOME5');
    }
  };

  const saveCustomerAddress = (addr: DeliveryAddress, existingId?: string): SavedAddress => {
    const clean: DeliveryAddress = {
      fullName: addr.fullName.trim(),
      email: addr.email.trim(),
      phone: addr.phone.trim(),
      street: addr.street.trim(),
      landmark: addr.landmark.trim(),
      pincode: addr.pincode.trim(),
      city: addr.city.trim(),
      state: addr.state.trim(),
      addressType: addr.addressType
    };
    const nextEntry: SavedAddress = {
      ...clean,
      id: existingId || `addr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
    };
    setSavedAddress(clean);
    setSavedAddresses((prev) => {
      const matchIdx = existingId
        ? prev.findIndex((x) => x.id === existingId)
        : prev.findIndex(
            (x) =>
              x.phone.replace(/\D/g, '').slice(-10) === clean.phone.replace(/\D/g, '').slice(-10) &&
              x.pincode === clean.pincode &&
              x.street.toLowerCase() === clean.street.toLowerCase()
          );
      if (matchIdx >= 0) {
        const updated: SavedAddress = { ...clean, id: prev[matchIdx].id };
        return [updated, ...prev.filter((_, idx) => idx !== matchIdx)];
      }
      return [nextEntry, ...prev];
    });
    return nextEntry;
  };

  const deleteCustomerAddress = (id: string) => {
    setSavedAddresses((prev) => prev.filter((x) => x.id !== id));
    triggerToast('Address removed from address book');
  };

  const handlePlaceOrder = ({
    address,
    paymentMethod,
    paymentSummary,
    paymentMeta,
    estimatedDelivery
  }: {
    address: DeliveryAddress;
    paymentMethod: PaymentMethod;
    paymentSummary: string;
    paymentMeta?: PaymentMeta;
    estimatedDelivery: string;
  }): PlacedOrder => {
    const orderId = `SC-2026-${Math.floor(1000 + Math.random() * 8999)}`;
    const newOrder: PlacedOrder = {
      orderId,
      placedAt: new Date().toLocaleDateString('en-IN', {
        day: 'numeric',
        month: 'short',
        year: 'numeric'
      }),
      statusStep: 0,
      estimatedDelivery,
      items: activeCheckoutItems.map((item) => ({ ...item })),
      subtotalInr: checkoutSubtotalInr,
      discountInr: checkoutDiscountInr,
      shippingInr: 0,
      totalInr: checkoutTotalInr,
      promoCode: appliedDiscountPct > 0 ? clientCode.trim().toUpperCase() : undefined,
      paymentMethod,
      paymentSummary,
      paymentMeta,
      address,
      giftWrap,
      giftNote
    };

    saveCustomerAddress(address);
    setOrders((prev) => [newOrder, ...prev]);

    // Clear bag only when checking out from bag (preserve bag during direct Buy Now)
    if (!buyNowItems) {
      setCartItems([]);
      setAppliedDiscountPct(0);
      setClientCode('');
    }
    triggerToast(`Order ${orderId} placed successfully`);
    return newOrder;
  };

  const advanceOrderStatus = (orderId: string) => {
    setOrders((prev) =>
      prev.map((order) =>
        order.orderId === orderId && !order.cancelled && order.statusStep < 3
          ? { ...order, statusStep: (order.statusStep + 1) as OrderStatusStep }
          : order
      )
    );
    triggerToast(`Updated live tracking for ${orderId}`);
  };

  const updateOrderShiprocket = (
    orderId: string,
    shiprocket: ShiprocketMeta,
    statusStep?: OrderStatusStep
  ) => {
    setOrders((prev) =>
      prev.map((order) =>
        order.orderId === orderId
          ? {
              ...order,
              shiprocket,
              statusStep: statusStep !== undefined ? statusStep : order.statusStep
            }
          : order
      )
    );
  };

  const cancelOrder = (orderId: string) => {
    setOrders((prev) =>
      prev.map((order) => (order.orderId === orderId ? { ...order, cancelled: true } : order))
    );
    void cancelCustomerOrderInDb(orderId);
    triggerToast(`Cancelled order ${orderId}`);
  };

  const reorderPieces = (order: PlacedOrder) => {
    order.items.forEach((item) => {
      const product = products.find((p) => p.id === item.id);
      if (product) {
        addToCart(product, item.metal, item.size, item.quantity);
      }
    });
    setOrdersOpen(false);
    setCartOpen(true);
  };

  if (isAdminRoute) {
    return (
      <>
        {toastMessage && (
          <div
            role="status"
            aria-live="polite"
            className="fixed bottom-8 right-8 z-50 bg-[#2B1C1E] text-[#FAF1F0] px-5 py-4 border border-[#BC8379]/50 flex items-center space-x-3 shadow-lg max-w-md"
          >
            <span className="text-[11px] uppercase tracking-[0.16em]">{toastMessage}</span>
            <button
              type="button"
              onClick={() => setToastMessage(null)}
              aria-label="Dismiss notification"
              className="text-[#FAF1F0]/50 hover:text-[#FAF1F0] pl-1"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
        <AdminDashboard
          onExit={exitAdminPanel}
          onProductsChanged={setProducts}
          onNotify={triggerToast}
        />
      </>
    );
  }

  return (
    <div className="ao-root min-h-screen bg-[#FAF1F0] text-[#2B1C1E] selection:bg-[#D9A79C]/20 selection:text-[#2B1C1E] antialiased">
      {/* Quiet Editorial Toast Notification */}
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-8 right-8 z-50 bg-[#2B1C1E] text-[#FAF1F0] px-5 py-4 border border-[#BC8379]/50 flex items-center space-x-3 shadow-[0_14px_34px_-12px_rgba(43,28,30,0.42)] ao-panel-enter max-w-md"
        >
          <span className="text-[11px] uppercase tracking-[0.16em] font-normal leading-snug">
            {toastMessage}
          </span>
          {toastMessage.toLowerCase().includes('to bag') && (
            <button
              type="button"
              onClick={() => {
                setToastMessage(null);
                setCartOpen(true);
              }}
              className="text-[10px] uppercase tracking-[0.18em] text-[#D9A79C] underline underline-offset-4 hover:text-[#FAF1F0] flex-shrink-0 pl-1"
            >
              View Bag
            </button>
          )}
          <button
            type="button"
            onClick={() => setToastMessage(null)}
            aria-label="Dismiss notification"
            className="text-[#FAF1F0]/50 hover:text-[#FAF1F0] pl-1"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <AtelierLoader />

      <Header
        isScrolled={isScrolled}
        scrollProgress={scrollProgress}
        activeSection={activeSection}
        currency={currency}
        wishlistCount={wishlist.length}
        totalCartCount={totalCartCount}
        ordersCount={orders.filter((o) => !o.cancelled).length}
        customerName={customerUser?.fullName}
        onSetCurrency={setCurrency}
        onOpenMobileMenu={() => setMobileMenuOpen(true)}
        onOpenSearch={() => setSearchOpen(true)}
        onOpenAccount={() => setAccountOpen(true)}
        onOpenWishlist={() => setWishlistOpen(true)}
        onOpenOrders={() => setOrdersOpen(true)}
        onOpenCart={() => setCartOpen(true)}
      />

      <main>
        <HeroSection
          slides={heroSlides}
          heroSlideIdx={safeHeroSlideIdx}
          currentHeroProduct={currentHeroProduct}
          currency={currency}
          onSelectSlide={setHeroSlideIdx}
          onPauseChange={setHeroPaused}
          onOpenQuickView={openQuickView}
          onAddToCart={addToCart}
        />

        <TrustStrip onOpenModal={setAtelierModal} />

        <CollectionsGrid
          allProducts={products}
          filteredProducts={filteredProducts}
          selectedCategory={selectedCategory}
          sortBy={sortBy}
          currency={currency}
          wishlist={wishlist}
          cartItems={cartItems}
          cardMetals={cardMetals}
          onSelectCategory={setSelectedCategory}
          onSelectSort={setSortBy}
          onSelectCardMetal={(id, metal) => setCardMetals((prev) => ({ ...prev, [id]: metal }))}
          onToggleWishlist={toggleWishlist}
          onOpenQuickView={openQuickView}
          onAddToCart={addToCart}
          onBuyNow={handleBuyNow}
          onUpdateCartQty={updateCartQty}
          onOpenCart={() => setCartOpen(true)}
        />

        <HeritageSection onOpenProvenance={setAtelierModal} />

        <JournalSection onSelectArticle={setActiveArticle} />
      </main>

      <Footer
        currency={currency}
        dispatchEmail={dispatchEmail}
        dispatchSubscribed={dispatchSubscribed}
        onSetCurrency={setCurrency}
        onSetDispatchEmail={setDispatchEmail}
        onSubmitDispatch={(e) => {
          e.preventDefault();
          setDispatchSubscribed(true);
          triggerToast('Subscribed to Private Dispatch');
        }}
        onJumpToCategory={jumpToCollectionCategory}
        onOpenAtelierModal={(tab) => {
          if (tab === 'appointment') setAppointmentSubmitted(false);
          setAtelierModal(tab);
        }}
        onOpenAdmin={openAdminPanel}
        onTriggerToast={triggerToast}
      />

      <MobileNavDrawer
        open={mobileMenuOpen}
        currency={currency}
        ordersCount={orders.filter((o) => !o.cancelled).length}
        customerName={customerUser?.fullName}
        onClose={() => setMobileMenuOpen(false)}
        onOpenSearch={() => setSearchOpen(true)}
        onOpenAccount={() => setAccountOpen(true)}
        onOpenOrders={() => setOrdersOpen(true)}
        onSetCurrency={setCurrency}
      />

      <SearchModal
        open={searchOpen}
        searchQuery={searchQuery}
        searchResults={searchResults}
        currency={currency}
        onClose={() => setSearchOpen(false)}
        onSearchChange={setSearchQuery}
        onOpenQuickView={(prod) => openQuickView(prod)}
        onAddToCart={(prod) => addToCart(prod)}
        onOpenArticle={setActiveArticle}
      />

      <CartDrawer
        open={cartOpen}
        cartItems={cartItems}
        totalCartCount={totalCartCount}
        cartSubtotalInr={cartSubtotalInr}
        cartDiscountInr={cartDiscountInr}
        cartTotalInr={cartTotalInr}
        appliedDiscountPct={appliedDiscountPct}
        clientCode={clientCode}
        giftWrap={giftWrap}
        ordersCount={orders.length}
        currency={currency}
        onClose={() => setCartOpen(false)}
        onUpdateQty={updateCartQty}
        onRemoveItem={removeCartItem}
        onMoveToWishlist={moveCartItemToWishlist}
        onClearCart={() => {
          setCartItems([]);
          triggerToast('Cleared shopping bag');
        }}
        onSetClientCode={setClientCode}
        onApplyPromo={applyPromoCode}
        onRemovePromo={() => {
          setClientCode('');
          setAppliedDiscountPct(0);
          triggerToast('Promo code removed');
        }}
        onSetGiftWrap={setGiftWrap}
        onProceedToCheckout={() => {
          setBuyNowItems(null);
          setCartOpen(false);
          setCheckoutOpen(true);
        }}
        onOpenOrders={() => setOrdersOpen(true)}
        onBrowseCollections={jumpToCollectionCategory}
      />

      <CheckoutModal
        open={checkoutOpen}
        items={activeCheckoutItems}
        currency={currency}
        subtotalInr={checkoutSubtotalInr}
        discountInr={checkoutDiscountInr}
        totalInr={checkoutTotalInr}
        appliedDiscountPct={appliedDiscountPct}
        clientCode={clientCode}
        customerUser={customerUser}
        initialAddress={{
          ...savedAddress,
          phone: savedAddress.phone || customerUser?.phone?.replace(/^\+91/, '') || '',
          email:
            savedAddress.email ||
            (customerUser?.email && !customerUser.email.endsWith('.internal')
              ? customerUser.email
              : ''),
          fullName:
            savedAddress.fullName ||
            (customerUser?.fullName && !customerUser.fullName.startsWith('Customer ')
              ? customerUser.fullName
              : '')
        }}
        savedAddresses={savedAddresses}
        giftWrap={giftWrap}
        giftNote={giftNote}
        onClose={() => {
          setCheckoutOpen(false);
          setBuyNowItems(null);
        }}
        onAuthenticated={syncCustomerAccountData}
        onNotify={triggerToast}
        onSetClientCode={setClientCode}
        onApplyPromo={applyPromoCode}
        onSetGiftWrap={setGiftWrap}
        onSetGiftNote={setGiftNote}
        onSaveAddress={saveCustomerAddress}
        onDeleteAddress={deleteCustomerAddress}
        onPlaceOrder={handlePlaceOrder}
        onUpdateOrderShiprocket={updateOrderShiprocket}
        onOpenOrders={() => setOrdersOpen(true)}
      />

      <OrdersModal
        open={ordersOpen}
        orders={orders}
        currency={currency}
        onClose={() => setOrdersOpen(false)}
        onAdvanceStatus={advanceOrderStatus}
        onUpdateOrderShiprocket={updateOrderShiprocket}
        onCancelOrder={cancelOrder}
        onReorder={reorderPieces}
        onNotify={triggerToast}
      />

      <WishlistDrawer
        open={wishlistOpen}
        products={products}
        wishlist={wishlist}
        cardMetals={cardMetals}
        currency={currency}
        onClose={() => setWishlistOpen(false)}
        onOpenQuickView={openQuickView}
        onAddToCart={addToCart}
        onToggleWishlist={toggleWishlist}
      />

      <QuickViewModal
        item={quickViewItem}
        qvMetal={qvMetal}
        qvSize={qvSize}
        qvImageIdx={qvImageIdx}
        qvTab={qvTab}
        showSizeGuide={showSizeGuide}
        wishlist={wishlist}
        currency={currency}
        onClose={() => setQuickViewItem(null)}
        onSelectSize={setQvSize}
        onSelectImageIdx={setQvImageIdx}
        onSelectTab={setQvTab}
        onToggleSizeGuide={() => setShowSizeGuide((prev) => !prev)}
        onAddToCart={(product, metal, size, qty) => {
          addToCart(product, metal, size, qty);
          setCartOpen(true);
        }}
        onBuyNow={handleBuyNow}
        onToggleWishlist={toggleWishlist}
      />

      <JournalModal
        article={activeArticle}
        products={products}
        currency={currency}
        onClose={() => setActiveArticle(null)}
        onInspectProduct={(p) => openQuickView(p)}
      />

      <AtelierModal
        activeTab={atelierModal}
        appointmentSalon={appointmentSalon}
        appointmentDate={appointmentDate}
        appointmentSubmitted={appointmentSubmitted}
        onClose={() => setAtelierModal(null)}
        onSelectTab={setAtelierModal}
        onSelectSalon={setAppointmentSalon}
        onSetDate={setAppointmentDate}
        onResetSubmitted={() => setAppointmentSubmitted(false)}
        onSubmitAppointment={(e) => {
          e.preventDefault();
          setAppointmentSubmitted(true);
          triggerToast(`Private viewing requested for ${appointmentSalon}`);
        }}
      />

      <CustomerAuthModal
        open={accountOpen}
        user={customerUser}
        ordersCount={orders.length}
        cartCount={totalCartCount}
        wishlistCount={wishlist.length}
        addressesCount={savedAddresses.length}
        onClose={() => setAccountOpen(false)}
        onAuthenticated={syncCustomerAccountData}
        onSignedOut={() => {
          customerHydratedRef.current = false;
          setCustomerUser(null);
          setOrders([]);
          setSavedAddresses([]);
          setSavedAddress({ ...EMPTY_DELIVERY_ADDRESS });
          setCartItems([]);
          setWishlist([]);
          triggerToast('Signed out cleanly');
        }}
        onOpenOrders={() => setOrdersOpen(true)}
        onOpenCart={() => setCartOpen(true)}
        onOpenWishlist={() => setWishlistOpen(true)}
        onNotify={triggerToast}
      />
    </div>
  );
}

