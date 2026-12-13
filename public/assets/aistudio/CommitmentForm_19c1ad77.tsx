/**
 * CommitmentForm.tsx
 * قالب "نموذج طلب الموافقة على إلتزام مالي" — مكوّن React جاهز (A4، RTL).
 *
 * - التنسيق مضمّن داخل الملف (لا يحتاج Tailwind ولا ملف CSS خارجي).
 * - الشعار: مرّر logoSrc (الافتراضي '/logo.jpg' — ضع الصورة في مجلد public).
 * - التواقيع: المنصة تضعها هي في الخانات الثلاث عبر signatures أو renderSignature.
 *
 * مثال:
 *   <CommitmentForm
 *     data={{ department:'إدارة المشاريع', amount:'45,000 ريال', budgetIncluded:'yes' }}
 *     signatures={{ ceo: signatureDataUrl }}          // نص (رابط صورة / data URL) أو أي عنصر React
 *   />
 */
import React, { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';

// آمن مع الـ SSR (على السيرفر لا يوجد window فنستخدم useEffect)
const useIsoLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

/* ------------------------------------------------------------------ */
/* الأنواع                                                              */
/* ------------------------------------------------------------------ */
export type SignatureSlotId = 'deptManager' | 'financeManager' | 'ceo';

export interface CommitmentFormData {
  refNumber?: string;            // رقم الطلب (اختياري — يظهر فقط إذا عُبّئ)
  // --- بيانات الجهة ---
  department?: string;           // الإدارة
  commitmentType?: string;       // نوع الإلتزام (الافتراضي: مالى)
  amount?: string;               // المبلغ
  entityName?: string;           // اسم الجهة
  justification?: string;        // المبررات (متعدد الأسطر)
  deptManagerName?: string;      // مدير القسم
  deptManagerDate?: string;      // تاريخ توقيع مدير القسم
  // --- المدير المالي ---
  budgetIncluded?: 'yes' | 'no' | null;  // هل البند مدرجة بالموزانة التقديرية
  financeManagerName?: string;   // الافتراضي: سلمان رده المالكي
  financeManagerDate?: string;
  // --- الرئيس التنفيذي ---
  decision?: string;             // القرار (متعدد الأسطر)
  ceoName?: string;              // الافتراضي: د. عبدالله بن علي آل دربه
  ceoDate?: string;
  // --- أسفل النموذج ---
  copyOriginal?: string;         // الأصل (الافتراضي: الإدارة المالية)
  copyTo?: string;               // صورة (الافتراضي: صاحب الطلب)
}

export const SIGNATURE_SLOTS: { id: SignatureSlotId; label: string }[] = [
  { id: 'deptManager', label: 'توقيع مدير القسم' },
  { id: 'financeManager', label: 'توقيع المدير المالي' },
  { id: 'ceo', label: 'توقيع الرئيس التنفيذي' },
];

export const DEFAULTS = {
  commitmentType: 'مالى',
  financeManagerName: 'سلمان رده المالكي',
  ceoName: 'د. عبدالله بن علي آل دربه',
  copyOriginal: 'الإدارة المالية',
  copyTo: 'صاحب الطلب',
} as const;

export interface CommitmentFormProps {
  data?: CommitmentFormData;
  /** محتوى كل خانة توقيع: نص (رابط صورة أو data URL) أو أي عنصر React. */
  signatures?: Partial<Record<SignatureSlotId, React.ReactNode>>;
  /** بديل عن signatures: دالة تُرجع محتوى الخانة (مثلاً لوحة توقيع). */
  renderSignature?: (slot: SignatureSlotId) => React.ReactNode;
  logoSrc?: string;
  theme?: 'classic' | 'brand';       // classic = ألوان الأصل، brand = ألوان الشعار
  showHints?: boolean;               // يُظهر مربعات "توقيع هنا" (للتجربة فقط)
  fit?: boolean;                     // يصغّر النموذج ليناسب عرض الحاوية (الجوال)
  className?: string;
  style?: React.CSSProperties;
}

/* ------------------------------------------------------------------ */
/* التنسيق (مصدر واحد مشترك مع نسخة HTML)                                */
/* ------------------------------------------------------------------ */
const CSS = `
/* ============================================================
   قالب: نموذج طلب الموافقة على إلتزام مالي  (A4 عمودي، RTL)
   كل القواعد مسبوقة بـ .cf-form حتى لا تتعارض مع تنسيق موقعك.
   لتغيير الألوان عدّل المتغيرات (--cf-*) فقط.
   ============================================================ */
.cf-form{
  --cf-font:'Tajawal','Segoe UI',Tahoma,'Noto Sans Arabic','Noto Naskh Arabic',Arial,sans-serif;
  --cf-ink:#14171c;
  --cf-line:#222831;
  --cf-title-bg:#BDD6EE;   /* لون الأصل */
  --cf-title-ink:#0b0f14;
  --cf-band-bg:#BDD6EE;
  --cf-band-ink:#0b0f14;
  --cf-label-bg:#F5F8FC;
  --cf-hint:#9aa3ad;
  --cf-sign-h:18mm;        /* ارتفاع خانة التوقيع */
  --cf-area-h:20mm;        /* ارتفاع المبررات / القرار */

  box-sizing:border-box;
  width:210mm;
  min-height:296mm;
  margin:0 auto;
  padding:10mm 16mm;
  background:#fff;
  color:var(--cf-ink);
  font-family:var(--cf-font);
  font-size:11.5pt;
  line-height:1.5;
  direction:rtl;
  text-align:right;
  -webkit-print-color-adjust:exact;
  print-color-adjust:exact;
}
.cf-form *,.cf-form *::before,.cf-form *::after{box-sizing:border-box}

/* ثيم بألوان الشعار: data-theme="brand" */
.cf-form[data-theme="brand"]{
  --cf-title-bg:#403061;
  --cf-title-ink:#ffffff;
  --cf-band-bg:#DCEBE4;
  --cf-band-ink:#2f2348;
  --cf-label-bg:#F6F4FA;
  --cf-line:#3a2f55;
}

/* ---------- الترويسة ---------- */
.cf-head{display:flex;align-items:center;justify-content:space-between;height:21mm;margin-bottom:3mm}
.cf-logo{display:block;height:19mm;width:auto}
.cf-ref{font-size:10.5pt;font-weight:500;direction:rtl}
.cf-ref::before{content:"رقم الطلب: ";font-weight:700}
.cf-ref:empty{display:none}

/* ---------- الجدول ---------- */
.cf-table{width:100%;border-collapse:collapse;table-layout:fixed;border:1.6px solid var(--cf-line)}
.cf-table col.c-label{width:21%}
.cf-table col.c-sign{width:37%}
.cf-table col.c-dlabel{width:14%}
.cf-table col.c-date{width:28%}
.cf-table th,.cf-table td{border:1px solid var(--cf-line);padding:1mm 3mm;vertical-align:middle;font-size:11.5pt;font-weight:400}

.cf-title td{background:var(--cf-title-bg);color:var(--cf-title-ink);text-align:center;font-weight:700;font-size:15pt;height:11mm;border-bottom:1.6px solid var(--cf-line)}
.cf-band td{background:var(--cf-band-bg);color:var(--cf-band-ink);text-align:center;font-weight:700;font-size:12.5pt;height:9mm;border-top:1.6px solid var(--cf-line)}

.cf-label{background:var(--cf-label-bg);text-align:center;font-weight:500;white-space:nowrap}
.cf-value{text-align:center;overflow-wrap:anywhere}

.cf-r-field th,.cf-r-field td{height:10mm}
.cf-r-area th,.cf-r-area td{height:var(--cf-area-h)}
.cf-r-area td.cf-text{vertical-align:top;padding-top:2.5mm;text-align:start;white-space:pre-wrap;overflow-wrap:anywhere}
.cf-r-reco th,.cf-r-reco td{height:13mm}
.cf-r-sign th,.cf-r-sign td{height:var(--cf-sign-h)}

/* ---------- نعم / لا ---------- */
.cf-reco{display:flex;align-items:center;flex-wrap:wrap;gap:3mm 9mm;padding:0 2mm}
.cf-q{font-weight:500}
.cf-choice{display:inline-flex;align-items:center;gap:2.5mm;font-weight:500}
.cf-box{position:relative;display:inline-block;width:6mm;height:6mm;border:1.2px solid var(--cf-line);background:#fff;border-radius:1px}
.cf-box.is-checked::after{content:"";position:absolute;left:1.7mm;top:.2mm;width:1.9mm;height:3.7mm;border:solid var(--cf-line);border-width:0 .6mm .6mm 0;transform:rotate(45deg)}

/* ---------- خانات التوقيع (المنصة تضع توقيعها هنا) ---------- */
.cf-sign-cell{padding:0 !important}
.cf-sign-slot{position:relative;width:100%;height:var(--cf-sign-h)}
.cf-sign-slot>img,.cf-sign-slot>svg,.cf-sign-slot>canvas{position:absolute;inset:1.5mm;width:calc(100% - 3mm);height:calc(100% - 3mm);object-fit:contain}
/* تلميح اختياري للتجربة فقط: أضف data-hints على النموذج */
.cf-form[data-hints] .cf-sign-slot:empty::before{content:attr(data-sign-label);position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:9pt;color:var(--cf-hint);border:1px dashed var(--cf-hint);margin:1.5mm}

/* ---------- الأصل / صورة ---------- */
.cf-copies{margin-top:3.5mm;padding-inline-start:2mm;font-size:10pt;line-height:1.7}
.cf-copies b{font-weight:700;margin-inline-end:3mm}

/* ---------- الطباعة ---------- */
@page{size:A4;margin:0}
@media print{
  .cf-form{margin:0;box-shadow:none !important}
  .cf-form[data-hints] .cf-sign-slot:empty::before{display:none}
  .cf-fit{height:auto !important;overflow:visible !important}
  .cf-fit .cf-form{transform:none !important}
}

`;

const FORM_WIDTH_PX = (210 / 25.4) * 96; // عرض A4 بالبكسل

/* ------------------------------------------------------------------ */
/* المكوّن                                                              */
/* ------------------------------------------------------------------ */
export const CommitmentForm = forwardRef<HTMLDivElement, CommitmentFormProps>(function CommitmentForm(
  { data = {}, signatures = {}, renderSignature, logoSrc = '/logo.jpg', theme = 'classic', showHints = false, fit = false, className, style },
  ref,
) {
  const formRef = useRef<HTMLDivElement>(null);
  useImperativeHandle(ref, () => formRef.current as HTMLDivElement);

  /* تصغير تلقائي للجوال */
  const wrapRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [formH, setFormH] = useState(0);
  useIsoLayoutEffect(() => {
    if (!fit) { setScale(1); return; }
    const wrap = wrapRef.current, form = formRef.current;
    if (!wrap || !form) return;
    const calc = () => { setScale(Math.min(1, wrap.clientWidth / FORM_WIDTH_PX)); setFormH(form.offsetHeight); };
    calc();
    const ro = new ResizeObserver(calc);
    ro.observe(wrap); ro.observe(form);
    return () => ro.disconnect();
  }, [fit]);

  const v = (k: keyof CommitmentFormData): string => (data[k] as string | undefined) ?? '';
  const withDefault = (k: keyof typeof DEFAULTS): string => (data[k] as string | undefined) ?? DEFAULTS[k];

  const slot = (id: SignatureSlotId, label: string) => {
    const content = renderSignature ? renderSignature(id) : signatures[id];
    return (
      <div className="cf-sign-slot" data-sign-slot={id} data-sign-label={label}>
        {typeof content === 'string' && content ? <img src={content} alt="توقيع" /> : content || null}
      </div>
    );
  };

  const box = (value: 'yes' | 'no') => {
    const on = data.budgetIncluded === value;
    return <span className={'cf-box' + (on ? ' is-checked' : '')} role="checkbox" aria-checked={on} data-choice="budgetIncluded" data-value={value} />;
  };

  const form = (
    <div
      ref={formRef}
      className={'cf-form' + (className ? ' ' + className : '')}
      id="commitment-form"
      dir="rtl"
      lang="ar"
      data-theme={theme}
      {...(showHints ? { 'data-hints': '' } : {})}
      style={fit && scale < 1 ? { ...style, transform: `scale(${scale})`, transformOrigin: 'top right' } : style}
    >
      <header className="cf-head">
        <img className="cf-logo" alt="ترميم للتنمية" src={logoSrc} />
        {data.refNumber ? <span className="cf-ref" data-field="refNumber">{data.refNumber}</span> : null}
      </header>

      <table className="cf-table">
        <colgroup><col className="c-label" /><col className="c-sign" /><col className="c-dlabel" /><col className="c-date" /></colgroup>
        <tbody>
          <tr className="cf-title"><td colSpan={4}>نموذج طلب الموافقة على إلتزام مالي</td></tr>

          {/* ===== بيانات الجهة ===== */}
          <tr className="cf-band"><td colSpan={4}>بيانات الجهة</td></tr>
          <tr className="cf-r-field"><th scope="row" className="cf-label">الإدارة</th><td colSpan={3} className="cf-value" data-field="department">{v('department')}</td></tr>
          <tr className="cf-r-field"><th scope="row" className="cf-label">نوع الإلتزام</th><td colSpan={3} className="cf-value" data-field="commitmentType">{withDefault('commitmentType')}</td></tr>
          <tr className="cf-r-field"><th scope="row" className="cf-label">المبلغ</th><td colSpan={3} className="cf-value" data-field="amount">{v('amount')}</td></tr>
          <tr className="cf-r-field"><th scope="row" className="cf-label">اسم الجهة</th><td colSpan={3} className="cf-value" data-field="entityName">{v('entityName')}</td></tr>
          <tr className="cf-r-area"><th scope="row" className="cf-label">المبررات</th><td colSpan={3} className="cf-text" data-field="justification">{v('justification')}</td></tr>
          <tr className="cf-r-field"><th scope="row" className="cf-label">مدير القسم</th><td colSpan={3} className="cf-value" data-field="deptManagerName">{v('deptManagerName')}</td></tr>
          <tr className="cf-r-sign">
            <th scope="row" className="cf-label">التوقيع</th>
            <td className="cf-sign-cell">{slot('deptManager', 'توقيع مدير القسم')}</td>
            <th className="cf-label">التاريخ</th>
            <td className="cf-value" data-field="deptManagerDate">{v('deptManagerDate')}</td>
          </tr>

          {/* ===== المدير المالي ===== */}
          <tr className="cf-band"><td colSpan={4}>المدير المالي ( الأداء المالى )</td></tr>
          <tr className="cf-r-reco">
            <th scope="row" className="cf-label">توصيات</th>
            <td colSpan={3}>
              <div className="cf-reco">
                <span className="cf-q">هل البند مدرجة بالموزانة التقديرية</span>
                <span className="cf-choice">نعم {box('yes')}</span>
                <span className="cf-choice">لا {box('no')}</span>
              </div>
            </td>
          </tr>
          <tr className="cf-r-field"><th scope="row" className="cf-label">الإسم</th><td colSpan={3} className="cf-value" data-field="financeManagerName">{withDefault('financeManagerName')}</td></tr>
          <tr className="cf-r-sign">
            <th scope="row" className="cf-label">التوقيع</th>
            <td className="cf-sign-cell">{slot('financeManager', 'توقيع المدير المالي')}</td>
            <th className="cf-label">التاريخ</th>
            <td className="cf-value" data-field="financeManagerDate">{v('financeManagerDate')}</td>
          </tr>

          {/* ===== الرئيس التنفيذي ===== */}
          <tr className="cf-band"><td colSpan={4}>الرئيس التنفيذي</td></tr>
          <tr className="cf-r-area"><th scope="row" className="cf-label">القرار</th><td colSpan={3} className="cf-text" data-field="decision">{v('decision')}</td></tr>
          <tr className="cf-r-field"><th scope="row" className="cf-label">الإسم</th><td colSpan={3} className="cf-value" data-field="ceoName">{withDefault('ceoName')}</td></tr>
          <tr className="cf-r-sign">
            <th scope="row" className="cf-label">التوقيع</th>
            <td className="cf-sign-cell">{slot('ceo', 'توقيع الرئيس التنفيذي')}</td>
            <th className="cf-label">التاريخ</th>
            <td className="cf-value" data-field="ceoDate">{v('ceoDate')}</td>
          </tr>
        </tbody>
      </table>

      <footer className="cf-copies">
        <div><b>الأصل :</b><span data-field="copyOriginal">{withDefault('copyOriginal')}</span></div>
        <div><b>صورة :</b><span data-field="copyTo">{withDefault('copyTo')}</span></div>
      </footer>
    </div>
  );

  return (
    <>
      <style>{CSS}</style>
      {fit ? (
        <div ref={wrapRef} className="cf-fit" style={{ width: '100%', overflow: 'hidden', height: scale < 1 && formH ? Math.ceil(formH * scale) : undefined }}>
          {form}
        </div>
      ) : form}
    </>
  );
});

export default CommitmentForm;

/* ------------------------------------------------------------------ */
/* أدوات مساعدة                                                         */
/* ------------------------------------------------------------------ */
export interface SignatureRect {
  id: SignatureSlotId;
  label: string;
  /** مليمتر، y من أعلى الصفحة */
  mm: { x: number; y: number; w: number; h: number };
  /** نقاط PDF، y من أسفل الصفحة (A4 = 595.28 × 841.89) */
  pt: { x: number; y: number; w: number; h: number };
}

/** إحداثيات خانات التوقيع الفعلية الآن (تتأثر بطول النصوص) — لوضع التوقيع فوق ملف PDF. */
export function getSignatureRects(formEl: HTMLElement): SignatureRect[] {
  const PAGE_H_PT = 841.89, PX_MM = 25.4 / 96, PX_PT = 72 / 96;
  const fr = formEl.getBoundingClientRect();
  const scale = fr.width / formEl.offsetWidth || 1;
  return Array.from(formEl.querySelectorAll<HTMLElement>('[data-sign-slot]')).map((el) => {
    const r = el.getBoundingClientRect();
    const x = (r.left - fr.left) / scale, y = (r.top - fr.top) / scale, w = r.width / scale, h = r.height / scale;
    const f = (n: number) => +n.toFixed(2);
    return {
      id: el.dataset.signSlot as SignatureSlotId,
      label: el.dataset.signLabel || '',
      mm: { x: f(x * PX_MM), y: f(y * PX_MM), w: f(w * PX_MM), h: f(h * PX_MM) },
      pt: { x: f(x * PX_PT), y: f(PAGE_H_PT - (y + h) * PX_PT), w: f(w * PX_PT), h: f(h * PX_PT) },
    };
  });
}

/**
 * يطبع النموذج وحده (بدون باقي صفحة الموقع) عبر إطار مخفي.
 * من نافذة الطباعة اختر "حفظ كـ PDF". مرّر formEl إن كان عندك أكثر من نموذج بالصفحة.
 */
export function printCommitmentForm(formEl?: HTMLElement | null): void {
  const form = formEl ?? document.getElementById('commitment-form');
  if (!form) return;
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
  document.body.appendChild(frame);
  const head = Array.from(document.querySelectorAll('style, link[rel="stylesheet"]')).map((n) => n.outerHTML).join('');
  const d = frame.contentDocument!, w = frame.contentWindow!;
  d.open();
  d.write(
    '<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8">' + head +
    '<style>html,body{margin:0;background:#fff}.cf-form{transform:none!important;margin:0!important;box-shadow:none!important}</style></head><body>' +
    form.outerHTML + '</body></html>',
  );
  d.close();
  const waits: Promise<unknown>[] = Array.from(d.images).map((i) => (i.complete ? Promise.resolve() : new Promise((r) => { i.onload = i.onerror = r; })));
  if (d.fonts && d.fonts.ready) waits.push(d.fonts.ready);
  Promise.all(waits).then(() => {
    setTimeout(() => { w.focus(); w.print(); }, 50);
    w.onafterprint = () => frame.remove();
    setTimeout(() => { if (frame.parentNode) frame.remove(); }, 120000);
  });
}
