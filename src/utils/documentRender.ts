import mammoth from 'mammoth';
import { PDFDocument } from 'pdf-lib';
import QRCode from 'qrcode';
import type { DocumentPage, Envelope, PdfExportVariant, SignatureField, WordTemplate } from '../types';
import {
  buildFinancialCommitmentPrintHtml,
  buildPdfExportFilename,
  buildSignatureCaptionText,
  buildTemplatePage,
  extractFinancialCommitmentViewModel,
  FINANCIAL_COMMITMENT_DEFAULT_PLACEMENTS,
  formatArabicDateTime,
  formatGregorianDate,
  getEffectiveAppBaseUrl,
  isFinancialCommitmentPage,
  isTabularEnvelopePage,
  OFFICIAL_TARMEEM_LOGO_URL,
  resolveFinancialCommitmentFieldRect,
  stripTemplatePlaceholder,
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
 * Draws the exact official Tarmeem («ترميم للتنمية») Financial Commitment company form
 * pixel-for-pixel matching the reference white Excel sheet and TabularSheetPreview.tsx.
 */
async function drawTabularFinancialCommitmentPage(
  ctx: CanvasRenderingContext2D,
  _width: number,
  _height: number,
  page: DocumentPage,
  envelope: Pick<Envelope, 'referenceNumber' | 'templateVariables' | 'signers' | 'fields'>,
  options?: { blank?: boolean }
): Promise<void> {
  const snap = page.templateSnapshot;
  if (!snap) return;

  const vm = extractFinancialCommitmentViewModel({
    page,
    referenceNumber: envelope.referenceNumber,
    templateVariables: envelope.templateVariables,
    signers: envelope.signers,
    fields: envelope.fields,
    blank: options?.blank,
  });

  // Exact table box matching TabularSheetPreview.tsx: x=54..740 (w=686), y=142..898 (h=756)
  const leftEdge = 54;
  const rightEdge = 740;
  const contentW = rightEdge - leftEdge; // 686
  const tableTop = 142;
  const tableBottom = 898;
  const labelColW = 153;
  const labelSplitX = rightEdge - labelColW; // 587
  const sigValLeftX = labelSplitX - 177; // 410
  const dateLblLeftX = sigValLeftX - 132; // 278

  // 1. Official Top-Right Company Logo («ترميم للتنمية» — clean edge-to-edge cropped asset)
  try {
    const logoImg = await loadImage(OFFICIAL_TARMEEM_LOGO_URL);
    const maxW = 154;
    const maxH = 102;
    const ratio = Math.min(maxW / logoImg.naturalWidth, maxH / logoImg.naturalHeight);
    const drawW = logoImg.naturalWidth * ratio;
    const drawH = logoImg.naturalHeight * ratio;
    const drawX = rightEdge - drawW;
    const drawY = 26 + (maxH - drawH) / 2;
    ctx.drawImage(logoImg, drawX, drawY, drawW, drawH);
  } catch {
    ctx.direction = 'rtl';
    ctx.textAlign = 'right';
    ctx.fillStyle = '#332C54';
    ctx.font = '700 18px "IBM Plex Sans Arabic", sans-serif';
    ctx.fillText('ترميم للتنمية', rightEdge, 88);
    ctx.fillStyle = '#4B7F71';
    ctx.font = '500 11px "IBM Plex Sans Arabic", sans-serif';
    ctx.fillText('ترميم المكان لتنمية الإنسان', rightEdge, 108);
  }

  // 2. Top-Left Header Request Reference Number (opposite logo, omitted on blank printable copies)
  if (vm.refNumber) {
    ctx.save();
    ctx.direction = 'ltr';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#000000';
    ctx.font = '600 13.5px "IBM Plex Mono", "IBM Plex Sans Arabic", monospace';
    const refValWidth = ctx.measureText(vm.refNumber).width;
    ctx.fillText(vm.refNumber, leftEdge, 82);
    ctx.direction = 'rtl';
    ctx.textAlign = 'left';
    ctx.font = '700 14px "IBM Plex Sans Arabic", sans-serif';
    ctx.fillText('رقم الطلب:', leftEdge + refValWidth + 8, 82);
    ctx.restore();
  }

  // Helpers for exact Excel-faithful black borders & #BDD6EE blue bands
  const drawBlueBanner = (y: number, h: number, text: string, fontSize: number) => {
    ctx.fillStyle = '#BDD6EE';
    ctx.fillRect(leftEdge, y, contentW, h);
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(leftEdge, y + h);
    ctx.lineTo(rightEdge, y + h);
    ctx.stroke();

    ctx.direction = 'rtl';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#000000';
    ctx.font = `700 ${fontSize}px "IBM Plex Sans Arabic", sans-serif`;
    ctx.fillText(text, leftEdge + contentW / 2, y + h / 2 + fontSize * 0.34);
  };

  const drawKeyValRow = (
    y: number,
    h: number,
    label: string,
    value: string,
    opts?: { multiline?: boolean; maxLines?: number; boldValue?: boolean }
  ) => {
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(labelSplitX, y);
    ctx.lineTo(labelSplitX, y + h);
    ctx.moveTo(leftEdge, y + h);
    ctx.lineTo(rightEdge, y + h);
    ctx.stroke();

    ctx.direction = 'rtl';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#000000';
    ctx.font = '500 14.5px "IBM Plex Sans Arabic", sans-serif';
    ctx.fillText(label, labelSplitX + labelColW / 2, y + h / 2 + 5);

    if (value) {
      const valCenterX = leftEdge + (labelSplitX - leftEdge) / 2;
      ctx.font = `${opts?.boldValue ? '700' : '500'} 14.5px "IBM Plex Sans Arabic", sans-serif`;
      if (opts?.multiline) {
        ctx.font = '500 13.5px "IBM Plex Sans Arabic", sans-serif';
        drawWrappedTextClamped(
          ctx,
          value,
          valCenterX,
          y + 21,
          labelSplitX - leftEdge - 32,
          19,
          opts.maxLines || 3
        );
      } else {
        ctx.fillText(value, valCenterX, y + h / 2 + 5);
      }
    }
  };

  const drawFourCellSigDateRow = (y: number, h: number, boldBottomBorder: boolean) => {
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(labelSplitX, y);
    ctx.lineTo(labelSplitX, y + h);
    ctx.moveTo(sigValLeftX, y);
    ctx.lineTo(sigValLeftX, y + h);
    ctx.moveTo(dateLblLeftX, y);
    ctx.lineTo(dateLblLeftX, y + h);
    ctx.stroke();

    if (boldBottomBorder) {
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(leftEdge, y + h);
      ctx.lineTo(rightEdge, y + h);
      ctx.stroke();
    }

    ctx.direction = 'rtl';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#000000';
    ctx.font = '500 14.5px "IBM Plex Sans Arabic", sans-serif';
    ctx.fillText('التوقيع', labelSplitX + labelColW / 2, y + h / 2 + 5);
    ctx.fillText('التاريخ', dateLblLeftX + (sigValLeftX - dateLblLeftX) / 2, y + h / 2 + 5);
  };

  // Row 1 & Row 2: Main Title + بيانات الجهة
  drawBlueBanner(142, 36, vm.title, 18);
  drawBlueBanner(178, 30, 'بيانات الجهة', 15.5);

  // Rows 3..8: Request Entity Fields + مدير القسم
  drawKeyValRow(208, 36, 'الإدارة', vm.department);
  drawKeyValRow(244, 34, 'نوع الالتزام', vm.commitmentType);
  drawKeyValRow(278, 34, 'المبلغ', vm.amountDisplay);
  drawKeyValRow(312, 38, 'اسم الجهة', vm.entityName);
  drawKeyValRow(350, 58, 'المبررات', vm.justifications, { multiline: true, maxLines: 3 });
  drawKeyValRow(408, 36, 'مدير القسم', vm.deptManagerName);

  // Row 9: Signer #1 Signature & Date 4-cell row (y=444..494)
  drawFourCellSigDateRow(444, 50, true);

  // Row 10: المدير المالي ( الأداء المالي )
  drawBlueBanner(494, 34, 'المدير المالي ( الأداء المالي )', 15.5);

  // Row 11: توصيات + Budget Yes/No Checkboxes (y=528..600)
  const recY = 528;
  const recH = 72;
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(labelSplitX, recY);
  ctx.lineTo(labelSplitX, recY + recH);
  ctx.moveTo(leftEdge, recY + recH);
  ctx.lineTo(rightEdge, recY + recH);
  ctx.stroke();

  ctx.direction = 'rtl';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#000000';
  ctx.font = '500 14.5px "IBM Plex Sans Arabic", sans-serif';
  ctx.fillText('توصيات', labelSplitX + labelColW / 2, recY + recH / 2 + 5);

  // Budget Question + نعم [☐] + لا [☐] arranged RTL cleanly inside x=54..587
  const qBaseY = vm.financeRecommendations ? recY + 28 : recY + 41;
  ctx.textAlign = 'right';
  ctx.font = '500 14.5px "IBM Plex Sans Arabic", sans-serif';
  ctx.fillText('هل البند مدرج بالموازنة التقديرية', labelSplitX - 24, qBaseY);

  const drawExcelCheckbox = (boxX: number, boxY: number, checked: boolean) => {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(boxX, boxY, 26, 22);
    ctx.strokeStyle = '#42719B';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(boxX, boxY, 26, 22);
    if (checked) {
      ctx.fillStyle = '#000000';
      ctx.font = '700 15px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('✓', boxX + 13, boxY + 16);
    }
  };

  // نعم + checkbox
  ctx.textAlign = 'right';
  ctx.fillStyle = '#000000';
  ctx.font = '500 14.5px "IBM Plex Sans Arabic", sans-serif';
  ctx.fillText('نعم', 318, qBaseY);
  drawExcelCheckbox(258, qBaseY - 16, vm.inBudget === 'نعم');

  // لا + checkbox
  ctx.textAlign = 'right';
  ctx.fillStyle = '#000000';
  ctx.font = '500 14.5px "IBM Plex Sans Arabic", sans-serif';
  ctx.fillText('لا', 228, qBaseY);
  drawExcelCheckbox(178, qBaseY - 16, vm.inBudget === 'لا');

  if (vm.financeRecommendations) {
    ctx.direction = 'rtl';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#000000';
    ctx.font = '400 12.5px "IBM Plex Sans Arabic", sans-serif';
    drawWrappedTextClamped(
      ctx,
      vm.financeRecommendations,
      leftEdge + (labelSplitX - leftEdge) / 2,
      recY + 50,
      labelSplitX - leftEdge - 36,
      16,
      2
    );
  }

  // Row 12: الاسم (Finance Manager) (y=600..638)
  drawKeyValRow(600, 38, 'الاسم', vm.financeManagerName);

  // Row 13: Signer #2 Signature & Date 4-cell row (y=638..688)
  drawFourCellSigDateRow(638, 50, true);

  // Row 14: الرئيس التنفيذي (y=688..722)
  drawBlueBanner(688, 34, 'الرئيس التنفيذي', 15.5);

  // Row 15: القرار (y=722..810)
  const decY = 722;
  const decH = 88;
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(labelSplitX, decY);
  ctx.lineTo(labelSplitX, decY + decH);
  ctx.moveTo(leftEdge, decY + decH);
  ctx.lineTo(rightEdge, decY + decH);
  ctx.stroke();

  ctx.direction = 'rtl';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#000000';
  ctx.font = '500 14.5px "IBM Plex Sans Arabic", sans-serif';
  ctx.fillText('القرار', labelSplitX + labelColW / 2, decY + decH / 2 + 5);

  const decCenterX = leftEdge + (labelSplitX - leftEdge) / 2;
  if (vm.ceoDecision) {
    ctx.font = '700 15px "IBM Plex Sans Arabic", sans-serif';
    ctx.fillText(vm.ceoDecision, decCenterX, vm.ceoNotes ? decY + 36 : decY + decH / 2 + 5);
  }
  if (vm.ceoNotes) {
    ctx.font = '400 13px "IBM Plex Sans Arabic", sans-serif';
    drawWrappedTextClamped(
      ctx,
      vm.ceoNotes,
      decCenterX,
      vm.ceoDecision ? decY + 58 : decY + 34,
      labelSplitX - leftEdge - 36,
      18,
      2
    );
  }

  // Row 16: الاسم (CEO) (y=810..848)
  drawKeyValRow(810, 38, 'الاسم', vm.ceoName);

  // Row 17: Signer #3 Signature & Date 4-cell row (y=848..898)
  drawFourCellSigDateRow(848, 50, false);

  // Crisp 2px outer black frame enclosing the entire table
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = 2;
  ctx.strokeRect(leftEdge, tableTop, contentW, tableBottom - tableTop);

  // Footer Distribution Notes directly below table (right-aligned, NO horizontal rule)
  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.fillStyle = '#000000';
  ctx.font = '700 13.5px "IBM Plex Sans Arabic", sans-serif';
  ctx.fillText('الأصل :', rightEdge - 6, tableBottom + 24);
  ctx.fillText('صورة :', rightEdge - 6, tableBottom + 48);
  ctx.font = '500 13.5px "IBM Plex Sans Arabic", sans-serif';
  ctx.fillText(vm.origCopy, rightEdge - 78, tableBottom + 24);
  ctx.fillText(vm.ccCopy, rightEdge - 78, tableBottom + 48);
}

/**
 * Draws a generic official RTL tabular sheet layout for ANY imported Google Sheet CSV
 * (`formKind: 'sheet_grid'`) with structured key-value rows and a 3-column approval signature grid.
 */
function drawTabularSheetGridPage(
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
  const defs = snap.fieldDefinitions || [];
  const marginX = 44;
  const contentW = width - marginX * 2;
  const rightEdge = width - marginX;
  const leftEdge = marginX;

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
  ctx.fillText('نموذج إلكتروني معتمد — منصة وثّق', rightEdge, 70);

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

  // Structured Sheet Table (y=132..790)
  const tableTop = 132;
  const maxTableBottom = 790;
  const labelW = 195;
  const splitX = rightEdge - labelW;

  // Table header strip
  ctx.fillStyle = 'rgba(15,118,110,0.09)';
  ctx.fillRect(leftEdge, tableTop, contentW, 30);
  ctx.strokeStyle = '#94A3B8';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(leftEdge, tableTop + 30);
  ctx.lineTo(rightEdge, tableTop + 30);
  ctx.stroke();

  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.fillStyle = '#0F766E';
  ctx.font = '700 12.5px "IBM Plex Sans Arabic", sans-serif';
  ctx.fillText('بيانات النموذج وتفاصيل الطلب', rightEdge - 12, tableTop + 20);

  let curY = tableTop + 30;
  const visibleDefs = defs.slice(0, 16);
  const availH = maxTableBottom - curY;
  const baseRowH = visibleDefs.length > 0 ? Math.min(46, Math.max(30, Math.floor(availH / visibleDefs.length))) : 40;

  for (let i = 0; i < visibleDefs.length; i++) {
    const def = visibleDefs[i];
    const isLong = def.inputType === 'textarea';
    const remainingRows = visibleDefs.length - i;
    const rowH = Math.min(
      isLong ? Math.max(baseRowH, 68) : baseRowH,
      Math.max(28, Math.floor((maxTableBottom - curY) / remainingRows))
    );
    if (curY + rowH > maxTableBottom + 2) break;

    const rawVal = stripTemplatePlaceholder(vars[def.key] ?? def.defaultValue ?? '');
    const displayVal = rawVal
      ? def.suffix && !rawVal.includes(def.suffix) && !rawVal.includes('ر.س')
        ? `${rawVal} ${def.suffix}`
        : rawVal
      : '';

    ctx.fillStyle = '#F8FAFC';
    ctx.fillRect(splitX, curY, labelW, rowH);
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(splitX, curY);
    ctx.lineTo(splitX, curY + rowH);
    if (i < visibleDefs.length - 1) {
      ctx.moveTo(leftEdge, curY + rowH);
      ctx.lineTo(rightEdge, curY + rowH);
    }
    ctx.stroke();

    ctx.direction = 'rtl';
    ctx.textAlign = 'right';
    ctx.fillStyle = '#1E293B';
    ctx.font = '700 11.5px "IBM Plex Sans Arabic", sans-serif';
    ctx.fillText(def.label.slice(0, 32), rightEdge - 10, isLong ? curY + 20 : curY + rowH / 2 + 4);

    ctx.fillStyle = '#0F172A';
    ctx.font = '500 12px "IBM Plex Sans Arabic", sans-serif';
    if (isLong) {
      drawWrappedTextClamped(ctx, displayVal, splitX - 10, curY + 20, contentW - labelW - 20, 17, 3);
    } else {
      ctx.fillText(displayVal.slice(0, 72), splitX - 10, curY + rowH / 2 + 4);
    }

    curY += rowH;
  }

  ctx.strokeStyle = '#94A3B8';
  ctx.lineWidth = 1;
  ctx.strokeRect(leftEdge, tableTop, contentW, Math.max(80, curY - tableTop));

  // Bottom 3-Column Approval & Signatures Box (y=808..1005)
  const sigBoxY = 808;
  const sigBoxH = 196;
  ctx.fillStyle = '#F1F5F9';
  ctx.fillRect(leftEdge, sigBoxY, contentW, 30);
  ctx.strokeStyle = '#94A3B8';
  ctx.beginPath();
  ctx.moveTo(leftEdge, sigBoxY + 30);
  ctx.lineTo(rightEdge, sigBoxY + 30);
  ctx.stroke();

  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.fillStyle = '#0F172A';
  ctx.font = '700 12.5px "IBM Plex Sans Arabic", sans-serif';
  ctx.fillText('الاعتمادات والتوقيعات الرسمية', rightEdge - 12, sigBoxY + 20);

  const orderedSigners = envelope.signers
    .filter((s) => s.role === 'signer')
    .sort((a, b) => a.order - b.order);
  const colCount = Math.max(1, Math.min(3, orderedSigners.length || 3));
  const colW = contentW / colCount;

  for (let c = 0; c < colCount; c++) {
    // RTL column order: signer #1 on rightmost column
    const colRight = rightEdge - c * colW;
    const colLeft = colRight - colW;
    if (c > 0) {
      ctx.strokeStyle = '#CBD5E1';
      ctx.beginPath();
      ctx.moveTo(colRight, sigBoxY + 30);
      ctx.lineTo(colRight, sigBoxY + sigBoxH);
      ctx.stroke();
    }
    const signer = orderedSigners[c];
    const title = signer ? signer.roleTitle || `الطرف #${c + 1}` : `المعتمد #${c + 1}`;
    const name = signer ? signer.name : cfg?.defaultSignersMeta[c]?.defaultName || '';
    ctx.direction = 'rtl';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#0F172A';
    ctx.font = '700 11px "IBM Plex Sans Arabic", sans-serif';
    ctx.fillText(title, (colLeft + colRight) / 2, sigBoxY + 50);
    if (name) {
      ctx.fillStyle = '#475569';
      ctx.font = '500 10.5px "IBM Plex Sans Arabic", sans-serif';
      ctx.fillText(name, (colLeft + colRight) / 2, sigBoxY + 67);
    }
  }

  ctx.strokeStyle = '#94A3B8';
  ctx.strokeRect(leftEdge, sigBoxY, contentW, sigBoxH);

  // Footer distribution strip
  const footY = height - 92;
  ctx.strokeStyle = '#CBD5E1';
  ctx.beginPath();
  ctx.moveTo(leftEdge, footY);
  ctx.lineTo(rightEdge, footY);
  ctx.stroke();

  const origText = (cfg?.originalCopyLabel || 'الإدارة المختصة').replace(/^الأصل\s*:?\s*/, '');
  const ccText = (cfg?.ccCopyLabel || 'صاحب الطلب').replace(/^صورة\s*:?\s*/, '');
  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.fillStyle = '#0F172A';
  ctx.font = '700 11px "IBM Plex Sans Arabic", sans-serif';
  ctx.fillText(`الأصل : ${origText}`, rightEdge, footY + 24);
  ctx.fillText(`صورة : ${ccText}`, rightEdge, footY + 44);
}

/**
 * Renders a single DocumentPage + all its signed fields + either discreet reference number
 * (`clean_signed`) or full QR Verification stamp (`full_with_report`) to PNG.
 */
export async function renderPageWithSignaturesToPng(
  page: DocumentPage,
  fields: SignatureField[],
  envelope: Envelope,
  options: {
    qrDataUrl?: string;
    mode: 'clean_signed' | 'full_with_report';
  }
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

  const isFinCommitment = isFinancialCommitmentPage(page, envelope.title);
  const isTabular = isTabularEnvelopePage(page, undefined, envelope.title);

  if (page.imageUrl) {
    try {
      const bg = await loadImage(page.imageUrl);
      ctx.drawImage(bg, 0, 0, width, height);
    } catch {
      // keep crisp white fallback
    }
  } else if (isTabular) {
    if (!isFinCommitment && page.templateSnapshot?.tabularConfig?.formKind === 'sheet_grid') {
      drawTabularSheetGridPage(ctx, width, height, page, envelope);
    } else {
      await drawTabularFinancialCommitmentPage(ctx, width, height, page, envelope);
    }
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
    const rect = resolveFinancialCommitmentFieldRect(field, isFinCommitment, envelope.signers);
    const fx = (rect.x / 100) * width;
    const fy = (rect.y / 100) * height;
    const fw = (rect.width / 100) * width;
    const fh = (rect.height / 100) * height;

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

        const effectiveCaptionSettings =
          isFinCommitment && field.captionSettings === undefined
            ? { enabled: false, showName: false, showDate: false, showTime: false }
            : field.captionSettings;

        if (field.signedAt) {
          const caption = buildSignatureCaptionText({
            settings: effectiveCaptionSettings,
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
      ctx.direction = field.type === 'date' ? 'ltr' : 'rtl';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#000000';
      ctx.font =
        field.type === 'date'
          ? '600 13px "IBM Plex Mono", "IBM Plex Sans Arabic", sans-serif'
          : '600 13px "IBM Plex Sans Arabic", sans-serif';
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

  // Legacy Financial Commitment envelopes (e.g. DOC-2026-6810) created without explicit date fields:
  // populate the official التاريخ cell automatically for signers who already signed.
  if (isFinCommitment && page.pageNumber === 1) {
    for (const signer of envelope.signers) {
      if (signer.role !== 'signer' || signer.status !== 'signed' || !signer.signedAt) continue;
      if (signer.order < 1 || signer.order > 3) continue;
      const hasDateField = pageFields.some(
        (f) => f.signerId === signer.id && f.type === 'date'
      );
      if (hasDateField) continue;
      const dateSlot = FINANCIAL_COMMITMENT_DEFAULT_PLACEMENTS.find(
        (p) => p.signerOrder === signer.order && p.type === 'date'
      );
      if (!dateSlot) continue;
      const dx = (dateSlot.x / 100) * width;
      const dy = (dateSlot.y / 100) * height;
      const dw = (dateSlot.width / 100) * width;
      const dh = (dateSlot.height / 100) * height;
      ctx.direction = 'ltr';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#000000';
      ctx.font = '600 13px "IBM Plex Mono", "IBM Plex Sans Arabic", sans-serif';
      ctx.fillText(formatGregorianDate(signer.signedAt), dx + dw / 2, dy + dh / 2 + 5);
    }
  }

  // Footer stamp: in `clean_signed` mode print ONLY a discreet reference number for easy lookup;
  // in `full_with_report` mode print the full QR verification badge.
  if (options.mode === 'clean_signed') {
    ctx.save();
    ctx.direction = 'ltr';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#64748B';
    ctx.font = '600 9.5px "IBM Plex Mono", monospace';
    ctx.fillText(`REF: ${envelope.referenceNumber}`, 44, height - 18);
    ctx.restore();
  } else if (options.qrDataUrl) {
    try {
      const qrImg = await loadImage(options.qrDataUrl);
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

function triggerPdfDownload(pdfBytes: Uint8Array, fileName: string): void {
  const blob = new Blob([pdfBytes as unknown as BlobPart], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

async function buildSinglePdfVariantBytes(
  envelope: Envelope,
  mode: 'clean_signed' | 'full_with_report',
  qrDataUrl?: string
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();

  for (const page of envelope.pages) {
    const rendered = await renderPageWithSignaturesToPng(page, envelope.fields, envelope, {
      qrDataUrl: mode === 'full_with_report' ? qrDataUrl : undefined,
      mode,
    });
    const embedded = await pdfDoc.embedPng(rendered.pngBytes);
    const pdfPage = pdfDoc.addPage([rendered.width * 0.75, rendered.height * 0.75]);
    pdfPage.drawImage(embedded, {
      x: 0,
      y: 0,
      width: rendered.width * 0.75,
      height: rendered.height * 0.75,
    });
  }

  if (mode === 'full_with_report') {
    const cert = await renderAuditCertificatePng(envelope, qrDataUrl);
    const certImg = await pdfDoc.embedPng(cert.pngBytes);
    const certPage = pdfDoc.addPage([cert.width * 0.75, cert.height * 0.75]);
    certPage.drawImage(certImg, {
      x: 0,
      y: 0,
      width: cert.width * 0.75,
      height: cert.height * 0.75,
    });
  }

  return pdfDoc.save();
}

/**
 * Exports real signed PDF file(s):
 * - `'clean_signed'`: ONLY the document/form with signatures + discreet reference number (no report page)
 * - `'full_with_report'`: document pages + QR verification stamp + full Audit Trail Certificate Report
 * - `'both'`: downloads BOTH separate PDF files sequentially
 */
export async function exportSignedEnvelopePdf(
  envelope: Envelope,
  variant: PdfExportVariant = 'full_with_report'
): Promise<void> {
  let qrDataUrl: string | undefined;
  if (variant !== 'clean_signed') {
    try {
      qrDataUrl = await generateVerificationQrDataUrl(
        envelope.verificationCode || envelope.referenceNumber
      );
    } catch {
      qrDataUrl = undefined;
    }
  }

  if (variant === 'clean_signed' || variant === 'both') {
    const cleanBytes = await buildSinglePdfVariantBytes(envelope, 'clean_signed');
    triggerPdfDownload(cleanBytes, buildPdfExportFilename(envelope, 'clean_signed'));
  }

  if (variant === 'full_with_report' || variant === 'both') {
    if (variant === 'both') {
      await new Promise((resolve) => setTimeout(resolve, 350));
    }
    const fullBytes = await buildSinglePdfVariantBytes(envelope, 'full_with_report', qrDataUrl);
    triggerPdfDownload(fullBytes, buildPdfExportFilename(envelope, 'full_with_report'));
  }
}

/**
 * Generates and downloads a clean, completely blank printable A4 PDF of the official
 * Tarmeem Financial Commitment form (empty input cells, unchecked checkboxes, empty
 * signature & date slots, no request reference number) for manual handwriting/printing.
 */
export async function exportBlankFinancialCommitmentPdf(
  source?: { template?: WordTemplate; page?: DocumentPage }
): Promise<void> {
  const page: DocumentPage =
    source?.page ||
    (source?.template
      ? buildTemplatePage(source.template, {})
      : {
          pageNumber: 1,
          width: 794,
          height: 1123,
          templateSnapshot: {
            title: 'نموذج طلب الموافقة على التزام مالي',
            refCode: 'FRM-FIN-019',
            companyName: 'ترميم للتنمية',
            dateLabel: '',
            paragraphs: [],
            layoutType: 'tabular',
            tabularConfig: {
              formKind: 'financial_commitment',
              originalCopyLabel: 'الإدارة المالية',
              ccCopyLabel: 'صاحب الطلب',
              defaultSignersMeta: [
                { order: 1, sectionTitle: 'مدير القسم', defaultName: '', roleTitle: 'مدير القسم' },
                {
                  order: 2,
                  sectionTitle: 'المدير المالي ( الأداء المالي )',
                  defaultName: 'سلمان رده المالكي',
                  roleTitle: 'المدير المالي (الأداء المالي)',
                },
                {
                  order: 3,
                  sectionTitle: 'الرئيس التنفيذي',
                  defaultName: 'د. عبدالله بن علي آل دربه',
                  roleTitle: 'الرئيس التنفيذي',
                },
              ],
              defaultFieldPlacements: FINANCIAL_COMMITMENT_DEFAULT_PLACEMENTS,
            },
          },
        });

  const scale = 2;
  const width = page.width || 794;
  const height = page.height || 1123;
  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas context unavailable');

  ctx.scale(scale, scale);
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);

  await drawTabularFinancialCommitmentPage(
    ctx,
    width,
    height,
    page,
    { referenceNumber: '', templateVariables: {}, signers: [], fields: [] },
    { blank: true }
  );

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('Failed to render blank PNG');
  const pngBytes = new Uint8Array(await blob.arrayBuffer());

  const pdfDoc = await PDFDocument.create();
  const embedded = await pdfDoc.embedPng(pngBytes);
  const pdfPage = pdfDoc.addPage([width * 0.75, height * 0.75]);
  pdfPage.drawImage(embedded, {
    x: 0,
    y: 0,
    width: width * 0.75,
    height: height * 0.75,
  });
  const pdfBytes = await pdfDoc.save();
  triggerPdfDownload(pdfBytes, 'نموذج-طلب-الموافقة-على-التزام-مالي-فارغ.pdf');
}

/**
 * Prints ONLY the official Tarmeem Financial Commitment form via an isolated hidden iframe
 * so users get crisp vector Arabic text & searchable "Save as PDF" output with zero app chrome.
 */
export async function printFinancialCommitmentEnvelope(
  envelope: Envelope,
  options?: { blank?: boolean }
): Promise<void> {
  const firstPage = envelope.pages[0];
  const vm = extractFinancialCommitmentViewModel({
    page: firstPage,
    referenceNumber: envelope.referenceNumber,
    templateVariables: envelope.templateVariables,
    signers: envelope.signers,
    fields: envelope.fields,
    blank: options?.blank,
  });

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const absoluteLogoUrl = origin
    ? `${origin}${OFFICIAL_TARMEEM_LOGO_URL}`
    : OFFICIAL_TARMEEM_LOGO_URL;

  const html = buildFinancialCommitmentPrintHtml(vm, { logoSrc: absoluteLogoUrl });

  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.setAttribute('data-testid', 'vector-print-iframe');
  frame.style.position = 'fixed';
  frame.style.right = '0';
  frame.style.bottom = '0';
  frame.style.width = '0';
  frame.style.height = '0';
  frame.style.border = '0';
  frame.style.visibility = 'hidden';
  document.body.appendChild(frame);

  const doc = frame.contentDocument;
  const win = frame.contentWindow;
  if (!doc || !win) {
    frame.remove();
    return;
  }

  // Copy font stylesheet links from main document so IBM Plex Sans Arabic loads crisply
  const fontLinks = Array.from(
    document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')
  )
    .map((link) => link.outerHTML)
    .join('');

  const finalHtml = fontLinks ? html.replace('</head>', `${fontLinks}</head>`) : html;

  doc.open();
  doc.write(finalHtml);
  doc.close();

  const imgWaits: Promise<void>[] = Array.from(doc.images).map((img) =>
    img.complete
      ? Promise.resolve()
      : new Promise<void>((resolve) => {
          img.onload = () => resolve();
          img.onerror = () => resolve();
        })
  );
  if (doc.fonts && doc.fonts.ready) {
    imgWaits.push(doc.fonts.ready.then(() => undefined));
  }

  await Promise.all(imgWaits);

  const cleanup = () => {
    if (frame.parentNode) {
      frame.parentNode.removeChild(frame);
    }
  };

  win.onafterprint = cleanup;
  setTimeout(cleanup, 120_000);
  setTimeout(() => {
    win.focus();
    win.print();
  }, 60);
}
