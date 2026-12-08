import { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Eye, Heart, Minus, Plus, Search, Star, X } from 'lucide-react';
import { METAL_OPTIONS } from '../data/catalog';
import { useRevealOnScroll } from '../hooks/useRevealOnScroll';
import { useSpringTilt } from '../hooks/useSpringTilt';
import {
  CartItem,
  Category,
  CurrencyCode,
  MetalFinish,
  Product,
  SortOption
} from '../types/storefront';
import { formatPrice, getAdjustedPriceInr, handleImgError } from '../utils/pricing';

interface CollectionsGridProps {
  allProducts: Product[];
  filteredProducts: Product[];
  selectedCategory: Category;
  sortBy: SortOption;
  currency: CurrencyCode;
  wishlist: number[];
  cartItems: CartItem[];
  cardMetals: Record<number, MetalFinish>;
  onSelectCategory: (cat: Category) => void;
  onSelectSort: (sort: SortOption) => void;
  onSelectCardMetal: (productId: number, metal: MetalFinish) => void;
  onToggleWishlist: (id: number) => void;
  onOpenQuickView: (product: Product, metal?: MetalFinish) => void;
  onAddToCart: (product: Product, metal?: MetalFinish, size?: string) => void;
  onBuyNow: (product: Product, metal?: MetalFinish, size?: string) => void;
  onUpdateCartQty: (key: string, delta: number) => void;
  onOpenCart: () => void;
}

const CATEGORIES: Category[] = ['Trend', 'All', 'Rings', 'Necklaces', 'Earrings', 'Bracelets'];
const STORE_CATEGORIES = ['Rings', 'Necklaces', 'Earrings', 'Bracelets'] as const;
const HOMEPAGE_PAGE_SIZE = 6;

/** Picks top 2 highest-priced in-stock pieces from every category, interleaved cleanly. */
export function buildTrendingProducts(items: Product[]): Product[] {
  const inStock = items.filter((p) => p.inStock !== false);
  const pool = inStock.length > 0 ? inStock : items;
  const picked: Product[] = [];

  for (const cat of STORE_CATEGORIES) {
    const topTwo = pool
      .filter((p) => p.category === cat)
      .sort((a, b) => b.basePriceInr - a.basePriceInr)
      .slice(0, 2);
    picked.push(...topTwo);
  }
  return interleaveByCategory(picked);
}

/** Mixes categories round-robin so 'All' never shows 20 of one category in a row. */
export function interleaveByCategory(items: Product[]): Product[] {
  const buckets = new Map<string, Product[]>([
    ['Rings', []],
    ['Necklaces', []],
    ['Earrings', []],
    ['Bracelets', []]
  ]);
  for (const item of items) {
    const list = buckets.get(item.category);
    if (list) list.push(item);
    else buckets.set(item.category, [item]);
  }
  const mixed: Product[] = [];
  let round = 0;
  let hasMore = true;
  while (hasMore) {
    hasMore = false;
    for (const list of buckets.values()) {
      if (round < list.length) {
        mixed.push(list[round]);
        hasMore = true;
      }
    }
    round += 1;
  }
  return mixed;
}

interface ProductVitrineCardProps {
  prod: Product;
  index: number;
  isWishlisted: boolean;
  selectedMetal: MetalFinish;
  cartItemInBag?: CartItem;
  currency: CurrencyCode;
  onSelectCardMetal: (productId: number, metal: MetalFinish) => void;
  onToggleWishlist: (id: number) => void;
  onOpenQuickView: (product: Product, metal?: MetalFinish) => void;
  onAddToCart: (product: Product, metal?: MetalFinish, size?: string) => void;
  onBuyNow: (product: Product, metal?: MetalFinish, size?: string) => void;
  onUpdateCartQty: (key: string, delta: number) => void;
  onOpenCart: () => void;
}

