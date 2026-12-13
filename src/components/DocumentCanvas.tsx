import React, { useRef, useState } from 'react';
import { Check, GripHorizontal, PenTool, Stamp, Calendar, Type, Trash2 } from 'lucide-react';
import type { DocumentPage, ResizeHandle, SignatureField, Signer } from '../types';
import {
  buildSignatureCaptionText,
  clampFieldGeometry,
  isFinancialCommitmentPage,
  isTabularEnvelopePage,
  resizeFieldFromHandle,
  resolveFinancialCommitmentFieldRect,
} from '../utils/workflow';
import { TabularSheetPreview } from './TabularSheetPreview';

interface DocumentCanvasProps {
  page: DocumentPage;
  envelopeTitle?: string;
  referenceNumber: string;
  templateVariables?: Record<string, string>;
  fields: SignatureField[];
  signers: Signer[];
  zoom: number; // 0.5 .. 1.5
  mode: 'prepare' | 'sign';
  canEdit?: boolean;
  selectedFieldId: string | null;
  activeSignerId?: string | null;
  onSelectField: (fieldId: string | null) => void;
  onUpdateField: (fieldId: string, patch: Partial<SignatureField>) => void;
  onDeleteField?: (fieldId: string) => void;
  onClickFieldToSign?: (field: SignatureField) => void;
}

const RESIZE_HANDLES: Array<{ handle: ResizeHandle; className: string; cursor: string }> = [
  { handle: 'nw', className: '-top-1.5 -left-1.5', cursor: 'nwse-resize' },
  { handle: 'n', className: '-top-1.5 left-1/2 -translate-x-1/2', cursor: 'ns-resize' },
  { handle: 'ne', className: '-top-1.5 -right-1.5', cursor: 'nesw-resize' },
  { handle: 'e', className: 'top-1/2 -right-1.5 -translate-y-1/2', cursor: 'ew-resize' },
  { handle: 'se', className: '-bottom-1.5 -right-1.5', cursor: 'nwse-resize' },
  { handle: 's', className: '-bottom-1.5 left-1/2 -translate-x-1/2', cursor: 'ns-resize' },
  { handle: 'sw', className: '-bottom-1.5 -left-1.5', cursor: 'nesw-resize' },
  { handle: 'w', className: 'top-1/2 -left-1.5 -translate-y-1/2', cursor: 'ew-resize' },
];

function fieldIcon(type: SignatureField['type']) {
  switch (type) {
    case 'signature':
      return PenTool;
    case 'stamp':
      return Stamp;
    case 'date':
      return Calendar;
    case 'text':
    case 'initials':
    default:
      return Type;
  }
}

