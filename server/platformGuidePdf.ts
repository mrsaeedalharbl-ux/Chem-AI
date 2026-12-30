import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

async function findChromiumExecutable(): Promise<string | null> {
  const candidates = [
    process.env['CHROMIUM_PATH'],
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
  ].filter((v): v is string => Boolean(v));

  for (const bin of candidates) {
    try {
      await fs.access(bin);
      return bin;
    } catch {
      // try next
    }
  }

  // Also check Playwright-installed chromium binary in cache
  const cacheRoots = [
    path.join(os.homedir(), '.cache', 'ms-playwright'),
    '/root/.cache/ms-playwright',
    '/ms-playwright',
  ];
  for (const root of cacheRoots) {
    try {
      const entries = await fs.readdir(root);
      for (const entry of entries) {
        if (entry.startsWith('chromium')) {
          const subCandidates = [
            path.join(root, entry, 'chrome-linux', 'chrome'),
            path.join(root, entry, 'chrome-linux64', 'chrome'),
            path.join(root, entry, 'chrome-headless-shell-linux64', 'chrome-headless-shell'),
            path.join(root, entry, 'chrome-headless-shell-linux', 'chrome-headless-shell'),
          ];
          for (const candidateBin of subCandidates) {
            try {
              await fs.access(candidateBin);
              return candidateBin;
            } catch {
              // continue
            }
          }
        }
      }
    } catch {
      // ignore missing cache dir
    }
  }

  return null;
}

export function buildPlatformGuideHtml(generatedDateIso: string): string {
  const dateLabel = generatedDateIso.slice(0, 10);

  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <title>ChromAI 5.0 — الدليل الشامل لمكونات المنصة وطريقة العمل والإجراءات</title>
  <style>
    @page {
      size: A4 portrait;
      margin: 16mm 14mm 18mm 14mm;
      @bottom-left {
        content: "ChromAI 5.0 — الدليل الشامل للمنصة والإجراءات التشغيلية";
        font-family: "Noto Sans Arabic", "DejaVu Sans", Arial, sans-serif;
        font-size: 8pt;
        color: #64748b;
      }
      @bottom-right {
        content: "صفحة " counter(page) " من " counter(pages);
        font-family: "Noto Sans Arabic", "DejaVu Sans", Arial, sans-serif;
        font-size: 8pt;
        color: #64748b;
      }
    }
    * {
      box-sizing: border-box;
    }
    body {
      margin: 0;
      padding: 0;
      font-family: "Noto Sans Arabic", "DejaVu Sans", "Segoe UI", Tahoma, Arial, sans-serif;
      color: #0f172a;
      background: #ffffff;
      font-size: 9.6pt;
      line-height: 1.62;
      direction: rtl;
    }
    .cover {
      border: 1.5px solid #cbd5e1;
      border-top: 6px solid #1d4ed8;
      border-radius: 8px;
      padding: 26px 24px;
      background: linear-gradient(180deg, #f8fafc 0%, #ffffff 65%);
      page-break-after: always;
    }
    .brand-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      border-bottom: 1px solid #e2e8f0;
      padding-bottom: 14px;
      margin-bottom: 22px;
    }
    .brand-mark {
      display: inline-flex;
      align-items: center;
      gap: 10px;
      font-size: 18pt;
      font-weight: 800;
      color: #0f172a;
    }
    .brand-box {
      display: inline-block;
      background: #0f172a;
      color: #ffffff;
      font-family: monospace;
      font-size: 11pt;
      padding: 4px 8px;
      border-radius: 5px;
    }
    .brand-accent {
      color: #1d4ed8;
    }
    .doc-meta {
      font-size: 8.5pt;
      color: #475569;
      text-align: left;
      direction: ltr;
      font-family: monospace;
    }
    .cover h1 {
      font-size: 21pt;
      line-height: 1.35;
      margin: 0 0 10px 0;
      color: #0f172a;
    }
    .cover .subtitle {
      font-size: 11pt;
      color: #334155;
      margin: 0 0 22px 0;
    }
    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 10px;
      margin: 18px 0 22px 0;
    }
    .kpi-card {
      border: 1px solid #e2e8f0;
      border-radius: 6px;
      padding: 10px 12px;
      background: #ffffff;
    }
    .kpi-label {
      font-size: 7.8pt;
      color: #64748b;
    }
    .kpi-value {
      font-size: 12.5pt;
      font-weight: 700;
      color: #1d4ed8;
      font-family: monospace;
      direction: ltr;
      unicode-bidi: embed;
      text-align: right;
      margin-top: 2px;
    }
    .toc-box {
      border: 1px solid #e2e8f0;
      border-radius: 6px;
      padding: 14px 18px;
      background: #f8fafc;
      margin-top: 16px;
    }
    .toc-title {
      font-size: 10.5pt;
      font-weight: 700;
      margin-bottom: 8px;
      color: #0f172a;
    }
    .toc-list {
      margin: 0;
      padding-right: 18px;
      font-size: 9.2pt;
      color: #1e293b;
    }
    .toc-list li {
      margin-bottom: 4px;
    }
    .notice-box {
      margin-top: 18px;
      padding: 10px 14px;
      border: 1px solid #cbd5e1;
      background: #f1f5f9;
      border-radius: 6px;
      font-size: 8.5pt;
      color: #334155;
    }
    h2 {
      font-size: 13.5pt;
      color: #0f172a;
      border-bottom: 2px solid #1d4ed8;
      padding-bottom: 4px;
      margin: 18px 0 10px 0;
      page-break-after: avoid;
    }
    h3 {
      font-size: 10.8pt;
      color: #1e3a8a;
      margin: 13px 0 6px 0;
      page-break-after: avoid;
    }
    p {
      margin: 0 0 8px 0;
    }
    ul, ol {
      margin: 0 0 10px 0;
      padding-right: 18px;
    }
    li {
      margin-bottom: 3px;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      margin: 8px 0 14px 0;
      font-size: 8.4pt;
    }
    th, td {
      border: 1px solid #cbd5e1;
      padding: 6px 8px;
      text-align: right;
      vertical-align: top;
    }
    th {
      background: #f1f5f9;
      color: #0f172a;
      font-weight: 700;
    }
    tr {
      page-break-inside: avoid;
    }
    .mono {
      font-family: "DejaVu Sans Mono", Consolas, monospace;
      direction: ltr;
      unicode-bidi: embed;
      font-size: 8.2pt;
      color: #1e293b;
    }
    .flow-grid {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 8px;
      margin: 10px 0 14px 0;
    }
    .flow-step {
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      padding: 9px 10px;
      background: #f8fafc;
      page-break-inside: avoid;
    }
    .flow-num {
      font-family: monospace;
      font-size: 8pt;
      font-weight: 700;
      color: #1d4ed8;
      margin-bottom: 3px;
    }
    .flow-title {
      font-weight: 700;
      font-size: 9pt;
      color: #0f172a;
      margin-bottom: 3px;
    }
    .flow-desc {
      font-size: 8.1pt;
      color: #475569;
    }
    .sop-card {
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      padding: 11px 14px;
      margin-bottom: 10px;
      background: #ffffff;
      page-break-inside: avoid;
    }
    .sop-head {
      font-weight: 700;
      font-size: 9.8pt;
      color: #0f172a;
      margin-bottom: 5px;
      border-bottom: 1px solid #e2e8f0;
      padding-bottom: 4px;
    }
    .page-break {
      page-break-before: always;
    }
    .two-col {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 10px;
    }
    .small-note {
      font-size: 8.2pt;
      color: #475569;
    }
  </style>
