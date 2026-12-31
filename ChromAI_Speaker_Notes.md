# ChromAI — Presenter Speaker Notes (Slides 1–18 · EN & AR)

Use these speaker notes during live demos, academic lectures, executive briefings, or customer evaluations. Every slide corresponds 1-to-1 with `ChromAI_Introduction_EN.pptx` and `ChromAI_Introduction_AR.pptx`.

---

### Slide 1 — Cover: ChromAI — AI Lab Edition
- **EN:** Welcome everyone. Today we are introducing ChromAI — AI Lab Edition, an analytical chemistry and laboratory informatics platform designed to bring deterministic scientific data processing, visualization, quality monitoring, and opt-in AI interpretation into one bilingual workspace.
- **AR:** مرحباً بكم جميعاً. نقدم لكم اليوم منصة ChromAI — AI Lab Edition، وهي بيئة تحليل كيميائي ومعلوماتية مختبرية تجمع بين معالجة البيانات العلمية الحتمية، والتصوير التفاعلي، وضبط الجودة، والتفسير الذكي الاختياري في مساحة عمل واحدة ثنائية اللغة.

### Slide 2 — The Challenge
- **EN:** Analytical laboratories generate rich instrument traces every day, yet chemists still lose hours juggling disconnected CSV files, noisy baselines, manual spreadsheet calibration formulas, scattered QC logs, and inconsistent PDF reports. What labs need is clarity, reproducibility, and unified visibility—without hiding the math.
- **AR:** تنتج المختبرات التحليلية يومياً بيانات دقيقة من الأجهزة، ومع ذلك يواجه الكيميائيون تحديات متكررة: بيانات خام مشوشة، تشتت الأدوات بين جداول متفرقة، حسابات يدوية عرضة للخطأ، وصعوبة توحيد التقارير ومؤشرات الجودة في مكان واحد.

### Slide 3 — Introducing ChromAI
- **EN:** ChromAI was built around a core scientific principle: keep every mathematical calculation transparent and deterministic, while using modern visualization and opt-in AI to help chemists interpret what the data means. Raw detector signals are preserved unmodified from import to final report.
- **AR:** صُممت ChromAI على مبدأ علمي واضح: جميع الحسابات الكروماتوغرافية والكمية تتم بخوارزميات حتمية وشفافة مع الحفاظ على البيانات الخام دون تعديل، بينما يضيف التصوير التفاعلي والمساعد الذكي الاختياري طبقة دعم لفهم النتائج وتنظيم سير العمل.

### Slide 4 — Who Is It For?
- **EN:** ChromAI supports six primary groups: analytical chemists processing daily GC/HPLC runs, QC/QA teams monitoring Westgard control charts and method validation, lab supervisors reviewing approvals, university educators teaching chromatography and chemometrics, and industrial or pharmaceutical R&D labs evaluating unified workflows—with the clear note that regulated industries must complete site-specific validation.
- **AR:** تخدم المنصة الكيميائيين التحليليين، وفرق ضبط وتأكيد الجودة، ومشرفي المختبرات، والباحثين والأساتذة والطلاب الجامعيين، والمختبرات الصناعية والدوائية والبيئية، مع التوضيح الصريح أن البيئات المنظمة تتطلب تحققاً مخبرياً معتمداً لكل طريقة قبل الاعتماد الرسمي.

### Slide 5 — Platform Overview
- **EN:** Everything shown on this slide exists in the audited application today—organized into nine cohesive modules spanning Chromatography, Quantitative Analysis, Spectral Intelligence, Method Development & Validation, Chemometrics, Quality Control, AI Lab Copilot, Lab Management (LIMS/ELN/Reviews), and Bilingual Reporting.
- **AR:** كل وحدة معروضة هنا موجودة فعلياً ومختبرة في التطبيق: من الكروماتوغرافيا والتحليل الكمي والذكاء الطيفي وتطوير الطرق والكيمياء القياسية، إلى ضبط الجودة والمساعد الذكي وإدارة المختبر والتقارير العلمية ثنائية اللغة.

### Slide 6 — Chromatography Intelligence
- **EN:** Here is the live Chromatogram Viewer running in Safe Synthetic Demo Mode. ChromAI validates timestamps and non-finite points, estimates noise robustly using MAD and windowed baselines, applies Savitzky-Golay denoising and AsLS/airPLS baseline subtraction, suppresses thousands of noise-induced false maxima, and computes USP Tailing Factor, Theoretical Plates, Resolution, and peak areas—while letting chemists inspect rejected candidates and adjust integration bounds manually.
- **AR:** تشاهدون هنا عارض الكروماتوجرام الحقيقي في وضع التجربة الاصطناعي. تقوم المنصة بفحص البيانات وتقدير الضوضاء بأساليب إحصائية متينة، وتنعيم الإشارة وإزالة انحراف خط الأساس، واستبعاد القمم الضوضائية الكاذبة مع سجل تدقيق كامل، وحساب معامل التذييل والأطباق النظرية ودقة الفصل مع إمكانية التعديل اليدوي لحدود التكامل.

