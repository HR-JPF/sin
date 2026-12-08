import mammoth from 'mammoth';
import { PDFDocument } from 'pdf-lib';
import QRCode from 'qrcode';
import type { DocumentPage, Envelope, SignatureField } from '../types';
import {
  buildSignatureCaptionText,
  formatArabicDateTime,
  formatGregorianDate,
  getEffectiveAppBaseUrl,
  resolveTabularSignerName,
} from './workflow';

let pdfWorkerConfigured = false;

async function getPdfJs() {
  const pdfjs = await import('pdfjs-dist');
  if (!pdfWorkerConfigured) {
    pdfjs.GlobalWorkerOptions.workerSrc = new URL(
      'pdfjs-dist/build/pdf.worker.min.mjs',
      import.meta.url
    ).toString();
    pdfWorkerConfigured = true;
  }
  return pdfjs;
}

/**
 * Generates a crisp QR code Data URL pointing to the public verification URL.
 */
export async function generateVerificationQrDataUrl(verificationCode: string): Promise<string> {
  const origin = getEffectiveAppBaseUrl();
  const verifyUrl = `${origin}/?verify=${encodeURIComponent(verificationCode)}`;
  return QRCode.toDataURL(verifyUrl, {
    width: 240,
    margin: 1,
    color: {
      dark: '#0F172A',
      light: '#FFFFFF',
    },
  });
}

function compressCanvasForCloud(canvas: HTMLCanvasElement, maxChars = 680_000): string {
  let quality = 0.84;
  let dataUrl = canvas.toDataURL('image/jpeg', quality);
  while (dataUrl.length > maxChars && quality > 0.35) {
    quality = Math.round((quality - 0.12) * 100) / 100;
    dataUrl = canvas.toDataURL('image/jpeg', quality);
  }
  if (dataUrl.length > maxChars) {
    const scale = Math.sqrt(maxChars / dataUrl.length) * 0.9;
    const small = document.createElement('canvas');
    small.width = Math.max(480, Math.round(canvas.width * scale));
    small.height = Math.max(480, Math.round(canvas.height * scale));
    const sctx = small.getContext('2d');
    if (sctx) {
      sctx.fillStyle = '#FFFFFF';
      sctx.fillRect(0, 0, small.width, small.height);
      sctx.drawImage(canvas, 0, 0, small.width, small.height);
      dataUrl = small.toDataURL('image/jpeg', 0.72);
    }
  }
  return dataUrl;
}

/**
 * Renders an uploaded PDF File into crisp rasterized DocumentPage objects
 * (compressed JPEG to stay comfortably under Firestore's 750KB page document cap).
 */
export async function parsePdfFileToPages(file: File): Promise<DocumentPage[]> {
  const arrayBuffer = await file.arrayBuffer();
  const pdfjs = await getPdfJs();
  const loadingTask = pdfjs.getDocument({ data: arrayBuffer });
  const pdf = await loadingTask.promise;

  const pages: DocumentPage[] = [];
  const maxPages = Math.min(pdf.numPages, 15);

  for (let i = 1; i <= maxPages; i++) {
    const page = await pdf.getPage(i);
    const viewport = page.getViewport({ scale: 1.5 });
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) continue;

    canvas.width = viewport.width;
    canvas.height = viewport.height;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({
      canvasContext: ctx,
      viewport,
      canvas,
    }).promise;

    pages.push({
      pageNumber: i,
      width: Math.round(viewport.width / 1.5),
      height: Math.round(viewport.height / 1.5),
      imageUrl: compressCanvasForCloud(canvas),
    });
  }

  return pages;
}

/**
 * Loads an uploaded image File (PNG/JPG/WebP) into a single DocumentPage (scaled for cloud storage).
 */
export async function parseImageFileToPages(file: File): Promise<DocumentPage[]> {
  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('تعذر قراءة ملف الصورة.'));
    reader.readAsDataURL(file);
  });

  const img = await loadImage(rawDataUrl);
  const naturalW = img.naturalWidth || 794;
  const naturalH = img.naturalHeight || 1123;
  const targetWidth = 794;
  const scaledHeight = Math.max(520, Math.min(1400, Math.round((naturalH / naturalW) * targetWidth)));

  // Normalize to crisp 1200px max canvas so large phone photos fit Firestore comfortably
  const exportW = Math.min(1200, Math.max(794, naturalW));
  const exportH = Math.round((naturalH / naturalW) * exportW);
  const canvas = document.createElement('canvas');
  canvas.width = exportW;
  canvas.height = exportH;
  const ctx = canvas.getContext('2d');
  let finalDataUrl = rawDataUrl;
  if (ctx) {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, exportW, exportH);
    ctx.drawImage(img, 0, 0, exportW, exportH);
    finalDataUrl = compressCanvasForCloud(canvas);
  }

  return [
    {
      pageNumber: 1,
      width: targetWidth,
      height: scaledHeight,
      imageUrl: finalDataUrl,
    },
  ];
}

