import { InstrumentProfile, ProcessingParams } from './types';

export const BUILT_IN_INSTRUMENTS: InstrumentProfile[] = [
  {
    id: 'shimadzu-gc-2030',
    manufacturer: 'Shimadzu',
    model: 'Nexis GC-2030',
    technique: 'GC',
    techniqueLabel: 'Gas Chromatography (GC)',
    techniqueLabelAr: 'كروماتوغرافيا الغاز (GC)',
    defaultColumnLengthCm: 3000, // 30 m capillary column
    defaultTimeUnit: 'min',
    supportedImportFormats: ['LabSolutions CSV/TXT', 'CSV', 'TSV', 'XLSX', 'JCAMP-DX', 'Image/PDF (OCR)'],
    detectors: [
      {
        id: 'fid',
        name: 'Flame Ionization Detector (FID)',
        nameAr: 'كاشف التأين باللهب (FID)',
        code: 'FID',
        defaultUnit: 'pA',
        description: 'Mass-sensitive hydrocarbon detector with wide linear dynamic range.',
        descriptionAr: 'كاشف حساس للكتلة للهيدروكربونات بمدى خطي ديناميكي واسع.',
      },
      {
        id: 'tcd',
        name: 'Thermal Conductivity Detector (TCD)',
        nameAr: 'كاشف الموصلية الحرارية (TCD)',
        code: 'TCD',
        defaultUnit: 'uV',
        description: 'Universal non-destructive detector for permanent gases and volatile compounds.',
        descriptionAr: 'كاشف شامل غير متلف للغازات الدائمة والمركبات المتطايرة.',
      },
      {
        id: 'gc-ms',
        name: 'Mass Spectrometry Detector (GC-MS TIC)',
        nameAr: 'كاشف مطيافية الكتلة (GC-MS TIC)',
        code: 'GC-MS',
        defaultUnit: 'counts',
        description: 'Total Ion Current chromatogram exported from GC-MS systems.',
        descriptionAr: 'كروماتوجرام التيار الأيوني الكلي المصدّر من أنظمة GC-MS.',
      },
    ],
  },
  {
    id: 'hplc-analytical',
    manufacturer: 'Generic / Modular',
    model: 'Analytical HPLC System',
    technique: 'HPLC',
    techniqueLabel: 'High Performance Liquid Chromatography (HPLC)',
    techniqueLabelAr: 'كروماتوغرافيا السائل عالي الأداء (HPLC)',
    defaultColumnLengthCm: 15, // 150 mm analytical column
    defaultTimeUnit: 'min',
    supportedImportFormats: ['CSV', 'TXT', 'TSV', 'XLSX', 'JCAMP-DX', 'LabSolutions CSV', 'Image/PDF (OCR)'],
    detectors: [
      {
        id: 'uv',
        name: 'UV-Vis Absorbance Detector (UV)',
        nameAr: 'كاشف امتصاص الأشعة فوق البنفسجية (UV)',
        code: 'UV',
        defaultUnit: 'mAU',
        description: 'Single or dual-wavelength ultraviolet absorbance detector.',
        descriptionAr: 'كاشف امتصاص فوق بنفسجي أحادي أو ثنائي الطول الموجي.',
      },
      {
        id: 'pda-dad',
        name: 'Photodiode Array Detector (PDA/DAD)',
        nameAr: 'كاشف مصفوفة الثنائيات الضوئية (PDA/DAD)',
        code: 'PDA/DAD',
        defaultUnit: 'mAU',
        description: 'Multi-wavelength spectral channel chromatogram extraction.',
        descriptionAr: 'استخلاص كروماتوجرام القنوات الطيفية متعددة الأطوال الموجية.',
      },
      {
        id: 'fld',
        name: 'Fluorescence Detector (FLD)',
        nameAr: 'كاشف التألق الفلوري (FLD)',
        code: 'FLD',
        defaultUnit: 'RFU',
        description: 'High-sensitivity selective detector for fluorophores.',
        descriptionAr: 'كاشف انتقائي عالي الحساسية للمركبات المتألقة.',
      },
      {
        id: 'rid',
        name: 'Refractive Index Detector (RID)',
        nameAr: 'كاشف معامل الانكسار (RID)',
        code: 'RID',
        defaultUnit: 'nRIU',
        description: 'Universal bulk-property detector for sugars, polymers, and non-UV analytes.',
        descriptionAr: 'كاشف شامل للسكريات والبوليمرات والمواد غير الممتصة للأشعة فوق البنفسجية.',
      },
    ],
  },
  {
    id: 'ic-analytical',
    manufacturer: 'Generic / Modular',
    model: 'Ion Chromatography System (IC)',
    technique: 'IC',
    techniqueLabel: 'Ion Chromatography (IC)',
    techniqueLabelAr: 'كروماتوغرافيا الأيونات (IC)',
    defaultColumnLengthCm: 25,
    defaultTimeUnit: 'min',
    supportedImportFormats: ['CSV', 'TXT', 'TSV', 'XLSX', 'JCAMP-DX', 'Image/PDF (OCR)'],
    detectors: [
      {
        id: 'ic-cd',
        name: 'Suppressed Conductivity Detector (CD)',
        nameAr: 'كاشف الموصلية المكبوتة (CD)',
        code: 'CD',
        defaultUnit: 'uS/cm',
        description: 'Detects inorganic anions, cations, and organic acids.',
        descriptionAr: 'يكشف الأنيونات والكاتيونات غير العضوية والأحماض العضوية.',
      },
    ],
  },
  {
    id: 'ce-analytical',
    manufacturer: 'Generic / Modular',
    model: 'Capillary Electrophoresis System (CE)',
    technique: 'CE',
    techniqueLabel: 'Capillary Electrophoresis (CE)',
    techniqueLabelAr: 'الرحلان الكهربائي الشعري (CE)',
    defaultColumnLengthCm: 50,
    defaultTimeUnit: 'min',
    supportedImportFormats: ['CSV', 'TXT', 'TSV', 'XLSX', 'JCAMP-DX', 'Image/PDF (OCR)'],
    detectors: [
      {
        id: 'ce-uv',
        name: 'On-Capillary UV Detector',
        nameAr: 'كاشف الأشعة فوق البنفسجية الشعري',
        code: 'CE-UV',
        defaultUnit: 'mAU',
        description: 'High-efficiency electrophoretic separation electropherogram.',
        descriptionAr: 'مخطط فصل رحلاني كهربائي عالي الكفاءة.',
      },
    ],
  },
];