export function DocumentCanvas({
  page,
  envelopeTitle,
  referenceNumber,
  templateVariables,
  fields,
  signers,
  zoom,
  mode,
  canEdit = true,
  selectedFieldId,
  activeSignerId,
  onSelectField,
  onUpdateField,
  onDeleteField,
  onClickFieldToSign,
}: DocumentCanvasProps) {
  const editable = mode === 'prepare' && canEdit;
  const isTabularPage = isTabularEnvelopePage(page, undefined, envelopeTitle);
  const isFinCommitmentPage = isFinancialCommitmentPage(page, envelopeTitle);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [draggingState, setDraggingState] = useState<{
    fieldId: string;
    kind: 'move' | 'resize';
    handle?: ResizeHandle;
    startClientX: number;
    startClientY: number;
    initial: Pick<SignatureField, 'x' | 'y' | 'width' | 'height'>;
  } | null>(null);

  const pageFields = fields.filter((f) => f.page === page.pageNumber);
  const scaledWidth = Math.round((page.width || 794) * zoom);
  const scaledHeight = Math.round((page.height || 1123) * zoom);

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!editable || !draggingState || !containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;

    const dxPct = ((e.clientX - draggingState.startClientX) / rect.width) * 100;
    const dyPct = ((e.clientY - draggingState.startClientY) / rect.height) * 100;

    if (draggingState.kind === 'move') {
      const next = clampFieldGeometry({
        ...draggingState.initial,
        x: draggingState.initial.x + dxPct,
        y: draggingState.initial.y + dyPct,
      });
      onUpdateField(draggingState.fieldId, next);
    } else if (draggingState.kind === 'resize' && draggingState.handle) {
      const next = resizeFieldFromHandle(
        draggingState.initial,
        draggingState.handle,
        dxPct,
        dyPct
      );
      onUpdateField(draggingState.fieldId, next);
    }
  };

  const handlePointerUp = () => {
    if (draggingState) {
      setDraggingState(null);
    }
  };

  return (
    <div
      className="w-max min-w-full flex justify-center py-3 px-2 sm:py-6 sm:px-4 select-none"
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
    >
      <div
        ref={containerRef}
        data-testid="document-canvas-page"
        onClick={(e) => {
          if (e.target === e.currentTarget) {
            onSelectField(null);
          }
        }}
        style={{
          width: `${scaledWidth}px`,
          height: `${scaledHeight}px`,
        }}
        className="relative bg-white border border-slate-300 shadow-sm shrink-0 overflow-hidden"
      >
        {/* Underlying Document Layer: Rasterized PDF/Image OR Crisp A4 Word Template */}
        {page.imageUrl ? (
          <img
            src={page.imageUrl}
            alt={`صفحة المستند رقم ${page.pageNumber}`}
            draggable={false}
            referrerPolicy="no-referrer"
            className="w-full h-full object-contain pointer-events-none select-none"
          />
        ) : isTabularPage ? (
          <TabularSheetPreview
            page={page}
            referenceNumber={referenceNumber}
            templateVariables={templateVariables}
            signers={signers}
            zoom={zoom}
          />
        ) : page.templateSnapshot ? (
          <div
            style={{
              width: `${page.width || 794}px`,
              height: `${page.height || 1123}px`,
              transform: `scale(${zoom})`,
              transformOrigin: 'top right',
            }}
            className="absolute top-0 right-0 bg-white px-12 py-10 flex flex-col justify-between text-right pointer-events-none"
          >
            <div>
              {/* Top corporate rule */}
              <div className="h-1 w-full bg-[#0F766E] mb-6" />

              {/* Letterhead */}
              <div className="flex items-start justify-between gap-6 mb-6">
                <div>
                  <div className="text-base font-bold text-slate-900">
                    {page.templateSnapshot.companyName}
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">
                    إدارة الوثائق والاعتمادات الإلكترونية
                  </div>
                </div>
                <div className="text-left font-mono text-xs text-slate-500 tabular-nums space-y-0.5">
                  <div>{page.templateSnapshot.refCode}</div>
                  <div>{referenceNumber}</div>
                  <div>{page.templateSnapshot.dateLabel}</div>
                </div>
              </div>

              {/* Document Title */}
              <h2 className="text-xl font-bold text-slate-900 pb-4 mb-6 border-b border-slate-200">
                {page.templateSnapshot.title}
              </h2>

              {/* Paragraphs */}
              <div className="space-y-5">
                {page.templateSnapshot.paragraphs.map((para, idx) => (
                  <div key={idx} className="space-y-1.5">
                    {para.heading && (
                      <h3 className="text-sm font-bold text-[#0F766E]">{para.heading}</h3>
                    )}
                    <p className="text-[13.5px] leading-7 text-slate-700 whitespace-pre-wrap">
                      {para.body}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            {/* Footer */}
            {page.templateSnapshot.footerNote && (
              <div className="pt-4 border-t border-slate-200 text-[11px] text-slate-500 flex items-center justify-between">
                <span>{page.templateSnapshot.footerNote}</span>
                <span className="font-mono tabular-nums">صفحة {page.pageNumber}</span>
              </div>
            )}
          </div>
        ) : (
          <div className="w-full h-full flex items-center justify-center text-slate-400 text-sm">
            لا يوجد محتوى لهذه الصفحة
          </div>
        )}

        {/* Placed Interactive Signature / Stamp / Text Fields */}
        {pageFields.map((field) => {
          const isFinancialCommitmentPage = isFinCommitmentPage;
          const rect = resolveFinancialCommitmentFieldRect(
            field,
            isFinancialCommitmentPage,
            signers
          );
          const signer = signers.find((s) => s.id === field.signerId);
          const color = signer?.color || '#0F766E';
          const isSelected = mode === 'prepare' && selectedFieldId === field.id;
          const isSigned = Boolean(field.value);
          const isForActiveSigner = mode === 'sign' && activeSignerId === field.signerId;
          const Icon = fieldIcon(field.type);

          const pixelW = Math.round((rect.width / 100) * (page.width || 794));
          const pixelH = Math.round((rect.height / 100) * (page.height || 1123));

          return (
            <div
              key={field.id}
              data-testid={`signature-field-${field.id}`}
              role={mode === 'sign' && isForActiveSigner ? 'button' : undefined}
              tabIndex={mode === 'sign' && isForActiveSigner ? 0 : undefined}
              aria-label={mode === 'sign' && isForActiveSigner ? field.label : undefined}
              onKeyDown={(e) => {
                if (
                  mode === 'sign' &&
                  isForActiveSigner &&
                  onClickFieldToSign &&
                  (e.key === 'Enter' || e.key === ' ')
                ) {
                  e.preventDefault();
                  onClickFieldToSign(field);
                }
              }}
              style={{
                left: `${rect.x}%`,
                top: `${rect.y}%`,
                width: `${rect.width}%`,
                height: `${rect.height}%`,
                borderColor: isSigned && mode === 'sign' ? 'transparent' : color,
                backgroundColor: isSigned
                  ? mode === 'prepare'
                    ? 'rgba(255,255,255,0.88)'
                    : 'transparent'
                  : `${color}14`,
              }}
              onPointerDown={(e) => {
                if (!editable) return;
                e.stopPropagation();
                onSelectField(field.id);
                (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                setDraggingState({
                  fieldId: field.id,
                  kind: 'move',
                  startClientX: e.clientX,
                  startClientY: e.clientY,
                  initial: {
                    x: rect.x,
                    y: rect.y,
                    width: rect.width,
                    height: rect.height,
                  },
                });
              }}
              onClick={(e) => {
                e.stopPropagation();
                if (editable) {
                  onSelectField(field.id);
                } else if (mode === 'sign' && isForActiveSigner && onClickFieldToSign) {
                  onClickFieldToSign(field);
                }
              }}
              className={`absolute rounded-md transition-shadow ${
                editable
                  ? 'border-2 border-dashed cursor-move touch-none'
                  : isSigned
                  ? 'border border-transparent'
                  : isForActiveSigner
                  ? 'border-2 cursor-pointer ring-2 ring-[#0F766E]/35 hover:ring-[#0F766E]'
                  : 'border border-dashed opacity-65'
              } ${isSelected && editable ? 'ring-2 ring-slate-900 shadow-md z-20' : 'z-10'}`}
            >
              {/* Top Sequence / Signer Label Bar in Prepare Mode or Unsigned Sign Mode */}
              {(mode === 'prepare' || !isSigned) && (
                <div
                  style={{ backgroundColor: color }}
                  className="absolute -top-6 right-0 max-w-full flex items-center gap-1.5 rounded-t px-2 py-0.5 text-[11px] font-medium text-white whitespace-nowrap shadow-xs pointer-events-none"
                >
                  {signer && signer.role === 'signer' && (
                    <span className="font-mono font-bold tabular-nums">#{signer.order}</span>
                  )}
                  <span className="truncate max-w-[140px]">{signer?.name || 'غير محدد'}</span>
                </div>
              )}

              {/* Field Inner Content */}
              <div className="w-full h-full flex flex-col items-center justify-center px-1.5 py-1 overflow-hidden">
                {field.value && field.value.startsWith('data:image/') ? (
                  <img
                    src={field.value}
                    alt={field.label}
                    draggable={false}
                    className="max-w-full max-h-full object-contain pointer-events-none"
                  />
                ) : field.value ? (
                  <span
                    dir={field.type === 'date' ? 'ltr' : 'rtl'}
                    style={
                      field.type === 'date'
                        ? { fontSize: `${Math.max(8, Math.round(12 * zoom))}px` }
                        : undefined
                    }
                    className={
                      field.type === 'date'
                        ? 'font-mono font-semibold tabular-nums text-slate-900 whitespace-nowrap leading-none'
                        : 'text-xs font-semibold text-slate-900 text-center truncate w-full'
                    }
                  >
                    {field.value}
                  </span>
                ) : (
                  <div
                    style={{ color }}
                    className="flex flex-col items-center justify-center text-center gap-0.5 pointer-events-none"
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    <span className="text-[11px] font-semibold leading-tight line-clamp-1">
                      {mode === 'sign' && isForActiveSigner
                        ? `اضغط هنا: ${field.label}`
                        : field.label}
                    </span>
                  </div>
                )}
              </div>

              {/* Customizable Signature Caption below applied signature/stamp image */}
              {field.value &&
                field.value.startsWith('data:image/') &&
                field.signedAt &&
                (() => {
                  const effectiveCaptionSettings =
                    isFinancialCommitmentPage && field.captionSettings === undefined
                      ? { enabled: false, showName: false, showDate: false, showTime: false }
                      : field.captionSettings;
                  const caption = buildSignatureCaptionText({
                    settings: effectiveCaptionSettings,
                    signerName: field.appliedByName || signer?.name,
                    roleTitle: signer?.roleTitle,
                    onBehalfOfName: field.onBehalfOfName,
                    signedAt: field.signedAt,
                  });
                  if (!caption) return null;
                  return (
                    <div
                      dir="rtl"
                      style={{ fontSize: `${Math.max(8, Math.round(9 * zoom))}px` }}
                      className="absolute top-full right-0 mt-0.5 text-right font-medium text-slate-600 whitespace-nowrap pointer-events-none leading-tight"
                    >
                      {caption}
                    </div>
                  );
                })()}

              {/* Signed checkmark corner indicator in prepare mode */}
              {isSigned && mode === 'prepare' && (
                <span
                  title="تم التوقيع"
                  className="absolute -top-2 -left-2 flex h-5 w-5 items-center justify-center rounded-full bg-emerald-600 text-white shadow-xs"
                >
                  <Check className="h-3 w-3" />
                </span>
              )}

              {/* Selected Size HUD & Quick Delete in Prepare Mode */}
              {isSelected && editable && (
                <>
                  <div className="absolute -bottom-6 left-0 flex items-center gap-1.5 rounded bg-slate-900 px-2 py-0.5 text-[10px] font-mono text-white tabular-nums whitespace-nowrap shadow-xs pointer-events-none">
                    <GripHorizontal className="h-3 w-3 text-slate-300" />
                    <span>
                      {pixelW}×{pixelH}px ({Math.round(field.x)}%, {Math.round(field.y)}%)
                    </span>
                  </div>

                  {onDeleteField && !isSigned && (
                    <button
                      type="button"
                      aria-label={`حذف حقل ${field.label}`}
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteField(field.id);
                      }}
                      className="absolute -top-6 left-0 flex h-5 w-5 items-center justify-center rounded bg-rose-600 text-white hover:bg-rose-700 cursor-pointer"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  )}

                  {/* 8-Point Resize Handles for exact size control */}
                  {RESIZE_HANDLES.map(({ handle, className, cursor }) => (
                    <div
                      key={handle}
                      data-testid={`resize-handle-${handle}`}
                      style={{ cursor }}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                        setDraggingState({
                          fieldId: field.id,
                          kind: 'resize',
                          handle,
                          startClientX: e.clientX,
                          startClientY: e.clientY,
                          initial: {
                            x: field.x,
                            y: field.y,
                            width: field.width,
                            height: field.height,
                          },
                        });
                      }}
                      className={`absolute h-3 w-3 rounded-xs bg-white border-2 border-slate-900 shadow-xs z-30 ${className}`}
                    />
                  ))}
                </>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