/**
 * Safely parses an uploaded .docx Word file into structured A4 DocumentPage objects
 * using mammoth.extractRawText (strictly safe text rendering, no raw HTML injection).
 */
export async function parseDocxFileToPages(
  file: File,
  companyName = 'شركة آفاق الأعمال المتقدمة المحدودة'
): Promise<{
  pages: DocumentPage[];
  extractedSections: Array<{ heading?: string; body: string }>;
}> {
  const arrayBuffer = await file.arrayBuffer();
  const result = await mammoth.extractRawText({ arrayBuffer });
  const rawLines = result.value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  const cleanTitle = file.name.replace(/\.docx$/i, '');
  const extractedSections: Array<{ heading?: string; body: string }> = [];

  if (rawLines.length === 0) {
    extractedSections.push({
      heading: 'محتوى مستند وورد',
      body: 'تم استيراد ملف وورد بنجاح. يمكنك إضافة مواضع التوقيعات والملاحظات مباشرة على المستند.',
    });
  } else {
    for (let i = 0; i < rawLines.length; i++) {
      const line = rawLines[i];
      if (line.length < 65 && i + 1 < rawLines.length && rawLines[i + 1].length > 50) {
        extractedSections.push({ heading: line, body: rawLines[i + 1] });
        i++;
      } else {
        extractedSections.push({ body: line });
      }
    }
  }

  const chunkSize = 8;
  const pages: DocumentPage[] = [];
  for (let start = 0; start < extractedSections.length; start += chunkSize) {
    const chunk = extractedSections.slice(start, start + chunkSize);
    pages.push({
      pageNumber: pages.length + 1,
      width: 794,
      height: 1123,
      templateSnapshot: {
        title: cleanTitle,
        refCode: `DOCX-${new Date().getFullYear()}`,
        companyName,
        dateLabel: formatGregorianDate(new Date()),
        paragraphs: chunk,
        footerNote: `مستند وورد مستورد (${file.name}) — صفحة ${pages.length + 1}`,
      },
    });
  }

  return { pages, extractedSections };
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = src;
  });
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number
): number {
  const words = text.split(/\s+/);
  let line = '';
  let currentY = y;

  for (const word of words) {
    const testLine = line ? `${line} ${word}` : word;
    if (ctx.measureText(testLine).width > maxWidth && line) {
      ctx.fillText(line, x, currentY);
      line = word;
      currentY += lineHeight;
    } else {
      line = testLine;
    }
  }
  if (line) {
    ctx.fillText(line, x, currentY);
    currentY += lineHeight;
  }
  return currentY;
}

function drawWrappedTextClamped(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
  maxLines: number
): void {
  const paragraphs = text.split(/\r?\n/);
  let currentY = y;
  let linesDrawn = 0;

  for (const para of paragraphs) {
    if (linesDrawn >= maxLines) break;
    const words = para.split(/\s+/).filter(Boolean);
    let line = '';
    for (const word of words) {
      const testLine = line ? `${line} ${word}` : word;
      if (ctx.measureText(testLine).width > maxWidth && line) {
        ctx.fillText(line, x, currentY);
        currentY += lineHeight;
        linesDrawn++;
        if (linesDrawn >= maxLines) return;
        line = word;
      } else {
        line = testLine;
      }
    }
    if (line && linesDrawn < maxLines) {
      ctx.fillText(line, x, currentY);
      currentY += lineHeight;
      linesDrawn++;
    }
  }
}

/**
 * Draws the official 5-section Arabic RTL Financial Commitment tabular form
 * matching TabularSheetPreview.tsx geometry pixel-for-pixel so placed signatures align cleanly.
 */
