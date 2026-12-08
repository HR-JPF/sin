import React, { useEffect, useRef, useState } from 'react';
import { Check, Eraser, PenTool, Type, Upload, X } from 'lucide-react';
import type { FieldType } from '../types';
import { formatGregorianDate } from '../utils/workflow';

interface SignaturePadModalProps {
  isOpen: boolean;
  signerName: string;
  fieldLabel: string;
  fieldType: FieldType;
  onClose: () => void;
  onConfirm: (value: string) => void;
}

const INK_COLORS = [
  { id: 'navy', label: 'أزرق رسمي', hex: '#1E3A8A' },
  { id: 'black', label: 'أسود داكن', hex: '#0F172A' },
  { id: 'teal', label: 'زمردي معتمد', hex: '#0F766E' },
];

export function SignaturePadModal({
  isOpen,
  signerName,
  fieldLabel,
  fieldType,
  onClose,
  onConfirm,
}: SignaturePadModalProps) {
  const [tab, setTab] = useState<'draw' | 'type' | 'upload'>('draw');
  const [inkColor, setInkColor] = useState(INK_COLORS[0].hex);
  const [typedText, setTypedText] = useState(signerName);
  const [uploadedUrl, setUploadedUrl] = useState<string>('');
  const [hasDrawn, setHasDrawn] = useState(false);
  const [textInputVal, setTextInputVal] = useState(
    fieldType === 'date' ? formatGregorianDate(new Date()) : ''
  );

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);

  useEffect(() => {
    if (isOpen) {
      setTypedText(signerName);
      setHasDrawn(false);
      setUploadedUrl('');
      setTextInputVal(
        fieldType === 'date'
          ? formatGregorianDate(new Date())
          : fieldType === 'initials'
          ? signerName
              .split(/\s+/)
              .map((w) => w[0])
              .join('.')
          : ''
      );
      if (canvasRef.current) {
        const ctx = canvasRef.current.getContext('2d');
        ctx?.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);
      }
    }
  }, [isOpen, signerName, fieldType]);

  if (!isOpen) return null;

  const isTextOnlyField = fieldType === 'date' || fieldType === 'text';

  const getPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.setPointerCapture(e.pointerId);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    drawingRef.current = true;
    setHasDrawn(true);
    const pt = getPoint(e);
    ctx.strokeStyle = inkColor;
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(pt.x, pt.y);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current || !canvasRef.current) return;
    const ctx = canvasRef.current.getContext('2d');
    if (!ctx) return;
    const pt = getPoint(e);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
  };

  const handlePointerUp = () => {
    drawingRef.current = false;
  };

  const clearCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    ctx?.clearRect(0, 0, canvas.width, canvas.height);
    setHasDrawn(false);
  };

  const renderTypedSignatureToDataUrl = (text: string): string => {
    const canvas = document.createElement('canvas');
    canvas.width = 480;
    canvas.height = 160;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.direction = 'rtl';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = inkColor;
    ctx.font = 'italic 700 44px "Amiri", Georgia, serif';
    ctx.fillText(text, canvas.width / 2, canvas.height / 2 - 6);

    // Subtle calligraphic flourish underline
    ctx.strokeStyle = inkColor;
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(100, 122);
    ctx.quadraticCurveTo(240, 110, 380, 124);
    ctx.stroke();
    return canvas.toDataURL('image/png');
  };

  const handleUploadImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setUploadedUrl(String(reader.result));
    reader.readAsDataURL(file);
  };

  const handleSubmit = () => {
    if (isTextOnlyField) {
      if (!textInputVal.trim()) return;
      onConfirm(textInputVal.trim());
      return;
    }

    if (tab === 'draw') {
      if (!canvasRef.current || !hasDrawn) return;
      onConfirm(canvasRef.current.toDataURL('image/png'));
    } else if (tab === 'type') {
      if (!typedText.trim()) return;
      onConfirm(renderTypedSignatureToDataUrl(typedText.trim()));
    } else if (tab === 'upload') {
      if (!uploadedUrl) return;
      onConfirm(uploadedUrl);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="sig-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
    >
      <div className="w-full max-w-lg rounded-xl bg-white border border-slate-200 shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
          <div>
            <h3 id="sig-modal-title" className="text-base font-bold text-slate-900">
              {fieldLabel}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">الموقّع: {signerName}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق نافذة التوقيع"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {isTextOnlyField ? (
            <div className="space-y-2">
              <label htmlFor="field-text-input" className="block text-sm font-medium text-slate-700">
                {fieldType === 'date' ? 'تاريخ الاعتماد' : 'النص المطلوب إدراجه في الحقل'}
              </label>
              <input
                id="field-text-input"
                type="text"
                value={textInputVal}
                onChange={(e) => setTextInputVal(e.target.value)}
                placeholder={fieldType === 'date' ? '2026/11/26' : 'اكتب النص هنا...'}
                className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-[#0F766E] focus:outline-none"
              />
            </div>
          ) : (
            <>
              {/* Capture Method Tabs */}
              <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-slate-100">
                <button
                  type="button"
                  onClick={() => setTab('draw')}
                  className={`flex items-center justify-center gap-1.5 rounded-md py-2 text-xs font-semibold transition-colors cursor-pointer ${
                    tab === 'draw'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <PenTool className="h-3.5 w-3.5" />
                  <span>رسم التوقيع</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTab('type')}
                  className={`flex items-center justify-center gap-1.5 rounded-md py-2 text-xs font-semibold transition-colors cursor-pointer ${
                    tab === 'type'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Type className="h-3.5 w-3.5" />
                  <span>توقيع نصي</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTab('upload')}
                  className={`flex items-center justify-center gap-1.5 rounded-md py-2 text-xs font-semibold transition-colors cursor-pointer ${
                    tab === 'upload'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>رفع صورة / ختم</span>
                </button>
              </div>

              {/* Ink color selector for draw / type */}
              {tab !== 'upload' && (
                <div className="flex items-center justify-between text-xs text-slate-600">
                  <span>لون الحبر:</span>
                  <div className="flex items-center gap-2">
                    {INK_COLORS.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => setInkColor(c.hex)}
                        className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1 transition-colors cursor-pointer ${
                          inkColor === c.hex
                            ? 'border-slate-900 bg-slate-50 font-semibold text-slate-900'
                            : 'border-slate-200 text-slate-600 hover:border-slate-300'
                        }`}
                      >
                        <span
                          style={{ backgroundColor: c.hex }}
                          className="h-2.5 w-2.5 rounded-full"
                        />
                        <span>{c.label}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {tab === 'draw' && (
                <div className="space-y-2">
                  <div className="relative rounded-lg border border-slate-300 bg-slate-50/70 overflow-hidden">
                    <canvas
                      ref={canvasRef}
                      width={520}
                      height={180}
                      onPointerDown={handlePointerDown}
                      onPointerMove={handlePointerMove}
                      onPointerUp={handlePointerUp}
                      onPointerCancel={handlePointerUp}
                      className="w-full h-[180px] touch-none cursor-crosshair block"
                    />
                    {!hasDrawn && (
                      <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs text-slate-400">
                        ارسم توقيعك هنا باستخدام الفأرة أو اللمس
                      </div>
                    )}
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={clearCanvas}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                    >
                      <Eraser className="h-3.5 w-3.5" />
                      <span>مسح اللوحة</span>
                    </button>
                  </div>
                </div>
              )}

              {tab === 'type' && (
                <div className="space-y-3">
                  <label htmlFor="typed-sig-input" className="block text-xs font-medium text-slate-700">
                    اكتب الاسم المراد تحويله إلى توقيع خطي
                  </label>
                  <input
                    id="typed-sig-input"
                    type="text"
                    value={typedText}
                    onChange={(e) => setTypedText(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-[#0F766E] focus:outline-none"
                  />
                  <div className="flex h-28 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 px-4">
                    <span
                      style={{
                        color: inkColor,
                        fontFamily: 'var(--font-signature)',
                      }}
                      className="text-3xl italic font-bold"
                    >
                      {typedText || 'معاينة التوقيع'}
                    </span>
                  </div>
                </div>
              )}

              {tab === 'upload' && (
                <div className="space-y-3">
                  <label className="flex flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed border-slate-300 bg-slate-50 py-8 px-4 text-center hover:border-[#0F766E] cursor-pointer">
                    <Upload className="h-6 w-6 text-slate-400" />
                    <span className="text-xs font-medium text-slate-700">
                      اختر صورة توقيع أو ختم الشركة (PNG بخلفية شفافة أو JPG)
                    </span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={handleUploadImage}
                      className="sr-only"
                    />
                  </label>
                  {uploadedUrl && (
                    <div className="flex h-28 items-center justify-center rounded-lg border border-slate-200 bg-white p-3">
                      <img
                        src={uploadedUrl}
                        alt="معاينة الصورة المرفوعة"
                        className="max-h-full max-w-full object-contain"
                      />
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        <div className="flex items-center justify-end gap-2.5 px-5 py-3.5 border-t border-slate-200 bg-slate-50">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            إلغاء
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={
              isTextOnlyField
                ? !textInputVal.trim()
                : tab === 'draw'
                ? !hasDrawn
                : tab === 'type'
                ? !typedText.trim()
                : !uploadedUrl
            }
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F766E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0D5C56] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
          >
            <Check className="h-3.5 w-3.5" />
            <span>اعتماد وإدراج التوقيع</span>
          </button>
        </div>
      </div>
    </div>
  );
}
