export type Language = 'en' | 'ar';

export type NavSection =
  | 'dashboard'
  | 'import'
  | 'viewer'
  | 'peaks'
  | 'integration'
  | 'quant'
  | 'qc'
  | 'ai'
  | 'workflow-agent'
  | 'compare'
  | 'history'
  | 'reports'
  | 'settings'
  | 'molecules'
  | 'spectral'
  | 'method-dev'
  | 'validation'
  | 'toolkit'
  | 'instruments'
  | 'lims'
  | 'troubleshoot'
  | 'chemometrics'
  | 'research'
  | 'workflows'
  | 'security'
  | 'organization'
  | 'portal'
  | 'reviews'
  | 'methods'
  | 'bi'
  | 'developer'
  | 'onboarding'
  | 'owner-center'
  | 'platform-admin';

export const TRANSLATIONS = {
  en: {
    appName: 'ChromAI',
    tagline: 'Commercial Analytical Chemistry & Chromatography SaaS Platform',
    navGroups: {
      workspace: 'Laboratory Workspace',
      analytical: 'Analytical Chemistry',
      analysis: 'Scientific Analysis',
      intelligence: 'Intelligence',
      management: 'Laboratory Management',
      admin: 'Administration',
    },
    nav: {
      dashboard: 'Laboratory Dashboard',
      import: 'Analytical Sessions',
      viewer: 'Chromatography (GC / HPLC / IC)',
      peaks: 'Peak Detection',
      integration: 'Peak Integration',
      quant: 'Quantitative & Calibration',
      qc: 'Quality Control (QC)',
      ai: 'AI Lab Copilot',
      'workflow-agent': 'Lab Workflow Agent',
      compare: 'Sample Comparison',
      history: 'Recent Experiments & Audit',
      reports: 'Reports',
      settings: 'Workspace Settings',
      molecules: 'Molecular Intelligence',
      spectral: 'Spectroscopy (FTIR / UV / Raman)',
      'method-dev': 'Method Development',
      validation: 'Method Validation',
      toolkit: 'Statistical & Lab Toolkit',
      instruments: 'Instrument Workspace',
      lims: 'Sample Management (LIMS/ELN)',
      troubleshoot: 'Troubleshooting Center',
      chemometrics: 'Chemometrics (PCA/PLS)',
      research: 'Research & Knowledge Base',
      workflows: 'Workflow & Sample Tracking',
      security: 'Security & Privacy',
      organization: 'Organization & Subscription',
      portal: 'Customer Portal & Shares',
      reviews: 'Scientific Review & Lock',
      methods: 'Method Library',
      bi: 'Lab Business Intelligence',
      developer: 'API & Webhooks',
      onboarding: 'Setup Assistant',
      'owner-center': 'User & Org Control',
      'platform-admin': 'Platform Administration',
    },
    actions: {
      newAnalysis: 'New Analysis',
      saveRun: 'Save Run',
      saved: 'Saved',
      resetZoom: 'Reset Axes',
      autoscale: 'Autoscale',
      exportCsv: 'Export CSV',
      exportExcel: 'Export Excel',
      printPdf: 'Download PDF Report',
      runValidation: 'Run Verification Tests',
      switchLang: 'العربية',
      darkTheme: 'Dark Mode',
      lightTheme: 'Light Mode',
      openViewer: 'Open in Viewer',
      askAi: 'Ask AI Analyst',
    },
    badges: {
      synthetic: 'Synthetic Test Data (Non-Laboratory)',
      imageApprox: 'Approximate Image Digitization',
      notCertified:
        'Verification Notice: Software self-tests verify numerical algorithms only and do not imply ISO/IEC 17025 accreditation or regulatory validation.',
    },
    viewer: {
      showRaw: 'Original Signal',
      showProcessed: 'Processed Signal',
      showBaseline: 'Baseline',
      showLabels: 'Peak Labels',
      showIntegration: 'Integration Fill',
      zoomHint: 'Drag to box-zoom · Shift+Drag to pan · Wheel to zoom · Double-click to reset · Click peak to inspect',
      inspectorTitle: 'Selected Peak Inspector',
      noPeakSelected: 'Click any detected peak on the chromatogram or table to inspect its complete chromatographic metrics.',
      editBounds: 'Manual Integration Bounds',
      applyManual: 'Apply Manual Bounds',
      resetAuto: 'Reset to Automatic',
    },
    metrics: {
      rt: 'Retention Time (RT)',
      area: 'Peak Area',
      areaPct: 'Area %',
      height: 'Peak Height',
      width: 'Peak Width',
      fwhm: 'Width at Half Height (W0.5)',
      start: 'Peak Start',
      end: 'Peak End',
      symmetry: 'Symmetry Factor (As)',
      tailing: 'USP Tailing Factor (Tf)',
      snr: 'Signal-to-Noise (S/N)',
      plates: 'Theoretical Plates (N)',
      hetp: 'HETP (mm)',
      resolution: 'Resolution (Rs)',
      selectivity: 'Selectivity (α)',
      overlap: 'Overlap Ratio',
      noiseRms: 'Baseline Noise (RMS)',
      drift: 'Baseline Drift',
      totalArea: 'Total Area',
      peaksCount: 'Detected Peaks',
    },
    processing: {
      signalTitle: 'Signal Processing Pipeline',
      smoothing: 'Smoothing Algorithm',
      window: 'Window Points',
      baseline: 'Baseline Correction',
      alsLambda: 'AsLS Smoothness (λ)',
      alsP: 'AsLS Asymmetry (p)',
      polyDegree: 'Polynomial Degree',
      driftCorrection: 'Additional Linear Drift Removal',
      normalization: 'Signal Normalization',
      detectionTitle: 'Peak Detection Parameters',
      snrThreshold: 'Minimum S/N Threshold',
      minHeight: 'Min Peak Height (% max)',
      minProminence: 'Min Prominence (% max)',
      minWidth: 'Min Peak Width',
      integrationMethod: 'Integration Method',
    },
  },
  ar: {
    appName: 'ChromAI',
    tagline: 'منصة الكيمياء التحليلية والكروماتوغرافيا التجارية SaaS',
    navGroups: {
      workspace: 'مساحة عمل المختبر',
      analytical: 'الكيمياء التحليلية',
      analysis: 'التحليل العلمي',
      intelligence: 'الذكاء التحليلي',
      management: 'إدارة المختبر',
      admin: 'الإدارة والنظام',
    },
    nav: {
      dashboard: 'لوحة المختبر الرئيسية',
      import: 'الجلسات التحليلية الجديدة',
      viewer: 'الكروماتوغرافيا (GC / HPLC / IC)',
      peaks: 'اكتشاف القمم',
      integration: 'تكامل القمم',
      quant: 'التحليل الكمي والمعايرة',
      qc: 'ضبط الجودة (QC)',
      ai: 'المساعد المخبري الذكي',
      'workflow-agent': 'وكيل سير العمل المخبري',
      compare: 'مقارنة العينات',
      history: 'التجارب الحديثة وسجل التدقيق',
      reports: 'التقارير العلمية',
      settings: 'إعدادات مساحة العمل',
      molecules: 'الذكاء الجزيئي 3D',
      spectral: 'المطيافية (FTIR / UV / Raman)',
      'method-dev': 'تطوير الطرق وDoE',
      validation: 'التحقق من الطرق (ICH)',
      toolkit: 'الأدوات الإحصائية والمخبرية',
      instruments: 'مساحة الأجهزة التحليلية',
      lims: 'إدارة العينات والدفتر (LIMS/ELN)',
      troubleshoot: 'مركز استكشاف الأعطال',
      chemometrics: 'الكيمياء القياسية (PCA/PLS)',
      research: 'مساعد البحث والمعرفة العلمية',
      workflows: 'تتبع العينات وسير العمل',
      security: 'الأمن والخصوصية',
      organization: 'المؤسسة والاشتراكات',
      portal: 'بوابة العملاء والمشاركة',
      reviews: 'المراجعة والاعتماد العلمي',
      methods: 'مكتبة الطرق التحليلية',
      bi: 'تحليلات أعمال المختبر BI',
      developer: 'واجهة API والويب هوك',
      onboarding: 'مساعد الإعداد الذكي',
      'owner-center': 'إدارة المستخدمين والمؤسسة',
      'platform-admin': 'إدارة المنصة',
    },
    actions: {
      newAnalysis: 'تحليل جديد',
      saveRun: 'حفظ التحليل',
      saved: 'تم الحفظ',
      resetZoom: 'إعادة المحاور',
      autoscale: 'ضبط تلقائي',
      exportCsv: 'تصدير CSV',
      exportExcel: 'تصدير Excel',
      printPdf: 'تحميل تقرير PDF',
      runValidation: 'تشغيل اختبارات التحقق',
      switchLang: 'English',
      darkTheme: 'الوضع الداكن',
      lightTheme: 'الوضع الفاتح',
      openViewer: 'فتح في العارض',
      askAi: 'اسأل المحلل الذكي',
    },
    badges: {
      synthetic: 'بيانات اصطناعية للتجربة (ليست نتائج مختبر حقيقية)',
      imageApprox: 'إشارة تقريبية مستخرجة من صورة',
      notCertified:
        'تنويه علمي: اختبارات التحقق البرمجي تؤكد دقة الخوارزميات الحسابية فقط، ولا تعني أن التطبيق معتمد وفق ISO/IEC 17025 أو صالح للاستخدام التنظيمي.',
    },
    viewer: {
      showRaw: 'الإشارة الأصلية',
      showProcessed: 'الإشارة المعالجة',
      showBaseline: 'خط الأساس',
      showLabels: 'تسميات القمم',
      showIntegration: 'تظليل التكامل',
      zoomHint: 'اسحب للتكبير المربعي · Shift+سحب للتحريك · العجلة للتكبير · نقر مزدوج لإعادة الضبط',
      inspectorTitle: 'تفاصيل القمة المحددة',
      noPeakSelected: 'انقر على أي قمة في الرسم البياني أو الجدول لعرض كافة بياناتها الكروماتوغرافية.',
      editBounds: 'تعديل حدود التكامل يدوياً',
      applyManual: 'تطبيق الحدود اليدوية',
      resetAuto: 'إعادة للتكامل التلقائي',
    },
    metrics: {
      rt: 'زمن الاحتجاز (RT)',
      area: 'مساحة القمة',
      areaPct: 'النسبة المساحية %',
      height: 'ارتفاع القمة',
      width: 'عرض القمة',
      fwhm: 'العرض عند نصف الارتفاع (W0.5)',
      start: 'بداية القمة',
      end: 'نهاية القمة',
      symmetry: 'معامل التماثل (As)',
      tailing: 'معامل التذييل (USP Tf)',
      snr: 'نسبة الإشارة للضوضاء (S/N)',
      plates: 'عدد الأطباق النظرية (N)',
      hetp: 'ارتفاع الطبق النظري (HETP mm)',
      resolution: 'دقة الفصل (Rs)',
      selectivity: 'الانتقائية (α)',
      overlap: 'نسبة التداخل',
      noiseRms: 'ضوضاء خط الأساس (RMS)',
      drift: 'انحراف خط الأساس',
      totalArea: 'المساحة الكلية',
      peaksCount: 'القمم المكتشفة',
    },
    processing: {
      signalTitle: 'سلسلة معالجة الإشارة',
      smoothing: 'خوارزمية التنعيم',
      window: 'حجم النافذة (نقاط)',
      baseline: 'تصحيح خط الأساس',
      alsLambda: 'معامل نعومة AsLS (λ)',
      alsP: 'معامل عدم التماثل AsLS (p)',
      polyDegree: 'درجة كثير الحدود',
      driftCorrection: 'إزالة الانحراف الخطي الإضافي',
      normalization: 'تطبيع الإشارة',
      detectionTitle: 'معايير اكتشاف القمم',
      snrThreshold: 'الحد الأدنى لـ S/N',
      minHeight: 'الحد الأدنى للارتفاع (% من العظمى)',
      minProminence: 'الحد الأدنى للبروز (% من العظمى)',
      minWidth: 'الحد الأدنى لعرض القمة',
      integrationMethod: 'طريقة التكامل',
    },
  },
} as const;
