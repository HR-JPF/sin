import type { DocumentPage, Signer } from '../types';
import { resolveTabularSignerName } from '../utils/workflow';

interface TabularSheetPreviewProps {
  page: DocumentPage;
  referenceNumber: string;
  templateVariables?: Record<string, string>;
  signers: Signer[];
  zoom: number;
}

export function TabularSheetPreview({
  page,
  referenceNumber,
  templateVariables = {},
  signers,
  zoom,
}: TabularSheetPreviewProps) {
  const snap = page.templateSnapshot;
  if (!snap) return null;

  const cfg = snap.tabularConfig;
  const pageW = page.width || 794;
  const pageH = page.height || 1123;

  if (cfg?.formKind === 'sheet_grid') {
    const defs = snap.fieldDefinitions || [];
    const orderedSigners = signers
      .filter((s) => s.role === 'signer')
      .sort((a, b) => a.order - b.order);
    const colCount = Math.max(1, Math.min(3, orderedSigners.length || 3));
    return (
      <div
        data-testid="tabular-sheet-preview"
        style={{
          width: `${pageW}px`,
          height: `${pageH}px`,
          transform: `scale(${zoom})`,
          transformOrigin: 'top right',
        }}
        className="absolute top-0 right-0 bg-white px-[44px] pt-[26px] pb-[28px] text-right pointer-events-none select-none flex flex-col justify-between"
      >
        <div>
          <div className="h-[4px] w-full bg-[#0F766E] mb-[10px]" />
          <div className="h-[36px] flex items-center justify-between gap-4 mb-[6px]">
            <div>
              <div className="text-[15px] font-bold text-slate-900 leading-tight">
                {snap.companyName}
              </div>
              <div className="text-[10.5px] text-slate-500">
                نموذج إلكتروني معتمد — منصة وثّق
              </div>
            </div>
            <div className="text-left font-mono text-[10.5px] text-slate-500 tabular-nums leading-snug">
              <div>
                {snap.refCode} · {referenceNumber}
              </div>
              <div>{snap.dateLabel}</div>
            </div>
          </div>

          <div className="h-[38px] mb-[12px] border border-slate-800 bg-slate-900 text-white flex items-center justify-center">
            <h2 className="text-[16px] font-bold tracking-tight">{snap.title}</h2>
          </div>

          <div className="border border-slate-400 mb-[16px]">
            <div className="h-[30px] bg-[#0F766E]/10 border-b border-slate-400 px-3 flex items-center justify-between">
              <span className="text-[12.5px] font-bold text-[#0F766E]">
                بيانات النموذج وتفاصيل الطلب
              </span>
              <span className="text-[10px] text-slate-500">هيكل الشيت المعتمد</span>
            </div>
            <div className="divide-y divide-slate-300">
              {defs.slice(0, 16).map((def) => {
                const rawVal = (templateVariables[def.key] ?? def.defaultValue ?? '').trim();
                const displayVal = rawVal
                  ? def.suffix && !rawVal.includes(def.suffix) && !rawVal.includes('ر.س')
                    ? `${rawVal} ${def.suffix}`
                    : rawVal
                  : '';
                return (
                  <div
                    key={def.key}
                    className={`grid grid-cols-[195px_1fr] ${
                      def.inputType === 'textarea' ? 'min-h-[64px]' : 'min-h-[34px]'
                    }`}
                  >
                    <div className="bg-slate-50 border-l border-slate-300 px-3 py-2 flex items-center text-[11.5px] font-bold text-slate-800">
                      {def.label}
                    </div>
                    <div className="px-3 py-2 flex items-center text-[12px] font-medium text-slate-900 whitespace-pre-wrap">
                      {displayVal || <span className="text-slate-300">—</span>}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        <div>
          <div className="border border-slate-400 mb-[16px]">
            <div className="h-[30px] bg-slate-100 border-b border-slate-400 px-3 flex items-center">
              <span className="text-[12.5px] font-bold text-slate-900">
                الاعتمادات والتوقيعات الرسمية
              </span>
            </div>
            <div
              style={{ gridTemplateColumns: `repeat(${colCount}, minmax(0, 1fr))` }}
              className="grid h-[166px] divide-x divide-x-reverse divide-slate-300"
            >
              {Array.from({ length: colCount }).map((_, idx) => {
                const s = orderedSigners[idx];
                return (
                  <div key={idx} className="p-2.5 text-center">
                    <div className="text-[11px] font-bold text-slate-900">
                      {s?.roleTitle || `المعتمد #${idx + 1}`}
                    </div>
                    <div className="text-[10.5px] text-slate-500 mt-0.5">
                      {s?.name || cfg.defaultSignersMeta[idx]?.defaultName || ''}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="pt-2.5 border-t border-slate-300 flex items-end justify-between text-[11px] text-slate-700">
            <div className="space-y-1">
              <div>
                <span className="font-bold text-slate-900">الأصل :</span>{' '}
                <span>{cfg.originalCopyLabel.replace(/^الأصل\s*:?\s*/, '')}</span>
              </div>
              <div>
                <span className="font-bold text-slate-900">صورة :</span>{' '}
                <span>{cfg.ccCopyLabel.replace(/^صورة\s*:?\s*/, '')}</span>
              </div>
            </div>
            <div className="text-left text-[10px] text-slate-400 font-mono tabular-nums">
              {snap.refCode} · {referenceNumber}
            </div>
          </div>
        </div>
      </div>
    );
  }

  const findVar = (primaryKey: string, fallbackPattern: RegExp): string => {
    if (templateVariables[primaryKey] !== undefined && templateVariables[primaryKey].trim() !== '') {
      return templateVariables[primaryKey];
    }
    const matchedEntry = Object.entries(templateVariables).find(
      ([k, v]) => fallbackPattern.test(k) && v.trim() !== ''
    );
    if (matchedEntry) return matchedEntry[1];
    const defMatch = snap.fieldDefinitions?.find(
      (f) => f.key === primaryKey || fallbackPattern.test(f.key) || fallbackPattern.test(f.label)
    );
    return defMatch?.defaultValue || '';
  };

  const deptValue = findVar('الإدارة', /^(الإدارة|الادارة)$/);
  const commitmentType = findVar('نوع_الإلتزام', /نوع.*(إلتزام|التزام)/);
  const rawAmount = findVar('المبلغ', /المبلغ/);
  const amountDisplay = rawAmount.trim()
    ? rawAmount.includes('ريال') || rawAmount.includes('ر.س')
      ? rawAmount
      : `${rawAmount} ريال سعودي`
    : '';
  const entityName = findVar('اسم_الجهة', /اسم.*الجهة/);
  const justifications = findVar('المبررات', /المبررات/);

  const inBudget = findVar('مدرج_بالموازنة', /موازنة|الموزانة|البند/).trim();
  const financeRecs = findVar('توصيات_المدير_المالي', /^توصيات/).trim();
  const ceoDecision = findVar('قرار_الرئيس_التنفيذي', /القرار|قرار_الرئيس/).trim();
  const ceoNotes = findVar('ملاحظات_الرئيس_التنفيذي', /ملاحظات_الرئيس|توجيه/).trim();

  const deptManagerName = resolveTabularSignerName(
    signers,
    1,
    cfg?.defaultSignersMeta.find((m) => m.order === 1)?.defaultName || ''
  );
  const financeManagerName = resolveTabularSignerName(
    signers,
    2,
    cfg?.defaultSignersMeta.find((m) => m.order === 2)?.defaultName || 'سلمان رده المالكي'
  );
  const ceoName = resolveTabularSignerName(
    signers,
    3,
    cfg?.defaultSignersMeta.find((m) => m.order === 3)?.defaultName || 'د. عبدالله بن علي آل دربه'
  );

  const isYes = inBudget === 'نعم';
  const isNo = inBudget === 'لا';

  const origText = (cfg?.originalCopyLabel || 'الإدارة المالية').replace(/^الأصل\s*:?\s*/, '');
  const ccText = (cfg?.ccCopyLabel || 'صاحب الطلب').replace(/^صورة\s*:?\s*/, '');

  return (
    <div
      data-testid="tabular-sheet-preview"
      style={{
        width: `${pageW}px`,
        height: `${pageH}px`,
        transform: `scale(${zoom})`,
        transformOrigin: 'top right',
      }}
      className="absolute top-0 right-0 bg-white text-black pointer-events-none select-none"
      dir="rtl"
    >
      {/* Top-Right Official Company Logo (ترميم للتنمية) */}
      <div
        style={{
          position: 'absolute',
          top: '22px',
          right: '54px',
          width: '154px',
          height: '110px',
        }}
        className="overflow-hidden flex items-center justify-center bg-white"
      >
        <img
          src="/assets/tarmeem-logo.jpg"
          alt="ترميم للتنمية"
          className="w-[106%] h-[126%] object-contain max-w-none"
        />
      </div>

      {/* Unified Official Black-Bordered Table (x=54..740, w=686, y=142..898, h=756) */}
      <div
        style={{
          position: 'absolute',
          top: '142px',
          left: '54px',
          width: '686px',
          height: '756px',
        }}
        className="border-2 border-black bg-white box-border flex flex-col"
      >
        {/* Row 1: Main Title Banner (h=36px, y=142..178) */}
        <div className="h-[36px] shrink-0 bg-[#BDD6EE] border-b-2 border-black flex items-center justify-center text-[18px] font-bold text-black">
          {snap.title || 'نموذج طلب الموافقة على إلتزام مالي'}
        </div>

        {/* Row 2: Section 1 Header (h=30px, y=178..208) */}
        <div className="h-[30px] shrink-0 bg-[#BDD6EE] border-b-2 border-black flex items-center justify-center text-[15.5px] font-bold text-black">
          بيانات الجهة
        </div>

        {/* Row 3: الإدارة (h=36px, y=208..244) */}
        <div className="grid grid-cols-[153px_1fr] h-[36px] shrink-0 border-b border-black">
          <div className="border-l border-black flex items-center justify-center text-[14.5px] font-medium text-black">
            الإدارة
          </div>
          <div className="px-4 flex items-center justify-center text-[14.5px] font-medium text-black truncate">
            {deptValue}
          </div>
        </div>

        {/* Row 4: نوع الإلتزام (h=34px, y=244..278) */}
        <div className="grid grid-cols-[153px_1fr] h-[34px] shrink-0 border-b border-black">
          <div className="border-l border-black flex items-center justify-center text-[14.5px] font-medium text-black">
            نوع الإلتزام
          </div>
          <div className="px-4 flex items-center justify-center text-[14.5px] font-medium text-black truncate">
            {commitmentType || 'مالي'}
          </div>
        </div>

        {/* Row 5: المبلغ (h=34px, y=278..312) */}
        <div className="grid grid-cols-[153px_1fr] h-[34px] shrink-0 border-b border-black">
          <div className="border-l border-black flex items-center justify-center text-[14.5px] font-medium text-black">
            المبلغ
          </div>
          <div className="px-4 flex items-center justify-center text-[14.5px] font-medium text-black truncate">
            {amountDisplay}
          </div>
        </div>

        {/* Row 6: اسم الجهة (h=38px, y=312..350) */}
        <div className="grid grid-cols-[153px_1fr] h-[38px] shrink-0 border-b border-black">
          <div className="border-l border-black flex items-center justify-center text-[14.5px] font-medium text-black">
            اسم الجهة
          </div>
          <div className="px-4 flex items-center justify-center text-[14.5px] font-medium text-black truncate">
            {entityName}
          </div>
        </div>

        {/* Row 7: المبررات (h=58px, y=350..408) */}
        <div className="grid grid-cols-[153px_1fr] h-[58px] shrink-0 border-b border-black">
          <div className="border-l border-black flex items-center justify-center text-[14.5px] font-medium text-black">
            المبررات
          </div>
          <div className="px-4 py-1.5 flex items-center justify-center text-center text-[13.5px] leading-[1.45] text-black whitespace-pre-wrap overflow-hidden">
            {justifications}
          </div>
        </div>

        {/* Row 8: مدير القسم (h=36px, y=408..444) */}
        <div className="grid grid-cols-[153px_1fr] h-[36px] shrink-0 border-b border-black">
          <div className="border-l border-black flex items-center justify-center text-[14.5px] font-medium text-black">
            مدير القسم
          </div>
          <div className="px-4 flex items-center justify-center text-[14.5px] font-medium text-black truncate">
            {deptManagerName}
          </div>
        </div>

        {/* Row 9: Signer #1 4-Cell Signature & Date Row (h=50px, y=444..494) */}
        <div className="grid grid-cols-[153px_177px_132px_1fr] h-[50px] shrink-0 border-b-2 border-black">
          <div className="border-l border-black flex items-center justify-center text-[14.5px] font-medium text-black">
            التوقيع
          </div>
          <div className="border-l border-black" />
          <div className="border-l border-black flex items-center justify-center text-[14.5px] font-medium text-black">
            التاريخ
          </div>
          <div />
        </div>

        {/* Row 10: Section 2 Header (h=34px, y=494..528) */}
        <div className="h-[34px] shrink-0 bg-[#BDD6EE] border-b-2 border-black flex items-center justify-center text-[15.5px] font-bold text-black">
          المدير المالي ( الأداء المالى )
        </div>

        {/* Row 11: توصيات + Budget Yes/No Checkboxes (h=72px, y=528..600) */}
        <div className="grid grid-cols-[153px_1fr] h-[72px] shrink-0 border-b border-black">
          <div className="border-l border-black flex items-center justify-center text-[14.5px] font-medium text-black">
            توصيات
          </div>
          <div className="px-4 py-1.5 flex flex-col items-center justify-center gap-1.5 overflow-hidden">
            <div className="flex items-center justify-center gap-5 text-[14.5px] font-medium text-black">
              <span>هل البند مدرجة بالموزانة التقديرية</span>
              <span className="inline-flex items-center gap-2">
                <span>نعم</span>
                <span className="inline-flex h-[22px] w-[26px] items-center justify-center border-[1.5px] border-[#42719B] bg-white text-[15px] font-bold text-black">
                  {isYes ? '✓' : ''}
                </span>
              </span>
              <span className="inline-flex items-center gap-2">
                <span>لا</span>
                <span className="inline-flex h-[22px] w-[26px] items-center justify-center border-[1.5px] border-[#42719B] bg-white text-[15px] font-bold text-black">
                  {isNo ? '✓' : ''}
                </span>
              </span>
            </div>
            {financeRecs && (
              <div className="text-[12.5px] text-black text-center leading-snug line-clamp-2 max-w-full">
                {financeRecs}
              </div>
            )}
          </div>
        </div>

        {/* Row 12: الإسم — المدير المالي (h=38px, y=600..638) */}
        <div className="grid grid-cols-[153px_1fr] h-[38px] shrink-0 border-b border-black">
          <div className="border-l border-black flex items-center justify-center text-[14.5px] font-medium text-black">
            الإسم
          </div>
          <div className="px-4 flex items-center justify-center text-[15px] font-medium text-black truncate">
            {financeManagerName}
          </div>
        </div>

        {/* Row 13: Signer #2 4-Cell Signature & Date Row (h=50px, y=638..688) */}
        <div className="grid grid-cols-[153px_177px_132px_1fr] h-[50px] shrink-0 border-b-2 border-black">
          <div className="border-l border-black flex items-center justify-center text-[14.5px] font-medium text-black">
            التوقيع
          </div>
          <div className="border-l border-black" />
          <div className="border-l border-black flex items-center justify-center text-[14.5px] font-medium text-black">
            التاريخ
          </div>
          <div />
        </div>

        {/* Row 14: Section 3 Header (h=34px, y=688..722) */}
        <div className="h-[34px] shrink-0 bg-[#BDD6EE] border-b-2 border-black flex items-center justify-center text-[15.5px] font-bold text-black">
          الرئيس التنفيذي
        </div>

        {/* Row 15: القرار (h=88px, y=722..810) */}
        <div className="grid grid-cols-[153px_1fr] h-[88px] shrink-0 border-b border-black">
          <div className="border-l border-black flex items-center justify-center text-[14.5px] font-medium text-black">
            القرار
          </div>
          <div className="px-4 py-2 flex flex-col items-center justify-center text-center overflow-hidden">
            {ceoDecision && (
              <div className="text-[15px] font-bold text-black leading-snug">{ceoDecision}</div>
            )}
            {ceoNotes && (
              <div className="text-[13px] text-black leading-snug line-clamp-2 mt-1">
                {ceoNotes}
              </div>
            )}
          </div>
        </div>

        {/* Row 16: الإسم — الرئيس التنفيذي (h=38px, y=810..848) */}
        <div className="grid grid-cols-[153px_1fr] h-[38px] shrink-0 border-b border-black">
          <div className="border-l border-black flex items-center justify-center text-[14.5px] font-medium text-black">
            الإسم
          </div>
          <div className="px-4 flex items-center justify-center text-[15px] font-medium text-black truncate">
            {ceoName}
          </div>
        </div>

        {/* Row 17: Signer #3 4-Cell Signature & Date Row (h=50px, y=848..898) */}
        <div className="grid grid-cols-[153px_177px_132px_1fr] flex-1">
          <div className="border-l border-black flex items-center justify-center text-[14.5px] font-medium text-black">
            التوقيع
          </div>
          <div className="border-l border-black" />
          <div className="border-l border-black flex items-center justify-center text-[14.5px] font-medium text-black">
            التاريخ
          </div>
          <div />
        </div>
      </div>

      {/* Distribution Footer Directly Below Table (y=906..960, right-aligned) */}
      <div
        style={{
          position: 'absolute',
          top: '908px',
          right: '60px',
        }}
        className="text-[13.5px] text-black space-y-1.5"
      >
        <div className="flex items-center gap-6">
          <span className="font-bold min-w-[54px]">الأصل :</span>
          <span>{origText}</span>
        </div>
        <div className="flex items-center gap-6">
          <span className="font-bold min-w-[54px]">صورة :</span>
          <span>{ccText}</span>
        </div>
      </div>
    </div>
  );
}
