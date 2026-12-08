import { CartItem, DeliveryAddress } from '../types/storefront';

interface RazorpayHandlerResponse {
  razorpay_payment_id: string;
  razorpay_order_id: string;
  razorpay_signature: string;
}

interface RazorpayInstance {
  open: () => void;
  on: (event: string, cb: (res: { error?: { description?: string } }) => void) => void;
}

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => RazorpayInstance;
  }
}

let sdkPromise: Promise<boolean> | null = null;

function loadRazorpaySdk(): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if (window.Razorpay) return Promise.resolve(true);
  if (sdkPromise) return sdkPromise;

  sdkPromise = new Promise((resolve) => {
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.onload = () => resolve(Boolean(window.Razorpay));
    script.onerror = () => {
      sdkPromise = null;
      resolve(false);
    };
    document.head.appendChild(script);
  });
  return sdkPromise;
}

export interface RazorpayCheckoutResult {
  ok: boolean;
  cancelled?: boolean;
  razorpayOrderId?: string;
  razorpayPaymentId?: string;
  error?: string;
}

/** Runs end-to-end Razorpay order creation, modal payment, and server signature verification. */
export async function payWithRazorpay(params: {
  items: CartItem[];
  address: DeliveryAddress;
  promoCode?: string;
  receipt?: string;
}): Promise<RazorpayCheckoutResult> {
  const sdkLoaded = await loadRazorpaySdk();
  if (!sdkLoaded || !window.Razorpay) {
    return { ok: false, error: 'Unable to load Razorpay Checkout. Check your internet connection.' };
  }

  let createData: {
    ok?: boolean;
    keyId?: string;
    razorpayOrderId?: string;
    amountPaise?: number;
    currency?: string;
    error?: string;
  };

  try {
    const createRes = await fetch('/api/razorpay', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'create-order',
        receipt: params.receipt,
        promoCode: params.promoCode,
        items: params.items.map((i) => ({
          id: i.id,
          quantity: i.quantity,
          unitPriceInr: i.unitPriceInr
        }))
      })
    });

    const contentType = createRes.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      return {
        ok: false,
        error: 'Online payment requires live Vercel deployment (or `vercel dev`). Please use Cash on Delivery locally.'
      };
    }

    createData = (await createRes.json()) as typeof createData;
    if (!createRes.ok || !createData.ok || !createData.razorpayOrderId || !createData.keyId) {
      return {
        ok: false,
        error: createData.error || 'Online payment is currently unavailable. Try Cash on Delivery.'
      };
    }
  } catch {
    return { ok: false, error: 'Network error while starting payment.' };
  }

  return new Promise((resolve) => {
    let settled = false;
    const finish = (res: RazorpayCheckoutResult) => {
      if (settled) return;
      settled = true;
      resolve(res);
    };

    const rzp = new window.Razorpay!({
      key: createData.keyId,
      amount: createData.amountPaise,
      currency: createData.currency || 'INR',
      name: 'SHREYA & CO.',
      description: 'Anti-Tarnish Fashion Jewellery Order',
      order_id: createData.razorpayOrderId,
      prefill: {
        name: params.address.fullName,
        email: params.address.email,
        contact: params.address.phone.replace(/\D/g, '').slice(-10)
      },
      theme: { color: '#2B1C1E' },
      modal: {
        ondismiss: () =>
          finish({
            ok: false,
            cancelled: true,
            error: 'Payment cancelled — your items are still in your bag.'
          })
      },
      handler: async (response: RazorpayHandlerResponse) => {
        try {
          const verifyRes = await fetch('/api/razorpay', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action: 'verify',
              razorpay_order_id: response.razorpay_order_id,
              razorpay_payment_id: response.razorpay_payment_id,
              razorpay_signature: response.razorpay_signature
            })
          });
          const verifyData = (await verifyRes.json()) as {
            verified?: boolean;
            razorpayOrderId?: string;
            razorpayPaymentId?: string;
            error?: string;
          };

          if (!verifyRes.ok || !verifyData.verified) {
            finish({ ok: false, error: verifyData.error || 'Payment verification failed.' });
            return;
          }

          finish({
            ok: true,
            razorpayOrderId: verifyData.razorpayOrderId || response.razorpay_order_id,
            razorpayPaymentId: verifyData.razorpayPaymentId || response.razorpay_payment_id
          });
        } catch {
          finish({ ok: false, error: 'Unable to verify payment signature.' });
        }
      }
    });

    rzp.on('payment.failed', (err) => {
      finish({ ok: false, error: err?.error?.description || 'Payment failed. Please try again.' });
    });

    rzp.open();
  });
}
