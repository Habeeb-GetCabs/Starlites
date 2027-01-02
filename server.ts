import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import path from 'node:path';
import multer from 'multer';
import { createServer as createViteServer } from 'vite';
import { eq } from 'drizzle-orm';
import {
  HttpError,
  adminAdjustVariantStock,
  adminCreateManualOrder,
  adminDeleteBanner,
  adminDeleteCategory,
  adminDeleteCoupon,
  adminDeleteProduct,
  adminUpdateOrder,
  adminUpdateProductStatus,
  adminUpdateStoreSettings,
  adminUpsertBanner,
  adminUpsertCategory,
  adminUpsertCoupon,
  adminUpsertProduct,
  cancelOrderByCustomer,
  finalizePaidRazorpayOrder,
  getAdminDashboardBootstrap,
  getMediaAssetById,
  getStorefrontBundle,
  listOrdersForCustomer,
  listStockAdjustments,
  markRazorpayWebhookFailed,
  prepareCheckoutOrder,
  releaseRazorpayReservation,
  saveMediaAsset,
  trackOrderPublic,
  validateCouponForSubtotal,
} from './src/db/commerceService.ts';
import { extractSafeDbErrorInfo } from './src/db/dbConfig.ts';
import {
  checkDatabaseHealth,
  closePool,
  db,
  getPoolStats,
  withDbRetry,
} from './src/db/index.ts';
import { users } from './src/db/schema.ts';
import {
  optionalAuth,
  requireAdmin,
  requireAuth,
  type AuthRequest,
} from './src/middleware/auth.ts';
import {
  verifyRazorpayCheckoutSignature,
  verifyRazorpayWebhookSignature,
} from './src/lib/razorpay.ts';

const PORT = Number(process.env['PORT'] ?? 3000);
const isProduction = process.env['NODE_ENV'] === 'production';

const ALLOWED_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_IMAGE_MIMES.has(file.mimetype)) {
      cb(new Error('Only JPG, PNG, WebP, and GIF images are allowed.'));
      return;
    }
    cb(null, true);
  },
});

function handleRouteError(res: Response, err: unknown, fallbackMessage: string) {
  if (err instanceof HttpError) {
    res.status(err.statusCode).json({ error: err.message });
    return;
  }
  console.error(fallbackMessage, {
    ...extractSafeDbErrorInfo(err),
    pool: getPoolStats(),
  });
  res.status(500).json({ error: fallbackMessage });
}