/** Tactile 3D vitrine product card with damped spring tilt, studio surface sheen & direct commerce bar. */
function ProductVitrineCard({
  prod,
  index,
  isWishlisted,
  selectedMetal,
  cartItemInBag,
  currency,
  onSelectCardMetal: _onSelectCardMetal,
  onToggleWishlist,
  onOpenQuickView,
  onAddToCart,
  onBuyNow,
  onUpdateCartQty,
  onOpenCart
}: ProductVitrineCardProps) {
  const { tilt, bind } = useSpringTilt({ maxDeg: 4.4, damping: 0.085 });
  const { ref, visible } = useRevealOnScroll<HTMLElement>(0.1);
  const [currentImgIdx, setCurrentImgIdx] = useState(0);
  const [touchStart, setTouchStart] = useState<number | null>(null);

  const images = [prod.image1, prod.image2, prod.image3, prod.image4].filter(Boolean) as string[];
  const metalMeta = METAL_OPTIONS.find((m) => m.name === selectedMetal) || METAL_OPTIONS[0];
  const adjustedInr = getAdjustedPriceInr(prod.basePriceInr, selectedMetal);
  const defaultSize = prod.sizes[0];

  const handleTouchStart = (e: React.TouchEvent) => {
    setTouchStart(e.touches[0].clientX);
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStart === null) return;
    const touchEnd = e.changedTouches[0].clientX;
    const diff = touchStart - touchEnd;
    if (Math.abs(diff) > 40) {
      if (diff > 0) {
        // Swiped left -> next angle
        setCurrentImgIdx((prev) => (prev < images.length - 1 ? prev + 1 : 0));
      } else {
        // Swiped right -> prev angle
        setCurrentImgIdx((prev) => (prev > 0 ? prev - 1 : images.length - 1));
      }
    }
    setTouchStart(null);
  };

  return (
    <article
      ref={ref}
      data-visible={visible}
      style={{ transitionDelay: `${(index % 3) * 95}ms` }}
      className={`group ao-reveal ${index % 3 === 1 ? 'md:mt-16' : ''}`}
    >
      <div
        {...bind}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        onClick={() => onOpenQuickView(prod, selectedMetal)}
        style={{ perspective: '1050px' }}
        className="mb-4 cursor-pointer"
      >
        <div
          className="relative aspect-[4/3] sm:aspect-[4/5] max-h-[300px] sm:max-h-none bg-[#ECD8D6] border border-[#2B1C1E]/15 ao-preserve-3d will-change-transform transition-shadow duration-500 group-hover:shadow-[0_24px_46px_-18px_rgba(43,28,30,0.28)]"
          style={{
            transform: `rotateX(${tilt.rotateX.toFixed(3)}deg) rotateY(${tilt.rotateY.toFixed(3)}deg)`
          }}
        >
          {/* Overflow-clipped photo chamber */}
          <div className="relative w-full h-full overflow-hidden">
            <img
              key={currentImgIdx}
              src={images[currentImgIdx] || prod.image1}
              alt={`${prod.name} — Angle 0${currentImgIdx + 1}`}
              loading="lazy"
              onError={handleImgError}
              style={{
                filter: metalMeta.filterCss,
                transform: `scale(1.02) translate3d(${(tilt.shiftX * 0.45).toFixed(2)}px, ${(tilt.shiftY * 0.45).toFixed(2)}px, 0)`
              }}
              className="w-full h-full object-cover ao-ease-image"
            />

            {/* Left / Right Angle Switcher Arrows */}
            {images.length > 1 && (
              <>
                <button
                  type="button"
                  aria-label="Previous angle"
                  onClick={(e) => {
                    e.stopPropagation();
                    setCurrentImgIdx((prev) => (prev > 0 ? prev - 1 : images.length - 1));
                  }}
                  className="absolute left-2 top-1/2 -translate-y-1/2 z-20 w-7 h-7 rounded-full bg-[#FAF1F0]/90 backdrop-blur-sm border border-[#2B1C1E]/20 flex items-center justify-center text-[#2B1C1E] hover:bg-[#FAF1F0] active:scale-90 transition-all shadow-sm"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  aria-label="Next angle"
                  onClick={(e) => {
                    e.stopPropagation();
                    setCurrentImgIdx((prev) => (prev < images.length - 1 ? prev + 1 : 0));
                  }}
                  className="absolute right-2 top-1/2 -translate-y-1/2 z-20 w-7 h-7 rounded-full bg-[#FAF1F0]/90 backdrop-blur-sm border border-[#2B1C1E]/20 flex items-center justify-center text-[#2B1C1E] hover:bg-[#FAF1F0] active:scale-90 transition-all shadow-sm"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </>
            )}

            {/* Angle Indicator Dots Pill */}
            {images.length > 1 && (
              <div
                className="absolute bottom-2.5 left-1/2 -translate-x-1/2 z-20 flex items-center gap-1.5 bg-[#FAF1F0]/92 backdrop-blur-md px-2.5 py-1 rounded-full border border-[#2B1C1E]/15 shadow-sm"
                onClick={(e) => e.stopPropagation()}
              >
                {images.map((_, idx) => (
                  <button
                    key={idx}
                    type="button"
                    aria-label={`View angle ${idx + 1}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      setCurrentImgIdx(idx);
                    }}
                    className={`transition-all duration-200 ${
                      currentImgIdx === idx
                        ? 'w-4 h-1.5 rounded-full bg-[#2B1C1E]'
                        : 'w-1.5 h-1.5 rounded-full bg-[#2B1C1E]/30 hover:bg-[#2B1C1E]/60'
                    }`}
                  />
                ))}
                <span className="font-mono-spec text-[8px] text-[#2B1C1E]/60 ml-0.5">
                  0{currentImgIdx + 1}/0{images.length}
                </span>
              </div>
            )}

            {/* Soft glass specular reflection following pointer + diagonal luxury glint */}
            <div className="ao-card-glint" aria-hidden="true" />
            <div
              className="absolute inset-0 pointer-events-none transition-opacity duration-300"
              style={{
                opacity: tilt.isActive ? 1 : 0,
                background: `radial-gradient(360px circle at ${tilt.lightX.toFixed(1)}% ${tilt.lightY.toFixed(1)}%, rgba(255, 248, 244, 0.28), transparent 62%)`
              }}
            />
          </div>

          {/* Elevated foreground plaques */}
          <div
            className="absolute top-3 left-3 right-3 flex justify-between items-start z-10 pointer-events-auto"
            style={{ transform: 'translateZ(20px)' }}
          >
            <div className="flex items-center space-x-1.5">
              <span className="ao-num bg-[#FAF1F0]/92 backdrop-blur-sm text-[9px] uppercase tracking-[0.2em] px-2.5 py-1 border border-[#2B1C1E]/10 text-[#2B1C1E]">
                {prod.category} · {prod.weightGrams} g
              </span>
              {prod.badge && (
                <span className="bg-[#2B1C1E] text-[#FAF1F0] text-[8px] uppercase tracking-[0.18em] px-2 py-1 font-medium shadow-sm">
                  {prod.badge}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleWishlist(prod.id);
              }}
              aria-label={
                isWishlisted ? `Remove ${prod.name} from saved pieces` : `Save ${prod.name}`
              }
              className="bg-[#FAF1F0]/92 backdrop-blur-sm p-2 rounded-full border border-[#2B1C1E]/10 text-[#2B1C1E] hover:text-[#BC8379] transition-colors"
            >
              <Heart
                className={`w-4 h-4 stroke-[1.4] ${
                  isWishlisted ? 'fill-[#BC8379] text-[#BC8379]' : 'text-[#2B1C1E]'
                }`}
              />
            </button>
          </div>

          {/* Quick Actions elevated in 3D space */}
          <div
            className="absolute inset-x-4 bottom-4 z-10 opacity-0 group-hover:opacity-100 translate-y-2 group-hover:translate-y-0 transition-all duration-400 flex space-x-2"
            style={{ transform: 'translateZ(26px)' }}
          >
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpenQuickView(prod, selectedMetal);
              }}
              className="flex-grow bg-[#FAF1F0] text-[#2B1C1E] py-3 text-[10px] uppercase tracking-[0.22em] font-medium hover:bg-[#F3E4E2] transition-colors flex items-center justify-center space-x-1.5 border border-[#2B1C1E]/15"
            >
              <Eye className="w-3.5 h-3.5" />
              <span>Dossier</span>
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onAddToCart(prod, selectedMetal, prod.sizes[0]);
              }}
              className="flex-grow bg-[#2B1C1E] text-[#FAF1F0] py-3 text-[10px] uppercase tracking-[0.22em] font-medium hover:bg-[#9A6058] transition-colors"
            >
              Add to Bag
            </button>
          </div>
        </div>
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2 pt-0.5">
          {/* Angle Mini-Thumbnails on Card */}
          {images.length > 1 ? (
            <div className="flex items-center space-x-1.5">
              <span className="text-[9px] uppercase tracking-[0.18em] text-[#9A6058] font-medium">
                Angles:
              </span>
              <div className="flex space-x-1">
                {images.map((img, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setCurrentImgIdx(i);
                    }}
                    className={`w-6 h-7 sm:w-7 sm:h-8 border overflow-hidden transition-all ${
                      currentImgIdx === i
                        ? 'border-[#2B1C1E] ring-1 ring-[#2B1C1E] scale-105 shadow-sm'
                        : 'border-[#2B1C1E]/20 opacity-60 hover:opacity-100'
                    }`}
                    title={`Angle ${i + 1}`}
                  >
                    <img
                      src={img}
                      alt={`Angle ${i + 1}`}
                      onError={handleImgError}
                      className="w-full h-full object-cover"
                    />
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <span className="font-mono-spec text-[9px] text-[#2B1C1E]/45">{prod.sku}</span>
          )}

          {/* Productive Social Proof / Trust Badge */}
          <div className="flex items-center space-x-1.5">
            <span className="inline-flex items-center gap-1 text-[10px] text-[#2B1C1E] font-medium bg-[#F5E8E6] border border-[#BC8379]/30 px-2 py-0.5 rounded-full">
              <Star className="w-2.5 h-2.5 fill-[#9A6058] text-[#9A6058]" />
              <span>{prod.rating || 4.9}</span>
              <span className="text-[#2B1C1E]/50 font-normal">({prod.reviewCount || 48})</span>
            </span>
          </div>
        </div>

        <div className="flex justify-between items-start gap-3">
          <div>
            <button
              type="button"
              onClick={() => onOpenQuickView(prod, selectedMetal)}
              className="text-left"
            >
              <h3 className="font-serif text-xl font-normal mb-0.5 hover:text-[#9A6058] transition-colors">
                {prod.name}
              </h3>
            </button>
            <p className="text-xs text-[#2B1C1E]/60 font-light tracking-wide">
              {metalMeta.short} · {prod.caratInfo}
            </p>
          </div>
          <div className="flex flex-col items-end flex-shrink-0 pt-0.5">
            <div className="flex items-baseline space-x-1.5">
              <span className="ao-num text-xs line-through text-[#2B1C1E]/40 font-light">
                {formatPrice(prod.mrpPriceInr || Math.round(adjustedInr * 1.9), currency)}
              </span>
              <span className="ao-num text-base font-semibold tracking-wider text-[#2B1C1E]">
                {formatPrice(adjustedInr, currency)}
              </span>
            </div>
            <span className="text-[9px] uppercase tracking-wider font-semibold text-[#8B3A2B] bg-[#F7EBE9] px-1.5 py-0.5 rounded mt-0.5">
              {Math.round((((prod.mrpPriceInr || Math.round(adjustedInr * 1.9)) - adjustedInr) / (prod.mrpPriceInr || Math.round(adjustedInr * 1.9))) * 100)}% OFF
            </span>
          </div>
        </div>

        {/* Always-Accessible Commerce Bar (Works on Mobile & Desktop) */}
        <div className="pt-2 flex items-center gap-2">
          {prod.inStock === false ? (
            <button
              type="button"
              disabled
              className="w-full border border-[#2B1C1E]/20 bg-[#F3E4E2]/70 text-[#2B1C1E]/55 py-2.5 text-[10px] uppercase tracking-[0.2em] cursor-not-allowed"
            >
              Currently Sold Out
            </button>
          ) : (
            <>
              {cartItemInBag ? (
                <>
                  <div className="inline-flex items-center justify-between border border-[#2B1C1E]/25 bg-[#FDF8F7] flex-1">
                    <button
                      type="button"
                      onClick={() => onUpdateCartQty(cartItemInBag.key, -1)}
                      aria-label={`Decrease quantity of ${prod.name}`}
                      className="px-3 py-2.5 text-[#2B1C1E]/80 hover:text-[#2B1C1E]"
                    >
                      <Minus className="w-3 h-3" />
                    </button>
                    <span className="ao-num text-[10px] uppercase tracking-[0.16em] font-medium">
                      In Bag ({cartItemInBag.quantity})
                    </span>
                    <button
                      type="button"
                      onClick={() => onUpdateCartQty(cartItemInBag.key, 1)}
                      aria-label={`Increase quantity of ${prod.name}`}
                      className="px-3 py-2.5 text-[#2B1C1E]/80 hover:text-[#2B1C1E]"
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={onOpenCart}
                    className="border border-[#2B1C1E] px-3.5 py-2.5 text-[10px] uppercase tracking-[0.18em] font-medium hover:bg-[#F3E4E2] transition-colors"
                  >
                    Bag
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => onAddToCart(prod, selectedMetal, defaultSize)}
                  className="flex-1 border border-[#2B1C1E]/30 bg-[#FDF8F7] text-[#2B1C1E] py-2.5 text-[10px] uppercase tracking-[0.2em] font-medium hover:border-[#2B1C1E] hover:bg-[#F3E4E2] transition-colors"
                >
                  Add to Bag
                </button>
              )}
              <button
                type="button"
                onClick={() => onBuyNow(prod, selectedMetal, defaultSize)}
                className="flex-1 bg-[#2B1C1E] text-[#FAF1F0] py-2.5 text-[10px] uppercase tracking-[0.2em] font-medium hover:bg-[#9A6058] transition-colors"
              >
                Buy Now
              </button>
            </>
          )}
        </div>
      </div>
    </article>
  );
}

/** Asymmetric 3-column curated jewellery showcase with live metal finish preview & filtering. */
export function CollectionsGrid({
  allProducts,
  filteredProducts,
  selectedCategory,
  sortBy,
  currency,
  wishlist,
  cartItems,
  cardMetals,
  onSelectCategory,
  onSelectSort,
  onSelectCardMetal,
  onToggleWishlist,
  onOpenQuickView,
  onAddToCart,
  onBuyNow,
  onUpdateCartQty,
  onOpenCart
}: CollectionsGridProps) {
  const [visibleCount, setVisibleCount] = useState<number>(HOMEPAGE_PAGE_SIZE);
  const [inlineQuery, setInlineQuery] = useState<string>('');

  useEffect(() => {
    setVisibleCount(HOMEPAGE_PAGE_SIZE);
  }, [selectedCategory, sortBy, inlineQuery]);

  const trendingCount = useMemo(() => buildTrendingProducts(allProducts).length, [allProducts]);

  const orderedProducts = useMemo(() => {
    const q = inlineQuery.trim().toLowerCase();
    if (q) {
      const searched = allProducts.filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.subtitle.toLowerCase().includes(q) ||
          p.category.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q) ||
          p.caratInfo.toLowerCase().includes(q)
      );
      if (sortBy === 'price-asc') return [...searched].sort((a, b) => a.basePriceInr - b.basePriceInr);
      if (sortBy === 'price-desc') return [...searched].sort((a, b) => b.basePriceInr - a.basePriceInr);
      return searched;
    }

    if (selectedCategory === 'All' && sortBy === 'curated') {
      return interleaveByCategory(filteredProducts);
    }
    return filteredProducts;
  }, [allProducts, filteredProducts, selectedCategory, sortBy, inlineQuery]);

  const visibleProducts = orderedProducts.slice(0, visibleCount);
  const remainingCount = Math.max(0, orderedProducts.length - visibleProducts.length);
  const isSearching = inlineQuery.trim().length > 0;

  return (
    <section
      id="collections"
      aria-labelledby="collections-heading"
      className="py-16 md:py-32 px-4 sm:px-6 md:px-12 max-w-7xl mx-auto"
    >
      <div className="flex flex-col md:flex-row md:items-end justify-between mb-10 space-y-4 md:space-y-0">
        <div>
          <span className="text-[10px] uppercase tracking-[0.35em] text-[#9A6058] block mb-3">
            Curated Archive
          </span>
          <h2 id="collections-heading" className="font-serif text-3xl md:text-5xl font-light tracking-tight">
            The Permanent Edits
          </h2>
        </div>
        <p className="text-xs text-[#2B1C1E]/70 max-w-sm font-light leading-relaxed">
          Anti-tarnish, skin-safe fashion jewellery curated in clean seasonal edits. Select a finish on any piece to preview tone and price.
        </p>
      </div>

      {/* Category Filter, Inline Search & Sort Toolbar */}
      <div className="border-y border-[#2B1C1E]/10 py-4 mb-12 space-y-3.5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
            {CATEGORIES.map((cat) => {
              const count =
                cat === 'Trend'
                  ? trendingCount
                  : cat === 'All'
                  ? allProducts.length
                  : allProducts.filter((p) => p.category === cat).length;
              if (cat !== 'Trend' && cat !== 'All' && count === 0 && selectedCategory !== cat) {
                return null;
              }
              const isSelected = !isSearching && selectedCategory === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => {
                    setInlineQuery('');
                    onSelectCategory(cat);
                  }}
                  className={`text-[11px] uppercase tracking-[0.22em] transition-colors flex items-center space-x-1.5 ${
                    isSelected
                      ? 'text-[#2B1C1E] font-semibold border-b border-[#BC8379] pb-0.5'
                      : 'text-[#2B1C1E]/55 hover:text-[#2B1C1E]'
                  }`}
                >
                  <span>{cat}</span>
                  <span className="ao-num text-[9px] text-[#9A6058]">({count})</span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
            {/* Direct Inline Product Search */}
            <div className="relative flex items-center border border-[#2B1C1E]/20 bg-[#FDF8F7]/80 px-3 py-1.5 min-w-[220px] sm:min-w-[250px] focus-within:border-[#2B1C1E] transition-colors">
              <Search className="w-3.5 h-3.5 text-[#9A6058] mr-2 flex-shrink-0" />
              <input
                type="text"
                value={inlineQuery}
                onChange={(e) => setInlineQuery(e.target.value)}
                placeholder="Search ring, pearl, SKU..."
                aria-label="Search collection products"
                className="w-full bg-transparent text-xs text-[#2B1C1E] placeholder:text-[#2B1C1E]/40 focus:outline-none"
              />
              {inlineQuery && (
                <button
                  type="button"
                  onClick={() => setInlineQuery('')}
                  aria-label="Clear product search"
                  className="text-[#2B1C1E]/50 hover:text-[#2B1C1E] ml-1.5"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="flex items-center space-x-2.5 text-[10px] uppercase tracking-[0.2em]">
              <label htmlFor="sort-collections" className="text-[#2B1C1E]/50">
                Order:
              </label>
              <select
                id="sort-collections"
                value={sortBy}
                onChange={(e) => onSelectSort(e.target.value as SortOption)}
                className="bg-transparent border border-[#2B1C1E]/20 px-3 py-1.5 text-[10px] uppercase tracking-[0.18em] text-[#2B1C1E] focus:outline-none focus:border-[#2B1C1E]"
              >
                <option value="curated">Curated Sequence</option>
                <option value="price-asc">Valuation: Low to High</option>
                <option value="price-desc">Valuation: High to Low</option>
              </select>
            </div>
          </div>
        </div>

        {isSearching && (
          <div className="flex items-center justify-between text-[11px] text-[#2B1C1E]/70 pt-1">
            <span>
              Showing matches across all categories for{' '}
              <strong className="text-[#2B1C1E]">“{inlineQuery.trim()}”</strong> ({orderedProducts.length}{' '}
              found)
            </span>
            <button
              type="button"
              onClick={() => setInlineQuery('')}
              className="text-[10px] uppercase tracking-[0.18em] text-[#9A6058] underline underline-offset-4 hover:text-[#2B1C1E]"
            >
              Reset Search
            </button>
          </div>
        )}
      </div>

      {/* Staggered Asymmetric Grid */}
      {visibleProducts.length === 0 ? (
        <div className="border border-[#2B1C1E]/12 bg-[#FDF8F7] py-16 px-6 text-center space-y-3">
          <p className="font-serif text-2xl font-light text-[#2B1C1E]">
            {isSearching ? `No pieces match “${inlineQuery.trim()}”` : `No pieces in ${selectedCategory} yet`}
          </p>
          <p className="text-xs text-[#2B1C1E]/65">
            {isSearching
              ? 'Try another keyword like ring, necklace, butterfly, or pearl.'
              : 'Explore another category or view our complete curated edit.'}
          </p>
          <button
            type="button"
            onClick={() => {
              setInlineQuery('');
              onSelectCategory('All');
            }}
            className="mt-2 inline-block border border-[#2B1C1E] px-5 py-2.5 text-[10px] uppercase tracking-[0.2em] hover:bg-[#2B1C1E] hover:text-[#FAF1F0] transition-colors"
          >
            View All Pieces
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-x-8 lg:gap-x-12 gap-y-16">
          {visibleProducts.map((prod, index) => {
            const selectedMetal = cardMetals[prod.id] || '18k Yellow Gold';
            const defaultKey = `${prod.id}|${selectedMetal}|${prod.sizes[0]}`;
            const cartItemInBag = cartItems.find(
              (item) => item.key === defaultKey || (item.id === prod.id && item.metal === selectedMetal)
            );
            return (
              <ProductVitrineCard
                key={prod.id}
                prod={prod}
                index={index}
                isWishlisted={wishlist.includes(prod.id)}
                selectedMetal={selectedMetal}
                cartItemInBag={cartItemInBag}
                currency={currency}
                onSelectCardMetal={onSelectCardMetal}
                onToggleWishlist={onToggleWishlist}
                onOpenQuickView={onOpenQuickView}
                onAddToCart={onAddToCart}
                onBuyNow={onBuyNow}
                onUpdateCartQty={onUpdateCartQty}
                onOpenCart={onOpenCart}
              />
            );
          })}
        </div>
      )}

      {/* Clean Homepage Pagination Bar */}
      {orderedProducts.length > HOMEPAGE_PAGE_SIZE && (
        <div className="mt-16 pt-8 border-t border-[#2B1C1E]/10 flex flex-col sm:flex-row items-center justify-between gap-4">
          <span className="ao-num text-[11px] uppercase tracking-[0.2em] text-[#2B1C1E]/60">
            Showing {visibleProducts.length} of {orderedProducts.length} pieces
          </span>
          <div className="flex flex-wrap items-center gap-3">
            {remainingCount > 0 ? (
              <>
                <button
                  type="button"
                  onClick={() => setVisibleCount((prev) => prev + HOMEPAGE_PAGE_SIZE)}
                  className="bg-[#2B1C1E] text-[#FAF1F0] px-6 py-3 text-[10px] uppercase tracking-[0.22em] font-medium hover:bg-[#9A6058] transition-colors"
                >
                  Load {Math.min(HOMEPAGE_PAGE_SIZE, remainingCount)} More
                </button>
                <button
                  type="button"
                  onClick={() => setVisibleCount(orderedProducts.length)}
                  className="border border-[#2B1C1E]/30 px-5 py-3 text-[10px] uppercase tracking-[0.22em] hover:border-[#2B1C1E] transition-colors"
                >
                  View All ({orderedProducts.length})
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setVisibleCount(HOMEPAGE_PAGE_SIZE);
                  document.getElementById('collections')?.scrollIntoView({ behavior: 'smooth' });
                }}
                className="border border-[#2B1C1E]/30 px-5 py-3 text-[10px] uppercase tracking-[0.22em] hover:border-[#2B1C1E] transition-colors"
              >
                Show Less (Top {HOMEPAGE_PAGE_SIZE})
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
