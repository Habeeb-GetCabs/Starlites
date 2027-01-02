import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  CreditCard,
  Image,
  LogIn,
  LogOut,
  Package,
  RefreshCw,
  Settings,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  SlidersHorizontal,
  Tag,
  Tags,
  Users,
} from 'lucide-react';
import { fetchAdminBootstrap, type AdminBootstrapData } from '../services/apiClient';
import {
  formatAuthErrorMessage,
  signInWithGoogle,
  signOutUser,
  type AuthSessionState,
} from '../services/authService';
import { summarizeInventory } from '../services/inventoryLogic';
import type { AppRoute } from '../types/store';
import { AdminCatalogMarketingTab } from './admin/AdminCatalogMarketingTab';
import { AdminInventoryTab } from './admin/AdminInventoryTab';
import { AdminOrdersTab } from './admin/AdminOrdersTab';
import { AdminPaymentSettingsTab } from './admin/AdminPaymentSettingsTab';
import { AdminProductsTab } from './admin/AdminProductsTab';
import { AdminSettingsTab } from './admin/AdminSettingsTab';

type AdminTab =
  | 'products'
  | 'inventory'
  | 'categories'
  | 'orders'
  | 'payments'
  | 'banners'
  | 'coupons'
  | 'customers'
  | 'settings';

interface AdminPageProps {
  authState: AuthSessionState;
  onRefreshStorefront: () => Promise<void>;
  onNavigate: (route: AppRoute) => void;
}