export const DEFAULT_PROCESSING_PARAMS: ProcessingParams = {
  profileId: 'balanced',
  noiseMethod: 'auto-robust',
  smoothingMethod: 'savitzky-golay',
  smoothingWindow: 7,
  sgPolynomialOrder: 2,
  smoothingStrength: 1.0,
  baselineMethod: 'als',
  alsLambda: 1e6,
  alsP: 0.001,
  polyDegree: 3,
  adaptiveBaselineWindow: 0.14,
  driftCorrection: false,
  normalization: 'none',
  thresholdMode: 'hybrid',
  snrThreshold: 6,
  minPeakHeightPercent: 1.5,
  minPeakHeightAbs: 0,
  minPeakProminencePercent: 1.2,
  minPeakProminenceAbs: 0,
  minPeakWidth: 0.04,
  maxPeakWidth: null,
  minPeakDistance: 0.05,
  useDerivativeDetection: false,
  classificationSensitivity: 'balanced',
  integrationMethod: 'automatic',
  restoredCandidateIds: [],
  rejectedPeakIds: [],
};

export function findInstrument(
  instruments: InstrumentProfile[],
  instrumentId: string
): InstrumentProfile {
  return (
    instruments.find((inst) => inst.id === instrumentId) ??
    BUILT_IN_INSTRUMENTS[0]
  );
}

export function findDetector(
  instrument: InstrumentProfile,
  detectorId: string
) {
  return (
    instrument.detectors.find((d) => d.id === detectorId) ??
    instrument.detectors[0]
  );
}