### Slide 7 — Quantitative Analysis
- **EN:** Moving from peak areas to concentration, ChromAI supports External Standard, Internal Standard, and Standard Addition calibration with unweighted OLS or weighted `1/x` and `1/x²` regression. Chemists immediately see residual plots, outlier flags, ICH Q2(R1) regression-estimated LOD and LOQ, spike recovery, and inverse prediction uncertainty `±U95`—clearly noting when experimental blank confirmation is required.
- **AR:** للانتقال من مساحة القمة إلى التركيز، تدعم المنصة المعايرة بالمعيار الخارجي والداخلي والإضافة القياسية مع الانحدار الخطي والموزون (`1/x` و`1/x²`)، وعرض مخطط البواقي، وحدود الكشف والتقدير الكمي LOD/LOQ، ونسبة الاسترجاع، وفترة الارتياب `±U95` مع تنبيهات واضحة عند الحاجة للتحقق التجريبي.

### Slide 8 — Spectral Intelligence
- **EN:** Beyond chromatography, ChromAI includes a Spectral Intelligence workspace for FTIR, UV-Vis, Raman, and MS data. Chemists can import JCAMP-DX or CSV spectra, remove baseline drift, extract diagnostic bands, and run cosine or Pearson similarity comparisons against compact built-in references—always noting that definitive compound identification requires orthogonal standards or licensed reference libraries.
- **AR:** إلى جانب الكروماتوغرافيا، توفر المنصة وحدة الذكاء الطيفي لأطياف FTIR وUV-Vis وRaman وMS، تشمل تصحيح خط الأساس، واستخراج القمم الطيفية، والمقارنة المرجعية بمعاملات التشابه، مع التوضيح أن المطابقة المرجعية مؤشر أولي ولا تغني عن المعايير القياسية أو المكتبات المرخصة.

### Slide 9 — AI Lab Copilot
- **EN:** Our AI Laboratory Copilot is built for scientific rigor, not hype. External AI sharing is off by default and requires explicit opt-in consent. When authorized, the server-side proxy redacts PII and secrets and sends only computed metrics—so the Copilot cites exact peak IDs, audits calculations, suggests hypotheses for tailing or low recovery, and proposes verification experiments. It supports reasoning; the chemist always decides.
- **AR:** المساعد المخبري الذكي مصمم بمسؤولية علمية: مشاركة البيانات مع الذكاء الاصطناعي معطلة افتراضياً ولا تعمل إلا بموافقة صريحة. عند التفعيل، يعتمد المساعد على الأرقام المحسوبة فقط مع إخفاء البيانات الحساسة، ويستشهد بمعرفات القمم الدقيقة لتفسير التذييل أو الانحراف واقتراح تجارب تحقق عملية، دون استبدال حكم الكيميائي.

### Slide 10 — Quality Control & Method Validation
- **EN:** ChromAI tracks analytical stability through Levey-Jennings charts and automated Westgard multi-rules (`1-2s`, `1-3s`, `2-2s`, `R-4s`, `4-1s`, `10x`), paired with a configurable ICH Q2(R2) Method Validation Center and Chemometrics (PCA, PLS1, Hotelling `T²`). We explicitly emphasize that while these tools align with analytical best practices, ChromAI is not independently certified for ISO 17025, GMP, or FDA 21 CFR Part 11.
- **AR:** لمتابعة استقرار الأداء المخبري، تقدم المنصة مخططات ليفي-جينينغز وقواعد ويستغارد الآلية، إضافة إلى مركز التحقق من الطرق وفق ICH Q2(R2) وأدوات الكيمياء القياسية (PCA وPLS1). ونوضح بشفافية أن المنصة أداة مساعدة قوية وليست حاصلة على شهادة اعتماد مستقلة لـ ISO 17025 أو FDA 21 CFR Part 11.

### Slide 11 — Real User Workflow
- **EN:** A typical analysis follows an intuitive 8-step journey reinforced by our built-in 6-step Chromatography Workflow Bar: open ChromAI, choose a workflow, upload CSV or JCAMP data, verify data quality diagnostics, apply a processing preset or custom tuning, inspect peaks and calibration, optionally consult the AI Copilot, and generate a bilingual A4 PDF report.
- **AR:** يتبع المستخدم مساراً واضحاً وموجهاً من 8 خطوات مدعوماً بشريط سير العمل التفاعلي: فتح المنصة، اختيار المسار، رفع الملف، فحص جودة البيانات، ضبط المعالجة، معاينة القمم والمعايرة، الاستعانة الاختيارية بالمساعد الذكي، وتصدير تقرير PDF علمي ثنائي اللغة.

### Slide 12 — User Experience
- **EN:** Every interface screen you see here is real—not a concept mockup. We designed ChromAI with role-personalized dashboards (Analyst, Supervisor, Owner), sidebar quick filtering, pinned favorite tools, dark and light calibrated themes, full Arabic RTL mirroring, and a unified Owner Control Center for multi-workspace governance.
- **AR:** جميع الشاشات المعروضة هنا حقيقية من التطبيق الفعلي. تتميز الواجهة بلوحة تحكم مخصصة حسب الدور (محلل، مشرف، مالك)، وتصفية سريعة للأدوات، ومفضلة مثبتة، ووضع ليلي ونهاري، ودعم كامل للغة العربية (RTL)، ومركز تحكم موحد لملاك المؤسسات.

