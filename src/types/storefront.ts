export type CurrencyCode = 'INR' | 'USD' | 'EUR' | 'GBP';
export type MetalFinish = '18k Yellow Gold' | '18k Rose Gold' | '950 Platinum';
export type StoreCategory = 'Rings' | 'Earrings' | 'Bracelets' | 'Necklaces';
export type Category = 'All' | StoreCategory;
export type SortOption = 'curated' | 'price-asc' | 'price-desc';
export type AtelierDossierTab = 'provenance' | 'sizing' | 'appointment' | 'assurance' | null;
export type SalonLocation = 'Mumbai · Kala Ghoda' | 'New Delhi · Mehrauli' | 'Private Video Viewing';
export type PaymentMethod = 'upi' | 'card' | 'netbanking' | 'cod';
export type AddressType = 'Home' | 'Office' | 'Salon Pickup';
export type OrderStatusStep = 0 | 1 | 2 | 3;

export interface DeliveryAddress {
  fullName: string;
  email: string;
  phone: string;
  street: string;
  landmark: string;
  pincode: string;
  city: string;
  state: string;
  addressType: AddressType;
}

export interface SavedAddress extends DeliveryAddress {
  id: string;
}

export interface ShiprocketMeta {
  synced: boolean;
  shiprocketOrderId?: number;
  shipmentId?: number;
  awbCode?: string | null;
  courierName?: string | null;
  status?: string;
  trackUrl?: string | null;
  lastSyncedAt?: string;
  error?: string;
}

export interface PaymentMeta {
  provider: 'razorpay' | 'cod';
  verified: boolean;
  razorpayOrderId?: string;
  razorpayPaymentId?: string;
}

export interface PlacedOrder {
  orderId: string;
  placedAt: string;
  statusStep: OrderStatusStep;
  cancelled?: boolean;
  estimatedDelivery: string;
  items: CartItem[];
  subtotalInr: number;
  discountInr: number;
  shippingInr: number;
  totalInr: number;
  promoCode?: string;
  paymentMethod: PaymentMethod;
  paymentSummary: string;
  paymentMeta?: PaymentMeta;
  address: DeliveryAddress;
  giftWrap: boolean;
  giftNote: string;
  shiprocket?: ShiprocketMeta;
}

export interface Product {
  id: number;
  sku: string;
  name: string;
  subtitle: string;
  category: StoreCategory;
  basePriceInr: number;
  mrpPriceInr?: number;
  rating?: number;
  reviewCount?: number;
  badge?: string;
  weightGrams: number;
  caratInfo: string;
  dimensions: string;
  hallmark: string;
  leadTime: string;
  description: string;
  image1: string;
  image2: string;
  image3?: string;
  image4?: string;
  sizes: string[];
  sizeLabel: string;
  inStock?: boolean;
  stackable?: boolean;
  stackRole?: string;
  stackWidthMm?: number;
}

export interface CartItem {
  key: string;
  id: number;
  name: string;
  sku: string;
  metal: MetalFinish;
  size: string;
  unitPriceInr: number;
  quantity: number;
  image: string;
}

export interface HeroSlide {
  id: string;
  plateNumber: string;
  productId: number;
  eyebrow: string;
  title: string;
  specLine: string;
  image: string;
  alt: string;
}

export interface JournalArticle {
  id: string;
  date: string;
  readTime: string;
  author: string;
  atelier: string;
  title: string;
  excerpt: string;
  image: string;
  paragraphs: string[];
  technicalNote: string;
  referencedProductIds: number[];
}

export interface MetalOption {
  name: MetalFinish;
  short: string;
  swatch: string;
  multiplier: number;
  grade: string;
  filterCss: string;
}