</head>
<body>

  <!-- ======================= COVER PAGE ======================= -->
  <section class="cover">
    <div class="brand-row">
      <div class="brand-mark">
        <span class="brand-box">CA</span>
        <span>Chrom<span class="brand-accent">AI</span></span>
      </div>
      <div class="doc-meta">
        Version 5.0 Commercial SaaS<br />
        Document Date: ${dateLabel}
      </div>
    </div>

    <h1>الدليل الشامل لمنصة ChromAI 5.0<br />مكونات الموقع، طريقة العمل، والإجراءات التشغيلية</h1>
    <p class="subtitle">
      مرجع تقني وتشغيلي متكامل يوضح بنية المنصة التجارية السحابية للكروماتوغرافيا والكيمياء التحليلية وإدارة المختبرات متعددة المؤسسات، مع شرح تفصيلي لجميع الوحدات العلمية والتجارية ومسارات العمل والأمن والخصوصية.
    </p>

    <div class="kpi-grid">
      <div class="kpi-card">
        <div class="kpi-label">إجمالي الوحدات الوظيفية</div>
        <div class="kpi-value">31 Modules</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">جداول PostgreSQL الحية</div>
        <div class="kpi-value">32 Tables</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">أدوار الصلاحيات (RBAC)</div>
        <div class="kpi-value">7 Roles</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">الاختبارات المنفّذة بنجاح</div>
        <div class="kpi-value">35 / 35 PASS</div>
      </div>
    </div>

    <div class="toc-box">
      <div class="toc-title">محتويات الدليل</div>
      <ol class="toc-list">
        <li>نظرة عامة على المنصة والبنية التقنية (Frontend، Backend، قاعدة البيانات، والأمن).</li>
        <li>خريطة جميع مكونات الموقع الـ 31 موزعة على 6 مجموعات وظيفية متكاملة.</li>
        <li>آلية عمل المنصة من البداية حتى النهاية (دورة حياة الإشارة التحليلية والعينة).</li>
        <li>الأدوار التجارية وصلاحيات الوصول (مصفوفة RBAC ذات الـ 7 مستويات).</li>
        <li>الإجراءات التشغيلية القياسية (SOPs): الإعداد، التحليل، المراجعة والقفل، مكتبة الطرق، بوابة العملاء، التكامل، والخصوصية.</li>
        <li>الاشتراكات، حدود الاستهلاك (Quotas)، واجهات REST API v1 و Webhooks، والإفصاحات الشفافة.</li>
      </ol>
    </div>

    <div class="notice-box">
      <strong>إفصاح علمي وتنظيمي شفاف:</strong> صُممت منصة ChromAI 5.0 لتقديم حسابات كروماتوغرافية وإحصائية حتمية قابلة للتحقق وتوثيق تشغيلي محكم للمختبرات والجامعات والشركات. لا تدّعي المنصة حالياً الحصول على اعتماد تنظيمي رسمي وفق <strong>FDA 21 CFR Part 11</strong> أو <strong>ISO/IEC 17025</strong>، كما أن بوابة الدفع الإلكترونية قابلة للربط وحالتها الافتراضية <span class="mono">Not Configured</span> دون تخزين أي بطاقات ائتمانية.
    </div>
  </section>

  <!-- ======================= SECTION 1: ARCHITECTURE ======================= -->
  <h2>1. نظرة عامة والبنية التقنية للنظام (System Architecture)</h2>
  <p>
    تعمل <strong>ChromAI 5.0</strong> كمنصة ويب تجارية متعددة المؤسسات (Multi-Tenant Commercial SaaS) تجمع بين محرك حسابي علمي دقيق للكروماتوغرافيا والمطيافية، ونظام عمليات مخبرية (LIMS/ELN)، وسير عمل مراجعة واعتماد علمي، وبوابة عملاء، وتحليلات أعمال المختبر (BI)، وواجهات برمجية للتكامل مع الأنظمة الخارجية.
  </p>

  <table>
    <thead>
      <tr>
        <th style="width: 24%;">الطبقة التقنية</th>
        <th style="width: 30%;">التقنيات المعتمدة</th>
        <th>الدور الوظيفي وضوابط الحماية</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td><strong>واجهة المستخدم (Frontend)</strong></td>
        <td><span class="mono">React 19 · Vite 8 · TypeScript · Tailwind CSS v4</span></td>
        <td>واجهة ثنائية اللغة (عربي RTL / إنجليزي LTR)، وضع فاتح وداكن، بحث موحد (<span class="mono">Ctrl/Cmd+K</span>)، ووضع تجربة اصطناعي معزول (<span class="mono">?demo=1</span>) مع جولة تفاعلية من 8 خطوات.</td>
      </tr>
      <tr>
        <td><strong>الخادم الخلفي (Backend API)</strong></td>
        <td><span class="mono">Node.js · Express · tsx · Drizzle ORM</span></td>
        <td>يوفر جميع واجهات المصادقة، إدارة المؤسسات والفوترة، بوابة العملاء، المراجعة العلمية، مكتبة الطرق، BI، REST API v1، ومواصفات <span class="mono">/api/openapi.json</span> مع ترويسات أمنية وتحديد معدل الطلبات.</td>
      </tr>
      <tr>
        <td><strong>قاعدة البيانات (Database)</strong></td>
        <td><span class="mono">Google Cloud SQL (PostgreSQL) — 32 Tables</span></td>
        <td>عزل صارم على مستوى المؤسسة (<span class="mono">organization_id</span>) ومساحة المختبر (<span class="mono">workspace_id</span>) والمالك، مع سياسات <span class="mono">Row-Level Security (RLS)</span>، سجل تدقيق غير قابل للتعديل بسلسلة تجزئة SHA-256، وقفل للإصدارات المعتمدة.</td>
      </tr>
      <tr>
        <td><strong>المصادقة والهوية (Auth)</strong></td>
        <td><span class="mono">Firebase Auth · scrypt · TOTP MFA · X-API-Key</span></td>
        <td>تسجيل دخول عبر Google أو بريد وكلمة مرور مشفرة بـ <span class="mono">scrypt</span>، جلسات قاعدة بيانات قابلة للإلغاء عبر كوكيز <span class="mono">HttpOnly</span> (دون حفظ رموز الدخول في <span class="mono">localStorage</span>)، ومصادقة ثنائية اختيارية AES-256-GCM.</td>
      </tr>
      <tr>
        <td><strong>الخزنة الخاصة وتقارير PDF</strong></td>
        <td><span class="mono">storage/private · HMAC-SHA256 · Headless Chromium</span></td>
        <td>حفظ الملفات الخام والتقارير خارج المسارات العامة، التحقق من البايتات السحرية والامتداد (حتى 15MB)، روابط تحميل موقّعة صالحة لـ 180 ثانية فقط، وتوليد تقارير A4 PDF ثنائية اللغة بدقة متجهية عالية.</td>
      </tr>
      <tr>
        <td><strong>بوابة الذكاء الاصطناعي (Gemini Proxy)</strong></td>
        <td><span class="mono">@google/genai (Server-Only GEMINI_API_KEY)</span></td>
        <td>مفتاح Gemini محفوظ على الخادم فقط، ويُمنع الإرسال (HTTP 403) ما لم يفعّل المستخدم الموافقة الصريحة لكل فئة بيانات مع تنقيح تلقائي للمعرفات الشخصية (PII Redaction).</td>
      </tr>
    </tbody>
  </table>

  <!-- ======================= SECTION 2: ALL 31 MODULES ======================= -->
  <h2>2. خريطة جميع مكونات الموقع (31 وحدة في 6 مجموعات)</h2>
  <p>
    ينقسم الموقع إلى <strong>واجهة تجارية عامة</strong> (للزوار والعملاء الجدد: نظرة عامة، المميزات، الأسعار الحية من قاعدة البيانات، التوثيق وOpenAPI، نموذج طلب المبيعات، وتسجيل الدخول/التجربة الآمنة)، و<strong>مساحة عمل مخبرية</strong> تضم 6 مجموعات رئيسية في القائمة الجانبية:
  </p>

  <h3>المجموعة الأولى: الكروماتوغرافيا الأساسية (Chromatography — 7 وحدات)</h3>
  <table>
    <thead>
      <tr>
        <th style="width: 24%;">اسم المكون</th>
        <th>الوظيفة الأساسية والمخرجات العلمية</th>
      </tr>
    </thead>
    <tbody>
      <tr><td><strong>1. لوحة التحكم (Dashboard)</strong></td><td>ملخص فوري للتحليل النشط، عدد القمم، جودة المعايرة (R²)، حالة ضبط الجودة (QC)، أحدث السجلات والتقارير، واختصارات التنقل السريع.</td></tr>
      <tr><td><strong>2. تحليل جديد (New Analysis)</strong></td><td>استيراد بيانات الكروماتوجرام الحقيقية بصيغ <span class="mono">CSV / TXT / TSV / JCAMP-DX / XLSX</span> أو رقمنة صور الكروماتوجرام (مع وسم تقريبي واضح)، واختيار الجهاز والكاشف.</td></tr>
      <tr><td><strong>3. عارض الكروماتوجرام (Viewer)</strong></td><td>رسم تفاعلي للإشارة الأصلية والمعالجة وخط الأساس وتظليل التكامل مع التكبير المربعي والتحريك، وفاحص القمة المحددة، وتصدير PNG/SVG/CSV.</td></tr>
      <tr><td><strong>4. اكتشاف القمم (Peak Detection)</strong></td><td>ضبط سلسلة معالجة الإشارة: تنعيم Savitzky-Golay، تصحيح خط الأساس (AsLS أو متعدد الحدود)، إزالة الانحراف الخطي، ومعايير S/N والبروز وعرض القمة.</td></tr>
      <tr><td><strong>5. تكامل القمم (Peak Integration)</strong></td><td>تعديل حدود التكامل يدوياً (بداية/نهاية القمة) أو تلقائياً (خط الأساس، وادي-لوادي، مماسي) مع إعادة حساب المساحة والارتفاع وUSP Tf وAs وRs وN وHETP فوراً.</td></tr>
      <tr><td><strong>6. التحليل الكمي (Quantitative Analysis)</strong></td><td>بناء منحنى المعايرة (معيار خارجي/داخلي)، انحدار خطي موزون (<span class="mono">1/x, 1/x²</span>)، حساب حدود الكشف والقياس (<span class="mono">LOD / LOQ</span> وفق ICH Q2)، تقدير العينات المجهولة، معامل التخفيف، ونسبة الاسترجاع.</td></tr>
      <tr><td><strong>7. مقارنة العينات (Sample Comparison)</strong></td><td>تراكب عدة كروماتوجرامات على محور واحد لرصد انزياح زمن الاحتجاز (RT Drift)، مقارنة مساحات القمم، ومقارنة الدفعات الإنتاجية.</td></tr>
    </tbody>
  </table>

  <h3>المجموعة الثانية: العلوم التحليلية المتقدمة (Analytical Science — 5 وحدات)</h3>
  <table>
    <thead>
      <tr>
        <th style="width: 24%;">اسم المكون</th>
        <th>الوظيفة الأساسية والمخرجات العلمية</th>
      </tr>
    </thead>
    <tbody>
      <tr><td><strong>8. الذكاء الطيفي (Spectral Intelligence)</strong></td><td>تحليل أطياف <span class="mono">FTIR / UV-Vis / Raman</span>، إزالة خط الأساس، تحديد قمم المجموعات الوظيفية، ومطابقة المكتبة المرجعية (مثل مطابقة الأسبرين) بدقة حسابية.</td></tr>
      <tr><td><strong>9. تطوير الطرق وDoE (Method Dev)</strong></td><td>تصميم التجارب العاملية و <span class="mono">Central Composite Design (CCD)</span>، ونمذجة سطح الاستجابة التربيعي (<span class="mono">RSM</span>) لتحسين ظروف الفصل.</td></tr>
      <tr><td><strong>10. التحقق من الطرق (Method Validation)</strong></td><td>تقييم معايير <span class="mono">ICH Q2(R2)</span>: الخطية، الدقة، التكرارية، الانتقائية، المتانة، وعدم اليقين ضمن معايير قبول قابلة للتخصيص لكل مختبر.</td></tr>
      <tr><td><strong>11. الكيمياء القياسية (Chemometrics)</strong></td><td>تحليل المكونات الرئيسية (<span class="mono">PCA</span>)، رصد الشواذ عبر <span class="mono">Hotelling T²</span>، انحدار <span class="mono">PLS1</span> مع التحقق المتقاطع (<span class="mono">LOOCV</span>)، التصنيف <span class="mono">PLS-DA</span>، والتجميع <span class="mono">K-Means</span>.</td></tr>
      <tr><td><strong>12. أدوات المختبر الذكية (Smart Lab Toolkit)</strong></td><td>حاسبات مخبرية حتمية للمولارية، التخفيف (<span class="mono">C1V1=C2V2</span>)، التحويل لـ ppm/ppb، قانون بير-لامبرت، الاستخلاص، والإحصاء التحليلي (<span class="mono">GUM</span>).</td></tr>
    </tbody>
  </table>

  <div class="page-break"></div>

  <h3>المجموعة الثالثة: الذكاء الاصطناعي وضبط الجودة (AI &amp; Quality — 4 وحدات)</h3>
  <table>
    <thead>
      <tr>
        <th style="width: 24%;">اسم المكون</th>
        <th>الوظيفة الأساسية وضوابط الاستخدام</th>
      </tr>
    </thead>
    <tbody>
      <tr><td><strong>13. المساعد المخبري الذكي (AI Lab Copilot)</strong></td><td>مساعد تحليلي مدعوم بـ Gemini لتفسير القمم والانحرافات ونتائج المعايرة؛ يعمل <strong>فقط</strong> بعد موافقة صريحة محفوظة على الخادم ومع تنقيح PII ووسم جميع مخرجاته كـ <span class="mono">ai-suggested</span>.</td></tr>
      <tr><td><strong>14. ضبط الجودة (Quality Control — QC)</strong></td><td>مخططات شيهارت وليفي-جينينغز (<span class="mono">Levey-Jennings</span>)، وتقييم قواعد ويستغارد (<span class="mono">1-2s, 1-3s, 2-2s, R-4s</span>) مع تنبيهات الرفض والانجراف.</td></tr>
      <tr><td><strong>15. استكشاف الأعطال (Troubleshooting)</strong></td><td>تشخيص مشكلات الكروماتوغرافيا الشائعة (ارتفاع الضغط الخلفي، تذييل القمم، القمم الشبحية، الترحيل Carryover، نزيف العمود) مع خطوات معالجة منهجية.</td></tr>
      <tr><td><strong>16. مساعد المعرفة العلمية (Research)</strong></td><td>مساعد بحث مرجعي للمنهجيات التحليلية ومعايير <span class="mono">USP / EPA / AOAC / ICH</span> مع ضوابط الموافقة الصريحة للذكاء الاصطناعي.</td></tr>
    </tbody>
  </table>

  <h3>المجموعة الرابعة: عمليات المختبر والحوكمة العلمية (Lab Operations — 5 وحدات)</h3>
  <table>
    <thead>
      <tr>
        <th style="width: 24%;">اسم المكون</th>
        <th>الوظيفة الأساسية والمخرجات</th>
      </tr>
    </thead>
    <tbody>
      <tr><td><strong>17. إدارة العينات والدفتر (LIMS &amp; ELN)</strong></td><td>تسجيل العينات برموز <span class="mono">QR</span>، تتبع الكواشف الكيميائية (CAS وتاريخ الصلاحية)، المعايير المرجعية (CRM)، وتدوين ملاحظات الدفتر الإلكتروني ELN.</td></tr>
      <tr><td><strong>18. ذكاء الأجهزة التحليلية (Instruments)</strong></td><td>سجل الأجهزة (<span class="mono">HPLC, UHPLC, GC, LC-MS, ICP-MS, FTIR</span>)، حالتها التشغيلية، وسجل الصيانة الدورية والمعايرة.</td></tr>
      <tr><td><strong>19. أتمتة سير العمل (Workflow Automation)</strong></td><td>محرك تنبيهات آلي لرصد الكواشف/المعايير القريبة من الانتهاء، إخفاقات QC، والعينات المعلقة في قائمة العمل.</td></tr>
      <tr><td><strong>20. مكتبة الطرق التحليلية (Method Library)</strong></td><td>مستودع مركزي مؤرخ بالإصدارات لطرق <span class="mono">HPLC/UHPLC/GC/GC-MS/IC/UV-Vis/FTIR/Raman</span> مع قوالب مرجعية جاهزة، النسخ، التمييز الصارم بين <span class="mono">Published</span> و <span class="mono">User-Created</span> وبين <span class="mono">Unverified Draft</span> و <span class="mono">Verified Approved</span>.</td></tr>
      <tr><td><strong>21. المراجعة والاعتماد العلمي (Review &amp; Approval)</strong></td><td>سير عمل من <strong>6 مراحل</strong> يبدأ بمعالجة المحلل وينتهي بالاعتماد النهائي وإصدار التقرير، مع توقيع داخلي بـ SHA-256 وقفل الإصدار المعتمد ضد أي تعديل مباشر (<span class="mono">409 Conflict</span>).</td></tr>
    </tbody>
  </table>

  <h3>المجموعة الخامسة: الأعمال والمنصة التجارية (Commercial &amp; SaaS — 6 وحدات)</h3>
  <table>
    <thead>
      <tr>
        <th style="width: 24%;">اسم المكون</th>
        <th>الوظيفة الأساسية والحوكمة التجارية</th>
      </tr>
    </thead>
    <tbody>
      <tr><td><strong>22. المؤسسة والاشتراكات (Organization &amp; Billing)</strong></td><td>إنشاء المؤسسات والتبديل بينها، إضافة مساحات مختبرات مستقلة، دعوة الأعضاء بالبريد الإلكتروني وتعيين الأدوار الـ 7، متابعة استهلاك الحصص وتنبيهات تجاوز 80%، إدارة الخطط والفواتير وسجل الفوترة (محجوبة عن المحلل القياسي بـ <span class="mono">403</span>).</td></tr>
      <tr><td><strong>23. بوابة العملاء والمشاركة (Customer Portal)</strong></td><td>استلام طلبات العينات الخارجية وتتبعها عبر 6 حالات، طلب إعادة التحليل، وإصدار روابط مشاركة مؤقتة (<span class="mono">/api/share/shr_...</span>) بانتهاء صلاحية وسجل دخول وإلغاء فوري (<span class="mono">410 Gone</span>) دون تسريب أي بيانات داخلية.</td></tr>
      <tr><td><strong>24. تحليلات أعمال المختبر (Laboratory BI)</strong></td><td>12 مؤشر أداء رئيسياً (إجمالي/مكتمل/معلق/متأخر، متوسط زمن الإنجاز TAT، معدل إعادة التحليل، نجاح QC، كفاءة وتوقف الأجهزة، التخزين، AI)، رسم نشاط 6 أشهر، فلاتر، تخصيص البطاقات، تصدير CSV/JSON، وحاسبة تكلفة اختيارية بإدخال مدير المختبر فقط.</td></tr>
      <tr><td><strong>25. واجهة API والويب هوك (API &amp; Webhooks)</strong></td><td>إصدار مفاتيح <span class="mono">X-API-Key: chak_...</span> مقيدة بالنطاقات وسقف الدور (تُعرض مرة واحدة)، سجل استدعاءات REST v1، تسجيل نقاط Webhook محمية من SSRF لـ 7 أحداث بتوقيع <span class="mono">HMAC-SHA256</span>، ورابط <span class="mono">/api/openapi.json</span>.</td></tr>
      <tr><td><strong>26. مساعد الإعداد الذكي (Setup Assistant)</strong></td><td>معالج إعداد محفوظ في قاعدة البيانات من <strong>10 خطوات</strong> لتجهيز المؤسسة والمختبر والتقنيات والأجهزة والأدوار والطرق والفريق، مع إمكانية التخطي والعودة التدريجية.</td></tr>
      <tr><td><strong>27. إدارة المنصة (Platform Admin)</strong></td><td>لوحة محصورة بـ <span class="mono">Platform Support Administrator</span> تعرض إحصائيات تشغيلية مجمّعة فقط، صحة الخدمات، طلبات المبيعات، وتعديل أسعار وحدود الخطط التجريبية — <strong>مع صفر وصول تلقائي لبيانات المختبرات التحليلية</strong>.</td></tr>
    </tbody>
  </table>

  <h3>المجموعة السادسة: السجلات والنظام (Records &amp; System — 4 وحدات)</h3>
  <table>
    <thead>
      <tr>
        <th style="width: 24%;">اسم المكون</th>
        <th>الوظيفة الأساسية</th>
      </tr>
    </thead>
    <tbody>
      <tr><td><strong>28. سجل التحليلات والتحقق (History &amp; Verification)</strong></td><td>أرشيف التحليلات المحفوظة في PostgreSQL مع إمكانية الاستعادة والنسخ، سجل التدقيق (Audit Log)، وتشغيل اختبارات التحقق الخوارزمي الـ 7.</td></tr>
      <tr><td><strong>29. التقارير العلمية (Reports)</strong></td><td>إنشاء وتحميل تقارير A4 PDF احترافية ثنائية اللغة عبر Chromium بدون واجهة، مع حفظ تلقائي في الخزنة الخاصة وروابط تحميل موقعة قصيرة الأجل.</td></tr>
      <tr><td><strong>30. الأمن والخصوصية (Security &amp; Privacy)</strong></td><td>إدارة المصادقة الثنائية (TOTP MFA)، الجلسات النشطة، موافقة Gemini AI لكل فئة بيانات، تفويضات الدعم المؤقتة، النسخ الاحتياطي والاستعادة بـ SHA-256، تصدير البيانات، وحذف الحساب.</td></tr>
      <tr><td><strong>31. الإعدادات (Settings)</strong></td><td>تبديل اللغة (عربي RTL / إنجليزي LTR)، الوضع الفاتح والداكن، وإدارة ملفات الأجهزة التحليلية المخصصة.</td></tr>
    </tbody>
  </table>

  <div class="page-break"></div>

  <!-- ======================= SECTION 3: HOW IT WORKS ======================= -->
  <h2>3. طريقة عمل الموقع ودورة حياة البيانات (How It Works)</h2>
  <p>
    صُمم تدفق العمل داخل <strong>ChromAI 5.0</strong> لضمان سلامة البيانات الخام (Data Integrity)، والفصل الصارم بين المؤسسات، وقابلية التتبع من لحظة وصول العينة حتى تسليم التقرير النهائي للعميل:
  </p>

  <div class="flow-grid">
    <div class="flow-step">
      <div class="flow-num">المرحلة 01</div>
      <div class="flow-title">الاستقبال والهوية</div>
      <div class="flow-desc">يسجل المستخدم دخوله (Google أو كلمة مرور + MFA)، فيحدد الخادم مؤسسته (<span class="mono">orgId</span>) ومختبره (<span class="mono">wsId</span>) ودوره الفعلي من قاعدة البيانات.</div>
    </div>
    <div class="flow-step">
      <div class="flow-num">المرحلة 02</div>
      <div class="flow-title">الاستيراد وحفظ الخام</div>
      <div class="flow-desc">تُرفع بيانات الكروماتوجرام أو الطيف وتُحفظ مصفوفات الزمن والإشارة الأصلية دون أي تعديل لضمان إمكانية إعادة الحساب لاحقاً.</div>
    </div>
    <div class="flow-step">
      <div class="flow-num">المرحلة 03</div>
      <div class="flow-title">المعالجة الحتمية DSP</div>
      <div class="flow-desc">يطبق المحرك تنعيم Savitzky-Golay وتصحيح خط الأساس AsLS ويكتشف القمم ويحسب RT والمساحة وTf وRs وN وHETP وS/N حتمياً.</div>
    </div>
    <div class="flow-step">
      <div class="flow-num">المرحلة 04</div>
      <div class="flow-title">المعايرة وQC والذكاء</div>
      <div class="flow-desc">تُحسب التركيزات عبر المنحنى القياسي الموزون (ICH Q2) وتُفحص قواعد ويستغارد، ويمكن طلب تفسير AI فقط بعد موافقة صريحة منقّحة من PII.</div>
    </div>
    <div class="flow-step">
      <div class="flow-num">المرحلة 05</div>
      <div class="flow-title">المراجعة والقفل</div>
      <div class="flow-desc">يمر التحليل المحفوظ بمراحل المراجعة الـ 6 حتى الاعتماد النهائي الذي يوثّق توقيع SHA-256 ويقفل الإصدار ضد التعديل المباشر (<span class="mono">409</span>).</div>
    </div>
    <div class="flow-step">
      <div class="flow-num">المرحلة 06</div>
      <div class="flow-title">التقرير والمشاركة وBI</div>
      <div class="flow-desc">يُصدر تقرير A4 PDF داخل الخزنة الخاصة، ويُشارك عبر رابط مؤقت قابل للإلغاء مع تحديث مؤشرات BI وإرسال أحداث Webhook الموقّعة.</div>
    </div>
  </div>

  <!-- ======================= SECTION 4: RBAC MATRIX ======================= -->
  <h2>4. الأدوار التجارية وصلاحيات الوصول — <span dir="ltr" style="unicode-bidi: embed;">7-Tier RBAC Matrix</span></h2>
  <p>
    يفرض الخادم مصفوفة الصلاحيات على كل مسار API دون الاعتماد على واجهة المستخدم وحدها، مع فصل صارم بين المهام العلمية، والمالية، وإدارة المنصة:
  </p>

  <table>
    <thead>
      <tr>
        <th>الدور (Role)</th>
        <th>التحليل العلمي</th>
        <th>المراجعة والاعتماد</th>
        <th>تحقق الطرق (QA)</th>
        <th>الفوترة وإدارة المؤسسة</th>
        <th>API و Webhooks</th>
        <th>لوحة BI</th>
        <th>إدارة المنصة</th>
      </tr>
    </thead>
    <tbody>
      <tr><td><strong>Organization Owner</strong></td><td>كامل</td><td>نعم</td><td>نعم</td><td>كامل</td><td>كامل</td><td>نعم</td><td>لا</td></tr>
      <tr><td><strong>Laboratory Administrator</strong></td><td>كامل</td><td>نعم</td><td>نعم</td><td>كامل</td><td>كامل</td><td>نعم</td><td>لا</td></tr>
      <tr><td><strong>QA Manager</strong></td><td>قراءة ومراجعة</td><td>نعم</td><td>نعم</td><td>محجوب (403)</td><td>محجوب</td><td>نعم</td><td>لا</td></tr>
      <tr><td><strong>Laboratory Reviewer</strong></td><td>قراءة ومراجعة</td><td>نعم</td><td>لا</td><td>محجوب (403)</td><td>محجوب</td><td>نعم</td><td>لا</td></tr>
      <tr><td><strong>Laboratory Analyst</strong></td><td>إنشاء ومعالجة</td><td>لا (403)</td><td>مسودة فقط</td><td>محجوب (403)</td><td>محجوب</td><td>محجوب</td><td>لا</td></tr>
      <tr><td><strong>External Customer</strong></td><td>طلباته فقط</td><td>لا</td><td>لا</td><td>محجوب (403)</td><td>محجوب</td><td>محجوب</td><td>لا</td></tr>
      <tr><td><strong>Platform Support Admin</strong></td><td><strong>صفر وصول تلقائي</strong></td><td>لا</td><td>لا</td><td>إحصائيات مجمّعة فقط</td><td>لا</td><td>لا</td><td>نعم</td></tr>
    </tbody>
  </table>

  <!-- ======================= SECTION 5: STANDARD OPERATING PROCEDURES ======================= -->
  <h2>5. الإجراءات التشغيلية القياسية داخل الموقع (Procedures / SOPs)</h2>

  <div class="sop-card">
    <div class="sop-head">الإجراء الأول: التسجيل وتهيئة المؤسسة الجديدة (Smart Onboarding — 10 خطوات)</div>
    <ol>
      <li>من الصفحة الرئيسية، أنشئ حساباً عبر <strong>Google (Firebase Auth)</strong> أو بالبريد الإلكتروني وكلمة مرور قوية (10 أحرف على الأقل تشمل أحرفاً كبيرة وصغيرة ورقماً).</li>
      <li>ينشئ النظام تلقائياً: مؤسسة معزولة، مساحة مختبر أولى، وفترة تجربة 14 يوماً على خطة <span class="mono">Laboratory</span>.</li>
      <li>افتح <strong>الأعمال والمنصة التجارية ← مساعد الإعداد الذكي</strong> لاستكمال الخطوات الـ 10 (تخصص المختبر، التقنيات، الأجهزة، الأدوار، قواعد QC، الطرق المرجعية، دعوة الفريق، التشغيل الاصطناعي، وتفضيلات خصوصية AI) مع حفظ التقدم تلقائياً.</li>
    </ol>
  </div>

  <div class="sop-card">
    <div class="sop-head">الإجراء الثاني: إدارة المؤسسات المتعددة، المختبرات، والفريق والاشتراكات</div>
    <ol>
      <li>من <strong>المؤسسة والاشتراكات ← المؤسسات والمختبرات</strong> يمكنك إنشاء مؤسسة جديدة أو إضافة مساحات مختبرات مستقلة داخل نفس المؤسسة (يُفرض الحد الأقصى للمختبرات حسب الخطة على الخادم).</li>
      <li>من تبويب <strong>الفريق والدعوات والأدوار</strong> أدخل بريد الزميل واختر دوره التجاري لإصدار رمز دعوة آمن (<span class="mono">inv_...</span>)؛ وعند قبوله من حسابه يضاف تلقائياً بصلاحياته المحددة.</li>
      <li>من تبويب <strong>الاشتراكات والفواتير</strong> (لمالك المؤسسة أو مدير المختبر فقط) راجع عدادات الاستهلاك وتنبيهات تجاوز 80%، وبدّل بين خطط <span class="mono">Individual / Laboratory / Enterprise</span> شهرياً أو سنوياً، مع إصدار فاتورة وتسجيل حدث في دفتر الفوترة.</li>
    </ol>
  </div>

  <div class="sop-card">
    <div class="sop-head">الإجراء الثالث: تنفيذ التحليل الكروماتوجرافي وإصدار تقرير A4 PDF</div>
    <ol>
      <li>افتح <strong>تحليل جديد</strong> وارفع ملف الكروماتوجرام (<span class="mono">CSV/TXT/TSV/JCAMP-DX/XLSX</span>) أو اختر عينة اختبار اصطناعية، ثم انتقل إلى <strong>عارض الكروماتوجرام</strong>.</li>
      <li>اضبط التنعيم وتصحيح خط الأساس في <strong>اكتشاف القمم</strong>، وعدّل حدود التكامل اليدوي عند الحاجة في <strong>تكامل القمم</strong>.</li>
      <li>أدخل نقاط المعايرة في <strong>التحليل الكمي</strong> لحساب التركيزات وLOD/LOQ، وتابع مخطط ويستغارد في <strong>ضبط الجودة</strong>.</li>
      <li>اضغط <strong>حفظ التحليل (Save Run)</strong> في الشريط العلوي لتخزين اللقطة كاملة في قاعدة البيانات، ثم افتح <strong>التقارير العلمية</strong> لتوليد وتحميل تقرير A4 PDF عبر رابط موقّع قصير الأجل.</li>
    </ol>
  </div>

  <div class="page-break"></div>

  <div class="sop-card">
    <div class="sop-head">الإجراء الرابع: سير عمل المراجعة والاعتماد العلمي وقفل الإصدارات (6 مراحل)</div>
    <ol>
      <li>افتح <strong>عمليات المختبر ← المراجعة والاعتماد العلمي</strong> واختر التحليل المحفوظ من القائمة.</li>
      <li>يمر السجل بالمراحل الست: <strong>معالجة المحلل → الفحوصات العلمية الآلية → فحص المراجع → مراجعة الجودة QA → الاعتماد النهائي → إصدار التقرير</strong>.</li>
      <li>تتطلب مراحل فحص المراجع وQA والاعتماد النهائي صلاحية <span class="mono">Reviewer / QA Manager / Lab Admin / Owner</span>، ويمكن في أي مرحلة إعادة التحليل للمعالج مع توثيق السبب.</li>
      <li>عند <strong>الاعتماد النهائي (Final Approval)</strong> يولّد النظام توقيعاً داخلياً موثقاً بـ <strong>SHA-256</strong> ويقفل الإصدار (<span class="mono">isLocked = true</span>)؛ فيُرفض أي تعديل مباشر برمز <span class="mono">409 Conflict</span>.</li>
      <li>لإجراء أي تعديل لاحق على نتيجة معتمدة، استخدم نموذج <strong>إنشاء إصدار جديد موثّق</strong> مع إدخال سبب التغيير الإلزامي لإنشاء الإصدار التالي (<span class="mono">v2, v3...</span>) مع الاحتفاظ الكامل بالإصدار السابق المقفل.</li>
    </ol>
  </div>

  <div class="sop-card">
    <div class="sop-head">الإجراء الخامس: حوكمة مكتبة الطرق التحليلية المركزية</div>
    <ol>
      <li>افتح <strong>مكتبة الطرق التحليلية</strong> لتصفية الطرق حسب التقنية (<span class="mono">HPLC, UHPLC, GC, GC-MS, IC, UV-Vis, FTIR, Raman</span>) أو استيراد قالب مرجعي جاهز.</li>
      <li>تُحفظ أي طريقة جديدة أو منسوخة تلقائياً بحالة <strong>Unverified Method / Draft</strong> (قاعدة تحقق علمي صارمة لا يمكن تجاوزها تلقائياً).</li>
      <li>عند تعديل الطريقة يُنشأ إصدار جديد (<span class="mono">v2</span>) مع ملخص تغيير في سجل الإصدارات.</li>
      <li>يقوم مسؤول الجودة (<span class="mono">QA Manager</span>) أو مدير المختبر بالضغط على <strong>تحقق واعتماد QA</strong> لترقية الطريقة إلى <strong>Verified Method / Approved</strong>.</li>
    </ol>
  </div>

  <div class="sop-card">
    <div class="sop-head">الإجراء السادس: بوابة العملاء ومشاركة النتائج المؤقتة</div>
    <ol>
      <li>من <strong>بوابة العملاء والمشاركة</strong> يُسجّل طلب العينة برمزها ومصفوفتها وأولويتها، فتبدأ دورة الحياة من 6 حالات: <span class="mono">Submitted → Received → In Progress → Under Review → Approved → Completed</span>.</li>
      <li>يمكن للعميل أو الموظف تسجيل <strong>طلب إعادة تحليل</strong> موثق مع إشعار فوري داخل الطلب.</li>
      <li>لمشاركة النتيجة بأمان مع طرف خارجي، أنشئ <strong>رابط مشاركة مؤقت</strong> (بتحديد ساعات الصلاحية وبريد المستلم)، يعرض فقط حزمة النتائج والملفات المصرح بها ويسجل عدد مرات الوصول، ويمكن <strong>إلغاؤه فوراً</strong> ليُعيد <span class="mono">410 Gone</span>.</li>
    </ol>
  </div>

  <div class="sop-card">
    <div class="sop-head">الإجراء السابع: التكامل البرمجي (API Keys &amp; Webhooks) وتحليلات BI</div>
    <ol>
      <li>افتح <strong>واجهة API والويب هوك</strong> لإصدار مفتاح <span class="mono">X-API-Key</span> مقيد بنطاقات دقيقة (<span class="mono">samples:read, samples:write, analyses:read, reports:read</span>) وانسخه مرة واحدة فقط.</li>
      <li>سجّل عناوين Webhook عبر بروتوكول <span class="mono">HTTPS</span> فقط (يرفض الخادم تلقائياً العناوين الداخلية و<span class="mono">localhost</span> وعناوين بيانات السحابة لحماية SSRF)، وتحقق في نظامك من التوقيع في ترويسة <span class="mono">X-ChromAI-Signature</span>.</li>
      <li>افتح <strong>تحليلات أعمال المختبر BI</strong> لمراجعة الـ 12 مؤشر أداء وتصفية النتائج حسب المختبر أو التقنية وتصدير CSV/JSON، وإذا رغبت في حساب التكلفة التقديرية أدخل تكلفة الوحدة لكل تقنية يدوياً كمدير مختبر (لا تخترع المنصة أي أسعار تلقائياً).</li>
    </ol>
  </div>

  <div class="sop-card">
    <div class="sop-head">الإجراء الثامن: الأمن والخصوصية والوضع التجريبي الآمن</div>
    <ol>
      <li>افتح <strong>الأمن والخصوصية</strong> لتفعيل المصادقة الثنائية (TOTP MFA)، مراجعة وإلغاء الجلسات المفتوحة، إدارة موافقة إرسال البيانات المنقّحة إلى Gemini AI، إنشاء/استعادة نسخة احتياطية محققة بـ SHA-256، أو تصدير/حذف الحساب نهائياً.</li>
      <li>للعروض التقديمية أو التدريب دون لمس قاعدة البيانات الإنتاجية، شغّل <strong>العرض التجريبي الآمن (<span class="mono">?demo=1</span>)</strong> واضغط <strong>جولة تفاعلية (Guided Tour)</strong> لاستعراض 8 محطات رئيسية ببيانات اصطناعية في الذاكرة فقط مع زر <strong>إعادة ضبط التجربة</strong>.</li>
    </ol>
  </div>

  <!-- ======================= SECTION 6: PLANS & BOUNDARIES ======================= -->
  <h2>6. ملخص خطط الاشتراك، قاعدة البيانات، وحدود الامتثال</h2>
  <div class="two-col">
    <div>
      <h3>خطط الاشتراك الافتراضية القابلة للتعديل</h3>
      <table>
        <thead>
          <tr><th>الخطة</th><th>المختبرات</th><th>الأعضاء</th><th>التحليلات/شهر</th><th>Portal / BI / API</th></tr>
        </thead>
        <tbody>
          <tr><td><strong>Individual</strong></td><td>1</td><td>1</td><td>150</td><td style="color:#64748b;">تتطلب الترقية</td></tr>
          <tr><td><strong>Laboratory</strong></td><td>3</td><td>15</td><td>2,500</td><td style="color:#047857;font-weight:700;">مشمولة</td></tr>
          <tr><td><strong>Enterprise</strong></td><td>25</td><td>200</td><td>50,000</td><td style="color:#047857;font-weight:700;">مشمولة</td></tr>
        </tbody>
      </table>
      <p class="small-note">الأسعار والحدود قابلة للتعديل مباشرة من لوحة <strong>Platform Admin</strong> وتُعد أسعاراً تجريبية استرشادية فقط.</p>
    </div>
    <div>
      <h3>التهيئة الخارجية المطلوبة قبل البيع الحي</h3>
      <ul>
        <li><strong>بوابة الدفع (<span class="mono">Not Configured</span>):</strong> تفعيل متغيرات Stripe أو Moyasar أو HyperPay أو Tap في Secret Manager.</li>
        <li><strong>البريد الإلكتروني (<span class="mono">SMTP</span>):</strong> ربط مزود SMTP لإرسال روابط الدعوات واستعادة كلمات المرور تلقائياً.</li>
        <li><strong>التخزين الدائم السحابي:</strong> ربط Google Cloud Storage خاص بمسار <span class="mono">/app/storage/private</span> في النشر متعدد النسخ.</li>
        <li><strong>تطبيق RLS:</strong> تشغيل ملفي <span class="mono">migrations/0001</span> و <span class="mono">0002</span> على قاعدة بيانات الإنتاج.</li>
      </ul>
    </div>
  </div>