function buildAllowedOrigins(): Set<string> {
  const allowed = new Set<string>([
    'https://starlites.in',
    'https://www.starlites.in',
    'https://starlitesnandhini.vercel.app',
  ]);
  const extra = (process.env['ALLOWED_ORIGINS'] ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  for (const item of extra) {
    try {
      allowed.add(new URL(item).origin);
    } catch {
      // Ignore malformed origin entries
    }
  }
  const appUrl = (process.env['APP_URL'] ?? '').trim();
  if (appUrl) {
    try {
      allowed.add(new URL(appUrl).origin);
    } catch {
      // Ignore malformed APP_URL
    }
  }
  if (!isProduction) {
    allowed.add('http://localhost:3000');
    allowed.add('http://127.0.0.1:3000');
  }
  return allowed;
}

const CLOUDFLARE_PAGES_ORIGIN_PATTERN = /^https:\/\/([a-z0-9-]+\.)?starlites\.pages\.dev$/i;

function isAllowedCorsOrigin(origin: string, allowedOrigins: Set<string>): boolean {
  if (allowedOrigins.has(origin)) return true;
  return CLOUDFLARE_PAGES_ORIGIN_PATTERN.test(origin);
}

function createRateLimiter(options: { windowMs: number; max: number; keyPrefix: string }) {
  const hits = new Map<string, number[]>();
  return (req: Request, res: Response, next: express.NextFunction) => {
    const now = Date.now();
    const ip = (req.ip || req.socket.remoteAddress || 'unknown').slice(0, 64);
    const key = `${options.keyPrefix}:${ip}`;
    const cutoff = now - options.windowMs;
    const recent = (hits.get(key) ?? []).filter((ts) => ts > cutoff);
    if (recent.length >= options.max) {
      res.setHeader('Retry-After', String(Math.ceil(options.windowMs / 1000)));
      res.status(429).json({
        error: 'Too many requests. Please wait a moment and try again.',
      });
      return;
    }
    recent.push(now);
    hits.set(key, recent);
    // Bound map memory in long-running containers
    if (hits.size > 2000) {
      for (const [k, list] of hits.entries()) {
        const filtered = list.filter((ts) => ts > cutoff);
        if (filtered.length === 0) hits.delete(k);
        else hits.set(k, filtered);
      }
    }
    next();
  };
}

const couponRateLimiter = createRateLimiter({ windowMs: 60_000, max: 20, keyPrefix: 'coupon' });
const trackOrderRateLimiter = createRateLimiter({ windowMs: 60_000, max: 20, keyPrefix: 'track' });
const stockAdjustRateLimiter = createRateLimiter({ windowMs: 60_000, max: 60, keyPrefix: 'stock' });
const manualOrderRateLimiter = createRateLimiter({ windowMs: 60_000, max: 30, keyPrefix: 'manual-order' });

async function createApp() {
  const app = express();
  app.set('trust proxy', 1);

  const allowedOrigins = buildAllowedOrigins();
  app.use('/api', (req, res, next) => {
    const origin = req.headers.origin;
    if (origin && isAllowedCorsOrigin(origin, allowedOrigins)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Authorization,Content-Type,X-Requested-With');
      res.setHeader('Access-Control-Max-Age', '86400');
    }
    if (req.method === 'OPTIONS') {
      if (origin && !isAllowedCorsOrigin(origin, allowedOrigins)) {
        res.status(403).end();
        return;
      }
      res.status(204).end();
      return;
    }
    next();
  });

  // Raw body webhook handler MUST be mounted BEFORE express.json()
  app.post(
    '/api/payments/razorpay/webhook',
    express.raw({ type: 'application/json' }),
    async (req: Request, res: Response) => {
      try {
        const signatureHeader = String(req.headers['x-razorpay-signature'] ?? '');
        const rawBody = Buffer.isBuffer(req.body)
          ? req.body
          : Buffer.from(JSON.stringify(req.body ?? {}));

        const verified = verifyRazorpayWebhookSignature({
          rawBody,
          signatureHeader,
        });

        if (!verified) {
          res.status(401).json({ error: 'Invalid Razorpay webhook signature.' });
          return;
        }

        const payloadStr = rawBody.toString('utf8');
        const payload = JSON.parse(payloadStr) as {
          event?: string;
          payload?: {
            payment?: {
              entity?: {
                id?: string;
                order_id?: string;
                status?: string;
              };
            };
          };
        };

        const eventType = payload.event ?? 'unknown';
        const paymentEntity = payload.payload?.payment?.entity;
        const razorpayOrderId = paymentEntity?.order_id ?? '';
        const razorpayPaymentId = paymentEntity?.id ?? '';
        const headerEventId = String(req.headers['x-razorpay-event-id'] ?? '');
        const eventKey =
          headerEventId ||
          `${eventType}:${razorpayOrderId || 'none'}:${razorpayPaymentId || 'none'}`;

        if (
          (eventType === 'payment.captured' || eventType === 'order.paid') &&
          razorpayOrderId &&
          razorpayPaymentId
        ) {
          await finalizePaidRazorpayOrder({
            razorpayOrderId,
            razorpayPaymentId,
            eventKey,
            eventType,
            rawPayload: payloadStr,
          });
        } else if (eventType === 'payment.failed' && razorpayOrderId) {
          await markRazorpayWebhookFailed({
            razorpayOrderId,
            razorpayPaymentId,
            eventKey,
            rawPayload: payloadStr,
          });
        }

        res.json({ received: true });
      } catch (err) {
        console.error('Webhook processing error:', err);
        res.status(500).json({ error: 'Webhook processing failed.' });
      }
    }
  );

  app.use(express.json({ limit: '5mb' }));

  // ---------- Public Media Route ----------
  app.get('/api/media/:id', async (req: Request, res: Response) => {
    try {
      const id = String(req.params['id'] ?? '').replace(/[^a-zA-Z0-9_-]/g, '');
      if (!id) {
        res.status(404).end();
        return;
      }
      const asset = await getMediaAssetById(id);
      if (!asset) {
        res.status(404).end();
        return;
      }
      res.setHeader('Content-Type', asset.mimeType);
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      res.send(asset.buffer);
    } catch (err) {
      handleRouteError(res, err, 'Unable to load image asset.');
    }
  });

  // ---------- Health Check ----------
  app.get('/api/health', async (_req: Request, res: Response) => {
    try {
      await checkDatabaseHealth();
      res.json({ ok: true, service: 'starlites-api', database: 'ok' });
    } catch (err) {
      console.error('Health check DB failure:', {
        ...extractSafeDbErrorInfo(err),
        pool: getPoolStats(),
      });
      res.status(503).json({ ok: false, service: 'starlites-api', database: 'error' });
    }
  });

  // ---------- Public Storefront APIs ----------
  app.get('/api/storefront', async (_req: Request, res: Response) => {
    try {
      const data = await withDbRetry('storefront_bundle', () => getStorefrontBundle(false));
      res.json(data);
    } catch (err) {
      handleRouteError(res, err, 'Unable to load store catalog.');
    }
  });

  app.post('/api/coupons/validate', couponRateLimiter, async (req: Request, res: Response) => {
    try {
      const code = String(req.body?.code ?? '');
      const subtotal = Math.max(0, Number(req.body?.subtotal ?? 0));
      const result = await validateCouponForSubtotal(code, subtotal);
      res.json(result);
    } catch (err) {
      handleRouteError(res, err, 'Unable to validate coupon.');
    }
  });

  app.post('/api/checkout/prepare', optionalAuth, async (req: AuthRequest, res: Response) => {
    try {
      const result = await prepareCheckoutOrder(req.body ?? {}, req.dbUser);
      res.json(result);
    } catch (err) {
      handleRouteError(res, err, 'Unable to place order. Please review your details.');
    }
  });

  app.post('/api/payments/razorpay/verify', async (req: Request, res: Response) => {
    try {
      const razorpayOrderId = String(req.body?.razorpayOrderId ?? '').trim();
      const razorpayPaymentId = String(req.body?.razorpayPaymentId ?? '').trim();
      const razorpaySignature = String(req.body?.razorpaySignature ?? '').trim();

      if (!razorpayOrderId || !razorpayPaymentId || !razorpaySignature) {
        res.status(400).json({ error: 'Missing Razorpay verification fields.' });
        return;
      }

      const valid = verifyRazorpayCheckoutSignature({
        razorpayOrderId,
        razorpayPaymentId,
        razorpaySignature,
      });

      if (!valid) {
        res.status(400).json({ error: 'Payment signature verification failed.' });
        return;
      }

      const finalized = await finalizePaidRazorpayOrder({
        razorpayOrderId,
        razorpayPaymentId,
        razorpaySignature,
        eventKey: `verify:${razorpayOrderId}:${razorpayPaymentId}`,
        eventType: 'checkout.verify',
        rawPayload: JSON.stringify({ razorpayOrderId, razorpayPaymentId }),
      });

      if (!finalized.order) {
        res.status(404).json({ error: 'Matching order not found.' });
        return;
      }

      res.json({
        verified: true,
        alreadyProcessed: finalized.alreadyProcessed,
        order: finalized.order,
      });
    } catch (err) {
      handleRouteError(res, err, 'Unable to verify Razorpay payment.');
    }
  });

  app.post('/api/payments/razorpay/cancel', async (req: Request, res: Response) => {
    try {
      const orderId = String(req.body?.orderId ?? '').trim();
      if (orderId) {
        await releaseRazorpayReservation(orderId, 'Payment dismissed by customer at checkout.');
      }
      res.json({ released: true });
    } catch (err) {
      handleRouteError(res, err, 'Unable to release reserved stock.');
    }
  });

  app.get('/api/orders/track', trackOrderRateLimiter, async (req: Request, res: Response) => {
    try {
      const code = String(req.query['code'] ?? '');
      const phone = String(req.query['phone'] ?? '');
      const info = await trackOrderPublic(code, phone);
      if (!info) {
        res.status(404).json({
          error: 'No order matched that order code and mobile number. Please check both and try again.',
        });
        return;
      }
      res.json({ tracking: info });
    } catch (err) {
      handleRouteError(res, err, 'Unable to track order.');
    }
  });

  // ---------- Authenticated Customer APIs ----------
  app.get('/api/auth/me', requireAuth, async (req: AuthRequest, res: Response) => {
    res.json({
      user: req.dbUser,
      isAdmin: req.dbUser?.role === 'admin',
    });
  });

  app.put('/api/my/profile', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      if (!req.dbUser) {
        res.status(401).json({ error: 'Unauthorized.' });
        return;
      }
      const [updated] = await db
        .update(users)
        .set({
          displayName: String(req.body?.displayName ?? req.dbUser.displayName).trim().slice(0, 120),
          phone: String(req.body?.phone ?? req.dbUser.phone).trim().slice(0, 20),
          defaultAddress: String(req.body?.address ?? req.dbUser.defaultAddress).trim().slice(0, 400),
          defaultCity: String(req.body?.city ?? req.dbUser.defaultCity).trim().slice(0, 100),
          defaultPincode: String(req.body?.pincode ?? req.dbUser.defaultPincode).trim().slice(0, 12),
          updatedAt: new Date(),
        })
        .where(eq(users.id, req.dbUser.id))
        .returning();

      res.json({ profile: updated });
    } catch (err) {
      handleRouteError(res, err, 'Unable to update customer profile.');
    }
  });

  app.get('/api/my/orders', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const rows = await listOrdersForCustomer(
        req.user!.uid,
        req.user!.email,
        Boolean(req.user!.email_verified)
      );
      res.json({ orders: rows });
    } catch (err) {
      handleRouteError(res, err, 'Unable to load your orders.');
    }
  });

  app.post('/api/my/orders/:orderCode/cancel', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const orderCode = String(req.params['orderCode'] ?? '');
      const cancelled = await cancelOrderByCustomer(orderCode, req.user!.uid);
      res.json({ order: cancelled });
    } catch (err) {
      handleRouteError(res, err, 'Unable to cancel order.');
    }
  });

  // ---------- Protected Admin APIs ----------
  app.get('/api/admin/bootstrap', requireAdmin, async (_req: AuthRequest, res: Response) => {
    try {
      const data = await withDbRetry('admin_bootstrap', () => getAdminDashboardBootstrap());
      res.json(data);
    } catch (err) {
      handleRouteError(res, err, 'Unable to load admin workspace.');
    }
  });

  app.post(
    '/api/admin/media',
    requireAdmin,
    upload.single('file'),
    async (req: AuthRequest, res: Response) => {
      try {
        const file = req.file;
        if (!file) {
          res.status(400).json({ error: 'Please select an image file to upload.' });
          return;
        }
        const saved = await saveMediaAsset({
          filename: file.originalname || 'upload.jpg',
          mimeType: file.mimetype,
          buffer: file.buffer,
          uploadedByUid: req.user!.uid,
        });
        res.json(saved);
      } catch (err) {
        handleRouteError(res, err, 'Unable to upload image.');
      }
    }
  );

  app.post('/api/admin/products', requireAdmin, async (req: AuthRequest, res: Response) => {
    try {
      const saved = await adminUpsertProduct(req.body);
      res.json({ product: saved });
    } catch (err) {
      handleRouteError(res, err, 'Unable to save product.');
    }
  });

  app.put('/api/admin/products/:id', requireAdmin, async (req: AuthRequest, res: Response) => {
    try {
      const saved = await adminUpsertProduct({ ...req.body, id: String(req.params['id']) });
      res.json({ product: saved });
    } catch (err) {
      handleRouteError(res, err, 'Unable to update product.');
    }
  });

  app.delete('/api/admin/products/:id', requireAdmin, async (req: AuthRequest, res: Response) => {
    try {
      await adminDeleteProduct(String(req.params['id']));
      res.json({ deleted: true });
    } catch (err) {
      handleRouteError(res, err, 'Unable to delete product.');
    }
  });

  app.post('/api/admin/categories', requireAdmin, async (req: AuthRequest, res: Response) => {
    try {
      const category = await adminUpsertCategory(req.body);
      res.json({ category });
    } catch (err) {
      handleRouteError(res, err, 'Unable to save category.');
    }
  });

  app.put('/api/admin/categories/:slug', requireAdmin, async (req: AuthRequest, res: Response) => {
    try {
      const category = await adminUpsertCategory({
        ...req.body,
        slug: String(req.params['slug']),
      });
      res.json({ category });
    } catch (err) {
      handleRouteError(res, err, 'Unable to update category.');
    }
  });

  app.delete('/api/admin/categories/:slug', requireAdmin, async (req: AuthRequest, res: Response) => {
    try {
      await adminDeleteCategory(String(req.params['slug']));
      res.json({ deleted: true });
    } catch (err) {
      handleRouteError(res, err, 'Unable to delete category.');
    }
  });

  app.patch('/api/admin/products/:id/status', requireAdmin, async (req: AuthRequest, res: Response) => {
    try {
      const status = String(req.body?.status ?? '') as 'active' | 'draft' | 'out_of_stock';
      const result = await adminUpdateProductStatus(String(req.params['id']), status);
      res.json({ product: result });
    } catch (err) {
      handleRouteError(res, err, 'Unable to update product status.');
    }
  });

  app.patch(
    '/api/admin/variants/:id/stock',
    requireAdmin,
    stockAdjustRateLimiter,
    async (req: AuthRequest, res: Response) => {
      try {
        const variantId = Number(req.params['id']);
        const body = req.body ?? {};
        const result = await adminAdjustVariantStock({
          variantId,
          stockQuantity:
            body.stockQuantity !== undefined ? Number(body.stockQuantity) : undefined,
          delta: body.delta !== undefined ? Number(body.delta) : undefined,
          expectedStock:
            body.expectedStock !== undefined ? Number(body.expectedStock) : undefined,
          reason: body.reason !== undefined ? String(body.reason) : undefined,
          note: body.note !== undefined ? String(body.note) : undefined,
          adminUid: req.user!.uid,
          adminEmail: req.user!.email ?? '',
        });
        res.json(result);
      } catch (err) {
        handleRouteError(res, err, 'Unable to adjust variant stock.');
      }
    }
  );

  app.get('/api/admin/inventory/history', requireAdmin, async (req: AuthRequest, res: Response) => {
    try {
      const variantIdParam = req.query['variantId'];
      const productIdParam = req.query['productId'];
      const limitParam = req.query['limit'];
      const result = await listStockAdjustments({
        variantId: variantIdParam ? Number(variantIdParam) : undefined,
        productId: productIdParam ? String(productIdParam) : undefined,
        limit: limitParam ? Number(limitParam) : undefined,
      });
      res.json(result);
    } catch (err) {
      handleRouteError(res, err, 'Unable to load inventory history.');
    }
  });

  app.post(
    '/api/admin/orders/manual',
    requireAdmin,
    manualOrderRateLimiter,
    async (req: AuthRequest, res: Response) => {
      try {
        const order = await adminCreateManualOrder(req.body ?? {}, {
          uid: req.user!.uid,
          email: req.user!.email ?? '',
        });
        res.status(201).json({ order });
      } catch (err) {
        handleRouteError(res, err, 'Unable to record manual WhatsApp order.');
      }
    }
  );

  app.patch('/api/admin/orders/:id', requireAdmin, async (req: AuthRequest, res: Response) => {
    try {
      const order = await adminUpdateOrder(String(req.params['id']), req.body ?? {});
      res.json({ order });
    } catch (err) {
      handleRouteError(res, err, 'Unable to update order.');
    }
  });

  app.post('/api/admin/banners', requireAdmin, async (req: AuthRequest, res: Response) => {
    try {
      const banner = await adminUpsertBanner(req.body);
      res.json({ banner });
    } catch (err) {
      handleRouteError(res, err, 'Unable to save banner.');
    }
  });

  app.put('/api/admin/banners/:id', requireAdmin, async (req: AuthRequest, res: Response) => {
    try {
      const banner = await adminUpsertBanner({
        ...req.body,
        id: Number(req.params['id']),
      });
      res.json({ banner });
    } catch (err) {
      handleRouteError(res, err, 'Unable to update banner.');
    }
  });

  app.delete('/api/admin/banners/:id', requireAdmin, async (req: AuthRequest, res: Response) => {
    try {
      await adminDeleteBanner(Number(req.params['id']));
      res.json({ deleted: true });
    } catch (err) {
      handleRouteError(res, err, 'Unable to delete banner.');
    }
  });

  app.post('/api/admin/coupons', requireAdmin, async (req: AuthRequest, res: Response) => {
    try {
      const coupon = await adminUpsertCoupon(req.body);
      res.json({ coupon });
    } catch (err) {
      handleRouteError(res, err, 'Unable to save coupon.');
    }
  });

  app.put('/api/admin/coupons/:id', requireAdmin, async (req: AuthRequest, res: Response) => {
    try {
      const coupon = await adminUpsertCoupon({
        ...req.body,
        id: Number(req.params['id']),
      });
      res.json({ coupon });
    } catch (err) {
      handleRouteError(res, err, 'Unable to update coupon.');
    }
  });

  app.delete('/api/admin/coupons/:id', requireAdmin, async (req: AuthRequest, res: Response) => {
    try {
      await adminDeleteCoupon(Number(req.params['id']));
      res.json({ deleted: true });
    } catch (err) {
      handleRouteError(res, err, 'Unable to delete coupon.');
    }
  });

  app.put('/api/admin/settings', requireAdmin, async (req: AuthRequest, res: Response) => {
    try {
      const settings = await adminUpdateStoreSettings(req.body ?? {});
      res.json({ settings });
    } catch (err) {
      handleRouteError(res, err, 'Unable to save store settings.');
    }
  });

  // Ensure Multer upload errors & malformed JSON return clean JSON instead of HTML stack traces
  app.use(
    '/api',
    (
      err: unknown,
      _req: Request,
      res: Response,
      next: express.NextFunction
    ) => {
      if (!err) {
        next();
        return;
      }
      if (err instanceof multer.MulterError) {
        const message =
          err.code === 'LIMIT_FILE_SIZE'
            ? 'Image file exceeds the 5 MB limit.'
            : err.message || 'Invalid image upload.';
        res.status(400).json({ error: message });
        return;
      }
      if (err instanceof SyntaxError && 'body' in err) {
        res.status(400).json({ error: 'Invalid JSON request body.' });
        return;
      }
      const message = err instanceof Error ? err.message : 'Invalid request.';
      res.status(400).json({ error: message });
    }
  );

  // Dynamic SEO Sitemap (served cleanly alongside static robots.txt / sitemap.xml)
  app.get('/sitemap.xml', async (req: Request, res: Response) => {
    try {
      const base =
        process.env['APP_URL']?.replace(/\/$/, '') ||
        `${req.protocol}://${req.get('host')}`;
      const bundle = await getStorefrontBundle(false);
      const urls = [
        `${base}/`,
        `${base}/#/shop`,
        `${base}/#/info/story`,
        `${base}/#/info/shipping`,
        `${base}/#/info/returns`,
        `${base}/#/info/privacy`,
        `${base}/#/info/terms`,
        ...bundle.categories.map((c) => `${base}/#/category/${encodeURIComponent(c.slug)}`),
        ...bundle.products.map((p) => `${base}/#/product/${encodeURIComponent(p.id)}`),
      ];
      const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls
        .map((loc) => `  <url><loc>${loc}</loc></url>`)
        .join('\n')}\n</urlset>`;
      res.setHeader('Content-Type', 'application/xml');
      res.send(xml);
    } catch {
      res.status(500).end();
    }
  });

  if (!isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`STARLITES CLOTHING server listening on http://0.0.0.0:${PORT}`);
  });

  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.info(`[server] Received ${signal}, draining connections...`);
    server.close(async () => {
      try {
        await closePool();
        console.info('[server] Database pool closed cleanly.');
      } catch (err) {
        console.error('[server] Error closing database pool:', extractSafeDbErrorInfo(err));
      } finally {
        process.exit(0);
      }
    });
    setTimeout(() => process.exit(0), 10000).unref();
  };

  process.once('SIGTERM', () => shutdown('SIGTERM'));
  process.once('SIGINT', () => shutdown('SIGINT'));
}

createApp();
