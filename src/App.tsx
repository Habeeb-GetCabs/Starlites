import { useCallback, useEffect, useMemo, useState } from 'react';
import { AccountModal } from './components/AccountModal';
import { AdminPage } from './components/AdminPage';
import { CartDrawer } from './components/CartDrawer';
import { CatalogPage } from './components/CatalogPage';
import { CheckoutPage } from './components/CheckoutPage';
import { Footer } from './components/Footer';
import { Header } from './components/Header';
import { HomePage } from './components/HomePage';
import { InfoPages } from './components/InfoPages';
import { OrdersPage } from './components/OrdersPage';
import { ProductDetailsPage } from './components/ProductDetailsPage';
import { WishlistDrawer } from './components/WishlistDrawer';
import { SEED_PRODUCTS } from './data/seedProducts';
import { fetchStorefrontBundle } from './services/apiClient';
import { subscribeToAuthState, type AuthSessionState } from './services/authService';
import {
  addItemToCart,
  removeCartItem,
  toggleWishlistId,
  updateCartItemQty,
} from './services/cartLogic';
import { loadCart, saveCart } from './services/cartService';
import { CATEGORIES, getCategoryLabel } from './services/catalogLogic';
import { loadWishlist, saveWishlist } from './services/wishlistService';
import type {
  AppRoute,
  Banner,
  CartItem,
  CategoryInfo,
  Product,
  ProductSize,
  StoreSettings,
} from './types/store';

const DEFAULT_SETTINGS: StoreSettings = {
  id: 'default',
  storeName: 'STARLITES CLOTHING',
  tagline: 'Together We Shine · Fashion for Every Version of You',
  supportEmail: 'starlitesclothing@gmail.com',
  supportPhone: '8807732182',
  whatsappNumber: '918807732182',
  whatsappNotificationsEnabled: true,
  businessAddress: 'E-Pudur, Tiruchirappalli, Tamil Nadu, India',
  flatShippingFee: 79,
  freeShippingThreshold: 999,
  taxEnabled: false,
  taxRatePercent: 0,
  upiQrEnabled: true,
  upiQrImageUrl: '',
  upiIdEnabled: true,
  upiId: '',
  bankTransferEnabled: true,
  bankAccountName: 'STARLITES CLOTHING',
  bankName: '',
  bankAccountNumber: '',
  bankIfscCode: '',
  bankBranch: '',
  codEnabled: true,
  razorpayEnabled: true,
  announcementText:
    'New Arrivals Are Here | Flat 10% Off First Order: SHINE10 | Free Shipping Above ₹999',
  razorpayConfigured: false,
};

