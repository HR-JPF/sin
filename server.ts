import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { z } from 'zod';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

function loadFirebaseProjectId(): string {
  try {
    const cfgPath = path.resolve(__dirname, 'firebase-applet-config.json');
    const raw = fs.readFileSync(cfgPath, 'utf8');
    const parsed = JSON.parse(raw) as { projectId?: string };
    return typeof parsed.projectId === 'string' ? parsed.projectId.trim() : '';
  } catch {
    return '';
  }
}

const FIREBASE_PROJECT_ID = loadFirebaseProjectId();
const GOOGLE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

let cachedCerts: Record<string, string> | null = null;
let certsExpiresAtMs = 0;

async function getGooglePublicCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (cachedCerts && now < certsExpiresAtMs) {
    return cachedCerts;
  }
  const response = await fetch(GOOGLE_CERTS_URL);
  if (!response.ok) {
    throw new Error('Failed to fetch Google public signing certificates');
  }
  const cacheControl = response.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Math.max(60, Math.min(86400, Number(maxAgeMatch[1]))) : 3600;
  const certs = (await response.json()) as Record<string, string>;
  cachedCerts = certs;
  certsExpiresAtMs = now + maxAgeSec * 1000;
  return certs;
}

function decodeBase64UrlJson<T>(segment: string): T | null {
  try {
    const raw = Buffer.from(segment, 'base64url').toString('utf8');
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

async function verifyFirebaseIdToken(
  idToken: string
): Promise<{ uid: string; email?: string } | null> {
  if (!FIREBASE_PROJECT_ID || !idToken || idToken.length > 8192) return null;
  const parts = idToken.split('.');
  if (parts.length !== 3) return null;

  const [headerB64, payloadB64, sigB64] = parts;
  const header = decodeBase64UrlJson<{ alg?: string; kid?: string }>(headerB64);
  const payload = decodeBase64UrlJson<{
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    email?: string;
  }>(payloadB64);

  if (!header || !payload) return null;
  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) return null;

  const nowSec = Math.floor(Date.now() / 1000);
  if (payload.aud !== FIREBASE_PROJECT_ID) return null;
  if (payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`) return null;
  if (typeof payload.sub !== 'string' || payload.sub.length === 0 || payload.sub.length > 128) {
    return null;
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) return null;
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) return null;

  try {
    const certs = await getGooglePublicCerts();
    const certPem = certs[header.kid];
    if (!certPem) return null;

    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${headerB64}.${payloadB64}`);
    verifier.end();
    const signature = Buffer.from(sigB64, 'base64url');
    if (!verifier.verify(certPem, signature)) return null;

    return { uid: payload.sub, email: payload.email };
  } catch {
    return null;
  }
}

function sanitizePhoneDigits(phone: string): string {
  const arabicDigits = '٠١٢٣٤٥٦٧٨٩';
  const normalized = phone.replace(/[٠-٩]/g, (d) => String(arabicDigits.indexOf(d)));
  return normalized.replace(/[^\d]/g, '');
}