function drawTabularFinancialCommitmentPage(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  page: DocumentPage,
  envelope: Envelope
): void {
  const snap = page.templateSnapshot;
  if (!snap) return;

  const cfg = snap.tabularConfig;
  const vars = envelope.templateVariables || {};
  const marginX = 44;
  const contentW = width - marginX * 2;
  const rightEdge = width - marginX;
  const leftEdge = marginX;

  const deptValue = vars['الإدارة'] || '—';
  const commitmentType = vars['نوع_الإلتزام'] || '—';
  const rawAmount = (vars['المبلغ'] || '').trim();
  const amountDisplay = rawAmount
    ? rawAmount.includes('ريال') || rawAmount.includes('ر.س')
      ? rawAmount
      : `${rawAmount} ريال سعودي`
    : '—';
  const entityName = vars['اسم_الجهة'] || '—';
  const justifications = (vars['المبررات'] || '').trim();
  const inBudget = (vars['مدرج_بالموازنة'] || '').trim();
  const financeRecs = (vars['توصيات_المدير_المالي'] || '').trim();
  const ceoDecision = (vars['قرار_الرئيس_التنفيذي'] || '').trim();
  const ceoNotes = (vars['ملاحظات_الرئيس_التنفيذي'] || '').trim();

  const deptManagerName = resolveTabularSignerName(
    envelope.signers,
    1,
    cfg?.defaultSignersMeta.find((m) => m.order === 1)?.defaultName || ''
  );
  const financeManagerName = resolveTabularSignerName(
    envelope.signers,
    2,
    cfg?.defaultSignersMeta.find((m) => m.order === 2)?.defaultName || 'سلمان رده المالكي'
  );
  const ceoName = resolveTabularSignerName(
    envelope.signers,
    3,
    cfg?.defaultSignersMeta.find((m) => m.order === 3)?.defaultName || 'د. عبدالله بن علي آل دربه'
  );

  // Top Executive Bar
  ctx.fillStyle = '#0F766E';
  ctx.fillRect(leftEdge, 26, contentW, 4);

  // Letterhead
  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.fillStyle = '#0F172A';
  ctx.font = '700 15px "IBM Plex Sans Arabic", sans-serif';
  ctx.fillText(snap.companyName, rightEdge, 54);
  ctx.fillStyle = '#64748B';
  ctx.font = '400 10.5px "IBM Plex Sans Arabic", sans-serif';
  ctx.fillText('إدارة الشؤون المالية والاعتمادات التنفيذية', rightEdge, 70);

  ctx.direction = 'ltr';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#64748B';
  ctx.font = '500 10.5px "IBM Plex Mono", monospace';
  ctx.fillText(`${snap.refCode} · ${envelope.referenceNumber}`, leftEdge, 54);
  ctx.fillText(snap.dateLabel, leftEdge, 70);

  // Title Box (y=82..120)
  ctx.fillStyle = '#0F172A';
  ctx.fillRect(leftEdge, 82, contentW, 38);
  ctx.strokeStyle = '#1E293B';
  ctx.lineWidth = 1;
  ctx.strokeRect(leftEdge, 82, contentW, 38);
  ctx.direction = 'rtl';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 16px "IBM Plex Sans Arabic", sans-serif';
  ctx.fillText(snap.title, width / 2, 107);

  // Helper to draw a boxed section header
  const drawSectionHeader = (
    y: number,
    titleText: string,
    subText: string,
    bg: string,
    titleColor: string
  ) => {
    ctx.fillStyle = bg;
    ctx.fillRect(leftEdge, y, contentW, 30);
    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(leftEdge, y + 30);
    ctx.lineTo(rightEdge, y + 30);
    ctx.stroke();

    ctx.direction = 'rtl';
    ctx.textAlign = 'right';
    ctx.fillStyle = titleColor;
    ctx.font = '700 12.5px "IBM Plex Sans Arabic", sans-serif';
    ctx.fillText(titleText, rightEdge - 12, y + 20);

    if (subText) {
      ctx.textAlign = 'left';
      ctx.fillStyle = '#64748B';
      ctx.font = '400 10.5px "IBM Plex Sans Arabic", sans-serif';
      ctx.fillText(subText, leftEdge + 12, y + 20);
    }
  };

  // Helper to draw a key-value row (RTL: label column on right, value column on left)
  const drawKeyValRow = (
    y: number,
    rowH: number,
    labelW: number,
    label: string,
    value: string,
    drawBottomBorder: boolean,
    opts?: { boldValue?: boolean; multiline?: boolean; maxLines?: number }
  ) => {
    const splitX = rightEdge - labelW;
    ctx.fillStyle = '#F8FAFC';
    ctx.fillRect(splitX, y, labelW, rowH);

    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(splitX, y);
    ctx.lineTo(splitX, y + rowH);
    ctx.stroke();

    if (drawBottomBorder) {
      ctx.beginPath();
      ctx.moveTo(leftEdge, y + rowH);
      ctx.lineTo(rightEdge, y + rowH);
      ctx.stroke();
    }

    ctx.direction = 'rtl';
    ctx.textAlign = 'right';
    ctx.fillStyle = '#1E293B';
    ctx.font = '700 12px "IBM Plex Sans Arabic", sans-serif';
    ctx.fillText(label, rightEdge - 12, opts?.multiline ? y + 22 : y + rowH / 2 + 4);

    ctx.fillStyle = '#0F172A';
    ctx.font = `${opts?.boldValue ? '700' : '500'} 12.5px "IBM Plex Sans Arabic", sans-serif`;
    if (opts?.multiline) {
      drawWrappedTextClamped(
        ctx,
        value || '—',
        splitX - 12,
        y + 22,
        contentW - labelW - 24,
        20,
        opts.maxLines || 4
      );
    } else {
      ctx.fillText(value || '—', splitX - 12, y + rowH / 2 + 4);
    }
  };

  // Helper to draw a 2-column Signature & Date row
  const drawSigDateRow = (y: number, rowH: number) => {
    const midX = leftEdge + contentW / 2;
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(midX, y);
    ctx.lineTo(midX, y + rowH);
    ctx.stroke();

    ctx.direction = 'rtl';
    ctx.textAlign = 'right';
    ctx.fillStyle = '#334155';
    ctx.font = '700 11.5px "IBM Plex Sans Arabic", sans-serif';
    ctx.fillText('التوقيع', rightEdge - 12, y + 19);
    ctx.fillText('التاريخ', midX - 12, y + 19);
  };

  // SECTION 1: بيانات الجهة (y=132..412, h=280)
  const s1Y = 132;
  const s1H = 280;
  drawSectionHeader(s1Y, 'بيانات الجهة', 'تُعبأ من قبل مقدم الطلب', 'rgba(15,118,110,0.09)', '#0F766E');
  drawKeyValRow(s1Y + 30, 36, 165, 'الإدارة', deptValue, true);
  drawKeyValRow(s1Y + 66, 36, 165, 'نوع الإلتزام', commitmentType, true, { boldValue: true });
  drawKeyValRow(s1Y + 102, 36, 165, 'المبلغ', amountDisplay, true, { boldValue: true });
  drawKeyValRow(s1Y + 138, 36, 165, 'اسم الجهة', entityName, true);
  drawKeyValRow(s1Y + 174, 106, 165, 'المبررات', justifications, false, {
    multiline: true,
    maxLines: 4,
  });
  ctx.strokeStyle = '#94A3B8';
  ctx.strokeRect(leftEdge, s1Y, contentW, s1H);

  // SECTION 2: مدير القسم (y=424..546, h=122)
  const s2Y = 424;
  const s2H = 122;
  drawSectionHeader(s2Y, 'مدير القسم', deptManagerName, '#F1F5F9', '#0F172A');
  drawSigDateRow(s2Y + 30, 92);
  ctx.strokeStyle = '#94A3B8';
  ctx.strokeRect(leftEdge, s2Y, contentW, s2H);

  // SECTION 3: المدير المالي (الأداء المالي) (y=558..778, h=220)
  const s3Y = 558;
  const s3H = 220;
  drawSectionHeader(s3Y, 'المدير المالي (الأداء المالي)', 'الاعتماد المالي والموازنة', '#F1F5F9', '#0F172A');

  // Recommendations + Budget Yes/No row (h=72)
  const recY = s3Y + 30;
  const recH = 72;
  const s3SplitX = rightEdge - 120;
  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(s3SplitX, recY, 120, recH);
  ctx.strokeStyle = '#CBD5E1';
  ctx.beginPath();
  ctx.moveTo(s3SplitX, recY);
  ctx.lineTo(s3SplitX, recY + recH);
  ctx.moveTo(leftEdge, recY + recH);
  ctx.lineTo(rightEdge, recY + recH);
  ctx.stroke();

  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.fillStyle = '#1E293B';
  ctx.font = '700 12px "IBM Plex Sans Arabic", sans-serif';
  ctx.fillText('توصيات', rightEdge - 12, recY + 22);

  // Budget question + checkboxes
  ctx.fillStyle = '#1E293B';
  ctx.font = '600 11.5px "IBM Plex Sans Arabic", sans-serif';
  ctx.fillText('هل البند مدرج بالموازنة التقديرية؟', s3SplitX - 12, recY + 22);

  const drawCheckbox = (boxX: number, boxY: number, label: string, checked: boolean, activeColor: string) => {
    ctx.fillStyle = checked ? activeColor : '#FFFFFF';
    ctx.fillRect(boxX, boxY, 14, 14);
    ctx.strokeStyle = checked ? activeColor : '#94A3B8';
    ctx.lineWidth = 1;
    ctx.strokeRect(boxX, boxY, 14, 14);
    if (checked) {
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '700 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('✓', boxX + 7, boxY + 11);
    }
    ctx.direction = 'rtl';
    ctx.textAlign = 'right';
    ctx.fillStyle = checked ? activeColor : '#334155';
    ctx.font = `${checked ? '700' : '500'} 11.5px "IBM Plex Sans Arabic", sans-serif`;
    ctx.fillText(label, boxX - 5, boxY + 11);
  };

  drawCheckbox(s3SplitX - 210, recY + 11, 'نعم', inBudget === 'نعم', '#0F766E');
  drawCheckbox(s3SplitX - 270, recY + 11, 'لا', inBudget === 'لا', '#BE123C');

  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.fillStyle = '#334155';
  ctx.font = '400 11.5px "IBM Plex Sans Arabic", sans-serif';
  if (financeRecs) {
    drawWrappedTextClamped(ctx, financeRecs, s3SplitX - 12, recY + 46, contentW - 144, 16, 2);
  }

  drawKeyValRow(s3Y + 102, 32, 120, 'الإسم', financeManagerName, true, { boldValue: true });
  drawSigDateRow(s3Y + 134, 86);
  ctx.strokeStyle = '#94A3B8';
  ctx.strokeRect(leftEdge, s3Y, contentW, s3H);

  // SECTION 4: الرئيس التنفيذي (y=790..996, h=206)
  const s4Y = 790;
  const s4H = 206;
  drawSectionHeader(s4Y, 'الرئيس التنفيذي', 'القرار والاعتماد النهائي', '#F1F5F9', '#0F172A');

  const decY = s4Y + 30;
  const decH = 60;
  const s4SplitX = rightEdge - 120;
  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(s4SplitX, decY, 120, decH);
  ctx.strokeStyle = '#CBD5E1';
  ctx.beginPath();
  ctx.moveTo(s4SplitX, decY);
  ctx.lineTo(s4SplitX, decY + decH);
  ctx.moveTo(leftEdge, decY + decH);
  ctx.lineTo(rightEdge, decY + decH);
  ctx.stroke();

  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.fillStyle = '#1E293B';
  ctx.font = '700 12px "IBM Plex Sans Arabic", sans-serif';
  ctx.fillText('القرار', rightEdge - 12, decY + 22);

  if (ceoDecision) {
    ctx.fillStyle = '#0F766E';
    ctx.font = '700 12.5px "IBM Plex Sans Arabic", sans-serif';
    ctx.fillText(ceoDecision, s4SplitX - 12, decY + 24);
  }
  if (ceoNotes) {
    ctx.fillStyle = '#334155';
    ctx.font = '400 11px "IBM Plex Sans Arabic", sans-serif';
    drawWrappedTextClamped(ctx, ceoNotes, s4SplitX - 12, decY + 42, contentW - 144, 15, 2);
  }

  drawKeyValRow(s4Y + 90, 32, 120, 'الإسم', ceoName, true, { boldValue: true });
  drawSigDateRow(s4Y + 122, 84);
  ctx.strokeStyle = '#94A3B8';
  ctx.strokeRect(leftEdge, s4Y, contentW, s4H);

  // SECTION 5: التوزيع (Footer Distribution Strip on right side; bottom-left remains clear for QR)
  const footY = height - 92;
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(leftEdge, footY);
  ctx.lineTo(rightEdge, footY);
  ctx.stroke();

  const origText = (cfg?.originalCopyLabel || 'الإدارة المالية').replace(/^الأصل\s*:?\s*/, '');
  const ccText = (cfg?.ccCopyLabel || 'صاحب الطلب').replace(/^صورة\s*:?\s*/, '');
  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.fillStyle = '#0F172A';
  ctx.font = '700 11px "IBM Plex Sans Arabic", sans-serif';
  ctx.fillText(`الأصل : ${origText}`, rightEdge, footY + 24);
  ctx.fillText(`صورة : ${ccText}`, rightEdge, footY + 44);
}