export const AdminPage: React.FC<AdminPageProps> = ({
  authState,
  onRefreshStorefront,
  onNavigate,
}) => {
  const [activeTab, setActiveTab] = useState<AdminTab>('products');
  const [bootstrap, setBootstrap] = useState<AdminBootstrapData | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState('');

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const data = await fetchAdminBootstrap();
      setBootstrap(data);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to load admin workspace.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (authState.ready && authState.user && authState.isAdmin) {
      loadDashboard();
    }
  }, [authState.ready, authState.user, authState.isAdmin, loadDashboard]);

  const handleReloadAll = useCallback(async () => {
    await loadDashboard();
    await onRefreshStorefront();
  }, [loadDashboard, onRefreshStorefront]);

  if (!authState.ready) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-16 text-center text-sm text-[#7A5B6B]">
        Verifying administrator session...
      </div>
    );
  }

  if (!authState.user) {
    return (
      <div className="mx-auto max-w-lg px-4 py-14">
        <div
          data-testid="admin-login-gate"
          className="rounded-3xl bg-white p-8 border border-[#EFE3E9] text-center space-y-4 shadow-sm"
        >
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#F8EEF2] text-[#5A0D3F]">
            <ShieldCheck className="h-6 w-6" />
          </div>
          <h1 className="font-serif text-2xl font-semibold text-[#5A0D3F]">
            STARLITES Store Admin
          </h1>
          <p className="text-xs leading-relaxed text-[#4E2A3E]">
            Sign in with your authorized administrator Google account to manage products, stock
            variants, customer orders, banners, coupons, and store settings.
          </p>
          {authError && (
            <p className="rounded-xl bg-[#FDF0F3] border border-[#E7B5C6] px-4 py-2.5 text-xs text-[#8C1D5E]">
              {authError}
            </p>
          )}
          <button
            type="button"
            disabled={authBusy}
            onClick={async () => {
              setAuthBusy(true);
              setAuthError('');
              try {
                await signInWithGoogle();
              } catch (err) {
                const formatted = formatAuthErrorMessage(err);
                if (formatted) setAuthError(formatted);
              } finally {
                setAuthBusy(false);
              }
            }}
            className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-[#5A0D3F] py-3 px-6 text-xs font-semibold text-white hover:bg-[#7A1554] disabled:opacity-60"
          >
            <LogIn className="h-4 w-4" />
            <span>{authBusy ? 'Signing in...' : 'Sign in with Google'}</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate({ view: 'home' })}
            className="text-xs font-semibold text-[#5A0D3F] hover:underline"
          >
            Return to Storefront
          </button>
        </div>
      </div>
    );
  }

  if (!authState.isAdmin) {
    return (
      <div className="mx-auto max-w-lg px-4 py-14">
        <div className="rounded-3xl bg-white p-8 border border-[#EFE3E9] text-center space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#FDF0F3] text-[#A81D63]">
            <ShieldAlert className="h-6 w-6" />
          </div>
          <h1 className="font-serif text-2xl font-semibold text-[#5A0D3F]">
            Administrator Access Required
          </h1>
          <p className="text-xs leading-relaxed text-[#4E2A3E]">
            Signed in as <strong>{authState.user.email}</strong>. Only authorized STARLITES
            CLOTHING administrators can access this portal.
          </p>
          {authState.backendError && (
            <p
              data-testid="admin-auth-backend-error"
              className="rounded-xl bg-[#FDF0F3] border border-[#E7B5C6] px-4 py-2.5 text-xs text-[#8C1D5E]"
            >
              {authState.backendError}
            </p>
          )}
          <div className="flex justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => onNavigate({ view: 'home' })}
              className="rounded-full bg-[#5A0D3F] px-5 py-2 text-xs font-semibold text-white"
            >
              Back to Storefront
            </button>
            <button
              type="button"
              onClick={() => signOutUser()}
              className="rounded-full border border-[#DFC9D4] px-5 py-2 text-xs font-semibold text-[#5A0D3F]"
            >
              Sign Out
            </button>
          </div>
        </div>
      </div>
    );
  }

  const inventorySummary = summarizeInventory(bootstrap?.products ?? []);
  const lowAndOutCount =
    inventorySummary.lowStockVariants + inventorySummary.outOfStockVariants;

  const tabs: { id: AdminTab; label: string; icon: React.ReactNode; badge?: number }[] = [
    { id: 'products', label: 'Products', icon: <ShoppingBag className="h-3.5 w-3.5" /> },
    {
      id: 'inventory',
      label: 'Inventory',
      icon: <SlidersHorizontal className="h-3.5 w-3.5" />,
      badge: lowAndOutCount > 0 ? lowAndOutCount : undefined,
    },
    { id: 'categories', label: 'Categories', icon: <Tags className="h-3.5 w-3.5" /> },
    { id: 'orders', label: 'Orders', icon: <Package className="h-3.5 w-3.5" /> },
    { id: 'payments', label: 'Payments', icon: <CreditCard className="h-3.5 w-3.5" /> },
    { id: 'banners', label: 'Banners', icon: <Image className="h-3.5 w-3.5" /> },
    { id: 'coupons', label: 'Coupons', icon: <Tag className="h-3.5 w-3.5" /> },
    { id: 'customers', label: 'Customers', icon: <Users className="h-3.5 w-3.5" /> },
    { id: 'settings', label: 'Settings', icon: <Settings className="h-3.5 w-3.5" /> },
  ];

  return (
    <div className="mx-auto max-w-[1320px] px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <button
            type="button"
            onClick={() => onNavigate({ view: 'home' })}
            className="inline-flex items-center gap-1 text-xs font-semibold text-[#5A0D3F] hover:underline mb-1"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>View Live Storefront</span>
          </button>
          <h1 className="font-serif text-3xl font-semibold text-[#5A0D3F]">
            STARLITES Admin Console
          </h1>
          <p className="text-xs text-[#7A5B6B]">
            Signed in as {authState.user.email} · WhatsApp-First Commerce Console
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={loadDashboard}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-full border border-[#D4B4C4] bg-white px-4 py-2 text-xs font-semibold text-[#5A0D3F] hover:bg-[#F8EEF2]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={() => signOutUser()}
            className="inline-flex items-center gap-1.5 rounded-full border border-[#E7B5C6] bg-white px-4 py-2 text-xs font-semibold text-[#A81D63] hover:bg-[#FDF0F3]"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </div>

      {(loadError || authState.backendError) && (
        <div
          data-testid="admin-backend-error"
          className="rounded-2xl border border-[#E7B5C6] bg-[#FDF0F3] px-4 py-3 text-xs text-[#8C1D5E]"
        >
          {loadError || authState.backendError}
        </div>
      )}

      {/* KPI Cards */}
      {bootstrap && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="rounded-2xl bg-white p-4 border border-[#EFE3E9]">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#7A5B6B]">
              Total Stock
            </p>
            <p className="mt-1 font-serif text-2xl font-bold text-[#5A0D3F] tabular-nums">
              {inventorySummary.totalStockUnits}
            </p>
          </div>
          <div className="rounded-2xl bg-white p-4 border border-[#EFE3E9]">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#7A5B6B]">
              Low Stock
            </p>
            <p className="mt-1 font-serif text-2xl font-bold text-[#9B6B16] tabular-nums">
              {lowAndOutCount}
            </p>
          </div>
          <div className="rounded-2xl bg-white p-4 border border-[#EFE3E9]">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#7A5B6B]">
              Recorded Orders
            </p>
            <p className="mt-1 font-serif text-2xl font-bold text-[#21593A] tabular-nums">
              {bootstrap.orders.length}
            </p>
          </div>
          <div className="rounded-2xl bg-white p-4 border border-[#EFE3E9]">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#7A5B6B]">
              Catalog Products
            </p>
            <p className="mt-1 font-serif text-2xl font-bold text-[#5A0D3F] tabular-nums">
              {bootstrap.products.length}
            </p>
          </div>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-[#EFE3E9] pb-3">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold transition-colors ${
              activeTab === tab.id
                ? 'bg-[#5A0D3F] text-white'
                : 'bg-white text-[#4E2A3E] border border-[#EFE3E9] hover:border-[#5A0D3F]'
            }`}
          >
            {tab.icon}
            <span>{tab.label}</span>
            {tab.badge !== undefined && (
              <span
                className={`ml-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none ${
                  activeTab === tab.id
                    ? 'bg-white text-[#5A0D3F]'
                    : 'bg-[#FDF4E6] text-[#8C5B12] border border-[#DFB968]'
                }`}
              >
                {tab.badge}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* Tab Content */}
      {loading && !bootstrap ? (
        <div className="rounded-3xl bg-white p-10 text-center border border-[#EFE3E9] text-sm text-[#7A5B6B]">
          Loading store management workspace...
        </div>
      ) : bootstrap ? (
        <>
          {activeTab === 'products' && (
            <AdminProductsTab
              products={bootstrap.products}
              categories={bootstrap.categories}
              onReload={handleReloadAll}
            />
          )}
          {activeTab === 'inventory' && (
            <AdminInventoryTab
              products={bootstrap.products}
              categories={bootstrap.categories}
              onReload={handleReloadAll}
            />
          )}
          {activeTab === 'orders' && (
            <AdminOrdersTab
              orders={bootstrap.orders}
              products={bootstrap.products}
              settings={bootstrap.settings}
              onReload={handleReloadAll}
            />
          )}
          {(activeTab === 'categories' ||
            activeTab === 'banners' ||
            activeTab === 'coupons' ||
            activeTab === 'customers') && (
            <AdminCatalogMarketingTab
              section={activeTab}
              categories={bootstrap.categories}
              banners={bootstrap.banners}
              coupons={bootstrap.coupons}
              customers={bootstrap.customers}
              onReload={handleReloadAll}
            />
          )}
          {activeTab === 'payments' && (
            <AdminPaymentSettingsTab settings={bootstrap.settings} onReload={handleReloadAll} />
          )}
          {activeTab === 'settings' && (
            <AdminSettingsTab settings={bootstrap.settings} onReload={handleReloadAll} />
          )}
        </>
      ) : null}
    </div>
  );
};