function isSafeHttpsWebhook(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host.startsWith('10.') ||
      host.startsWith('127.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      host.startsWith('fe80:') ||
      host.startsWith('fc00:') ||
      host.startsWith('fd') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

const whatsappSendSchema = z.object({
  envelopeId: z.string().min(1).max(120),
  envelopeTitle: z.string().min(1).max(300),
  recipientName: z.string().min(1).max(160),
  phone: z.string().min(6).max(32),
  message: z.string().min(1).max(2000),
  signingUrl: z.string().max(1000).optional(),
  channel: z.enum(['cloud_api', 'webhook']).default('cloud_api'),
});

async function startServer(): Promise<void> {
  const app = express();
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, timestamp: new Date().toISOString() });
  });

  app.get('/api/whatsapp/status', (_req, res) => {
    const token = process.env.WHATSAPP_ACCESS_TOKEN?.trim() || '';
    const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim() || '';
    const webhookUrl = process.env.WHATSAPP_WEBHOOK_URL?.trim() || '';

    const cloudApiConfigured = Boolean(token && /^\d{5,25}$/.test(phoneId));
    const webhookConfigured = Boolean(webhookUrl && isSafeHttpsWebhook(webhookUrl));

    res.json({
      cloudApiConfigured,
      webhookConfigured,
      whatsappWebAvailable: true,
    });
  });

  app.post('/api/whatsapp/send', async (req, res) => {
    const authHeader = req.headers.authorization || '';
    const bearerMatch = authHeader.match(/^Bearer\s+(.+)$/i);
    const verifiedUser = bearerMatch ? await verifyFirebaseIdToken(bearerMatch[1].trim()) : null;
    if (!verifiedUser) {
      res.status(401).json({
        ok: false,
        error: 'يجب تسجيل الدخول بحساب معتمد قبل إرسال إشعارات الواتساب عبر الخادم.',
      });
      return;
    }

    const parsed = whatsappSendSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        ok: false,
        error: 'بيانات الإرسال غير مكتملة أو رقم الهاتف غير صالح.',
      });
      return;
    }

    const { recipientName, phone, message, channel, envelopeId, envelopeTitle } = parsed.data;
    const digits = sanitizePhoneDigits(phone);
    if (digits.length < 8 || digits.length > 16) {
      res.status(400).json({
        ok: false,
        error: 'رقم الواتساب يجب أن يحتوي على رمز الدولة ورقم صحيح (8 إلى 16 رقماً).',
      });
      return;
    }

    const waWebUrl = `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
    const timestamp = new Date().toISOString();

    const token = process.env.WHATSAPP_ACCESS_TOKEN?.trim() || '';
    const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim() || '';
    const webhookUrl = process.env.WHATSAPP_WEBHOOK_URL?.trim() || '';

    const graphPayload = {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: digits,
      type: 'text',
      text: {
        preview_url: true,
        body: message,
      },
    };

    if (channel === 'cloud_api' && token && /^\d{5,25}$/.test(phoneId)) {
      try {
        const apiUrl = `https://graph.facebook.com/v21.0/${encodeURIComponent(phoneId)}/messages`;
        const response = await fetch(apiUrl, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(graphPayload),
        });

        const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
        if (!response.ok) {
          res.status(502).json({
            ok: false,
            delivered: false,
            mode: 'cloud_api',
            error: 'تعذر الإرسال عبر Meta WhatsApp Cloud API. تحقق من صلاحية التوكن ورقم الإرسال.',
            waWebUrl,
            timestamp,
          });
          return;
        }

        res.json({
          ok: true,
          delivered: true,
          mode: 'cloud_api',
          providerResponseId: (data.messages as Array<{ id?: string }> | undefined)?.[0]?.id || null,
          waWebUrl,
          timestamp,
        });
        return;
      } catch {
        res.status(502).json({
          ok: false,
          delivered: false,
          mode: 'cloud_api',
          error: 'فشل الاتصال بخدمة WhatsApp Cloud API.',
          waWebUrl,
          timestamp,
        });
        return;
      }
    }

    if (channel === 'webhook' && webhookUrl && isSafeHttpsWebhook(webhookUrl)) {
      try {
        const response = await fetch(webhookUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            event: 'wathiq.signature.notification',
            envelopeId,
            envelopeTitle,
            recipientName,
            to: digits,
            message,
            requestedByUid: verifiedUser.uid,
            timestamp,
          }),
        });
        if (!response.ok) {
          res.status(502).json({
            ok: false,
            delivered: false,
            mode: 'webhook',
            error: 'تعذر تسليم الإشعار إلى Webhook الشركة.',
            waWebUrl,
            timestamp,
          });
          return;
        }
        res.json({
          ok: true,
          delivered: true,
          mode: 'webhook',
          waWebUrl,
          timestamp,
        });
        return;
      } catch {
        res.status(502).json({
          ok: false,
          delivered: false,
          mode: 'webhook',
          error: 'تعذر الوصول إلى رابط Webhook المهيأ على الخادم.',
          waWebUrl,
          timestamp,
        });
        return;
      }
    }

    res.json({
      ok: true,
      delivered: false,
      mode: 'api_unconfigured',
      message:
        'مفاتيح WhatsApp Cloud API غير مضافة بعد في متغيرات البيئة على الخادم؛ تم تجهيز حزمة الطلب ورابط واتساب ويب المباشر.',
      waWebUrl,
      payloadPreview: graphPayload,
      timestamp,
    });
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Wathiq server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Wathiq server:', err);
  process.exit(1);
});