/**
 * Renders a single DocumentPage + all its signed fields + QR Verification stamp to PNG.
 */
async function renderPageWithSignaturesToPng(
  page: DocumentPage,
  fields: SignatureField[],
  envelope: Envelope,
  qrDataUrl?: string
): Promise<{ pngBytes: Uint8Array; width: number; height: number }> {
  const scale = 2;
  const width = page.width || 794;
  const height = page.height || 1123;
  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas context unavailable');
  }

  ctx.scale(scale, scale);
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);

  if (page.imageUrl) {
    try {
      const bg = await loadImage(page.imageUrl);
      ctx.drawImage(bg, 0, 0, width, height);
    } catch {
      // keep crisp white fallback
    }
  } else if (page.templateSnapshot?.layoutType === 'tabular') {
    drawTabularFinancialCommitmentPage(ctx, width, height, page, envelope);
  } else if (page.templateSnapshot) {
    const snap = page.templateSnapshot;
    ctx.direction = 'rtl';
    ctx.textAlign = 'right';

    ctx.fillStyle = '#0F766E';
    ctx.fillRect(48, 42, width - 96, 4);

    ctx.fillStyle = '#0F172A';
    ctx.font = '700 18px "IBM Plex Sans Arabic", sans-serif';
    ctx.fillText(snap.companyName, width - 48, 76);

    ctx.fillStyle = '#64748B';
    ctx.font = '500 12px "IBM Plex Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillText(`${snap.refCode} · ${envelope.referenceNumber}`, 48, 72);
    ctx.fillText(snap.dateLabel, 48, 92);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#0F172A';
    ctx.font = '700 22px "IBM Plex Sans Arabic", sans-serif';
    ctx.fillText(snap.title, width - 48, 132);

    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(48, 152);
    ctx.lineTo(width - 48, 152);
    ctx.stroke();

    let cursorY = 186;
    for (const para of snap.paragraphs) {
      if (para.heading) {
        ctx.fillStyle = '#0F766E';
        ctx.font = '700 14px "IBM Plex Sans Arabic", sans-serif';
        ctx.fillText(para.heading, width - 48, cursorY);
        cursorY += 24;
      }
      ctx.fillStyle = '#1E293B';
      ctx.font = '400 13px "IBM Plex Sans Arabic", sans-serif';
      cursorY = wrapCanvasText(ctx, para.body, width - 48, cursorY, width - 96, 23);
      cursorY += 16;
    }

    if (snap.footerNote) {
      ctx.strokeStyle = '#E2E8F0';
      ctx.beginPath();
      ctx.moveTo(48, height - 88);
      ctx.lineTo(width - 48, height - 88);
      ctx.stroke();
      ctx.fillStyle = '#64748B';
      ctx.font = '400 11px "IBM Plex Sans Arabic", sans-serif';
      ctx.fillText(snap.footerNote, width - 48, height - 66);
    }
  }

  // Stamp placed fields at exact coordinates and dimensions
  const pageFields = fields.filter((f) => f.page === page.pageNumber);
  for (const field of pageFields) {
    const fx = (field.x / 100) * width;
    const fy = (field.y / 100) * height;
    const fw = (field.width / 100) * width;
    const fh = (field.height / 100) * height;

    const signer = envelope.signers.find((s) => s.id === field.signerId);

    if (field.value && field.value.startsWith('data:image/')) {
      try {
        const sigImg = await loadImage(field.value);
        const ratio = Math.min(fw / sigImg.width, fh / sigImg.height);
        const drawW = sigImg.width * ratio;
        const drawH = sigImg.height * ratio;
        const dx = fx + (fw - drawW) / 2;
        const dy = fy + (fh - drawH) / 2;
        ctx.drawImage(sigImg, dx, dy, drawW, drawH);

        if (field.signedAt) {
          const caption = buildSignatureCaptionText({
            settings: field.captionSettings,
            signerName: field.appliedByName || signer?.name,
            roleTitle: signer?.roleTitle,
            onBehalfOfName: field.onBehalfOfName,
            signedAt: field.signedAt,
          });
          if (caption) {
            ctx.direction = 'rtl';
            ctx.textAlign = 'right';
            ctx.fillStyle = '#475569';
            ctx.font = '500 9px "IBM Plex Sans Arabic", sans-serif';
            ctx.fillText(caption, fx + fw, fy + fh + 11);
          }
        }
      } catch {
        // ignore broken signature image
      }
    } else if (field.value) {
      ctx.direction = 'rtl';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#0F172A';
      ctx.font = '600 13px "IBM Plex Sans Arabic", sans-serif';
      ctx.fillText(field.value, fx + fw / 2, fy + fh / 2 + 5);
    } else {
      ctx.save();
      ctx.strokeStyle = signer?.color || '#0F766E';
      ctx.setLineDash([4, 3]);
      ctx.lineWidth = 1.25;
      ctx.strokeRect(fx, fy, fw, fh);
      ctx.direction = 'rtl';
      ctx.textAlign = 'center';
      ctx.fillStyle = signer?.color || '#0F766E';
      ctx.font = '600 11px "IBM Plex Sans Arabic", sans-serif';
      ctx.fillText(`${field.label} (${signer?.name || ''})`, fx + fw / 2, fy + fh / 2 + 4);
      ctx.restore();
    }
  }

  // Stamp compact QR Verification Badge in bottom-left footer
  if (qrDataUrl) {
    try {
      const qrImg = await loadImage(qrDataUrl);
      const qrSize = 48;
      const qrX = 48;
      const qrY = height - qrSize - 24;
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(qrX - 4, qrY - 4, qrSize + 8, qrSize + 8);
      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = 1;
      ctx.strokeRect(qrX - 4, qrY - 4, qrSize + 8, qrSize + 8);
      ctx.drawImage(qrImg, qrX, qrY, qrSize, qrSize);

      ctx.direction = 'ltr';
      ctx.textAlign = 'left';
      ctx.fillStyle = '#475569';
      ctx.font = '600 9px "IBM Plex Mono", monospace';
      ctx.fillText(`VERIFY: ${envelope.verificationCode}`, qrX + qrSize + 10, qrY + 20);
      ctx.fillStyle = '#64748B';
      ctx.font = '400 9px "IBM Plex Sans Arabic", sans-serif';
      ctx.fillText('امسح الرمز للتحقق من صحة التوقيع الإلكتروني', qrX + qrSize + 10, qrY + 36);
    } catch {
      // ignore QR draw error
    }
  }

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('Failed to render PNG');
  const pngBytes = new Uint8Array(await blob.arrayBuffer());
  return { pngBytes, width, height };
}

