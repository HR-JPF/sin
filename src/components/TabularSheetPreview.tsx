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

  const deptValue = templateVariables['الإدارة'] || '';
  const commitmentType = templateVariables['نوع_الإلتزام'] || '';
  const rawAmount = templateVariables['المبلغ'] || '';
  const amountDisplay = rawAmount.trim()
    ? rawAmount.includes('ريال') || rawAmount.includes('ر.س')
      ? rawAmount
      : `${rawAmount} ريال سعودي`
    : '';
  const entityName = templateVariables['اسم_الجهة'] || '';
  const justifications = templateVariables['المبررات'] || '';

  const inBudget = (templateVariables['مدرج_بالموازنة'] || '').trim();
  const financeRecs = (templateVariables['توصيات_المدير_المالي'] || '').trim();
  const ceoDecision = (templateVariables['قرار_الرئيس_التنفيذي'] || '').trim();
  const ceoNotes = (templateVariables['ملاحظات_الرئيس_التنفيذي'] || '').trim();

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
        {/* Top Executive Bar */}
        <div className="h-[4px] w-full bg-[#0F766E] mb-[10px]" />

        {/* Corporate Letterhead Row (h=36px) */}
        <div className="h-[36px] flex items-center justify-between gap-4 mb-[6px]">
          <div>
            <div className="text-[15px] font-bold text-slate-900 leading-tight">
              {snap.companyName}
            </div>
            <div className="text-[10.5px] text-slate-500">
              إدارة الشؤون المالية والاعتمادات التنفيذية
            </div>
          </div>
          <div className="text-left font-mono text-[10.5px] text-slate-500 tabular-nums leading-snug">
            <div>
              {snap.refCode} · {referenceNumber}
            </div>
            <div>{snap.dateLabel}</div>
          </div>
        </div>

        {/* Official Form Title Box (h=38px, y=82..120) */}
        <div className="h-[38px] mb-[12px] border border-slate-800 bg-slate-900 text-white flex items-center justify-center">
          <h2 className="text-[16px] font-bold tracking-tight">{snap.title}</h2>
        </div>

        {/* SECTION 1: بيانات الجهة (h=280px, y=132..412) */}
        <div className="border border-slate-400 mb-[12px]">
          <div className="h-[30px] bg-[#0F766E]/10 border-b border-slate-400 px-3 flex items-center justify-between">
            <span className="text-[12.5px] font-bold text-[#0F766E]">بيانات الجهة</span>
            <span className="text-[10px] text-slate-500">تُعبأ من قبل مقدم الطلب</span>
          </div>

          <div className="grid grid-cols-[165px_1fr] h-[36px] border-b border-slate-300">
            <div className="bg-slate-50 border-l border-slate-300 px-3 flex items-center text-[12px] font-bold text-slate-800">
              الإدارة
            </div>
            <div className="px-3 flex items-center text-[12.5px] font-medium text-slate-900 truncate">
              {deptValue || <span className="text-slate-300">—</span>}
            </div>
          </div>

          <div className="grid grid-cols-[165px_1fr] h-[36px] border-b border-slate-300">
            <div className="bg-slate-50 border-l border-slate-300 px-3 flex items-center text-[12px] font-bold text-slate-800">
              نوع الإلتزام
            </div>
            <div className="px-3 flex items-center text-[12.5px] font-semibold text-slate-900 truncate">
              {commitmentType || <span className="text-slate-300">—</span>}
            </div>
          </div>

          <div className="grid grid-cols-[165px_1fr] h-[36px] border-b border-slate-300">
            <div className="bg-slate-50 border-l border-slate-300 px-3 flex items-center text-[12px] font-bold text-slate-800">
              المبلغ
            </div>
            <div className="px-3 flex items-center text-[13px] font-bold text-slate-900 font-mono tabular-nums truncate">
              {amountDisplay || <span className="text-slate-300 font-sans font-normal">—</span>}
            </div>
          </div>

          <div className="grid grid-cols-[165px_1fr] h-[36px] border-b border-slate-300">
            <div className="bg-slate-50 border-l border-slate-300 px-3 flex items-center text-[12px] font-bold text-slate-800">
              اسم الجهة
            </div>
            <div className="px-3 flex items-center text-[12.5px] font-medium text-slate-900 truncate">
              {entityName || <span className="text-slate-300">—</span>}
            </div>
          </div>

          <div className="grid grid-cols-[165px_1fr] h-[106px]">
            <div className="bg-slate-50 border-l border-slate-300 px-3 py-2.5 flex items-start text-[12px] font-bold text-slate-800">
              المبررات
            </div>
            <div className="px-3 py-2 text-[12px] leading-[1.65] text-slate-800 whitespace-pre-wrap overflow-hidden">
              {justifications || (
                <span className="text-slate-300">تُكتب مبررات طلب الالتزام المالي هنا...</span>
              )}
            </div>
          </div>
        </div>

        {/* SECTION 2: مدير القسم (h=122px, y=424..546) */}
        <div className="border border-slate-400 mb-[12px]">
          <div className="h-[30px] bg-slate-100 border-b border-slate-400 px-3 flex items-center justify-between">
            <span className="text-[12.5px] font-bold text-slate-900">مدير القسم</span>
            {deptManagerName && (
              <span className="text-[11px] font-medium text-slate-600">{deptManagerName}</span>
            )}
          </div>
          <div className="grid grid-cols-2 h-[92px]">
            <div className="border-l border-slate-300 px-3 py-2 flex items-start justify-start">
              <span className="text-[11.5px] font-bold text-slate-700">التوقيع</span>
            </div>
            <div className="px-3 py-2 flex items-start justify-start">
              <span className="text-[11.5px] font-bold text-slate-700">التاريخ</span>
            </div>
          </div>
        </div>

        {/* SECTION 3: المدير المالي (الأداء المالي) (h=220px, y=558..778) */}
        <div className="border border-slate-400 mb-[12px]">
          <div className="h-[30px] bg-slate-100 border-b border-slate-400 px-3 flex items-center justify-between">
            <span className="text-[12.5px] font-bold text-slate-900">
              المدير المالي (الأداء المالي)
            </span>
            <span className="text-[10px] text-slate-500">الاعتماد المالي والموازنة</span>
          </div>

          <div className="grid grid-cols-[120px_1fr] h-[72px] border-b border-slate-300">
            <div className="bg-slate-50 border-l border-slate-300 px-3 py-2 flex items-start text-[12px] font-bold text-slate-800">
              توصيات
            </div>
            <div className="px-3 py-2 flex flex-col justify-between overflow-hidden">
              <div className="flex items-center gap-4 text-[11.5px] font-semibold text-slate-800">
                <span>هل البند مدرج بالموازنة التقديرية؟</span>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className={`inline-flex h-4 w-4 items-center justify-center border text-[11px] font-bold ${
                      isYes
                        ? 'border-[#0F766E] bg-[#0F766E] text-white'
                        : 'border-slate-400 bg-white text-transparent'
                    }`}
                  >
                    ✓
                  </span>
                  <span className={isYes ? 'text-[#0F766E] font-bold' : 'text-slate-700'}>نعم</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className={`inline-flex h-4 w-4 items-center justify-center border text-[11px] font-bold ${
                      isNo
                        ? 'border-rose-700 bg-rose-700 text-white'
                        : 'border-slate-400 bg-white text-transparent'
                    }`}
                  >
                    ✓
                  </span>
                  <span className={isNo ? 'text-rose-700 font-bold' : 'text-slate-700'}>لا</span>
                </span>
              </div>
              <div className="text-[11.5px] text-slate-700 leading-snug line-clamp-2">
                {financeRecs || (
                  <span className="text-slate-300">توصيات وملاحظات المدير المالي...</span>
                )}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-[120px_1fr] h-[32px] border-b border-slate-300">
            <div className="bg-slate-50 border-l border-slate-300 px-3 flex items-center text-[12px] font-bold text-slate-800">
              الإسم
            </div>
            <div className="px-3 flex items-center text-[12.5px] font-bold text-slate-900">
              {financeManagerName}
            </div>
          </div>

          <div className="grid grid-cols-2 h-[86px]">
            <div className="border-l border-slate-300 px-3 py-2 flex items-start justify-start">
              <span className="text-[11.5px] font-bold text-slate-700">التوقيع</span>
            </div>
            <div className="px-3 py-2 flex items-start justify-start">
              <span className="text-[11.5px] font-bold text-slate-700">التاريخ</span>
            </div>
          </div>
        </div>

        {/* SECTION 4: الرئيس التنفيذي (h=206px, y=790..996) */}
        <div className="border border-slate-400">
          <div className="h-[30px] bg-slate-100 border-b border-slate-400 px-3 flex items-center justify-between">
            <span className="text-[12.5px] font-bold text-slate-900">الرئيس التنفيذي</span>
            <span className="text-[10px] text-slate-500">القرار والاعتماد النهائي</span>
          </div>

          <div className="grid grid-cols-[120px_1fr] h-[60px] border-b border-slate-300">
            <div className="bg-slate-50 border-l border-slate-300 px-3 py-2 flex items-start text-[12px] font-bold text-slate-800">
              القرار
            </div>
            <div className="px-3 py-1.5 flex flex-col justify-center overflow-hidden">
              {ceoDecision ? (
                <div className="text-[12.5px] font-bold text-[#0F766E] leading-snug">
                  {ceoDecision}
                </div>
              ) : (
                <div className="text-[11.5px] text-slate-300">بانتظار قرار الرئيس التنفيذي...</div>
              )}
              {ceoNotes && (
                <div className="text-[11px] text-slate-700 leading-snug line-clamp-2 mt-0.5">
                  {ceoNotes}
                </div>
              )}
            </div>
          </div>

          <div className="grid grid-cols-[120px_1fr] h-[32px] border-b border-slate-300">
            <div className="bg-slate-50 border-l border-slate-300 px-3 flex items-center text-[12px] font-bold text-slate-800">
              الإسم
            </div>
            <div className="px-3 flex items-center text-[12.5px] font-bold text-slate-900">
              {ceoName}
            </div>
          </div>

          <div className="grid grid-cols-2 h-[84px]">
            <div className="border-l border-slate-300 px-3 py-2 flex items-start justify-start">
              <span className="text-[11.5px] font-bold text-slate-700">التوقيع</span>
            </div>
            <div className="px-3 py-2 flex items-start justify-start">
              <span className="text-[11.5px] font-bold text-slate-700">التاريخ</span>
            </div>
          </div>
        </div>
      </div>

      {/* SECTION 5: التوزيع (Footer Distribution Strip) */}
      <div className="pt-2.5 border-t border-slate-300 flex items-end justify-between text-[11px] text-slate-700">
        <div className="space-y-1">
          <div>
            <span className="font-bold text-slate-900">الأصل :</span>{' '}
            <span>
              {(cfg?.originalCopyLabel || 'الإدارة المالية').replace(/^الأصل\s*:?\s*/, '')}
            </span>
          </div>
          <div>
            <span className="font-bold text-slate-900">صورة :</span>{' '}
            <span>
              {(cfg?.ccCopyLabel || 'صورة : صاحب الطلب').replace(/^صورة\s*:?\s*/, '')}
            </span>
          </div>
        </div>
        <div className="text-left text-[10px] text-slate-400 font-mono tabular-nums">
          موثّق إلكترونياً عبر منصة وثّق · {snap.refCode}
        </div>
      </div>
    </div>
  );
}