### Slide 13 — Data, Privacy & Trust
- **EN:** Security is engineered across layers: HttpOnly session cookies (SHA-256 hashed in PostgreSQL), Firebase ID token verification, scoped Workspace API keys, role-based access control, PostgreSQL Row-Level Security across 32 multi-tenant tables, SHA-256 hash-chained audit logs, and opt-in AI consent with automated redaction. All 12 core security tests and 8 multi-org SaaS tests passed against live PostgreSQL.
- **AR:** بُنيت الحماية على طبقات متعددة: جلسات HttpOnly مشفرة، تحقق عبر Firebase، مفاتيح API محددة الصلاحيات، عزل مؤسسي عبر سياسات أمان الصفوف (RLS) في PostgreSQL عبر 32 جدولاً، سجل تدقيق متسلسل بالتشفير، وموافقة اختيارية للذكاء الاصطناعي. وقد اجتازت المنصة جميع اختبارات الأمان والعزل المعتمدة.

### Slide 14 — What ChromAI Can and Cannot Do
- **EN:** Trust in scientific software starts with honesty. On the left are verified capabilities ChromAI performs deterministically today. On the right are decisions that always require human expertise and external verification: confirming unknown identities, approving critical release batches, validating method suitability, and establishing formal regulatory compliance.
- **AR:** الثقة في البرمجيات العلمية تبدأ بالشفافية. نعرض بوضوح ما تنجزه المنصة اليوم بدقة وموثوقية، ومقابل ذلك القرارات التي تظل مسؤولية الكيميائي والمختبر: تأكيد هوية المركبات، اعتماد النتائج الحرجة، التحقق من ملاءمة الطريقة، والامتثال التنظيمي الرسمي.

### Slide 15 — The Value of ChromAI
- **EN:** Rather than making unverified financial promises, ChromAI's real value is practical and immediate: unifying chromatography, quantitation, spectroscopy, chemometrics, QC, LIMS/ELN, and bilingual reporting into one auditable workspace that makes complex data easier to inspect, understand, and document.
- **AR:** بدلاً من وعود رقمية غير موثقة، تكمن القيمة الفعلية لـ ChromAI في توحيد أدوات الكروماتوغرافيا والتحليل الكمي والطيف وضبط الجودة والتقارير في بيئة واحدة منظمة تجعل فحص البيانات العلمية وتوثيقها أكثر وضوحاً وسلاسة.

### Slide 16 — Live Demonstration Walkthrough (Synthetic Reference Data)
- **EN:** Let's trace one complete verified workflow using clearly labeled synthetic GC-2030 FID reference data (1,501 points): raw signal with 14.5% baseline drift and noise enters AsLS + Savitzky-Golay processing → 83 noise candidates are transparently filtered, leaving 6 confirmed peaks (`P1–P6`) with automated flagging of overlapping pair `P3/P4` (`Rs = 0.57`) and tailing `P4` (`Tf = 1.96`) → linked to calibration (`R² = 1.0000`) → exported to an A4 PDF report.
- **AR:** لنستعرض مساراً عملياً كاملاً على بيانات اختبار اصطناعية واضحة التسمية لجهاز GC-2030 (1,501 نقطة): تدخل الإشارة الخام بانحراف خط أساس 14.5% لمرحلة التنعيم وطرح خط الأساس ← يتم استبعاد 83 مرشحاً ضوضائياً وقبول 6 قمم مؤكدة مع تنبيه تلقائي لتداخل القمتين P3/P4 وتذييل القمة P4 ← ثم الربط بالمعايرة وتوليد تقرير PDF علمي.

### Slide 17 — Product Roadmap
- **EN:** To give stakeholders full visibility, our roadmap separates three clear horizons without invented launch dates: verified capabilities live today, active refinements in progress (expanded spectral references, workflow polish, live billing gateway integration), and planned future initiatives (native proprietary binary instrument readers, direct instrument streaming, and formal regulatory qualification documentation kits).
- **AR:** لوضوح الرؤية أمام الشركاء والعملاء، نفصل خارطة الطريق بشفافية دون تواريخ إطلاق غير مؤكدة: القدرات المتاحة والمختبرة اليوم، والتحسينات الجارية، والمبادرات المستقبلية المخطط لها مثل قراءة ملفات الأجهزة الثنائية المغلقة والربط المباشر بالأجهزة.

### Slide 18 — Closing: Explore a Smarter Way to Work with Analytical Data
- **EN:** Thank you for joining us. You can explore every scientific workflow immediately in Safe Synthetic Demo Mode—no database setup required—or request a tailored walkthrough for your laboratory team. We welcome your questions.
- **AR:** شكراً لحضوركم. يمكنكم تجربة جميع الأدوات العلمية فوراً عبر وضع التجربة الاصطناعي الآمن دون الحاجة لأي إعدادات مسبقة، أو التواصل معنا لطلب عرض مخصص لمختبركم. يسعدنا استقبال أسئلتكم.