/**
 * Generates an Audit Trail Certificate page PNG with prominent QR verification block.
 */
async function renderAuditCertificatePng(
  envelope: Envelope,
  qrDataUrl?: string
): Promise<{
  pngBytes: Uint8Array;
  width: number;
  height: number;
}> {
  const scale = 2;
  const width = 794;
  const height = 1123;
  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas context unavailable');

  ctx.scale(scale, scale);
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = '#0F766E';
  ctx.fillRect(48, 42, width - 96, 5);

  // Prominent QR box in top-left of certificate
  if (qrDataUrl) {
    try {
      const qrImg = await loadImage(qrDataUrl);
      ctx.strokeStyle = '#CBD5E1';
      ctx.lineWidth = 1;
      ctx.strokeRect(48, 58, 92, 92);
      ctx.drawImage(qrImg, 54, 64, 80, 80);
    } catch {
      // ignore
    }
  }

  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.fillStyle = '#0F172A';
  ctx.font = '700 20px "IBM Plex Sans Arabic", sans-serif';
  ctx.fillText('شهادة إتمام التوقيع والتحقق الإلكتروني', width - 48, 86);

  ctx.fillStyle = '#475569';
  ctx.font = '400 12px "IBM Plex Sans Arabic", sans-serif';
  ctx.fillText(
    `المستند: ${envelope.title}  |  المرجع: ${envelope.referenceNumber}`,
    width - 48,
    112
  );
  ctx.fillStyle = '#0F766E';
  ctx.font = '600 11px "IBM Plex Mono", monospace';
  ctx.fillText(`رمز التحقق: ${envelope.verificationCode}`, width - 48, 134);

  let y = 184;
  ctx.fillStyle = '#0F766E';
  ctx.font = '700 14px "IBM Plex Sans Arabic", sans-serif';
  ctx.fillText('أولاً: تسلسل الأطراف والتوقيعات المعتمدة', width - 48, y);
  y += 24;

  for (const signer of envelope.signers) {
    ctx.fillStyle = '#F8FAFC';
    ctx.fillRect(48, y - 14, width - 96, 44);
    ctx.strokeStyle = '#E2E8F0';
    ctx.strokeRect(48, y - 14, width - 96, 44);

    ctx.fillStyle = '#0F172A';
    ctx.font = '600 12px "IBM Plex Sans Arabic", sans-serif';
    const orderTag = signer.role === 'signer' ? `الطرف #${signer.order}` : 'للاطلاع';
    const delegateSuffix = signer.signedByDelegateName
      ? ` · وقّع بالتفويض: ${signer.signedByDelegateName}`
      : '';
    ctx.fillText(`${orderTag} — ${signer.name} (${signer.roleTitle})${delegateSuffix}`, width - 62, y + 8);

    ctx.textAlign = 'left';
    ctx.fillStyle = signer.status === 'signed' ? '#16A34A' : '#64748B';
    ctx.font = '500 11px "IBM Plex Mono", monospace';
    const statusText = signer.signedAt
      ? `تم التوقيع: ${formatArabicDateTime(signer.signedAt)}`
      : signer.role === 'cc'
      ? 'نسخة للاطلاع'
      : 'بانتظار التوقيع';
    ctx.fillText(statusText, 62, y + 8);
    ctx.textAlign = 'right';
    y += 52;
  }

  y += 16;
  ctx.fillStyle = '#0F766E';
  ctx.font = '700 14px "IBM Plex Sans Arabic", sans-serif';
  ctx.fillText('ثانياً: تسلسل الأحداث بالتاريخ والوقت', width - 48, y);
  y += 26;

  for (const ev of envelope.events.slice(0, 14)) {
    if (y > height - 80) break;
    ctx.fillStyle = '#0F172A';
    ctx.font = '600 12px "IBM Plex Sans Arabic", sans-serif';
    ctx.fillText(`${ev.actorName} — ${ev.details}`, width - 58, y);
    ctx.fillStyle = '#64748B';
    ctx.font = '400 10px "IBM Plex Mono", monospace';
    ctx.fillText(formatArabicDateTime(ev.timestamp), width - 58, y + 16);
    y += 38;
  }

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('Failed to render audit PNG');
  return { pngBytes: new Uint8Array(await blob.arrayBuffer()), width, height };
}

