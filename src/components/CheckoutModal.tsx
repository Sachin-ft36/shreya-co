import React, { useEffect, useState } from 'react';
import {
  Building2,
  Check,
  ChevronDown,
  ChevronUp,
  Edit3,
  Gift,
  Lock,
  MapPin,
  MessageSquare,
  PackageCheck,
  Percent,
  Plus,
  Printer,
  ShieldCheck,
  ShoppingCart,
  Smartphone,
  Trash2,
  Truck,
  X
} from 'lucide-react';
import {
  AddressType,
  CartItem,
  CurrencyCode,
  DeliveryAddress,
  PaymentMeta,
  PaymentMethod,
  PlacedOrder,
  SavedAddress,
  ShiprocketMeta
} from '../types/storefront';
import { fetchLiveIndianPincode, getEstimatedDeliveryLabel, lookupIndianPincode } from '../utils/delivery';
import { formatPrice, handleImgError } from '../utils/pricing';
import { payWithRazorpay } from '../utils/razorpay';
import { syncOrderToShiprocket } from '../utils/shiprocket';
import { CustomerUser, saveOrderToDb } from '../utils/supabase';
import { getWhatsAppOrderUrl, printShippingLabel } from '../utils/whatsapp';
import { HallmarkGlyph } from './HallmarkGlyph';
import { MobileOtpLoginCard } from './MobileOtpLoginCard';

const AVAILABLE_COUPONS = [
  { code: 'ATELIER10', title: '10% OFF · Atelier Privilege', desc: 'Valid on all jewellery orders' },
  { code: 'SHREYA10', title: '10% OFF · Shreya Signature', desc: 'Instant 10% savings at checkout' },
  { code: 'WELCOME5', title: '5% OFF · Welcome Offer', desc: 'Extra 5% off on your order' }
];

interface CheckoutModalProps {
  open: boolean;
  items: CartItem[];
  currency: CurrencyCode;
  subtotalInr: number;
  discountInr: number;
  totalInr: number;
  appliedDiscountPct: number;
  clientCode: string;
  customerUser: CustomerUser | null;
  initialAddress: DeliveryAddress;
  savedAddresses: SavedAddress[];
  giftWrap: boolean;
  giftNote: string;
  onClose: () => void;
  onAuthenticated: (user: CustomerUser) => Promise<void>;
  onNotify: (msg: string) => void;
  onSetClientCode: (code: string) => void;
  onApplyPromo: (overrideCode?: string) => void;
  onSetGiftWrap: (val: boolean) => void;
  onSetGiftNote: (note: string) => void;
  onSaveAddress: (address: DeliveryAddress, existingId?: string) => SavedAddress;
  onDeleteAddress: (id: string) => void;
  onPlaceOrder: (payload: {
    address: DeliveryAddress;
    paymentMethod: PaymentMethod;
    paymentSummary: string;
    paymentMeta?: PaymentMeta;
    estimatedDelivery: string;
  }) => PlacedOrder;
  onUpdateOrderShiprocket: (orderId: string, meta: ShiprocketMeta) => void;
  onOpenOrders: () => void;
}

/**
 * Full-featured Pan-India luxury e-commerce checkout flow:
 * 01. Delivery Address & PIN Code ETA -> 02. Razorpay / COD -> 03. Review & Pay -> Confirmation.
 */
