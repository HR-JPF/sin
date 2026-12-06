import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import { z } from 'zod';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = path.resolve(__dirname, '.data');
const STORE_PATH = path.resolve(DATA_DIR, 'wathiq-store.json');

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function readStore(): Record<string, unknown> | null {
  try {
    if (!fs.existsSync(STORE_PATH)) return null;
    const raw = fs.readFileSync(STORE_PATH, 'utf8');
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function writeStore(payload: Record<string, unknown>): void {
  ensureDataDir();
  const safePath = path.resolve(STORE_PATH);
  if (!safePath.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid store path');
  }
  fs.writeFileSync(safePath, JSON.stringify(payload, null, 2), 'utf8');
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
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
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

const storePayloadSchema = z.object({
  envelopes: z.array(z.record(z.string(), z.unknown())).max(200),
  templates: z.array(z.record(z.string(), z.unknown())).max(100),
  whatsappLogs: z.array(z.record(z.string(), z.unknown())).max(500),
});

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json({ limit: '25mb' }));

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

  app.get('/api/store', (_req, res) => {
    const data = readStore();
    if (!data) {
      res.json({ initialized: false, data: null });
      return;
    }
    res.json({ initialized: true, data });
  });

  app.put('/api/store', (req, res) => {
    const parsed = storePayloadSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: 'صيغة البيانات غير صالحة للحفظ.' });
      return;
    }
    try {
      writeStore(parsed.data);
      res.json({ ok: true, savedAt: new Date().toISOString() });
    } catch {
      res.status(500).json({ ok: false, error: 'تعذر حفظ البيانات على الخادم.' });
    }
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
