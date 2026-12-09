import {
  CheckCircle2,
  Heart,
  LogOut,
  MapPin,
  Package,
  ShoppingBag,
  User,
  X
} from 'lucide-react';
import { customerSignOut, CustomerUser } from '../utils/supabase';
import { MobileOtpLoginCard } from './MobileOtpLoginCard';

interface CustomerAuthModalProps {
  open: boolean;
  user: CustomerUser | null;
  ordersCount: number;
  cartCount: number;
  wishlistCount: number;
  addressesCount: number;
  onClose: () => void;
  onAuthenticated: (user: CustomerUser) => Promise<void>;
  onSignedOut: () => void;
  onOpenOrders: () => void;
  onOpenCart: () => void;
  onOpenWishlist: () => void;
  onNotify: (msg: string) => void;
}

/** Mobile OTP customer account modal & cross-device sync hub. */
export function CustomerAuthModal({
  open,
  user,
  ordersCount,
  cartCount,
  wishlistCount,
  addressesCount,
  onClose,
  onAuthenticated,
  onSignedOut,
  onOpenOrders,
  onOpenCart,
  onOpenWishlist,
  onNotify
}: CustomerAuthModalProps) {
  if (!open) return null;

  const displayContact =
    user?.phone || (user?.email && !user.email.endsWith('.internal') ? user.email : '');

  return (
    <div
      className="fixed inset-0 z-50 bg-[#2B1C1E]/72 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-[#FAF1F0] max-w-md w-full border border-[#2B1C1E]/20 p-6 md:p-8 relative my-auto ao-panel-enter shadow-xl"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close account modal"
          className="absolute top-5 right-5 text-[#2B1C1E]/70 hover:text-[#2B1C1E] p-1"
        >
          <X className="w-5 h-5 stroke-[1.4]" />
        </button>

        {user ? (
          <div className="space-y-6">
            <div className="flex items-center space-x-3.5 border-b border-[#2B1C1E]/12 pb-5">
              <div className="w-11 h-11 rounded-full bg-[#2B1C1E] text-[#FAF1F0] flex items-center justify-center flex-shrink-0">
                <User className="w-5 h-5 stroke-[1.4]" />
              </div>
              <div className="min-w-0">
                <h2 className="font-serif text-2xl font-light truncate">{user.fullName}</h2>
                {displayContact && (
                  <p className="ao-num text-xs text-[#2B1C1E]/65 truncate">{displayContact}</p>
                )}
                <span className="inline-flex items-center space-x-1 text-[10px] text-[#11643B] mt-1">
                  <CheckCircle2 className="w-3 h-3" />
                  <span>Orders, Bag &amp; Addresses synced across all devices</span>
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenOrders();
                }}
                className="border border-[#2B1C1E]/15 bg-[#FDF8F7] p-4 text-left hover:border-[#2B1C1E] transition-colors space-y-1.5"
              >
                <Package className="w-4 h-4 text-[#9A6058]" />
                <span className="block text-[10px] uppercase tracking-[0.18em] text-[#2B1C1E]/65">
                  Order History
                </span>
                <span className="ao-num font-serif text-xl block">{ordersCount} Orders</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenCart();
                }}
                className="border border-[#2B1C1E]/15 bg-[#FDF8F7] p-4 text-left hover:border-[#2B1C1E] transition-colors space-y-1.5"
              >
                <ShoppingBag className="w-4 h-4 text-[#9A6058]" />
                <span className="block text-[10px] uppercase tracking-[0.18em] text-[#2B1C1E]/65">
                  Shopping Bag
                </span>
                <span className="ao-num font-serif text-xl block">{cartCount} Items</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenWishlist();
                }}
                className="border border-[#2B1C1E]/15 bg-[#FDF8F7] p-4 text-left hover:border-[#2B1C1E] transition-colors space-y-1.5"
              >
                <Heart className="w-4 h-4 text-[#9A6058]" />
                <span className="block text-[10px] uppercase tracking-[0.18em] text-[#2B1C1E]/65">
                  Saved Pieces
                </span>
                <span className="ao-num font-serif text-xl block">{wishlistCount} Saved</span>
              </button>

              <div className="border border-[#2B1C1E]/15 bg-[#FDF8F7] p-4 space-y-1.5">
                <MapPin className="w-4 h-4 text-[#9A6058]" />
                <span className="block text-[10px] uppercase tracking-[0.18em] text-[#2B1C1E]/65">
                  Address Book
                </span>
                <span className="ao-num font-serif text-xl block">{addressesCount} Saved</span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                customerSignOut();
                onSignedOut();
                onClose();
              }}
              className="w-full inline-flex items-center justify-center space-x-2 border border-[#2B1C1E]/30 py-3 text-[10px] uppercase tracking-[0.22em] hover:bg-[#2B1C1E] hover:text-[#FAF1F0] transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            <div>
              <span className="text-[10px] uppercase tracking-[0.26em] text-[#9A6058] block mb-1">
                Shreya &amp; Co. Account
              </span>
              <h2 className="font-serif text-3xl font-light">Quick Mobile Login</h2>
              <p className="text-xs text-[#2B1C1E]/65 mt-1">
                Verify your +91 number via OTP to sync your Bag, Saved Addresses &amp; Order History
                across devices.
              </p>
            </div>

            <MobileOtpLoginCard
              onNotify={onNotify}
              onSuccess={async (loggedIn) => {
                await onAuthenticated(loggedIn);
                onClose();
              }}
            />
          </div>
        )}
      </div>
    </div>
  );
}