export function CheckoutModal({
  open,
  items,
  currency,
  subtotalInr,
  discountInr,
  totalInr,
  appliedDiscountPct,
  clientCode,
  customerUser,
  initialAddress,
  savedAddresses,
  giftWrap,
  giftNote,
  onClose,
  onAuthenticated,
  onNotify,
  onSetClientCode,
  onApplyPromo,
  onSetGiftWrap,
  onSetGiftNote,
  onSaveAddress,
  onDeleteAddress,
  onPlaceOrder,
  onUpdateOrderShiprocket,
  onOpenOrders
}: CheckoutModalProps) {
  const [step, setStep] = useState<'login' | 'address' | 'payment' | 'review' | 'confirmed'>(() =>
    customerUser ? 'address' : 'login'
  );
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [couponsOpen, setCouponsOpen] = useState(false);
  const [address, setAddress] = useState<DeliveryAddress>(initialAddress);
  const [selectedAddressId, setSelectedAddressId] = useState<string | null>(
    () => savedAddresses[0]?.id ?? null
  );
  const [addressMode, setAddressMode] = useState<'list' | 'form'>(() =>
    savedAddresses.length > 0 ? 'list' : 'form'
  );
  const [editingAddressId, setEditingAddressId] = useState<string | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('upi');
  const [formError, setFormError] = useState('');
  const [pinLookupState, setPinLookupState] = useState<'idle' | 'loading' | 'found' | 'not_found'>('idle');
  const [pinArea, setPinArea] = useState('');
  const [isPlacing, setIsPlacing] = useState(false);
  const [confirmedOrder, setConfirmedOrder] = useState<PlacedOrder | null>(null);

  useEffect(() => {
    if (open) {
      setStep(customerUser ? 'address' : 'login');
      setSummaryOpen(false);
      setCouponsOpen(false);
      const firstSaved = savedAddresses[0];
      const verifiedPhone10 = customerUser?.phone?.replace(/^\+91/, '') || '';
      setAddress(
        firstSaved
          ? { ...firstSaved }
          : { ...initialAddress, phone: initialAddress.phone || verifiedPhone10 }
      );
      setSelectedAddressId(firstSaved?.id ?? null);
      setAddressMode(savedAddresses.length > 0 ? 'list' : 'form');
      setEditingAddressId(null);
      setFormError('');
      setPinLookupState('idle');
      setPinArea('');
      setIsPlacing(false);
      setConfirmedOrder(null);
    }
    // Reset only when modal opens; do not reset mid-checkout when savedAddresses updates.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (savedAddresses.length === 0) {
      setAddressMode('form');
      setSelectedAddressId(null);
    } else if (!selectedAddressId && !editingAddressId) {
      setSelectedAddressId(savedAddresses[0].id);
      setAddress({ ...savedAddresses[0] });
      setAddressMode('list');
    }
  }, [savedAddresses, selectedAddressId, editingAddressId]);

  useEffect(() => {
    const cleaned = address.pincode.replace(/\D/g, '');
    if (cleaned.length !== 6) {
      setPinLookupState('idle');
      setPinArea('');
      return;
    }

    let cancelled = false;
    setPinLookupState('loading');
    void fetchLiveIndianPincode(cleaned).then((live) => {
      if (cancelled || !live) {
        if (!cancelled) setPinLookupState('idle');
        return;
      }
      if (!live.found) {
        setPinLookupState('not_found');
        setPinArea('');
        return;
      }
      setPinLookupState('found');
      setPinArea(live.area || '');
      setAddress((prev) =>
        prev.pincode === cleaned
          ? {
              ...prev,
              city: live.city || prev.city,
              state: live.state || prev.state
            }
          : prev
      );
    });

    return () => {
      cancelled = true;
    };
  }, [address.pincode]);

  if (!open) return null;

  const pinStatus = lookupIndianPincode(address.pincode);
  const estimatedDelivery = pinStatus.valid
    ? pinStatus.etaLabel
    : getEstimatedDeliveryLabel(4);

  const handlePincodeChange = (raw: string) => {
    const digitsOnly = raw.replace(/\D/g, '').slice(0, 6);
    const matched = lookupIndianPincode(digitsOnly);
    setAddress((prev) => ({
      ...prev,
      pincode: digitsOnly,
      city: matched.city || (digitsOnly.length < 6 ? prev.city : ''),
      state: matched.state || (digitsOnly.length < 6 ? prev.state : '')
    }));
    setFormError('');
  };

  const validateAddressFields = (target: DeliveryAddress): string | null => {
    const cleanedPhone = target.phone.replace(/\D/g, '');
    if (!target.fullName.trim()) return 'Please enter recipient full name.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(target.email.trim())) {
      return 'Please enter a valid email address for order tracking.';
    }
    if (cleanedPhone.length < 10) return 'Please enter a valid 10-digit Indian mobile number.';
    if (!lookupIndianPincode(target.pincode).valid) {
      return 'Please enter a valid 6-digit Indian PIN code.';
    }
    if (!target.street.trim() || !target.city.trim() || !target.state.trim()) {
      return 'Please complete your house/street address, city, and state.';
    }
    return null;
  };

  const handleDeliverSelectedAddress = () => {
    const chosen = savedAddresses.find((a) => a.id === selectedAddressId) || savedAddresses[0];
    if (!chosen) return;
    const err = validateAddressFields(chosen);
    if (err) {
      setFormError(err);
      setEditingAddressId(chosen.id);
      setAddress({ ...chosen });
      setAddressMode('form');
      return;
    }
    setAddress({ ...chosen });
    setFormError('');
    setStep('payment');
  };

  const handleAddressNext = (e: React.FormEvent) => {
    e.preventDefault();
    const err = validateAddressFields(address);
    if (err) {
      setFormError(err);
      return;
    }
    const saved = onSaveAddress(address, editingAddressId || undefined);
    setSelectedAddressId(saved.id);
    setEditingAddressId(null);
    setAddressMode('list');
    setFormError('');
    setStep('payment');
  };

  const buildPaymentSummary = (): { ok: boolean; summary: string; error?: string } => {
    if (paymentMethod === 'cod') {
      return {
        ok: true,
        summary: 'Cash on Delivery (COD)'
      };
    }
    return {
      ok: true,
      summary: 'Online Payment via Razorpay (UPI · Cards · NetBanking)'
    };
  };

  const handlePaymentNext = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    setStep('review');
  };

  const handleConfirmAndPlaceOrder = async () => {
    setFormError('');
    setIsPlacing(true);

    let paymentSummary = 'Cash on Delivery (COD)';
    let paymentMeta: PaymentMeta = { provider: 'cod', verified: false };

    if (paymentMethod !== 'cod') {
      const rzp = await payWithRazorpay({
        items,
        address,
        promoCode: appliedDiscountPct > 0 ? clientCode : undefined,
        receipt: `sc-${Date.now()}`
      });

      if (!rzp.ok) {
        setIsPlacing(false);
        setFormError(rzp.error || 'Online payment was not completed. Please try again or choose COD.');
        return;
      }

      paymentSummary = `Paid Online (Razorpay · ${rzp.razorpayPaymentId})`;
      paymentMeta = {
        provider: 'razorpay',
        verified: true,
        razorpayOrderId: rzp.razorpayOrderId,
        razorpayPaymentId: rzp.razorpayPaymentId
      };
    }

    const created = onPlaceOrder({
      address,
      paymentMethod,
      paymentSummary,
      paymentMeta,
      estimatedDelivery
    });
    const shiprocketMeta = await syncOrderToShiprocket(created);
    onUpdateOrderShiprocket(created.orderId, shiprocketMeta);
    const enrichedOrder: PlacedOrder = { ...created, shiprocket: shiprocketMeta };
    void saveOrderToDb(enrichedOrder);
    setConfirmedOrder(enrichedOrder);
    setIsPlacing(false);
    setStep('confirmed');
    try {
      const waUrl = getWhatsAppOrderUrl(enrichedOrder);
      window.open(waUrl, '_blank');
    } catch {
      // popup blocker fallback
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#2B1C1E]/72 backdrop-blur-md flex items-center justify-center p-3 sm:p-6 overflow-y-auto"
      onClick={() => !isPlacing && onClose()}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-[#FAF1F0] max-w-5xl w-full border border-[#2B1C1E]/20 shadow-[0_32px_68px_-20px_rgba(43,28,30,0.45)] my-auto ao-panel-enter overflow-hidden"
      >
        {/* Top Brand Checkout Header */}
        <div className="px-6 md:px-10 py-5 border-b border-[#2B1C1E]/12 bg-[#FDF8F7] flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <img
              src="/shreya-logo-seal.png"
              alt="Shreya & Co."
              className="w-8 h-8 object-contain"
            />
            <div>
              <span className="font-serif text-lg md:text-xl tracking-[0.2em] uppercase block">
                SHREYA &amp; CO. · Checkout
              </span>
              <span className="text-[9px] uppercase tracking-[0.24em] text-[#9A6058]">
                Fast Pan-India Express Delivery · Anti-Tarnish Assurance
              </span>
            </div>
          </div>

          <button
            type="button"
            disabled={isPlacing}
            onClick={onClose}
            aria-label="Close checkout"
            className="text-[#2B1C1E]/75 hover:text-[#2B1C1E] p-1"
          >
            <X className="w-5 h-5 stroke-[1.5]" />
          </button>
        </div>

        {/* Step Indicator */}
        {step !== 'confirmed' && (
          <div className="px-6 md:px-10 py-3.5 bg-[#F3E4E2]/70 border-b border-[#2B1C1E]/10 flex flex-wrap items-center gap-3 md:gap-4 text-[10px] uppercase tracking-[0.2em]">
            {[
              { id: 'login' as const, num: '01', label: 'Mobile OTP' },
              { id: 'address' as const, num: '02', label: 'Address' },
              { id: 'payment' as const, num: '03', label: 'Payment' },
              { id: 'review' as const, num: '04', label: 'Review' }
            ].map((s, idx) => {
              const order = ['login', 'address', 'payment', 'review'];
              const currentIdx = order.indexOf(step);
              const sIdx = order.indexOf(s.id);
              const isDone = sIdx < currentIdx || (s.id === 'login' && Boolean(customerUser));
              const isCurrent = sIdx === currentIdx;
              const canJump = sIdx < currentIdx && !(s.id === 'login' && customerUser);
              return (
                <button
                  key={s.id}
                  type="button"
                  disabled={!canJump || isPlacing}
                  onClick={() => canJump && setStep(s.id)}
                  className={`flex items-center space-x-2 transition-colors ${
                    isCurrent
                      ? 'text-[#2B1C1E] font-semibold'
                      : isDone
                      ? 'text-[#9A6058] hover:text-[#2B1C1E]'
                      : 'text-[#2B1C1E]/40 cursor-default'
                  }`}
                >
                  <span
                    className={`ao-num w-5 h-5 rounded-full flex items-center justify-center text-[9px] border ${
                      isCurrent
                        ? 'bg-[#2B1C1E] text-[#FAF1F0] border-[#2B1C1E]'
                        : isDone
                        ? 'bg-[#BC8379] text-[#FAF1F0] border-[#BC8379]'
                        : 'border-[#2B1C1E]/25'
                    }`}
                  >
                    {isDone ? <Check className="w-3 h-3" /> : s.num}
                  </span>
                  <span>{s.label}</span>
                  {idx < 3 && <span className="text-[#2B1C1E]/25 pl-2">/</span>}
                </button>
              );
            })}
          </div>
        )}

        {/* Confirmation Screen */}
        {step === 'confirmed' && confirmedOrder ? (
          <div className="p-6 md:p-10 max-h-[82vh] overflow-y-auto space-y-8 ao-panel-enter">
            <div className="bg-[#FDF8F7] border border-[#2B1C1E]/15 p-6 md:p-8 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#2B1C1E]/10 pb-5">
                <div className="space-y-1.5">
                  <div className="inline-flex items-center space-x-2 text-[#9A6058]">
                    <PackageCheck className="w-4 h-4" />
                    <span className="text-[10px] uppercase tracking-[0.28em] font-medium">
                      Order Successfully Placed
                    </span>
                  </div>
                  <h2 className="font-serif text-3xl md:text-4xl font-light text-[#2B1C1E]">
                    Thank you, {confirmedOrder.address.fullName.split(' ')[0]}
                  </h2>
                  <p className="text-xs text-[#2B1C1E]/70">
                    Order <strong className="font-mono-spec text-[#2B1C1E]">{confirmedOrder.orderId}</strong> is confirmed. Order receipt &amp; packaging details have been logged for{' '}
                    <strong className="font-medium">{confirmedOrder.address.email}</strong>.
                  </p>
                </div>

                <div className="bg-[#F3E4E2] border border-[#2B1C1E]/12 px-4 py-3 text-left sm:text-right flex-shrink-0">
                  <span className="text-[9px] uppercase tracking-[0.24em] text-[#9A6058] block">
                    Estimated Insured Delivery
                  </span>
                  <span className="font-serif text-lg text-[#2B1C1E]">
                    {confirmedOrder.estimatedDelivery}
                  </span>
                </div>
              </div>

              {/* Shiprocket Auto-Dispatch Status Banner */}
              <div
                className={`border p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 ${
                  confirmedOrder.shiprocket?.synced
                    ? 'border-[#2B1C1E]/25 bg-[#F3E4E2]/80'
                    : 'border-[#BC8379]/40 bg-[#FAF1F0]'
                }`}
              >
                <div className="flex items-center space-x-3">
                  <span className="w-8 h-8 rounded-full bg-[#2B1C1E] text-[#FAF1F0] flex items-center justify-center flex-shrink-0">
                    <Truck className="w-4 h-4" />
                  </span>
                  <div>
                    <p className="text-xs font-medium text-[#2B1C1E]">
                      {confirmedOrder.shiprocket?.synced
                        ? 'Synced Directly to Shiprocket Dispatch Queue'
                        : 'Order Saved · Shiprocket Sync Pending'}
                    </p>
                    <p className="text-[11px] text-[#2B1C1E]/70 font-light">
                      {confirmedOrder.shiprocket?.synced
                        ? `Shipment ID #${confirmedOrder.shiprocket.shipmentId ?? '—'} · Shiprocket Order #${confirmedOrder.shiprocket.shiprocketOrderId ?? '—'} (${confirmedOrder.shiprocket.status || 'NEW'})`
                        : confirmedOrder.shiprocket?.error || 'Connect Shiprocket keys in Vercel to push shipments automatically.'}
                    </p>
                  </div>
                </div>
                {confirmedOrder.shiprocket?.synced && (
                  <span className="font-mono-spec text-[10px] uppercase tracking-[0.16em] px-2.5 py-1 bg-[#2B1C1E] text-[#FAF1F0] flex-shrink-0">
                    Ready to Ship
                  </span>
                )}
              </div>

              {/* WhatsApp Slip Banner */}
              <div className="border border-[#25D366]/40 bg-[#E8F8EE] p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                <div className="flex items-center space-x-3">
                  <span className="w-8 h-8 rounded-full bg-[#25D366] text-white flex items-center justify-center flex-shrink-0">
                    <MessageSquare className="w-4 h-4" />
                  </span>
                  <div>
                    <p className="text-xs font-medium text-[#111]">
                      Courier Dispatch Slip Generated for WhatsApp
                    </p>
                    <p className="text-[11px] text-[#444] font-light">
                      Order details and formatted address slip are ready to be sent to WhatsApp for packing and shipping.
                    </p>
                  </div>
                </div>
                <a
                  href={getWhatsAppOrderUrl(confirmedOrder)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center space-x-1.5 bg-[#25D366] text-white px-4 py-2 text-[10px] uppercase tracking-[0.18em] font-medium hover:bg-[#1EBE5D] transition-colors flex-shrink-0"
                >
                  <span>Open WhatsApp</span>
                </a>
              </div>

              {/* Live 4-stage Tracking Preview */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 pt-1">
                {[
                  { title: 'Order Confirmed', desc: 'Allocation locked', active: true },
                  { title: 'Quality Check', desc: 'Anti-tarnish & finish QA', active: false },
                  { title: 'Express Dispatch', desc: 'Aesthetic safe box', active: false },
                  { title: 'Doorstep Delivery', desc: 'Pan-India courier', active: false }
                ].map((stage, i) => (
                  <div
                    key={stage.title}
                    className={`p-3 border ${
                      stage.active
                        ? 'border-[#2B1C1E] bg-[#F3E4E2]/80'
                        : 'border-[#2B1C1E]/12 bg-[#FAF1F0]/60 opacity-65'
                    }`}
                  >
                    <span className="font-mono-spec text-[9px] text-[#9A6058] block mb-1">
                      STEP 0{i + 1}
                    </span>
                    <span className="text-[11px] uppercase tracking-[0.16em] font-medium block">
                      {stage.title}
                    </span>
                    <span className="text-[11px] text-[#2B1C1E]/65 font-light">{stage.desc}</span>
                  </div>
                ))}
              </div>

              {/* Address, Payment & Items Grid */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6 pt-3 border-t border-[#2B1C1E]/10 text-xs">
                <div className="space-y-1">
                  <span className="text-[9px] uppercase tracking-[0.24em] text-[#9A6058] block">
                    Delivering To ({confirmedOrder.address.addressType})
                  </span>
                  <p className="font-medium text-[#2B1C1E]">{confirmedOrder.address.fullName}</p>
                  <p className="text-[#2B1C1E]/75 font-light leading-relaxed">
                    {confirmedOrder.address.street}
                    {confirmedOrder.address.landmark ? `, ${confirmedOrder.address.landmark}` : ''}
                    <br />
                    {confirmedOrder.address.city}, {confirmedOrder.address.state} —{' '}
                    <span className="ao-num">{confirmedOrder.address.pincode}</span>
                  </p>
                  <p className="ao-num text-[#2B1C1E]/75">{confirmedOrder.address.phone}</p>
                </div>

                <div className="space-y-1">
                  <span className="text-[9px] uppercase tracking-[0.24em] text-[#9A6058] block">
                    Payment Method
                  </span>
                  <p className="font-medium text-[#2B1C1E]">{confirmedOrder.paymentSummary}</p>
                  <p className="text-[#2B1C1E]/70 font-light">
                    Total Valuation:{' '}
                    <strong className="ao-num text-[#2B1C1E]">
                      {formatPrice(confirmedOrder.totalInr, currency)}
                    </strong>
                  </p>
                  {confirmedOrder.giftWrap && (
                    <p className="text-[#9A6058] italic font-serif">
                      Includes Signature Rose-Gold Box{confirmedOrder.giftNote ? ` · “${confirmedOrder.giftNote}”` : ''}
                    </p>
                  )}
                </div>

                <div className="space-y-2">
                  <span className="text-[9px] uppercase tracking-[0.24em] text-[#9A6058] block">
                    Ordered Pieces ({confirmedOrder.items.reduce((s, x) => s + x.quantity, 0)})
                  </span>
                  {confirmedOrder.items.map((item) => (
                    <div key={item.key} className="flex items-center space-x-2.5">
                      <img
                        src={item.image}
                        alt={item.name}
                        onError={handleImgError}
                        className="w-10 h-12 object-cover border border-[#2B1C1E]/12"
                      />
                      <div className="min-w-0">
                        <p className="font-serif text-xs truncate">{item.name}</p>
                        <p className="text-[10px] text-[#2B1C1E]/65">
                          {item.metal} · {item.size} × {item.quantity}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-2.5 justify-end">
              <a
                href={getWhatsAppOrderUrl(confirmedOrder)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center space-x-2 bg-[#25D366] text-white px-5 py-3.5 text-[10px] uppercase tracking-[0.2em] font-medium hover:bg-[#1EBE5D] transition-colors shadow-sm"
              >
                <MessageSquare className="w-4 h-4" />
                <span>Open in WhatsApp</span>
              </a>
              <button
                type="button"
                onClick={() => printShippingLabel(confirmedOrder)}
                className="inline-flex items-center justify-center space-x-2 border-2 border-[#2B1C1E] bg-[#2B1C1E] text-[#FAF1F0] px-5 py-3.5 text-[10px] uppercase tracking-[0.2em] font-bold hover:bg-[#9A6058] transition-colors"
              >
                <Printer className="w-4 h-4" />
                <span>Print Box Shipping Label</span>
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center justify-center space-x-2 border border-[#2B1C1E]/30 px-4 py-3.5 text-[10px] uppercase tracking-[0.2em] hover:border-[#2B1C1E] transition-colors"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Full GST Dossier</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenOrders();
                }}
                className="inline-flex items-center justify-center space-x-2 border border-[#2B1C1E] bg-[#F3E4E2] px-4 py-3.5 text-[10px] uppercase tracking-[0.2em] hover:bg-[#ECD8D6] transition-colors"
              >
                <Truck className="w-3.5 h-3.5" />
                <span>My Orders</span>
              </button>
              <button
                type="button"
                onClick={onClose}
                className="inline-flex items-center justify-center border border-[#2B1C1E]/30 px-5 py-3.5 text-[10px] uppercase tracking-[0.2em] font-medium hover:bg-[#2B1C1E] hover:text-[#FAF1F0] transition-colors"
              >
                Continue
              </button>
            </div>
          </div>
        ) : (
          /* Two-Column Active Checkout Grid */
          <div className="grid grid-cols-1 lg:grid-cols-12 max-h-[82vh] overflow-y-auto">
            {/* Left 7 Columns: Steps */}
            <div className="lg:col-span-7 p-6 md:p-9 space-y-6 border-b lg:border-b-0 lg:border-r border-[#2B1C1E]/12">
              {formError && (
                <div
                  role="alert"
                  className="border border-[#9A6058] bg-[#F3E4E2] px-4 py-3 text-xs text-[#2B1C1E] font-medium"
                >
                  {formError}
                </div>
              )}

              {step === 'login' && (
                <div className="space-y-4">
                  {/* Card 1: Collapsible Order Summary (GoKwik mobile-style) */}
                  <div className="border border-[#2B1C1E]/18 bg-white">
                    <button
                      type="button"
                      onClick={() => setSummaryOpen((prev) => !prev)}
                      className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left"
                    >
                      <div className="flex items-center space-x-3">
                        <ShoppingCart className="w-4 h-4 text-[#2B1C1E]/75 flex-shrink-0" />
                        <div className="space-y-1">
                          <span className="text-sm font-medium text-[#2B1C1E] block">
                            Order Summary
                          </span>
                          {discountInr > 0 && (
                            <span className="ao-num inline-block text-[10px] font-medium px-2 py-0.5 rounded-full bg-[#E8F8EE] text-[#11643B]">
                              {formatPrice(discountInr, currency)} saved so far
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center space-x-2.5 flex-shrink-0">
                        <div className="text-right">
                          <span className="ao-num block text-[10px] text-[#2B1C1E]/60">
                            {items.reduce((s, i) => s + i.quantity, 0)} items
                          </span>
                          <div className="ao-num flex items-baseline space-x-1.5">
                            {discountInr > 0 && (
                              <span className="text-xs line-through text-[#2B1C1E]/40">
                                {formatPrice(subtotalInr, currency)}
                              </span>
                            )}
                            <span className="text-sm font-semibold text-[#2B1C1E]">
                              {formatPrice(totalInr, currency)}
                            </span>
                          </div>
                        </div>
                        {summaryOpen ? (
                          <ChevronUp className="w-4 h-4 text-[#2B1C1E]/65" />
                        ) : (
                          <ChevronDown className="w-4 h-4 text-[#2B1C1E]/65" />
                        )}
                      </div>
                    </button>

                    {summaryOpen && (
                      <div className="border-t border-[#2B1C1E]/10 px-4 py-3 space-y-2.5 bg-[#FDF8F7]">
                        {items.map((item) => (
                          <div key={item.key} className="flex items-center justify-between gap-3 text-xs">
                            <div className="flex items-center space-x-2.5 min-w-0">
                              <img
                                src={item.image}
                                alt={item.name}
                                onError={handleImgError}
                                className="w-10 h-10 object-cover border border-[#2B1C1E]/10 flex-shrink-0"
                              />
                              <div className="min-w-0">
                                <p className="font-serif truncate">{item.name}</p>
                                <p className="text-[10px] text-[#2B1C1E]/60">
                                  {item.size} · Qty {item.quantity}
                                </p>
                              </div>
                            </div>
                            <span className="ao-num font-medium flex-shrink-0">
                              {formatPrice(item.unitPriceInr * item.quantity, currency)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Card 2: Coupon Code + View All */}
                  <div className="border border-[#2B1C1E]/18 bg-white p-4 space-y-3">
                    <div className="flex space-x-2">
                      <input
                        type="text"
                        value={clientCode}
                        onChange={(e) => onSetClientCode(e.target.value)}
                        placeholder="Enter coupon code"
                        className="flex-1 border border-[#2B1C1E]/25 bg-white px-3.5 py-2.5 text-xs focus:outline-none focus:border-[#2B1C1E]"
                      />
                      <button
                        type="button"
                        onClick={() => onApplyPromo()}
                        className="border border-[#2B1C1E] bg-[#2B1C1E] text-[#FAF1F0] px-4 text-[10px] uppercase tracking-[0.18em] hover:bg-[#9A6058] hover:border-[#9A6058] transition-colors"
                      >
                        Apply
                      </button>
                    </div>
                    <div className="flex items-center justify-between text-xs">
                      <span className="inline-flex items-center space-x-1.5 text-[#2B1C1E]/75">
                        <Percent className="w-3.5 h-3.5 text-[#9A6058]" />
                        <span>{AVAILABLE_COUPONS.length} coupons available</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setCouponsOpen((prev) => !prev)}
                        className="font-medium text-[#2B1C1E] hover:text-[#9A6058] underline underline-offset-4 text-[11px]"
                      >
                        {couponsOpen ? 'Hide' : 'View All'}
                      </button>
                    </div>

                    {couponsOpen && (
                      <div className="space-y-2 pt-2 border-t border-[#2B1C1E]/10">
                        {AVAILABLE_COUPONS.map((c) => {
                          const isApplied =
                            appliedDiscountPct > 0 && clientCode.trim().toUpperCase() === c.code;
                          return (
                            <div
                              key={c.code}
                              className="flex items-center justify-between gap-3 border border-[#2B1C1E]/12 bg-[#FDF8F7] px-3 py-2 text-xs"
                            >
                              <div>
                                <span className="font-mono-spec font-semibold text-[#2B1C1E]">
                                  {c.code}
                                </span>
                                <span className="ml-2 text-[11px] text-[#9A6058] font-medium">
                                  {c.title}
                                </span>
                                <p className="text-[10px] text-[#2B1C1E]/60">{c.desc}</p>
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  onSetClientCode(c.code);
                                  onApplyPromo(c.code);
                                  setCouponsOpen(false);
                                }}
                                className={`px-3 py-1.5 text-[10px] uppercase tracking-[0.16em] border ${
                                  isApplied
                                    ? 'border-[#11643B]/30 bg-[#E8F8EE] text-[#11643B]'
                                    : 'border-[#2B1C1E]/30 hover:bg-[#2B1C1E] hover:text-[#FAF1F0]'
                                }`}
                              >
                                {isApplied ? 'Applied' : 'Apply'}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Card 3: Mobile +91 OTP Verification */}
                  <MobileOtpLoginCard
                    ctaLabel="Continue"
                    onNotify={onNotify}
                    onSuccess={async (loggedIn) => {
                      await onAuthenticated(loggedIn);
                      const phone10 = loggedIn.phone?.replace(/^\+91/, '') || '';
                      setAddress((prev) => ({ ...prev, phone: prev.phone || phone10 }));
                      setStep('address');
                    }}
                  />
                </div>
              )}

              {step === 'address' && addressMode === 'list' && savedAddresses.length > 0 && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="font-serif text-2xl font-light">Select Delivery Address</h3>
                      <span className="text-[10px] uppercase tracking-[0.2em] text-[#9A6058]">
                        Saved Address Book ({savedAddresses.length})
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingAddressId(null);
                        setAddress({
                          fullName: '',
                          email: savedAddresses[0]?.email || '',
                          phone: '',
                          street: '',
                          landmark: '',
                          pincode: '',
                          city: '',
                          state: '',
                          addressType: 'Home'
                        });
                        setFormError('');
                        setAddressMode('form');
                      }}
                      className="inline-flex items-center space-x-1.5 border border-[#2B1C1E] px-3.5 py-2 text-[10px] uppercase tracking-[0.18em] font-medium hover:bg-[#2B1C1E] hover:text-[#FAF1F0] transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add New Address</span>
                    </button>
                  </div>

                  <div className="space-y-3">
                    {savedAddresses.map((saved) => {
                      const isSelected = saved.id === (selectedAddressId || savedAddresses[0]?.id);
                      const eta = lookupIndianPincode(saved.pincode).etaLabel;
                      return (
                        <div
                          key={saved.id}
                          onClick={() => {
                            setSelectedAddressId(saved.id);
                            setAddress({ ...saved });
                          }}
                          className={`border p-4 cursor-pointer transition-colors ${
                            isSelected
                              ? 'border-[#2B1C1E] bg-[#FDF8F7] shadow-sm'
                              : 'border-[#2B1C1E]/18 bg-[#FAF1F0] hover:border-[#2B1C1E]/45'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex items-start space-x-3">
                              <span
                                className={`mt-0.5 w-4 h-4 rounded-full border flex items-center justify-center flex-shrink-0 ${
                                  isSelected
                                    ? 'border-[#2B1C1E] bg-[#2B1C1E] text-[#FAF1F0]'
                                    : 'border-[#2B1C1E]/35'
                                }`}
                              >
                                {isSelected && <Check className="w-2.5 h-2.5" />}
                              </span>
                              <div className="space-y-1 text-xs">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-medium text-[#2B1C1E]">{saved.fullName}</span>
                                  <span className="text-[9px] uppercase tracking-[0.16em] px-2 py-0.5 bg-[#F3E4E2] text-[#9A6058]">
                                    {saved.addressType}
                                  </span>
                                  <span className="ao-num text-[#2B1C1E]/75">{saved.phone}</span>
                                </div>
                                <p className="text-[#2B1C1E]/75 font-light leading-relaxed">
                                  {saved.street}
                                  {saved.landmark ? `, ${saved.landmark}` : ''}, {saved.city}, {saved.state} —{' '}
                                  <strong className="ao-num font-medium text-[#2B1C1E]">
                                    {saved.pincode}
                                  </strong>
                                </p>
                                {eta && (
                                  <p className="text-[10px] text-[#9A6058]">
                                    Est. delivery by {eta} · Free Shipping
                                  </p>
                                )}
                              </div>
                            </div>

                            <div
                              className="flex items-center space-x-1.5 flex-shrink-0"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <button
                                type="button"
                                aria-label="Edit saved address"
                                onClick={() => {
                                  setEditingAddressId(saved.id);
                                  setAddress({ ...saved });
                                  setFormError('');
                                  setAddressMode('form');
                                }}
                                className="p-1.5 text-[#2B1C1E]/60 hover:text-[#2B1C1E] border border-[#2B1C1E]/15 bg-white"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                aria-label="Delete saved address"
                                onClick={() => onDeleteAddress(saved.id)}
                                className="p-1.5 text-[#8B3A2B]/75 hover:text-[#8B3A2B] border border-[#2B1C1E]/15 bg-white"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Gift Packaging */}
                  <div className="border border-[#2B1C1E]/12 bg-[#F3E4E2]/70 p-4 space-y-3">
                    <label className="flex items-center space-x-2.5 cursor-pointer text-xs">
                      <input
                        type="checkbox"
                        checked={giftWrap}
                        onChange={(e) => onSetGiftWrap(e.target.checked)}
                        className="accent-[#2B1C1E]"
                      />
                      <Gift className="w-4 h-4 text-[#9A6058]" />
                      <span>Complimentary Rose-Gold Presentation Box &amp; Gift Note</span>
                    </label>
                    {giftWrap && (
                      <input
                        type="text"
                        value={giftNote}
                        onChange={(e) => onSetGiftNote(e.target.value)}
                        placeholder="Add personal message to inscribe inside card..."
                        className="w-full border border-[#2B1C1E]/20 bg-[#FDF8F7] px-3 py-2 text-xs focus:outline-none focus:border-[#2B1C1E]"
                      />
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={handleDeliverSelectedAddress}
                    className="w-full bg-[#2B1C1E] text-[#FAF1F0] py-4 text-[11px] uppercase tracking-[0.24em] font-medium hover:bg-[#9A6058] transition-colors"
                  >
                    Deliver Here &amp; Continue
                  </button>
                </div>
              )}

              {step === 'address' && addressMode === 'form' && (
                <form onSubmit={handleAddressNext} className="space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h3 className="font-serif text-2xl font-light">
                        {editingAddressId ? 'Edit Delivery Address' : 'Add Delivery Address'}
                      </h3>
                      <span className="text-[10px] uppercase tracking-[0.2em] text-[#9A6058]">
                        Saved automatically for faster next checkout
                      </span>
                    </div>
                    {savedAddresses.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingAddressId(null);
                          setFormError('');
                          setAddressMode('list');
                        }}
                        className="text-[10px] uppercase tracking-[0.2em] text-[#9A6058] underline underline-offset-4 hover:text-[#2B1C1E]"
                      >
                        Saved Addresses ({savedAddresses.length})
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-[10px] uppercase tracking-[0.2em] text-[#2B1C1E]/65 mb-1.5">
                        Full Name *
                      </label>
                      <input
                        type="text"
                        required
                        value={address.fullName}
                        onChange={(e) => setAddress({ ...address, fullName: e.target.value })}
                        placeholder="First and last name"
                        className="w-full border border-[#2B1C1E]/25 bg-[#FDF8F7] px-3.5 py-2.5 text-xs focus:outline-none focus:border-[#2B1C1E]"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] uppercase tracking-[0.2em] text-[#2B1C1E]/65 mb-1.5">
                        Mobile Number (+91) *
                      </label>
                      <input
                        type="tel"
                        required
                        value={address.phone}
                        onChange={(e) => setAddress({ ...address, phone: e.target.value })}
                        placeholder="10-digit mobile number"
                        className="w-full border border-[#2B1C1E]/25 bg-[#FDF8F7] px-3.5 py-2.5 text-xs focus:outline-none focus:border-[#2B1C1E]"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-[10px] uppercase tracking-[0.2em] text-[#2B1C1E]/65 mb-1.5">
                        Email (Order Updates &amp; Tracking) *
                      </label>
                      <input
                        type="email"
                        required
                        value={address.email}
                        onChange={(e) => setAddress({ ...address, email: e.target.value })}
                        placeholder="Enter your email (e.g. name@gmail.com)"
                        className="w-full border border-[#2B1C1E]/25 bg-[#FDF8F7] px-3.5 py-2.5 text-xs focus:outline-none focus:border-[#2B1C1E]"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] uppercase tracking-[0.2em] text-[#2B1C1E]/65 mb-1.5">
                        6-Digit PIN Code *
                      </label>
                      <input
                        type="text"
                        inputMode="numeric"
                        required
                        maxLength={6}
                        value={address.pincode}
                        onChange={(e) => handlePincodeChange(e.target.value)}
                        placeholder="Enter 6-digit PIN"
                        className="ao-num w-full border border-[#2B1C1E]/25 bg-[#FDF8F7] px-3.5 py-2.5 text-xs focus:outline-none focus:border-[#2B1C1E]"
                      />
                    </div>
                  </div>

                  {address.pincode.length > 0 && (
                    <div
                      className={`px-3.5 py-2.5 border text-[11px] flex items-center space-x-2 ${
                        pinLookupState === 'not_found'
                          ? 'bg-[#F7EBE9] border-[#8B3A2B]/35 text-[#8B3A2B]'
                          : pinStatus.valid
                          ? 'bg-[#F3E4E2] border-[#BC8379]/45 text-[#2B1C1E]'
                          : 'bg-[#FDF8F7] border-[#2B1C1E]/20 text-[#2B1C1E]/70'
                      }`}
                    >
                      <MapPin className="w-3.5 h-3.5 text-[#9A6058] flex-shrink-0" />
                      <span>
                        {!pinStatus.valid
                          ? pinStatus.serviceNote
                          : pinLookupState === 'loading'
                          ? 'Detecting city & state from India Post PIN...'
                          : pinLookupState === 'not_found'
                          ? 'PIN code not found in India Post directory — please double-check or enter City/State manually.'
                          : `${pinArea ? `${pinArea}, ` : ''}${address.city || pinStatus.city}${address.state || pinStatus.state ? `, ${address.state || pinStatus.state}` : ''} · Est. delivery by ${pinStatus.etaLabel}`}
                      </span>
                    </div>
                  )}

                  <div>
                    <label className="block text-[10px] uppercase tracking-[0.2em] text-[#2B1C1E]/65 mb-1.5">
                      Flat, House No., Building, Street *
                    </label>
                    <input
                      type="text"
                      required
                      value={address.street}
                      onChange={(e) => setAddress({ ...address, street: e.target.value })}
                      placeholder="Apartment / House No. / Street & Locality"
                      className="w-full border border-[#2B1C1E]/25 bg-[#FDF8F7] px-3.5 py-2.5 text-xs focus:outline-none focus:border-[#2B1C1E]"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label className="block text-[10px] uppercase tracking-[0.2em] text-[#2B1C1E]/65 mb-1.5">
                        City *
                      </label>
                      <input
                        type="text"
                        required
                        value={address.city}
                        onChange={(e) => setAddress({ ...address, city: e.target.value })}
                        placeholder="City"
                        className="w-full border border-[#2B1C1E]/25 bg-[#FDF8F7] px-3.5 py-2.5 text-xs focus:outline-none focus:border-[#2B1C1E]"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] uppercase tracking-[0.2em] text-[#2B1C1E]/65 mb-1.5">
                        State *
                      </label>
                      <input
                        type="text"
                        required
                        value={address.state}
                        onChange={(e) => setAddress({ ...address, state: e.target.value })}
                        placeholder="State"
                        className="w-full border border-[#2B1C1E]/25 bg-[#FDF8F7] px-3.5 py-2.5 text-xs focus:outline-none focus:border-[#2B1C1E]"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] uppercase tracking-[0.2em] text-[#2B1C1E]/65 mb-1.5">
                        Landmark (Optional)
                      </label>
                      <input
                        type="text"
                        value={address.landmark}
                        onChange={(e) => setAddress({ ...address, landmark: e.target.value })}
                        placeholder="Near Temple / Mall"
                        className="w-full border border-[#2B1C1E]/25 bg-[#FDF8F7] px-3.5 py-2.5 text-xs focus:outline-none focus:border-[#2B1C1E]"
                      />
                    </div>
                  </div>

                  {/* Address Type */}
                  <div>
                    <span className="block text-[10px] uppercase tracking-[0.2em] text-[#2B1C1E]/65 mb-2">
                      Address Type
                    </span>
                    <div className="flex flex-wrap gap-2">
                      {(['Home', 'Office'] as AddressType[]).map((kind) => (
                        <button
                          key={kind}
                          type="button"
                          onClick={() => setAddress({ ...address, addressType: kind })}
                          className={`px-4 py-2 border text-[10px] uppercase tracking-[0.18em] transition-colors ${
                            address.addressType === kind
                              ? 'bg-[#2B1C1E] text-[#FAF1F0] border-[#2B1C1E]'
                              : 'border-[#2B1C1E]/25 bg-[#FDF8F7] text-[#2B1C1E]/80 hover:border-[#2B1C1E]'
                          }`}
                        >
                          {kind}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Gift Packaging */}
                  <div className="border border-[#2B1C1E]/12 bg-[#F3E4E2]/70 p-4 space-y-3">
                    <label className="flex items-center space-x-2.5 cursor-pointer text-xs">
                      <input
                        type="checkbox"
                        checked={giftWrap}
                        onChange={(e) => onSetGiftWrap(e.target.checked)}
                        className="accent-[#2B1C1E]"
                      />
                      <Gift className="w-4 h-4 text-[#9A6058]" />
                      <span>Complimentary Rose-Gold Presentation Box &amp; Gift Note</span>
                    </label>
                    {giftWrap && (
                      <input
                        type="text"
                        value={giftNote}
                        onChange={(e) => onSetGiftNote(e.target.value)}
                        placeholder="Add personal message to inscribe inside card..."
                        className="w-full border border-[#2B1C1E]/20 bg-[#FDF8F7] px-3 py-2 text-xs focus:outline-none focus:border-[#2B1C1E]"
                      />
                    )}
                  </div>

                  <button
                    type="submit"
                    className="w-full bg-[#2B1C1E] text-[#FAF1F0] py-4 text-[11px] uppercase tracking-[0.24em] font-medium hover:bg-[#9A6058] transition-colors"
                  >
                    Save &amp; Deliver Here
                  </button>
                </form>
              )}

              {step === 'payment' && (
                <form onSubmit={handlePaymentNext} className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="font-serif text-2xl font-light">Select Payment Method</h3>
                    <button
                      type="button"
                      onClick={() => setStep('address')}
                      className="text-[10px] uppercase tracking-[0.2em] text-[#9A6058] hover:text-[#2B1C1E] underline underline-offset-4"
                    >
                      Edit Address
                    </button>
                  </div>

                  {/* Payment Options */}
                  <div className="space-y-3">
                    {/* 1. Online Payment via Razorpay */}
                    <label
                      className={`border p-4 transition-colors flex items-center justify-between cursor-pointer ${
                        paymentMethod !== 'cod'
                          ? 'border-[#2B1C1E] bg-[#FDF8F7]'
                          : 'border-[#2B1C1E]/18 bg-[#FAF1F0]'
                      }`}
                    >
                      <div className="flex items-center space-x-3">
                        <input
                          type="radio"
                          name="paymentMethod"
                          checked={paymentMethod !== 'cod'}
                          onChange={() => setPaymentMethod('upi')}
                          className="accent-[#2B1C1E]"
                        />
                        <Smartphone className="w-4 h-4 text-[#9A6058]" />
                        <div>
                          <span className="text-xs font-medium uppercase tracking-[0.16em] block">
                            Pay Online (UPI · Cards · NetBanking)
                          </span>
                          <span className="text-[11px] text-[#2B1C1E]/60">
                            Google Pay · PhonePe · Paytm · Visa · Mastercard · RuPay via Razorpay
                          </span>
                        </div>
                      </div>
                      <span className="text-[9px] uppercase tracking-[0.2em] bg-[#F3E4E2] px-2 py-1 text-[#9A6058] flex-shrink-0">
                        Instant
                      </span>
                    </label>

                    {/* 2. Cash on Delivery */}
                    <label
                      className={`border p-4 transition-colors flex items-center space-x-3 cursor-pointer ${
                        paymentMethod === 'cod'
                          ? 'border-[#2B1C1E] bg-[#FDF8F7]'
                          : 'border-[#2B1C1E]/18 bg-[#FAF1F0]'
                      }`}
                    >
                      <input
                        type="radio"
                        name="paymentMethod"
                        checked={paymentMethod === 'cod'}
                        onChange={() => setPaymentMethod('cod')}
                        className="accent-[#2B1C1E]"
                      />
                      <Building2 className="w-4 h-4 text-[#9A6058]" />
                      <div>
                        <span className="text-xs font-medium uppercase tracking-[0.16em] block">
                          Cash on Delivery (COD)
                        </span>
                        <span className="text-[11px] text-[#2B1C1E]/60">
                          Pay via cash or UPI at your doorstep on delivery
                        </span>
                      </div>
                    </label>
                  </div>

                  <p className="text-[10px] text-[#2B1C1E]/55 flex items-center space-x-2">
                    <Lock className="w-3.5 h-3.5 text-[#9A6058] flex-shrink-0" />
                    <span>
                      256-bit SSL Encrypted · Online payments are verified by Razorpay before dispatch.
                    </span>
                  </p>

                  <div className="flex space-x-3">
                    <button
                      type="button"
                      onClick={() => setStep('address')}
                      className="border border-[#2B1C1E]/30 px-6 py-4 text-[10px] uppercase tracking-[0.22em]"
                    >
                      Back
                    </button>
                    <button
                      type="submit"
                      className="flex-grow bg-[#2B1C1E] text-[#FAF1F0] py-4 text-[11px] uppercase tracking-[0.24em] font-medium hover:bg-[#9A6058] transition-colors"
                    >
                      Review Order Summary
                    </button>
                  </div>
                </form>
              )}

              {step === 'review' && (
                <div className="space-y-5">
                  <div className="flex items-center justify-between">
                    <h3 className="font-serif text-2xl font-light">Review &amp; Place Order</h3>
                    <span className="text-[10px] uppercase tracking-[0.2em] text-[#9A6058]">
                      Final Step
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="border border-[#2B1C1E]/15 bg-[#FDF8F7] p-4 space-y-1.5 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="text-[9px] uppercase tracking-[0.22em] text-[#9A6058]">
                          Delivery Address
                        </span>
                        <button
                          type="button"
                          onClick={() => setStep('address')}
                          className="text-[10px] uppercase tracking-[0.16em] underline"
                        >
                          Change
                        </button>
                      </div>
                      <p className="font-medium">{address.fullName}</p>
                      <p className="text-[#2B1C1E]/75 font-light">
                        {address.street}
                        <br />
                        {address.city}, {address.state} — {address.pincode}
                      </p>
                      <p className="ao-num text-[#2B1C1E]/75">{address.phone}</p>
                    </div>

                    <div className="border border-[#2B1C1E]/15 bg-[#FDF8F7] p-4 space-y-1.5 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="text-[9px] uppercase tracking-[0.22em] text-[#9A6058]">
                          Payment &amp; Transit
                        </span>
                        <button
                          type="button"
                          onClick={() => setStep('payment')}
                          className="text-[10px] uppercase tracking-[0.16em] underline"
                        >
                          Change
                        </button>
                      </div>
                      <p className="font-medium">{buildPaymentSummary().summary}</p>
                      <p className="text-[#2B1C1E]/75 font-light">
                        Est. Arrival: <strong className="font-medium text-[#2B1C1E]">{estimatedDelivery}</strong>
                      </p>
                      <p className="text-[#2B1C1E]/65 text-[11px]">
                        Standard Pan-India Express Delivery
                      </p>
                    </div>
                  </div>

                  <div className="border border-[#2B1C1E]/12 bg-[#F3E4E2] p-4 flex items-start space-x-3 text-xs text-[#2B1C1E]/80">
                    <ShieldCheck className="w-4 h-4 text-[#9A6058] flex-shrink-0 mt-0.5" />
                    <span>
                      Each piece undergoes our 5-point anti-tarnish quality inspection and ships in premium keepsake packaging with express delivery across India.
                    </span>
                  </div>

                  <div className="flex space-x-3">
                    <button
                      type="button"
                      disabled={isPlacing}
                      onClick={() => setStep('payment')}
                      className="border border-[#2B1C1E]/30 px-6 py-4 text-[10px] uppercase tracking-[0.22em]"
                    >
                      Back
                    </button>
                    <button
                      type="button"
                      disabled={isPlacing}
                      onClick={handleConfirmAndPlaceOrder}
                      className="ao-num flex-grow bg-[#2B1C1E] text-[#FAF1F0] py-4 text-[11px] uppercase tracking-[0.24em] font-medium hover:bg-[#9A6058] transition-colors disabled:opacity-70"
                    >
                      {isPlacing
                        ? paymentMethod === 'cod'
                          ? 'Placing Order...'
                          : 'Connecting to Razorpay...'
                        : paymentMethod === 'cod'
                        ? `Place Order (COD) — ${formatPrice(totalInr, currency)}`
                        : `Pay Now — ${formatPrice(totalInr, currency)}`}
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Right 5 Columns: Sticky Order Bag Summary */}
            <div className="lg:col-span-5 bg-[#F3E4E2]/65 p-6 md:p-8 flex flex-col justify-between space-y-6">
              <div className="space-y-4">
                <div className="flex items-center justify-between border-b border-[#2B1C1E]/12 pb-3">
                  <span className="text-[10px] uppercase tracking-[0.24em] font-medium text-[#2B1C1E]">
                    Order Summary ({items.reduce((s, i) => s + i.quantity, 0)})
                  </span>
                  <span className="text-[9px] uppercase tracking-[0.2em] text-[#9A6058]">
                    GST Compliant
                  </span>
                </div>

                <div className="space-y-3.5 max-h-56 overflow-y-auto pr-1">
                  {items.map((item) => (
                    <div key={item.key} className="flex items-center space-x-3.5">
                      <img
                        src={item.image}
                        alt={item.name}
                        onError={handleImgError}
                        className="w-14 h-16 object-cover border border-[#2B1C1E]/12 bg-[#ECD8D6] flex-shrink-0"
                      />
                      <div className="flex-grow min-w-0">
                        <p className="font-serif text-sm truncate">{item.name}</p>
                        <p className="text-[10px] text-[#2B1C1E]/65">
                          {item.size} · Qty {item.quantity}
                        </p>
                      </div>
                      <span className="ao-num text-xs font-medium flex-shrink-0">
                        {formatPrice(item.unitPriceInr * item.quantity, currency)}
                      </span>
                    </div>
                  ))}
                </div>

                {/* Promo Code inside Checkout */}
                <div className="pt-2 border-t border-[#2B1C1E]/10 space-y-2">
                  <div className="flex space-x-2">
                    <input
                      type="text"
                      value={clientCode}
                      onChange={(e) => onSetClientCode(e.target.value)}
                      placeholder="Privilege code (ATELIER10 / WELCOME5)"
                      className="flex-grow border border-[#2B1C1E]/25 bg-[#FDF8F7] px-3 py-2 text-[11px] focus:outline-none focus:border-[#2B1C1E]"
                    />
                    <button
                      type="button"
                      onClick={() => onApplyPromo()}
                      className="border border-[#2B1C1E]/30 px-4 text-[10px] uppercase tracking-[0.18em] hover:bg-[#2B1C1E] hover:text-[#FAF1F0] transition-colors"
                    >
                      Apply
                    </button>
                  </div>
                  <div className="flex items-center space-x-2 text-[10px] text-[#2B1C1E]/60">
                    <span>Try:</span>
                    {['ATELIER10', 'WELCOME5'].map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => {
                          onSetClientCode(c);
                          onApplyPromo(c);
                        }}
                        className="font-mono-spec underline underline-offset-2 text-[#9A6058] hover:text-[#2B1C1E]"
                      >
                        {c}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="border-t border-[#2B1C1E]/15 pt-4 space-y-2.5 text-xs">
                <div className="flex justify-between text-[#2B1C1E]/75">
                  <span>Subtotal</span>
                  <span className="ao-num">{formatPrice(subtotalInr, currency)}</span>
                </div>
                <div className="flex justify-between text-[#2B1C1E]/75">
                  <span>Pan-India Express Shipping</span>
                  <span className="text-[#9A6058] uppercase tracking-[0.16em] text-[10px] font-medium">
                    Complimentary
                  </span>
                </div>
                {appliedDiscountPct > 0 && (
                  <div className="flex justify-between text-[#9A6058]">
                    <span>Privilege Savings ({appliedDiscountPct}%)</span>
                    <span className="ao-num">-{formatPrice(discountInr, currency)}</span>
                  </div>
                )}
                <div className="flex justify-between items-baseline border-t border-[#2B1C1E]/15 pt-3 text-sm font-medium">
                  <span className="uppercase tracking-[0.18em] text-xs">Total Payable</span>
                  <span className="ao-num text-base">{formatPrice(totalInr, currency)}</span>
                </div>

                <div className="pt-2 flex items-center space-x-2 text-[10px] text-[#2B1C1E]/55">
                  <HallmarkGlyph className="w-3 h-3 text-[#9A6058] flex-shrink-0" />
                  <span>Anti-Tarnish Quality Assurance · Express Pan-India Delivery</span>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