/**
 * Exports a real multi-page signed PDF containing every document page with signatures,
 * QR verification stamps, and a full Audit Trail Certificate page.
 */
export async function exportSignedEnvelopePdf(envelope: Envelope): Promise<void> {
  const pdfDoc = await PDFDocument.create();
  let qrDataUrl: string | undefined;
  try {
    qrDataUrl = await generateVerificationQrDataUrl(envelope.verificationCode || envelope.referenceNumber);
  } catch {
    qrDataUrl = undefined;
  }

  for (const page of envelope.pages) {
    const rendered = await renderPageWithSignaturesToPng(page, envelope.fields, envelope, qrDataUrl);
    const embedded = await pdfDoc.embedPng(rendered.pngBytes);
    const pdfPage = pdfDoc.addPage([rendered.width * 0.75, rendered.height * 0.75]);
    pdfPage.drawImage(embedded, {
      x: 0,
      y: 0,
      width: rendered.width * 0.75,
      height: rendered.height * 0.75,
    });
  }

  const cert = await renderAuditCertificatePng(envelope, qrDataUrl);
  const certImg = await pdfDoc.embedPng(cert.pngBytes);
  const certPage = pdfDoc.addPage([cert.width * 0.75, cert.height * 0.75]);
  certPage.drawImage(certImg, {
    x: 0,
    y: 0,
    width: cert.width * 0.75,
    height: cert.height * 0.75,
  });

  const pdfBytes = await pdfDoc.save();
  const blob = new Blob([pdfBytes as unknown as BlobPart], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${envelope.referenceNumber}-${envelope.title.slice(0, 32)}.pdf`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