</body>
</html>`;
}

export async function generatePlatformGuidePdfBuffer(): Promise<Buffer> {
  const chromiumBin = await findChromiumExecutable();
  if (!chromiumBin) {
    throw new Error('Headless Chromium binary is unavailable in this runtime environment.');
  }

  const html = buildPlatformGuideHtml(new Date().toISOString());
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'chromai-guide-pdf-'));
  const htmlPath = path.resolve(tmpDir, 'guide.html');
  const pdfPath = path.resolve(tmpDir, 'ChromAI-5.0-Platform-Guide-AR.pdf');

  try {
    await fs.writeFile(htmlPath, html, 'utf8');
    await execFileAsync(
      chromiumBin,
      [
        '--headless=new',
        '--no-sandbox',
        '--disable-gpu',
        '--disable-dev-shm-usage',
        `--print-to-pdf=${pdfPath}`,
        '--no-pdf-header-footer',
        '--print-to-pdf-no-header',
        `file://${htmlPath}`,
      ],
      { timeout: 30000 }
    );

    const buffer = await fs.readFile(pdfPath);
    if (buffer.length < 500 || buffer.subarray(0, 5).toString('ascii') !== '%PDF-') {
      throw new Error('Generated platform guide did not produce a valid PDF header.');
    }
    return buffer;
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}
