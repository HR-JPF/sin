# قالب «نموذج طلب الموافقة على إلتزام مالي» — دليل الربط مع المنصة

القالب نفس نموذجك (نفس الأقسام والنصوص والأسماء الثابتة والشعار)، بتنسيق أنظف وحجم A4 صفحة واحدة.
الفكرة بسيطة: **كل خانة لها معرّف**، والمنصة تعبّي الخانات بالقيم، وتترك **خانات التوقيع الثلاث** لآلية التوقيع عندها.

## الملفات

| الملف | الاستخدام |
|---|---|
| `commitment-form.html` | القالب في ملف واحد (HTML + CSS + JavaScript عادي). افتحه مباشرة وجرّب الأزرار أعلاه. |
| `CommitmentForm.tsx` | نفس القالب كمكوّن React، مناسب لتطبيقات AI Studio. |
| `form-schema.json` | تعريف الحقول وأماكن التواقيع (للربط البرمجي). |
| `form-blank.pdf` | نسخة PDF فاضية A4 بنفس التصميم (للمنصات اللي تشتغل على PDF). |
| `logo.jpg` | الشعار (مقصوص من ملف Excel حقك). |

## معرّفات الحقول

| المعرّف | الخانة | ملاحظة |
|---|---|---|
| `refNumber` | رقم الطلب | اختياري، يظهر أعلى النموذج فقط إذا عُبّئ |
| `department` | الإدارة | |
| `commitmentType` | نوع الإلتزام | الافتراضي «مالى» |
| `amount` | المبلغ | يُعرض كما يصل |
| `entityName` | اسم الجهة | |
| `justification` | المبررات | متعدد الأسطر |
| `deptManagerName` | مدير القسم | |
| `deptManagerDate` | تاريخ توقيع مدير القسم | |
| `budgetIncluded` | هل البند مدرجة بالموزانة التقديرية | `'yes'` أو `'no'` أو `null` |
| `financeManagerName` | اسم المدير المالي | الافتراضي «سلمان رده المالكي» |
| `financeManagerDate` | تاريخ توقيع المدير المالي | |
| `decision` | القرار | متعدد الأسطر |
| `ceoName` | اسم الرئيس التنفيذي | الافتراضي «د. عبدالله بن علي آل دربه» |
| `ceoDate` | تاريخ توقيع الرئيس التنفيذي | |
| `copyOriginal` / `copyTo` | الأصل / صورة | الافتراضي «الإدارة المالية» / «صاحب الطلب» |

## خانات التوقيع (تتركها فاضية والمنصة تضع توقيعها)

| المعرّف | مكانها | حجمها |
|---|---|---|
| `deptManager` | صف التوقيع تحت «مدير القسم» | 65.5 × 18 مم |
| `financeManager` | صف التوقيع تحت اسم المدير المالي | 65.5 × 18 مم |
| `ceo` | صف التوقيع تحت اسم الرئيس التنفيذي | 65.5 × 18 مم |

أي صورة أو عنصر تضعه داخل الخانة ينضبط تلقائياً على حجمها (بدون تمدد).

---

## الطريقة 1: HTML + JavaScript

انسخ من `commitment-form.html`: الجزء بين `بداية القالب` و`نهاية القالب`، وقسم `<style>` (حتى سطر «تنسيق صفحة العرض التجريبي» فقط)، وسكربت `CommitmentForm` (بدون «كود التجربة»). شريط التجربة وصفحته ما تحتاجها. بعدها:

```js
// تعبئة الحقول (كل ما يتغير شي في استمارتك استدعها من جديد)
CommitmentForm.fill({
  department: 'إدارة المشاريع',
  amount: '45,000 ريال',
  budgetIncluded: 'yes',
});

// وضع التوقيع بعد ما يوقّع المستخدم (رابط صورة، data URL، أو عنصر img/svg/canvas)
CommitmentForm.setSignature('ceo', signatureDataUrl);
CommitmentForm.fill({ ceoDate: '2026/12/11' });

CommitmentForm.getData();       // قراءة القيم الحالية
CommitmentForm.reset();         // تفريغ كل شي
CommitmentForm.print();         // طباعة النموذج فقط (اختر «حفظ كـ PDF»)
CommitmentForm.fit(containerEl) // تصغير تلقائي ليناسب الجوال
```

## الطريقة 2: React (AI Studio)

1. انسخ `CommitmentForm.tsx` إلى `components/` وضع `logo.jpg` في `public/`.
2. (اختياري) أضف خط Tajawal في `index.html`:
   `<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@fontsource/tajawal@5.3.1/400.css">` (وكذلك `500.css` و`700.css`).
