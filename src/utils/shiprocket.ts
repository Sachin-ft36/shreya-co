import { OrderStatusStep, PlacedOrder, ShiprocketMeta } from '../types/storefront';

/** Maps Shiprocket textual status to the storefront 4-stage tracking index. */
export function mapShiprocketStatusToStep(status?: string): OrderStatusStep {
  const s = (status || '').toUpperCase();
  if (s.includes('DELIVERED')) return 3;
  if (
    s.includes('TRANSIT') ||
    s.includes('OUT FOR DELIVERY') ||
    s.includes('PICKED UP') ||
    s.includes('DISPATCHED') ||
    s.includes('SHIPPED') ||
    s.includes('REACHED')
  ) {
    return 2;
  }
  if (s.includes('AWB') || s.includes('READY') || s.includes('MANIFEST') || s.includes('PICKUP')) {
    return 1;
  }
  return 0;
}

/** Pushes a placed order directly to Shiprocket via the Vercel serverless route. */
export async function syncOrderToShiprocket(order: PlacedOrder): Promise<ShiprocketMeta> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 10000);

  try {
    const res = await fetch('/api/shiprocket', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(order),
      signal: controller.signal
    });

    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      return {
        synced: false,
        error: 'Shiprocket API runs on live Vercel deployment (or run `vercel dev` locally).'
      };
    }

    const data = (await res.json()) as {
      synced?: boolean;
      shiprocketOrderId?: number;
      shipmentId?: number;
      status?: string;
      awbCode?: string | null;
      courierName?: string | null;
      error?: string;
    };

    if (!res.ok || !data.synced) {
      return {
        synced: false,
        error: data.error || `Shiprocket sync pending (${res.status})`
      };
    }

    return {
      synced: true,
      shiprocketOrderId: data.shiprocketOrderId,
      shipmentId: data.shipmentId,
      status: data.status || 'NEW',
      awbCode: data.awbCode || null,
      courierName: data.courierName || null,
      lastSyncedAt: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })
    };
  } catch (err) {
    return {
      synced: false,
      error: err instanceof Error && err.name === 'AbortError'
        ? 'Shiprocket sync timed out — retry from My Orders.'
        : 'Network error while reaching Shiprocket.'
    };
  } finally {
    window.clearTimeout(timer);
  }
}

/** Fetches live AWB / shipment tracking status from Shiprocket. */
export async function fetchShiprocketTracking(meta: ShiprocketMeta): Promise<{
  ok: boolean;
  patch?: Partial<ShiprocketMeta>;
  statusStep?: OrderStatusStep;
  error?: string;
}> {
  const params = new URLSearchParams();
  if (meta.awbCode) {
    params.set('awb', meta.awbCode);
  } else if (meta.shipmentId) {
    params.set('shipmentId', String(meta.shipmentId));
  } else {
    return { ok: false, error: 'Missing Shiprocket shipment or AWB ID.' };
  }

  try {
    const res = await fetch(`/api/shiprocket?${params.toString()}`);
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      return { ok: false, error: 'Live tracking requires Vercel deployment (or `vercel dev`).' };
    }

    const data = (await res.json()) as {
      ok?: boolean;
      status?: string;
      awbCode?: string | null;
      courierName?: string | null;
      trackUrl?: string | null;
      error?: string;
    };

    if (!res.ok || !data.ok) {
      return { ok: false, error: data.error || `Tracking lookup failed (${res.status})` };
    }

    return {
      ok: true,
      statusStep: mapShiprocketStatusToStep(data.status),
      patch: {
        status: data.status || meta.status,
        awbCode: data.awbCode ?? meta.awbCode ?? null,
        courierName: data.courierName ?? meta.courierName ?? null,
        trackUrl: data.trackUrl ?? meta.trackUrl ?? null,
        lastSyncedAt: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })
      }
    };
  } catch {
    return { ok: false, error: 'Unable to reach tracking server.' };
  }
}