function parseRouteString(rawPath: string): AppRoute {
  const cleaned = rawPath.replace(/^#/, '');
  if (!cleaned || cleaned === '/') return { view: 'home' };
  if (cleaned === '/admin') return { view: 'admin' };
  if (cleaned === '/checkout') return { view: 'checkout' };
  if (cleaned === '/orders') return { view: 'orders' };
  if (cleaned.startsWith('/orders/')) {
    return { view: 'orders', orderCode: decodeURIComponent(cleaned.slice('/orders/'.length)) };
  }
  if (cleaned.startsWith('/product/')) {
    return { view: 'product', productId: decodeURIComponent(cleaned.slice('/product/'.length)) };
  }
  if (cleaned.startsWith('/category/')) {
    return { view: 'shop', category: decodeURIComponent(cleaned.slice('/category/'.length)) };
  }
  if (cleaned.startsWith('/shop')) {
    const [, queryPart] = cleaned.split('?');
    const params = new URLSearchParams(queryPart ?? '');
    const collection = params.get('collection');
    const q = params.get('q') ?? undefined;
    return {
      view: 'shop',
      category: 'all',
      collection: collection === 'new' || collection === 'best' ? collection : undefined,
      query: q,
    };
  }
  if (cleaned.startsWith('/info/')) {
    const page = cleaned.slice('/info/'.length) as Extract<AppRoute, { view: 'info' }>['page'];
    return { view: 'info', page };
  }
  return { view: 'home' };
}

function getInitialRoute(): AppRoute {
  if (window.location.hash && window.location.hash !== '#/' && window.location.hash !== '#') {
    return parseRouteString(window.location.hash);
  }
  const pathname = window.location.pathname;
  if (pathname && pathname !== '/') {
    return parseRouteString(`${pathname}${window.location.search}`);
  }
  return { view: 'home' };
}

function serializeRouteToHash(route: AppRoute): string {
  switch (route.view) {
    case 'home':
      return '#/';
    case 'admin':
      return '#/admin';
    case 'checkout':
      return '#/checkout';
    case 'orders':
      return route.orderCode ? `#/orders/${encodeURIComponent(route.orderCode)}` : '#/orders';
    case 'product':
      return `#/product/${encodeURIComponent(route.productId)}`;
    case 'info':
      return `#/info/${route.page}`;
    case 'shop': {
      if (route.category && route.category !== 'all') {
        return `#/category/${route.category}`;
      }
      const params = new URLSearchParams();
      if (route.collection) params.set('collection', route.collection);
      if (route.query) params.set('q', route.query);
      const qs = params.toString();
      return qs ? `#/shop?${qs}` : '#/shop';
    }
  }
}

export default function App() {
  const [authState, setAuthState] = useState<AuthSessionState>({
    ready: false,
    user: null,
    isAdmin: false,
    profile: null,
  });

  const [products, setProducts] = useState<Product[]>(() => SEED_PRODUCTS);
  const [categories, setCategories] = useState<CategoryInfo[]>(() => CATEGORIES);
  const [banners, setBanners] = useState<Banner[]>([]);
  const [settings, setSettings] = useState<StoreSettings>(DEFAULT_SETTINGS);

  const [cartItems, setCartItems] = useState<CartItem[]>(() => loadCart());
  const [wishlistIds, setWishlistIds] = useState<string[]>(() => loadWishlist());
  const [route, setRoute] = useState<AppRoute>(() => getInitialRoute());

  const [cartOpen, setCartOpen] = useState(false);
  const [wishlistOpen, setWishlistOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);

  const refreshStorefront = useCallback(async () => {
    try {
      const bundle = await fetchStorefrontBundle();
      if (bundle.products.length > 0) {
        setProducts(bundle.products);
      }
      if (bundle.categories.length > 0) {
        setCategories(bundle.categories);
      }
      setBanners(bundle.banners);
      setSettings(bundle.settings);
    } catch {
      // Keep initial fallback seed if transient network failure occurs
    }
  }, []);

  useEffect(() => {
    return subscribeToAuthState(setAuthState);
  }, []);

  useEffect(() => {
    refreshStorefront();
  }, [refreshStorefront]);

  useEffect(() => {
    const syncRoute = () => {
      setRoute(getInitialRoute());
    };
    window.addEventListener('hashchange', syncRoute);
    window.addEventListener('popstate', syncRoute);
    return () => {
      window.removeEventListener('hashchange', syncRoute);
      window.removeEventListener('popstate', syncRoute);
    };
  }, []);

  useEffect(() => {
    saveCart(cartItems);
  }, [cartItems]);

  useEffect(() => {
    saveWishlist(wishlistIds);
  }, [wishlistIds]);

  const productsById = useMemo(
    () => Object.fromEntries(products.map((p) => [p.id, p])),
    [products]
  );

  // Dynamic SEO document.title, meta description, canonical URL, and Product JSON-LD
  useEffect(() => {
    const canonicalBase = 'https://starlites.in';
    let title = `${settings.storeName} — Together We Shine | Women's Fashion`;
    let description =
      'Shop curated women’s fashion, tops, two-piece & three-piece sets, nightwear, maternity wear, and maxi dresses at STARLITES CLOTHING, Tiruchirappalli. Order directly on WhatsApp.';
    let canonicalUrl = `${canonicalBase}/`;

    if (route.view === 'shop') {
      const catName =
        route.category && route.category !== 'all'
          ? getCategoryLabel(route.category, categories)
          : route.collection === 'new'
          ? 'New Arrivals'
          : route.collection === 'best'
          ? 'Best Sellers'
          : 'All Collections';
      title = `${catName} | ${settings.storeName}`;
      description = `Browse ${catName} from ${settings.storeName}. Check live sizes and order effortlessly on WhatsApp.`;
      canonicalUrl =
        route.category && route.category !== 'all'
          ? `${canonicalBase}/#/category/${encodeURIComponent(route.category)}`
          : `${canonicalBase}/#/shop`;
    } else if (route.view === 'product') {
      const prod = productsById[route.productId];
      if (prod) {
        title = `${prod.name} | ${settings.storeName}`;
        description = `${prod.description.slice(0, 140)} · ₹${prod.sellingPrice}. Confirm availability and order on WhatsApp.`.slice(
          0,
          160
        );
        canonicalUrl = `${canonicalBase}/#/product/${encodeURIComponent(prod.id)}`;
      }
    } else if (route.view === 'checkout') {
      title = `Order via WhatsApp | ${settings.storeName}`;
      canonicalUrl = `${canonicalBase}/#/checkout`;
    } else if (route.view === 'orders') {
      title = `Orders & Tracking | ${settings.storeName}`;
      canonicalUrl = `${canonicalBase}/#/orders`;
    } else if (route.view === 'admin') {
      title = `Store Admin | ${settings.storeName}`;
      canonicalUrl = `${canonicalBase}/#/admin`;
    } else if (route.view === 'info') {
      title = `${route.page.replace('-', ' ').toUpperCase()} | ${settings.storeName}`;
      canonicalUrl = `${canonicalBase}/#/info/${encodeURIComponent(route.page)}`;
    }
    document.title = title;

    let metaDesc = document.querySelector('meta[name="description"]');
    if (!metaDesc) {
      metaDesc = document.createElement('meta');
      metaDesc.setAttribute('name', 'description');
      document.head.appendChild(metaDesc);
    }
    metaDesc.setAttribute('content', description);

    let canonicalEl = document.querySelector('link[rel="canonical"]');
    if (!canonicalEl) {
      canonicalEl = document.createElement('link');
      canonicalEl.setAttribute('rel', 'canonical');
      document.head.appendChild(canonicalEl);
    }
    canonicalEl.setAttribute('href', canonicalUrl);

    const existingJsonLd = document.getElementById('dynamic-product-jsonld');
    if (route.view === 'product' && productsById[route.productId]) {
      const prod = productsById[route.productId]!;
      const jsonLd = {
        '@context': 'https://schema.org',
        '@type': 'Product',
        name: prod.name,
        description: prod.description,
        url: canonicalUrl,
        category: getCategoryLabel(prod.category, categories),
        brand: {
          '@type': 'Brand',
          name: settings.storeName,
        },
        offers: {
          '@type': 'Offer',
          url: canonicalUrl,
          priceCurrency: 'INR',
          price: prod.sellingPrice,
          availability:
            prod.status === 'active'
              ? 'https://schema.org/InStock'
              : 'https://schema.org/OutOfStock',
        },
      };
      const el =
        existingJsonLd ||
        (() => {
          const s = document.createElement('script');
          s.id = 'dynamic-product-jsonld';
          s.type = 'application/ld+json';
          document.head.appendChild(s);
          return s;
        })();
      el.textContent = JSON.stringify(jsonLd);
    } else if (existingJsonLd) {
      existingJsonLd.remove();
    }
  }, [route, productsById, categories, settings.storeName]);

  const totalCartItems = useMemo(
    () => cartItems.reduce((sum, item) => sum + item.quantity, 0),
    [cartItems]
  );

  const navigate = useCallback((nextRoute: AppRoute) => {
    setRoute(nextRoute);
    const nextHash = serializeRouteToHash(nextRoute);
    if (window.location.pathname !== '/' && window.location.pathname !== '') {
      window.history.replaceState(null, '', `/${nextHash}`);
    } else if (window.location.hash !== nextHash) {
      window.location.hash = nextHash;
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleSearchSubmit = useCallback(
    (query: string) => {
      navigate({ view: 'shop', category: 'all', query });
    },
    [navigate]
  );

  const handleToggleWishlist = useCallback((productId: string) => {
    setWishlistIds((prev) => toggleWishlistId(prev, productId));
  }, []);

  const handleAddToBag = useCallback(
    (params: {
      productId: string;
      variantId?: number;
      size: ProductSize;
      colorName: string;
      colorHex: string;
      quantity?: number;
    }) => {
      setCartItems((prev) => addItemToCart(prev, params));
    },
    []
  );

  const handleUpdateCartQty = useCallback((key: string, delta: number) => {
    setCartItems((prev) => updateCartItemQty(prev, key, delta));
  }, []);

  const handleRemoveCartItem = useCallback((key: string) => {
    setCartItems((prev) => removeCartItem(prev, key));
  }, []);

  const handleClearCart = useCallback(() => {
    setCartItems([]);
  }, []);

  const currentSearchQuery = route.view === 'shop' ? route.query ?? '' : '';

  return (
    <div className="min-h-screen flex flex-col bg-[#FDFBF9] text-[#2A1121]">
      <Header
        currentRoute={route}
        categories={categories}
        settings={settings}
        searchQuery={currentSearchQuery}
        wishlistCount={wishlistIds.length}
        cartCount={totalCartItems}
        isSignedIn={Boolean(authState.user)}
        onNavigate={navigate}
        onSearchSubmit={handleSearchSubmit}
        onOpenWishlist={() => setWishlistOpen(true)}
        onOpenCart={() => setCartOpen(true)}
        onOpenAccount={() => setAccountOpen(true)}
      />

      <main className="flex-1">
        {route.view === 'home' && (
          <HomePage
            products={products}
            categories={categories}
            banners={banners}
            settings={settings}
            wishlistIds={wishlistIds}
            onNavigate={navigate}
            onToggleWishlist={handleToggleWishlist}
            onAddToBag={(params) => handleAddToBag({ ...params, quantity: 1 })}
          />
        )}

        {route.view === 'shop' && (
          <CatalogPage
            products={products}
            categories={categories}
            wishlistIds={wishlistIds}
            initialCategory={route.category ?? 'all'}
            collection={route.collection}
            searchQuery={route.query ?? ''}
            onNavigate={navigate}
            onClearSearch={() => navigate({ view: 'shop', category: route.category ?? 'all' })}
            onToggleWishlist={handleToggleWishlist}
            onAddToBag={(params) => handleAddToBag({ ...params, quantity: 1 })}
          />
        )}

        {route.view === 'product' && (
          <ProductDetailsPage
            product={productsById[route.productId]}
            allProducts={products}
            categories={categories}
            settings={settings}
            wishlistIds={wishlistIds}
            onNavigate={navigate}
            onToggleWishlist={handleToggleWishlist}
            onAddToBag={handleAddToBag}
          />
        )}

        {route.view === 'checkout' && (
          <CheckoutPage
            items={cartItems}
            productsById={productsById}
            authState={authState}
            settings={settings}
            onClearCart={handleClearCart}
            onRefreshStorefront={refreshStorefront}
            onNavigate={navigate}
          />
        )}

        {route.view === 'orders' && (
          <OrdersPage
            authState={authState}
            settings={settings}
            initialOrderCode={route.orderCode}
            onNavigate={navigate}
          />
        )}

        {route.view === 'admin' && (
          <AdminPage
            authState={authState}
            onRefreshStorefront={refreshStorefront}
            onNavigate={navigate}
          />
        )}

        {route.view === 'info' && (
          <InfoPages page={route.page} settings={settings} onNavigate={navigate} />
        )}
      </main>

      <Footer categories={categories} settings={settings} onNavigate={navigate} />

      <CartDrawer
        open={cartOpen}
        items={cartItems}
        productsById={productsById}
        settings={settings}
        onClose={() => setCartOpen(false)}
        onUpdateQty={handleUpdateCartQty}
        onRemoveItem={handleRemoveCartItem}
        onOpenProduct={(id) => navigate({ view: 'product', productId: id })}
        onProceedToCheckout={() => navigate({ view: 'checkout' })}
      />

      <WishlistDrawer
        open={wishlistOpen}
        wishlistIds={wishlistIds}
        productsById={productsById}
        onClose={() => setWishlistOpen(false)}
        onRemoveWishlist={handleToggleWishlist}
        onOpenProduct={(id) => navigate({ view: 'product', productId: id })}
        onMoveToBag={(params) => {
          handleAddToBag({ ...params, quantity: 1 });
          setWishlistOpen(false);
          setCartOpen(true);
        }}
      />

      <AccountModal
        open={accountOpen}
        authState={authState}
        onClose={() => setAccountOpen(false)}
        onNavigate={navigate}
      />
    </div>
  );
}