3. استخدمه:

```tsx
import CommitmentForm, { CommitmentFormData, SignatureSlotId, printCommitmentForm } from './components/CommitmentForm';

const [form, setForm] = useState<CommitmentFormData>({});
const [sigs, setSigs] = useState<Partial<Record<SignatureSlotId, string>>>({});

<CommitmentForm data={form} signatures={sigs} fit />

// تعبئة الخانات من الاستمارة:
setForm(f => ({ ...f, department: 'إدارة المشاريع', budgetIncluded: 'yes' }));

// بعد توقيع الرئيس التنفيذي:
setSigs(s => ({ ...s, ceo: signatureDataUrl }));
setForm(f => ({ ...f, ceoDate: new Date().toLocaleDateString('en-CA').replace(/-/g, '/') }));
```

لو عندكم لوحة توقيع جاهزة وتبون تظهر داخل الخانة نفسها: `renderSignature={(slot) => <MySignaturePad slot={slot} />}`.
الخيارات: `theme="brand"` (ألوان الشعار بدل الأزرق الأصلي)، `logoSrc`، `showHints` (مربعات «توقيع هنا» للتجربة فقط).

## الطريقة 3: PDF + إحداثيات

للمنصات اللي تختم التواقيع على ملف PDF:

- اطبع النموذج المعبّأ إلى PDF (من المتصفح، أو Chromium/Puppeteer على السيرفر).
- حط صورة التوقيع على مستطيل الخانة باستخدام الإحداثيات من `form-schema.json` (`signatureSlots[].pt`، الأصل أسفل يسار الصفحة، مناسبة لـ pdf-lib):

```js
const r = schema.signatureSlots.find(s => s.id === 'ceo').pt;
const img = await pdf.embedPng(signaturePngBytes);
pdf.getPage(0).drawImage(img, { x: r.x, y: r.y, width: r.w, height: r.h });
```

- الإحداثيات الثابتة صحيحة للتصميم الافتراضي. لو طالت المبررات وتحرّكت الصفوف، اقرأ المواضع الفعلية من `CommitmentForm.getSlotRects()` (HTML) أو `getSignatureRects(el)` (React).
- `form-blank.pdf` هو نفس القالب فاضي إذا احتجته خلفية أو مرجع.

---

## برومبت جاهز للصقه في AI Studio

> عندي منصة توقيع إلكتروني. أبغى تضيف لها قالب «نموذج طلب الموافقة على إلتزام مالي».
> المرفق: ملف CommitmentForm.tsx (مكوّن React جاهز بتصميمه الكامل، لا تعدّل تصميمه ولا نصوصه ولا ترتيبه ولا الأسماء الثابتة فيه) وصورة logo.jpg.
> المطلوب:
> 1. أضف الملف في components/CommitmentForm.tsx وضع الشعار في public/logo.jpg.
> 2. اعمل شاشة تعبئة فيها حقول بنفس معرّفات CommitmentFormData (department, amount, entityName, justification, deptManagerName, budgetIncluded بخياري نعم/لا, decision ...) وكل ما أكتب تظهر القيمة فوراً داخل <CommitmentForm data={...} fit />.
> 3. خانات التوقيع الثلاث (deptManager, financeManager, ceo) اتركها فاضية، ووصّلها بآلية التوقيع الموجودة عندنا عبر الخاصية signatures أو renderSignature. وبعد التوقيع عبّي تاريخ التوقيع في deptManagerDate / financeManagerDate / ceoDate.
> 4. أضف زر «طباعة / PDF» يستدعي printCommitmentForm().

## ملاحظات

- **أخطاء إملائية في النموذج الأصلي** تركتها كما هي حفاظاً على النص المعتمد: «إلتزام» (الالتزام)، «الموزانة» (الموازنة)، «مدرجة» (مدرج)، «مالى» (مالي)، «الأداء المالى». تعديلها سطر واحد لكل نص داخل القالب.
- الأسماء الثابتة (المدير المالي والرئيس التنفيذي) هي قيم افتراضية، تتغير بتمرير `financeManagerName` / `ceoName`.
- السعة: المبررات تتسع لحوالي 6 أسطر مع القرار سطرين في صفحة واحدة، بعدها ينتقل النموذج لصفحة ثانية.
- الألوان كلها متغيّرات في أول الـ CSS (`--cf-*`) إذا بغيتم هوية بصرية ثانية.
