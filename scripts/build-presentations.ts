/**
 * ChromAI — Enterprise 18-Slide Presentation Builder (English LTR & Arabic RTL)
 * Generates editable 16:9 widescreen PowerPoint files:
 *   - ChromAI_Introduction_EN.pptx
 *   - ChromAI_Introduction_AR.pptx
 * Uses real audited Safe Synthetic Demo Mode screenshots, native editable charts,
 * consistent Dark Navy + Crisp White + Cyan/Teal enterprise visual design, and speaker notes.
 */
import fs from 'node:fs';
import path from 'node:path';
import PptxGenJS from 'pptxgenjs';

const ROOT = process.cwd();
const IMG = (rel: string) => {
  const full = path.join(ROOT, rel);
  if (!fs.existsSync(full)) {
    throw new Error(`Missing image asset for presentation: ${rel}`);
  }
  return full;
};

// Design System Tokens (16:9 Widescreen: 13.333 x 7.5 in)
const C = {
  navy: '0B132B',
  navyCard: '13203E',
  navyBorder: '243B64',
  slateDark: '1E293B',
  slate: '334155',
  muted: '64748B',
  mutedLight: '94A3B8',
  bgLight: 'F8FAFC',
  white: 'FFFFFF',
  borderLight: 'E2E8F0',
  cyan: '0EA5E9',
  cyanSoft: 'E0F2FE',
  teal: '0D9488',
  tealLight: '14B8A6',
  tealSoft: 'CCFBF1',
  blue: '1D4ED8',
  amber: 'D97706',
  amberSoft: 'FEF3C7',
  rose: 'DC2626',
  roseSoft: 'FEE2E2',
};

const FONT_EN = 'Segoe UI';
const FONT_AR = 'Tahoma';

interface SlideChromeOpts {
  dark?: boolean;
  rtl?: boolean;
  slideNum: number;
  totalSlides: number;
  kicker: string;
  title: string;
  subtitle?: string;
}

function addChrome(slide: PptxGenJS.Slide, opts: SlideChromeOpts) {
  const { dark = false, rtl = false, slideNum, totalSlides, kicker, title, subtitle } = opts;
  const font = rtl ? FONT_AR : FONT_EN;
  const align: PptxGenJS.HAlign = rtl ? 'right' : 'left';

  slide.background = { color: dark ? C.navy : C.bgLight };

  // Subtle top accent bar
  slide.addShape('rect', {
    x: 0,
    y: 0,
    w: 13.333,
    h: 0.06,
    fill: { color: dark ? C.cyan : C.blue },
    line: { color: dark ? C.cyan : C.blue, width: 0 },
  });

  // Kicker label
  slide.addText(kicker.toUpperCase(), {
    x: 0.65,
    y: 0.3,
    w: 12.0,
    h: 0.28,
    fontFace: font,
    fontSize: 10,
    bold: true,
    color: dark ? C.tealLight : C.blue,
    align,
    rtlMode: rtl,
    charSpacing: rtl ? 0 : 1.8,
  });

  // Main Slide Title
  slide.addText(title, {
    x: 0.65,
    y: 0.56,
    w: 12.0,
    h: 0.55,
    fontFace: font,
    fontSize: rtl ? 24 : 25,
    bold: true,
    color: dark ? C.white : C.navy,
    align,
    rtlMode: rtl,
  });

  if (subtitle) {
    slide.addText(subtitle, {
      x: 0.65,
      y: 1.12,
      w: 12.0,
      h: 0.36,
      fontFace: font,
      fontSize: 12,
      color: dark ? C.mutedLight : C.muted,
      align,
      rtlMode: rtl,
    });
  }

  // Subtle divider line under header
  slide.addShape('line', {
    x: 0.65,
    y: subtitle ? 1.54 : 1.22,
    w: 12.03,
    h: 0,
    line: { color: dark ? C.navyBorder : C.borderLight, width: 0.75 },
  });

  // Footer bar
  const footerLeft = rtl ? `${slideNum} / ${totalSlides}` : 'ChromAI — AI Lab Edition';
  const footerRight = rtl ? 'ChromAI — إصدار المختبر الذكي' : `${slideNum} / ${totalSlides}`;

  slide.addShape('line', {
    x: 0.65,
    y: 7.06,
    w: 12.03,
    h: 0,
    line: { color: dark ? C.navyBorder : C.borderLight, width: 0.5 },
  });

  slide.addText(footerLeft, {
    x: 0.65,
    y: 7.12,
    w: 6.0,
    h: 0.25,
    fontFace: font,
    fontSize: 9,
    color: dark ? C.mutedLight : C.muted,
    align: 'left',
  });

  slide.addText(footerRight, {
    x: 6.68,
    y: 7.12,
    w: 6.0,
    h: 0.25,
    fontFace: font,
    fontSize: 9,
    color: dark ? C.mutedLight : C.muted,
    align: 'right',
    rtlMode: rtl,
  });
}

function addFramedScreenshot(
  slide: PptxGenJS.Slide,
  imgPath: string,
  x: number,
  y: number,
  w: number,
  h: number,
  caption?: string,
  dark = false,
  rtl = false
) {
  // Subtle frame backing
  slide.addShape('roundRect', {
    x: x - 0.06,
    y: y - 0.06,
    w: w + 0.12,
    h: h + 0.12,
    rectRadius: 0.08,
    fill: { color: dark ? C.navyCard : C.white },
    line: { color: dark ? C.navyBorder : C.borderLight, width: 1 },
  });

  slide.addImage({
    path: IMG(imgPath),
    x,
    y,
    w,
    h,
    sizing: { type: 'contain', w, h },
  });

  if (caption) {
    slide.addText(caption, {
      x,
      y: y + h + 0.1,
      w,
      h: 0.28,
      fontFace: rtl ? FONT_AR : FONT_EN,
      fontSize: 9.5,
      italic: !rtl,
      color: dark ? C.mutedLight : C.muted,
      align: rtl ? 'right' : 'left',
      rtlMode: rtl,
    });
  }
}

function addCard(
  slide: PptxGenJS.Slide,
  x: number,
  y: number,
  w: number,
  h: number,
  heading: string,
  body: string,
  accentColor: string,
  dark = false,
  rtl = false,
  badgeText?: string
) {
  const font = rtl ? FONT_AR : FONT_EN;
  const align: PptxGenJS.HAlign = rtl ? 'right' : 'left';

  slide.addShape('roundRect', {
    x,
    y,
    w,
    h,
    rectRadius: 0.08,
    fill: { color: dark ? C.navyCard : C.white },
    line: { color: dark ? C.navyBorder : C.borderLight, width: 1 },
  });

  // Left (LTR) or Right (RTL) thin accent strip
  slide.addShape('rect', {
    x: rtl ? x + w - 0.07 : x,
    y: y + 0.14,
    w: 0.07,
    h: h - 0.28,
    fill: { color: accentColor },
    line: { color: accentColor, width: 0 },
  });

  const padX = rtl ? x + 0.16 : x + 0.22;
  const textW = w - 0.38;

  if (badgeText) {
    slide.addText(badgeText, {
      x: padX,
      y: y + 0.12,
      w: textW,
      h: 0.22,
      fontFace: font,
      fontSize: 8.5,
      bold: true,
      color: accentColor,
      align,
      rtlMode: rtl,
    });
  }

  slide.addText(heading, {
    x: padX,
    y: badgeText ? y + 0.34 : y + 0.16,
    w: textW,
    h: 0.34,
    fontFace: font,
    fontSize: rtl ? 12.5 : 13,
    bold: true,
    color: dark ? C.white : C.navy,
    align,
    rtlMode: rtl,
  });

  slide.addText(body, {
    x: padX,
    y: badgeText ? y + 0.7 : y + 0.54,
    w: textW,
    h: h - (badgeText ? 0.8 : 0.66),
    fontFace: font,
    fontSize: rtl ? 10.5 : 10.5,
    color: dark ? C.mutedLight : C.slate,
    align,
    valign: 'top',
    rtlMode: rtl,
    lineSpacingMultiple: 1.18,
  });
}

// ============================================================================
// BUILD ENGLISH PRESENTATION (18 SLIDES)
// ============================================================================
async function buildEnglishDeck() {
  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_WIDE';
  pptx.title = 'ChromAI — AI Lab Edition | Product Introduction';
  pptx.subject = 'Scientific Analytical Chemistry, Chromatography & Laboratory Workflow Platform';
  pptx.author = 'ChromAI Team';
  const TOTAL = 18;

  // SLIDE 1 — COVER (DARK NAVY)
  {
    const s = pptx.addSlide();
    s.background = { color: C.navy };
    s.addShape('rect', { x: 0, y: 0, w: 13.333, h: 0.08, fill: { color: C.cyan }, line: { color: C.cyan, width: 0 } });
    // Subtle decorative geometric accent panel right
    s.addShape('rect', { x: 7.35, y: 0.08, w: 5.983, h: 7.42, fill: { color: '0F1D3A' }, line: { color: '0F1D3A', width: 0 } });
    s.addImage({ path: IMG('assets/branding/chromai-logo.png'), x: 0.75, y: 0.85, w: 0.88, h: 0.88 });
    s.addText('SCIENTIFIC ANALYTICAL CHEMISTRY PLATFORM', {
      x: 0.75, y: 2.0, w: 6.2, h: 0.3, fontFace: FONT_EN, fontSize: 10.5, bold: true, color: C.tealLight, charSpacing: 2.2,
    });
    s.addText('ChromAI — AI Lab Edition', {
      x: 0.75, y: 2.38, w: 6.3, h: 0.9, fontFace: FONT_EN, fontSize: 38, bold: true, color: C.white,
    });
    s.addText('Intelligent Scientific Analysis.\nSmarter Laboratory Workflows.', {
      x: 0.75, y: 3.35, w: 6.2, h: 0.95, fontFace: FONT_EN, fontSize: 20, color: C.cyan, lineSpacingMultiple: 1.25,
    });
    s.addText(
      'Deterministic chromatography signal processing, quantitative calibration, spectroscopy, chemometrics, quality control, and opt-in AI reasoning in one bilingual workspace.',
      { x: 0.75, y: 4.5, w: 6.1, h: 1.1, fontFace: FONT_EN, fontSize: 12, color: C.mutedLight, lineSpacingMultiple: 1.35 }
    );
    s.addShape('roundRect', {
      x: 0.75, y: 6.0, w: 5.7, h: 0.62, rectRadius: 0.06, fill: { color: C.navyCard }, line: { color: C.navyBorder, width: 1 },
    });
    s.addText('Deterministic Math Engine  ·  Bilingual EN/AR  ·  Safe Synthetic Demo Available', {
      x: 0.9, y: 6.13, w: 5.4, h: 0.36, fontFace: FONT_EN, fontSize: 10, bold: true, color: C.white,
    });
    // Real chromatogram workspace preview on right
    addFramedScreenshot(
      s,
      'assets/screenshots/chromatogram-viewer.png',
      7.75,
      1.45,
      5.15,
      3.4,
      'Live ChromAI Workspace — Synthetic GC-2030 Reference Trace (?demo=1)',
      true
    );
    addFramedScreenshot(
      s,
      'assets/screenshots/dashboard.png',
      7.75,
      5.15,
      5.15,
      1.75,
      undefined,
      true
    );
    s.addNotes('Welcome everyone. Today we are introducing ChromAI — AI Lab Edition, an analytical chemistry and laboratory informatics platform uniting deterministic scientific data processing, visualization, QC monitoring, and opt-in AI interpretation.');
  }

  // SLIDE 2 — THE CHALLENGE
  {
    const s = pptx.addSlide();
    addChrome(s, {
      slideNum: 2, totalSlides: TOTAL, kicker: 'The Laboratory Challenge',
      title: 'Analytical Laboratories Generate Rich Data—Yet Daily Workflows Remain Fragmented',
      subtitle: 'Common operational bottlenecks observed across academic, QC, and industrial analytical labs.',
    });
    const challenges = [
      ['Complex, Noisy Detector Signals', 'Raw CSV exports often contain high-frequency noise, drifting baselines, duplicate timestamps, and co-eluting peaks that naive tools misclassify.', C.blue],
      ['Disconnected Analytical Tools', 'Chemists frequently jump between separate software for chromatogram viewing, Excel calibration sheets, spectral plots, and QC charts.', C.cyan],
      ['Manual, Error-Prone Calculations', 'Transcribing peak areas, dilution factors, weighted regression formulas, and LOD/LOQ across spreadsheets slows reviews and invites errors.', C.teal],
      ['Difficult Result Interpretation', 'Diagnosing subtle peak tailing, baseline bleed, low spike recovery, or Westgard shifts requires connecting metrics across modules.', C.amber],
      ['Inconsistent Scientific Reporting', 'Formatting reproducible A4 laboratory reports with plots, peak tables, uncertainty intervals, and audit logs takes repetitive manual assembly.', C.blue],
      ['Limited Operational Visibility', 'Lab supervisors need clear oversight over expiring standards, pending reviews, calibration quality, and instrument status in one place.', C.slate],
    ];
    challenges.forEach(([h, b, col], idx) => {
      const colIdx = idx % 3;
      const rowIdx = Math.floor(idx / 3);
      addCard(s, 0.65 + colIdx * 4.1, 1.85 + rowIdx * 2.42, 3.85, 2.15, h, b, col);
    });
    s.addNotes('Analytical laboratories generate rich instrument traces every day, yet chemists still lose time juggling disconnected CSV files, noisy baselines, manual spreadsheet formulas, scattered QC logs, and inconsistent reports.');
  }

  // SLIDE 3 — INTRODUCING CHROMAI
  {
    const s = pptx.addSlide();
    addChrome(s, {
      dark: true, slideNum: 3, totalSlides: TOTAL, kicker: 'Introducing ChromAI',
      title: 'One Unified Environment Where Deterministic Chemistry Meets Intelligent Assistance',
      subtitle: 'Built so raw instrument data stays immutable, calculations stay transparent, and chemists stay in control.',
    });
    const pillars = [
      ['01', 'Analytical Chemistry Core', 'Chromatography, spectroscopy, chemometrics, and ICH Q2 method evaluation.', C.cyan],
      ['02', 'Deterministic Processing', 'Pure TypeScript math for denoising, AsLS baseline, USP metrics, and WLS regression.', C.tealLight],
      ['03', 'Interactive Visualization', 'Box-zoom traces, residual diagnostics, Levey-Jennings charts, and bilingual UI.', C.cyan],
      ['04', 'Quantitative Rigor', 'External/Internal Standard, Standard Addition, LOD/LOQ, recovery, and ±U95.', C.tealLight],
      ['05', 'Opt-In AI Interpretation', 'Consent-gated Copilot grounded strictly in computed metrics—never fabricating data.', C.amber],
    ];
    pillars.forEach(([num, h, b, col], idx) => {
      const x = 0.65 + idx * 2.45;
      s.addShape('roundRect', { x, y: 1.9, w: 2.28, h: 3.1, rectRadius: 0.08, fill: { color: C.navyCard }, line: { color: C.navyBorder, width: 1 } });
      s.addText(num, { x: x + 0.16, y: 2.06, w: 1.9, h: 0.36, fontFace: FONT_EN, fontSize: 18, bold: true, color: col });
      s.addText(h, { x: x + 0.16, y: 2.52, w: 1.96, h: 0.62, fontFace: FONT_EN, fontSize: 13, bold: true, color: C.white });
      s.addText(b, { x: x + 0.16, y: 3.2, w: 1.96, h: 1.65, fontFace: FONT_EN, fontSize: 10.5, color: C.mutedLight, lineSpacingMultiple: 1.25 });
    });
    s.addShape('roundRect', { x: 0.65, y: 5.38, w: 12.03, h: 1.25, rectRadius: 0.08, fill: { color: '102A43' }, line: { color: C.tealLight, width: 1 } });
    s.addText('Core Scientific Principle', { x: 0.9, y: 5.52, w: 11.5, h: 0.28, fontFace: FONT_EN, fontSize: 11, bold: true, color: C.tealLight });
    s.addText(
      'All peak areas, retention times, regression slopes, uncertainty intervals, and Westgard flags are computed deterministically—never guessed by an LLM. Raw arrays remain unmodified from import to A4 PDF export.',
      { x: 0.9, y: 5.84, w: 11.5, h: 0.65, fontFace: FONT_EN, fontSize: 12.5, color: C.white, lineSpacingMultiple: 1.25 }
    );
    s.addNotes('ChromAI keeps every mathematical calculation transparent and deterministic while using interactive visualization and opt-in AI to help chemists understand what their data means.');
  }

  // SLIDE 4 — WHO IS IT FOR?
  {
    const s = pptx.addSlide();
    addChrome(s, {
      slideNum: 4, totalSlides: TOTAL, kicker: 'Target Audiences',
      title: 'Designed for Every Role Across the Analytical Laboratory Lifecycle',
      subtitle: 'Supports daily analysis, supervision, teaching, and evaluation (regulated production use requires site-specific validation).',
    });
    const audiences = [
      ['Analytical Chemists', 'Process noisy GC/HPLC CSV runs, inspect baseline fits, adjust manual integration bounds, and compute USP geometry quickly.', C.blue, 'Daily Analysis'],
      ['QC / QA Specialists', 'Track control injections with Shewhart/Levey-Jennings charts, Westgard multi-rules, and configurable ICH Q2(R2) matrices.', C.teal, 'Quality Monitoring'],
      ['Laboratory Supervisors', 'Review submitted analyses, approve locked versions, monitor expiring CRMs, and inspect workspace audit trails.', C.cyan, 'Oversight & Sign-Off'],
      ['University Professors & Students', 'Teach chromatography, spectroscopy, PCA/PLS chemometrics, and calibration math interactively using Safe Synthetic Demo Mode.', C.amber, 'Education & Research'],
      ['Industrial & Environmental Labs', 'Unify multi-sample batch comparisons, carryover checks, LIMS sample tracking, and bilingual A4 reporting.', C.blue, 'Routine Operations'],
      ['Pharma & Petrochemical R&D', 'Evaluate method development DoE, chemometrics, and structured workflows prior to formal laboratory qualification (IQ/OQ/PQ).', C.slate, 'R&D Evaluation'],
    ];
    audiences.forEach(([h, b, col, tag], idx) => {
      const colIdx = idx % 3;
      const rowIdx = Math.floor(idx / 3);
      addCard(s, 0.65 + colIdx * 4.1, 1.85 + rowIdx * 2.42, 3.85, 2.15, h, b, col, false, false, tag);
    });
    s.addNotes('ChromAI serves analytical chemists, QC/QA teams, lab supervisors, university educators, and industrial or pharma R&D teams—with transparent disclosure that regulated workflows require laboratory-specific qualification.');
  }

  // SLIDE 5 — PLATFORM OVERVIEW
  {
    const s = pptx.addSlide();
    addChrome(s, {
      slideNum: 5, totalSlides: TOTAL, kicker: 'Audited Platform Architecture',
      title: 'Nine Integrated Scientific & Operational Modules Available Today',
      subtitle: 'Every category below corresponds directly to implemented modules verified in the ChromAI codebase.',
    });
    const mods = [
      ['Chromatography Core', 'Import (CSV/TSV/JCAMP/XLSX), Viewer, Denoising, Baseline, Peak Audit, Manual Integration, Batch Compare.', C.blue, 'Available & Tested'],
      ['Quantitative Analysis', 'External/Internal Standard, Standard Addition, OLS/WLS (1/x, 1/x²), Residuals, LOD/LOQ, ±U95.', C.cyan, 'Available & Tested'],
      ['Spectral Intelligence', 'FTIR, UV-Vis, Raman & MS viewing, baseline removal, peak picking, cosine/Pearson reference match.', C.teal, 'Requires Lab Validation'],
      ['Method Dev & Validation', 'Factorial & Central Composite DoE (RSM) + configurable ICH Q2(R2) method validation matrix.', C.blue, 'Requires Lab Validation'],
      ['Chemometrics (PCA/PLS)', 'SNV & 1st derivative, PCA + Hotelling T²/Q-residuals, NIPALS PLS1 LOOCV, PLS-DA, K-Means.', C.cyan, 'Available & Tested'],
      ['Quality Control (QC)', 'Shewhart / Levey-Jennings charts (±1σ/±2σ/±3σ) with automated Westgard multi-rule alerts.', C.teal, 'Available & Tested'],
      ['AI Lab Copilot & Tutor', 'Opt-in Gemini proxy grounded in workspace metrics, Peak ID citations, and interactive chemistry quiz.', C.amber, 'Experimental / Advisory'],
      ['Lab Management (LIMS/ELN)', 'Sample registry, reagent/CRM expiry tracking, ELN notes, Method Library, 6-stage Review & Owner Center.', C.slate, 'Available & Tested'],
      ['Scientific Reporting', 'Bilingual English (LTR) & Arabic (RTL) A4 PDF generator with vector SVG plots and audit excerpts.', C.blue, 'Available & Tested'],
    ];
    mods.forEach(([h, b, col, status], idx) => {
      const colIdx = idx % 3;
      const rowIdx = Math.floor(idx / 3);
      addCard(s, 0.65 + colIdx * 4.1, 1.75 + rowIdx * 1.72, 3.85, 1.54, h, b, col, false, false, status);
    });
    s.addNotes('All nine categories shown here exist in the inspected ChromAI application, with honest maturity labels separating deterministic tested engines, lab-validation-dependent tools, and advisory AI.');
  }

  // SLIDE 6 — CHROMATOGRAPHY INTELLIGENCE
  {
    const s = pptx.addSlide();
    addChrome(s, {
      slideNum: 6, totalSlides: TOTAL, kicker: 'Chromatography Intelligence',
      title: 'From Noisy Raw Detector Traces to Auditable Peak Tables',
      subtitle: 'Engineered to suppress noise-induced false maxima while keeping every processing decision transparent.',
    });
    addFramedScreenshot(
      s,
      'assets/screenshots/chromatogram-viewer.png',
      0.65,
      1.78,
      7.55,
      4.75,
      'Real UI Capture (Safe Synthetic Demo): GC-2030 trace with baseline, integration fill, peak inspector & manual bounds.'
    );
    const steps = [
      ['1. Import & Validate', 'CSV, TSV, LabSolutions, XLSX, JCAMP-DX. Detects NaN, duplicates & irregular sampling.', C.blue],
      ['2. Denoise & Baseline', 'Savitzky-Golay, Gaussian, Median; AsLS, airPLS, Rolling Ball, Linear & Polynomial.', C.cyan],
      ['3. Smart Peak Audit', 'MAD/windowed noise + topographic prominence separates confirmed vs. rejected candidates.', C.teal],
      ['4. USP Metrics & Bounds', 'RT, Area, %Area, USP Tf, As, FWHM, Plates (N), Rs & drag-to-edit manual bounds.', C.slate],
    ];
    steps.forEach(([h, b, col], idx) => {
      addCard(s, 8.45, 1.78 + idx * 1.24, 4.23, 1.12, h, b, col);
    });
    s.addNotes('In the Chromatography Workspace, ChromAI validates incoming files, suppresses noise ripples via MAD noise estimation and prominence thresholds, and computes USP Tf, plates, resolution, and trapezoidal peak areas with manual override control.');
  }

  // SLIDE 7 — QUANTITATIVE ANALYSIS
  {
    const s = pptx.addSlide();
    addChrome(s, {
      slideNum: 7, totalSlides: TOTAL, kicker: 'Quantitative Calibration & Uncertainty',
      title: 'Rigorous Regression Analysis with Residuals, LOD/LOQ & ±U95',
      subtitle: 'Move seamlessly from peak areas to unknown sample concentrations with transparent statistical diagnostics.',
    });
    addFramedScreenshot(
      s,
      'assets/screenshots/quantitative-analysis.png',
      0.65,
      1.78,
      7.65,
      4.75,
      'Real UI Capture: External Standard calibration (R² = 1.00000), residual plot, and ICH Q2(R1) disclosure.'
    );
    addCard(s, 8.55, 1.78, 4.13, 1.48, 'Calibration Modes & Weighting', 'Supports External Standard, Internal Standard (A_analyte / A_IS), and Standard Addition with OLS, 1/x, and 1/x² weighted regression.', C.blue);
    addCard(s, 8.55, 3.4, 4.13, 1.48, 'Unknowns, Recovery & ±U95', 'Applies dilution factors, calculates inverse prediction ±U95 confidence intervals, flags extrapolated runs, and tracks spike recovery %.', C.teal);
    addCard(s, 8.55, 5.02, 4.13, 1.5, 'Honest ICH Q2(R1) LOD / LOQ', 'Computes 3.3σ/S and 10σ/S from experimental blank SD or regression Sy/x (n ≥ 4)—explicitly disclosing when experimental blank confirmation is needed.', C.amber);
    s.addNotes('ChromAI supports External Standard, Internal Standard, and Standard Addition calibration with OLS and weighted 1/x or 1/x² regression, displaying residuals, LOD/LOQ disclosures, recovery, and ±U95 uncertainty.');
  }

  // SLIDE 8 — SPECTRAL INTELLIGENCE
  {
    const s = pptx.addSlide();
    addChrome(s, {
      slideNum: 8, totalSlides: TOTAL, kicker: 'Spectral Intelligence',
      title: 'FTIR, UV-Vis, Raman & MS Analysis in the Same Laboratory Workspace',
      subtitle: 'Baseline correction, peak band extraction, and reference library similarity ranking.',
    });
    addFramedScreenshot(
      s,
      'assets/screenshots/spectral-intelligence.png',
      0.65,
      1.78,
      7.55,
      4.75,
      'Real UI Capture: FTIR spectrum processing with peak markers and cosine/Pearson reference similarity scores.'
    );
    addCard(s, 8.45, 1.78, 4.23, 1.45, 'Multi-Modality Support', 'Visualizes FTIR (cm⁻¹), UV-Vis (nm), Raman shift, and Mass Spectra (m/z) imported via JCAMP-DX or CSV.', C.cyan);
    addCard(s, 8.45, 3.38, 4.23, 1.45, 'Baseline & Similarity Ranking', 'Removes spectral baseline drift, extracts diagnostic peaks, and ranks references using Cosine and Pearson correlation metrics.', C.teal);
    addCard(s, 8.45, 4.98, 4.23, 1.55, 'Scientific Transparency Note', 'Built-in library is a compact demonstration reference. Similarity rankings assist screening and do not replace licensed NIST/Wiley libraries or pure reference confirmation.', C.amber, false, false, 'Requires Lab Validation');
    s.addNotes('Spectral Intelligence brings FTIR, UV-Vis, Raman, and MS inspection into ChromAI, clearly noting that reference similarity scores are screening indicators and not definitive standalone identification.');
  }

  // SLIDE 9 — AI LAB COPILOT (DARK NAVY FEATURE SLIDE)
  {
    const s = pptx.addSlide();
    addChrome(s, {
      dark: true, slideNum: 9, totalSlides: TOTAL, kicker: 'Opt-In AI Laboratory Copilot',
      title: 'Data-Grounded AI Reasoning—Always Transparent, Always Chemist-Controlled',
      subtitle: 'Disabled by default until explicitly authorized. Receives computed metrics with automated PII/secret redaction.',
    });
    addFramedScreenshot(
      s,
      'assets/screenshots/ai-copilot.png',
      0.65,
      1.78,
      7.45,
      4.68,
      'Real UI Capture: Explicit opt-in consent panel, attached workspace metrics & grounded diagnostic prompts.',
      true
    );
    addCard(s, 8.35, 1.78, 4.33, 1.38, 'What the Copilot Assists With', 'Explains peak tailing (Tf), overlap (Rs), rejected noise filters, calibration residuals, low recovery %, and Westgard QC flags—citing exact Peak IDs.', C.cyan, true);
    addCard(s, 8.35, 3.3, 4.33, 1.38, 'Practical Verification Prompts', 'Suggests actionable lab checks (liner/column inspection, blank reinjection, spike checks) plus includes an interactive Chromatography Tutor & Quiz mode.', C.tealLight, true);
    addCard(s, 8.35, 4.82, 4.33, 1.64, 'Clear Scientific Boundary', 'AI supports scientific reasoning and interpretation; it NEVER computes peak areas and does NOT replace experimental verification, chemist judgment, or validated SOPs.', C.amber, true, false, 'Advisory Only · Opt-In');
    s.addNotes('AI Lab Copilot is strictly opt-in, grounded in computed metrics, cites exact Peak IDs, and proposes verification experiments—never replacing chemist judgment or validated laboratory procedures.');
  }

  // SLIDE 10 — QUALITY CONTROL & METHOD VALIDATION
  {
    const s = pptx.addSlide();
    addChrome(s, {
      slideNum: 10, totalSlides: TOTAL, kicker: 'Quality Control, Validation & Chemometrics',
      title: 'Statistical Stability Monitoring & Structured Method Evaluation',
      subtitle: 'Combining Levey-Jennings Westgard charts, ICH Q2(R2) templates, and PCA/PLS multivariate tools.',
    });
    addFramedScreenshot(
      s,
      'assets/screenshots/qc-dashboard.png',
      0.65,
      1.78,
      5.9,
      3.55,
      'Levey-Jennings QC Chart & Westgard Multi-Rules (1-2s, 1-3s, 2-2s, R-4s, 4-1s, 10x)'
    );
    addFramedScreenshot(
      s,
      'assets/screenshots/method-validation.png',
      6.78,
      1.78,
      5.9,
      3.55,
      'ICH Q2(R2) Configurable Method Validation Matrix & Uncertainty Summary'
    );
    s.addShape('roundRect', { x: 0.65, y: 5.75, w: 12.03, h: 1.12, rectRadius: 0.08, fill: { color: C.amberSoft }, line: { color: C.amber, width: 1 } });
    s.addText('Regulatory Compliance Disclosure', { x: 0.88, y: 5.87, w: 11.5, h: 0.25, fontFace: FONT_EN, fontSize: 10.5, bold: true, color: '92400E' });
    s.addText(
      'ChromAI provides analytical calculation templates, audit trails, and version locks aligned with laboratory best practices, but is NOT independently certified for ISO/IEC 17025, GMP, GLP, EU Annex 11, or FDA 21 CFR Part 11. Regulated laboratories must perform formal IQ/OQ/PQ qualification.',
      { x: 0.88, y: 6.14, w: 11.5, h: 0.62, fontFace: FONT_EN, fontSize: 10.5, color: '78350F', lineSpacingMultiple: 1.2 }
    );
    s.addNotes('ChromAI monitors analytical drift via Levey-Jennings and Westgard rules alongside ICH Q2(R2) method validation templates—with explicit non-certification disclosure for ISO/FDA/GMP environments.');
  }

  // SLIDE 11 — REAL USER WORKFLOW
  {
    const s = pptx.addSlide();
    addChrome(s, {
      slideNum: 11, totalSlides: TOTAL, kicker: 'Step-by-Step User Journey',
      title: 'A Clear, Guided Eight-Step Analytical Workflow',
      subtitle: 'Reinforced inside the application by a persistent 6-step Chromatography Workflow Bar and contextual help strips.',
    });
    const journey = [
      ['1', 'Open ChromAI', 'Sign in to private workspace or launch Safe Synthetic Demo (?demo=1).'],
      ['2', 'Select Workflow', 'Choose Chromatography, Quantitation, Spectral, Chemometrics, or QC.'],
      ['3', 'Upload Dataset', 'Import CSV, TSV, LabSolutions, XLSX, or JCAMP-DX files.'],
      ['4', 'Inspect Raw Data', 'Review automatic NaN, duplicate timestamp & sampling diagnostics.'],
      ['5', 'Configure Processing', 'Select Sensitive / Balanced / Strict preset or tune SG & AsLS parameters.'],
      ['6', 'Review Scientific Results', 'Inspect accepted/rejected peaks, manual bounds, calibration & QC alerts.'],
      ['7', 'Optional AI Copilot', 'Enable explicit consent to audit metrics or explore troubleshooting causes.'],
      ['8', 'Save & Export Report', 'Save versioned run to PostgreSQL and generate EN or AR A4 PDF report.'],
    ];
    journey.forEach(([n, h, b], idx) => {
      const col = idx % 4;
      const row = Math.floor(idx / 4);
      const x = 0.65 + col * 3.05;
      const y = 1.8 + row * 1.5;
      s.addShape('roundRect', { x, y, w: 2.88, h: 1.32, rectRadius: 0.08, fill: { color: C.white }, line: { color: C.borderLight, width: 1 } });
      s.addShape('ellipse', { x: x + 0.14, y: y + 0.14, w: 0.34, h: 0.34, fill: { color: idx < 4 ? C.blue : C.teal }, line: { color: idx < 4 ? C.blue : C.teal, width: 0 } });
      s.addText(n, { x: x + 0.14, y: y + 0.15, w: 0.34, h: 0.32, fontFace: FONT_EN, fontSize: 11, bold: true, color: C.white, align: 'center', valign: 'middle' });
      s.addText(h, { x: x + 0.56, y: y + 0.16, w: 2.2, h: 0.3, fontFace: FONT_EN, fontSize: 11.5, bold: true, color: C.navy });
      s.addText(b, { x: x + 0.14, y: y + 0.54, w: 2.6, h: 0.7, fontFace: FONT_EN, fontSize: 9.5, color: C.slate, lineSpacingMultiple: 1.15 });
    });
    // Bottom real UI preview strip
    addFramedScreenshot(s, 'assets/screenshots/import-data.png', 0.65, 4.92, 3.85, 1.9, 'Step 3–4: Import & Validation');
    addFramedScreenshot(s, 'assets/screenshots/peak-analysis.png', 4.74, 4.92, 3.85, 1.9, 'Step 5–6: Peak Audit & Tuning');
    addFramedScreenshot(s, 'assets/screenshots/pdf-report.png', 8.83, 4.92, 3.85, 1.9, 'Step 8: Bilingual A4 PDF Export');
    s.addNotes('From opening the workspace to generating a bilingual A4 PDF report, ChromAI guides users through 8 structured steps with real-time validation and auditability.');
  }

  // SLIDE 12 — USER EXPERIENCE
  {
    const s = pptx.addSlide();
    addChrome(s, {
      slideNum: 12, totalSlides: TOTAL, kicker: 'Modern Laboratory Experience',
      title: 'A Calm, Role-Aware Interface Built for Scientific Focus',
      subtitle: 'Actual running application screenshots—zero concept mockups.',
    });
    addFramedScreenshot(s, 'assets/screenshots/dashboard.png', 0.65, 1.78, 5.95, 3.6, 'Role-Personalized Dashboard (Analyst / Supervisor / Owner perspectives + Attention Queue)');
    addFramedScreenshot(s, 'assets/screenshots/owner-control-center.png', 6.75, 1.78, 5.95, 3.6, 'Unified Owner Control Center (7 governance tabs, real PostgreSQL data, zero fake metrics)');
    const uxHighlights = [
      ['Fast Navigation', 'Sidebar tool filter, Pinned Favorites, Recent tools & ⌘K Global Lab Search.'],
      ['Bilingual & Adaptive', 'Native English (LTR) and Arabic (RTL) switching plus calibrated Light & Dark modes.'],
      ['Guided Discovery', '5-role interactive onboarding wizard, Guided Tour & contextual "How this works" help.'],
    ];
    uxHighlights.forEach(([h, b], idx) => {
      addCard(s, 0.65 + idx * 4.1, 5.78, 3.85, 1.12, h, b, idx === 0 ? C.blue : idx === 1 ? C.cyan : C.teal);
    });
    s.addNotes('Every screen shown is captured directly from the running app: role-personalized dashboards, Owner Control Center, sidebar filtering, pinned favorites, Light/Dark themes, and native Arabic RTL.');
  }

  // SLIDE 13 — DATA, PRIVACY & TRUST (DARK NAVY)
  {
    const s = pptx.addSlide();
    addChrome(s, {
      dark: true, slideNum: 13, totalSlides: TOTAL, kicker: 'Security, Privacy & Multi-Tenant Architecture',
      title: 'Engineered for Workspace Isolation, Consent Control & Auditability',
      subtitle: 'Verified against live PostgreSQL via 12 core security tests and 8 multi-org SaaS tests (zero absolute guarantees claimed).',
    });
    addFramedScreenshot(s, 'assets/screenshots/security-privacy.png', 0.65, 1.78, 6.45, 4.7, 'Real UI Capture: Security & Privacy Center (AI consent, MFA/sessions, export & account deletion)', true);
    const secCards = [
      ['Authentication & Sessions', 'HttpOnly cookies (SHA-256 hashed in DB), scrypt password hashing, Firebase ID Token verification & scoped Workspace API keys.', C.cyan],
      ['Multi-Tenant Isolation & RBAC', '32 PostgreSQL tables with Drizzle ORM, fail-closed membership checks, RBAC permissions & Row-Level Security (RLS) migrations.', C.tealLight],
      ['Opt-In AI Privacy & Redaction', 'ai_consents defaults to FALSE. Server proxy strips emails, keys & sensitive strings before sending computed summaries to Gemini.', C.amber],
      ['Auditability & Data Rights', 'SHA-256 hash-chained audit logs, immutable version snapshots, user JSON export & self-service account deletion.', C.cyan],
    ];
    secCards.forEach(([h, b, col], idx) => {
      addCard(s, 7.35, 1.78 + idx * 1.22, 5.33, 1.1, h, b, col, true);
    });
    s.addNotes('Security spans HttpOnly sessions, Firebase JWT verification, scoped API keys, RBAC, PostgreSQL RLS across 32 tables, hash-chained audit logs, and default-off AI consent with PII redaction.');
  }

  // SLIDE 14 — WHAT CHROMAI CAN AND CANNOT DO
  {
    const s = pptx.addSlide();
    addChrome(s, {
      slideNum: 14, totalSlides: TOTAL, kicker: 'Scientific Honesty & Scope',
      title: 'Transparent Boundaries: What ChromAI Does vs. What Requires Human Review',
      subtitle: 'Clear operational scope builds lasting scientific and enterprise trust.',
    });
    // Left Column: Verified Capabilities
    s.addShape('roundRect', { x: 0.65, y: 1.8, w: 5.85, h: 5.0, rectRadius: 0.08, fill: { color: C.white }, line: { color: C.teal, width: 1.5 } });
    s.addShape('rect', { x: 0.65, y: 1.8, w: 5.85, h: 0.56, fill: { color: C.teal }, line: { color: C.teal, width: 0 } });
    s.addText('What ChromAI Can Do Today (Verified)', { x: 0.85, y: 1.92, w: 5.45, h: 0.34, fontFace: FONT_EN, fontSize: 14, bold: true, color: C.white });
    const canList = [
      '• Parse CSV, TSV, LabSolutions, XLSX & JCAMP-DX while preserving raw traces.',
      '• Denoise signals, estimate MAD baseline noise, remove drift & suppress noise peaks.',
      '• Compute USP Tf, As, FWHM, Plates (N), Rs & trapezoidal integration with manual bounds.',
      '• Run OLS/WLS calibration, residual analysis, regression LOD/LOQ, recovery & ±U95.',
      '• Analyze FTIR/UV-Vis/Raman/MS spectra, PCA/PLS chemometrics & Westgard QC rules.',
      '• Track samples/CRMs/ELN, manage reviews & export EN/AR A4 PDF reports.',
      '• Provide opt-in, metric-grounded AI interpretation & troubleshooting hypotheses.',
    ];
    s.addText(canList.join('\n'), { x: 0.88, y: 2.52, w: 5.4, h: 4.1, fontFace: FONT_EN, fontSize: 11.5, color: C.slateDark, lineSpacingMultiple: 1.42 });

    // Right Column: Requires Human / External Verification
    s.addShape('roundRect', { x: 6.83, y: 1.8, w: 5.85, h: 5.0, rectRadius: 0.08, fill: { color: C.white }, line: { color: C.amber, width: 1.5 } });
    s.addShape('rect', { x: 6.83, y: 1.8, w: 5.85, h: 0.56, fill: { color: C.amber }, line: { color: C.amber, width: 0 } });
    s.addText('What Requires Human Review or External Verification', { x: 7.03, y: 1.92, w: 5.45, h: 0.34, fontFace: FONT_EN, fontSize: 14, bold: true, color: C.white });
    const cannotList = [
      '• Confirming positive chemical compound identity (RT or compact library match alone is insufficient).',
      '• Verifying unexpected, co-eluting (Rs < 1.5), or detector-saturated analytical peaks.',
      '• Approving critical batch release, clinical, environmental, or forensic decisions.',
      '• Experimental confirmation of LOD/LOQ using low-level spiked blanks & matrix checks.',
      '• Establishing formal ISO/IEC 17025, GMP, GLP, or FDA 21 CFR Part 11 compliance.',
      '• Critically reviewing every AI-generated hypothesis before acting in the laboratory.',
      '• Reading closed proprietary binary files (.lcd, .D, .raw) prior to open export.',
    ];
    s.addText(cannotList.join('\n'), { x: 7.06, y: 2.52, w: 5.4, h: 4.1, fontFace: FONT_EN, fontSize: 11.5, color: C.slateDark, lineSpacingMultiple: 1.42 });
    s.addNotes('Honesty about boundaries is essential in laboratory science. ChromAI automates deterministic processing and visualization while preserving human responsibility for identity confirmation, approvals, and regulatory compliance.');
  }

  // SLIDE 15 — THE VALUE OF CHROMAI
  {
    const s = pptx.addSlide();
    addChrome(s, {
      slideNum: 15, totalSlides: TOTAL, kicker: 'Practical Laboratory Value',
      title: 'Why Laboratories & Academic Teams Choose an Integrated Platform',
      subtitle: 'Focused on workflow clarity, analytical rigor, and unified documentation—without unverified ROI claims.',
    });
    const values = [
      ['Unified Scientific Environment', 'Brings chromatography, quantitation, spectroscopy, chemometrics, QC, LIMS/ELN, and reporting into one cohesive platform.', C.blue],
      ['Transparent, Auditable Math', 'Chemists inspect exact noise estimates, rejected candidates, residuals, and formulas instead of opaque black-box numbers.', C.teal],
      ['Cleaner Inspection of Complex Runs', 'Interactive box-zoom, overlay comparisons, and manual bound handles help analysts spot drift, carryover, and tailing quickly.', C.cyan],
      ['Structured Bilingual Reporting', 'Produces consistent English LTR and Arabic RTL A4 PDF reports directly from verified workspace data and audit logs.', C.blue],
      ['Responsible, Consent-First AI', 'Adds contextual scientific explanation when needed while honoring laboratory privacy and human sign-off.', C.amber],
      ['Ready for Multi-Team Governance', 'Supports multi-workspace isolation, role permissions, review sign-offs, and API/webhook extensibility as labs grow.', C.slate],
    ];
    values.forEach(([h, b, col], idx) => {
      const colIdx = idx % 3;
      const rowIdx = Math.floor(idx / 3);
      addCard(s, 0.65 + colIdx * 4.1, 1.85 + rowIdx * 2.42, 3.85, 2.15, h, b, col);
    });
    s.addNotes('ChromAI delivers practical value by consolidating disconnected workflows, keeping math transparent, supporting bilingual reporting, and enabling structured team governance.');
  }

  // SLIDE 16 — END-TO-END DEMONSTRATION (SYNTHETIC REFERENCE DATA)
  {
    const s = pptx.addSlide();
    addChrome(s, {
      slideNum: 16, totalSlides: TOTAL, kicker: 'Verified End-to-End Walkthrough (Synthetic Reference Data)',
      title: 'Input → Processing → Results → Interpretation → A4 PDF Report',
      subtitle: 'Demonstrated on clearly labeled [Synthetic] Nexis GC-2030 FID reference dataset (1,501 pts) — not experimental lab data.',
    });
    // 5-stage pipeline ribbon
    const stages = [
      ['1. INPUT', '1,501-pt GC-2030 FID trace · 14.5% drift'],
      ['2. PROCESSING', 'SG (w=7) + AsLS baseline + MAD noise'],
      ['3. RESULTS', '6 confirmed peaks · 83 noise rejected'],
      ['4. INTERPRET', 'P3/P4 overlap (Rs=0.57) · P4 Tf=1.96'],
      ['5. REPORT', 'Calibration R²=1.0000 → A4 PDF'],
    ];
    stages.forEach(([st, desc], i) => {
      const x = 0.65 + i * 2.44;
      s.addShape('roundRect', { x, y: 1.74, w: 2.28, h: 0.9, rectRadius: 0.06, fill: { color: i % 2 === 0 ? C.navy : C.blue }, line: { color: C.navy, width: 0 } });
      s.addText(st, { x: x + 0.1, y: 1.82, w: 2.08, h: 0.24, fontFace: FONT_EN, fontSize: 9.5, bold: true, color: C.cyan });
      s.addText(desc, { x: x + 0.1, y: 2.08, w: 2.08, h: 0.48, fontFace: FONT_EN, fontSize: 9, color: C.white });
    });

    // Left: Real Chromatogram + PDF preview
    addFramedScreenshot(s, 'assets/screenshots/chromatogram-viewer.png', 0.65, 2.86, 6.2, 3.82, 'Synthetic GC-2030 Demo Run: P1–P6 integrated with overlap & tailing diagnostics.');

    // Right: Native Editable PowerPoint Chart of Actual Synthetic Run Peak Areas!
    s.addShape('roundRect', { x: 7.08, y: 2.86, w: 5.6, h: 3.82, rectRadius: 0.08, fill: { color: C.white }, line: { color: C.borderLight, width: 1 } });
    s.addText('Editable Chart: Synthetic GC-2030 Peak Area Distribution (%)', {
      x: 7.25, y: 2.98, w: 5.25, h: 0.3, fontFace: FONT_EN, fontSize: 11, bold: true, color: C.navy,
    });
    s.addChart('bar', [
      {
        name: 'Peak Area % (Synthetic Demo)',
        labels: ['P1 (1.85m)', 'P2 (4.12m)', 'P3 (6.46m)', 'P4 (6.74m)', 'P5 (9.66m)', 'P6 (12.40m)'],
        values: [9.8, 17.4, 18.8, 13.6, 30.1, 10.3],
      },
    ], {
      x: 7.2, y: 3.34, w: 5.35, h: 2.95,
      barDir: 'col',
      chartColors: [C.blue],
      showLegend: false,
      showValue: true,
      dataLabelColor: C.navy,
      dataLabelFontSize: 9,
      catAxisLabelFontSize: 8.5,
      valAxisLabelFontSize: 8.5,
      valGridLine: { color: C.borderLight, style: 'dash' },
    });
    s.addText('Note: Values come from built-in synthetic verification run (?demo=1), not real laboratory samples.', {
      x: 7.25, y: 6.34, w: 5.25, h: 0.28, fontFace: FONT_EN, fontSize: 8.5, italic: true, color: C.muted,
    });
    s.addNotes('This complete end-to-end demonstration uses the built-in synthetic GC-2030 FID dataset (1,501 points) to show denoising, 83 rejected noise candidates, 6 confirmed peaks, automated P3/P4 overlap flagging, and native editable peak area charting.');
  }

  // SLIDE 17 — ROADMAP
  {
    const s = pptx.addSlide();
    addChrome(s, {
      slideNum: 17, totalSlides: TOTAL, kicker: 'Transparent Product Roadmap',
      title: 'Current Capabilities, Active Refinements & Planned Horizons',
      subtitle: 'Separated honestly without invented launch dates or speculative completion percentages.',
    });
    const cols = [
      {
        title: 'Currently Available & Tested',
        color: C.teal,
        items: [
          '• Chromatography Core (CSV/JCAMP/XLSX, SG, AsLS, MAD noise, candidate audit, USP metrics & manual bounds).',
          '• Quantitative Calibration (OLS/WLS, LOD/LOQ, recovery & ±U95).',
          '• Spectral Intelligence, Chemometrics (PCA/PLS), DoE & ICH Q2 templates.',
          '• Shewhart / Westgard QC, LIMS/ELN, 6-stage Review & Method Library.',
          '• Opt-in AI Copilot, Bilingual EN/AR UI & A4 PDF reports.',
          '• Multi-org PostgreSQL + RLS, Owner Control Center & 51 automated tests.',
        ],
      },
      {
        title: 'Improvements in Progress',
        color: C.blue,
        items: [
          '• Expanding built-in spectral & chromatography reference datasets for education and screening.',
          '• Live payment gateway adapter activation for commercial subscription billing (architecture already wired).',
          '• Additional automated integration tests across multi-workspace BI and customer portal edge cases.',
          '• Enhanced keyboard accessibility and interactive tutorial walkthroughs for new lab staff.',
        ],
      },
      {
        title: 'Future Planned Capabilities',
        color: C.slate,
        items: [
          '• Native parsers for proprietary vendor binary formats (.lcd, .D, .raw, .wiff) & mzML/NetCDF streaming.',
          '• Automated multi-peak Gaussian / EMG deconvolution for severely co-eluted shoulders.',
          '• Direct LIMS / instrument workstation sync connectors.',
          '• Formal regulatory qualification documentation packages (IQ/OQ/PQ templates) for GxP laboratories.',
        ],
      },
    ];
    cols.forEach((col, i) => {
      const x = 0.65 + i * 4.1;
      s.addShape('roundRect', { x, y: 1.82, w: 3.85, h: 4.95, rectRadius: 0.08, fill: { color: C.white }, line: { color: col.color, width: 1.25 } });
      s.addShape('rect', { x, y: 1.82, w: 3.85, h: 0.52, fill: { color: col.color }, line: { color: col.color, width: 0 } });
      s.addText(col.title, { x: x + 0.16, y: 1.93, w: 3.53, h: 0.3, fontFace: FONT_EN, fontSize: 12.5, bold: true, color: C.white });
      s.addText(col.items.join('\n\n'), { x: x + 0.18, y: 2.5, w: 3.5, h: 4.1, fontFace: FONT_EN, fontSize: 10.5, color: C.slateDark, lineSpacingMultiple: 1.22 });
    });
    s.addNotes('Our roadmap clearly distinguishes verified features live today, refinements in progress, and future planned capabilities—without invented launch dates or artificial percentages.');
  }

  // SLIDE 18 — CLOSING (DARK NAVY)
  {
    const s = pptx.addSlide();
    s.background = { color: C.navy };
    s.addShape('rect', { x: 0, y: 0, w: 13.333, h: 0.08, fill: { color: C.cyan }, line: { color: C.cyan, width: 0 } });
    s.addImage({ path: IMG('assets/branding/chromai-logo.png'), x: 6.1, y: 0.95, w: 1.12, h: 1.12 });
    s.addText('Explore a Smarter Way to Work with Analytical Data.', {
      x: 1.0, y: 2.32, w: 11.33, h: 1.0, fontFace: FONT_EN, fontSize: 34, bold: true, color: C.white, align: 'center',
    });
    s.addText('ChromAI — AI Lab Edition', {
      x: 1.0, y: 3.38, w: 11.33, h: 0.5, fontFace: FONT_EN, fontSize: 20, bold: true, color: C.cyan, align: 'center',
    });
    s.addText(
      'Try every analytical workflow immediately in Safe Synthetic Demo Mode (?demo=1)\nwith deterministic test datasets—zero database setup or personal data required.',
      { x: 1.8, y: 4.12, w: 9.73, h: 0.9, fontFace: FONT_EN, fontSize: 14, color: C.mutedLight, align: 'center', lineSpacingMultiple: 1.35 }
    );
    s.addShape('roundRect', { x: 2.6, y: 5.25, w: 8.13, h: 1.0, rectRadius: 0.08, fill: { color: C.navyCard }, line: { color: C.tealLight, width: 1.2 } });
    s.addText('Request a Guided Laboratory Demonstration or Academic Evaluation', {
      x: 2.8, y: 5.4, w: 7.73, h: 0.34, fontFace: FONT_EN, fontSize: 13.5, bold: true, color: C.white, align: 'center',
    });
    s.addText('Full Bilingual Support (English LTR & Arabic RTL)  ·  Deterministic Verification Suite  ·  Transparent Scientific Governance', {
      x: 2.8, y: 5.78, w: 7.73, h: 0.3, fontFace: FONT_EN, fontSize: 10, color: C.tealLight, align: 'center',
    });
    s.addText('18 / 18  ·  ChromAI — AI Lab Edition', {
      x: 0.65, y: 7.05, w: 12.03, h: 0.25, fontFace: FONT_EN, fontSize: 9.5, color: C.mutedLight, align: 'center',
    });
    s.addNotes('Thank you for joining us. Explore ChromAI directly in Safe Synthetic Demo Mode or request a guided walkthrough for your laboratory team.');
  }

  await pptx.writeFile({ fileName: path.join(ROOT, 'ChromAI_Introduction_EN.pptx') });
  console.log('Generated ChromAI_Introduction_EN.pptx (18 slides)');
}

// ============================================================================
// BUILD ARABIC RTL PRESENTATION (18 SLIDES)
// ============================================================================
async function buildArabicDeck() {
  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_WIDE';
  pptx.rtlMode = true;
  pptx.title = 'ChromAI — إصدار المختبر الذكي | العرض التعريفي';
  pptx.subject = 'منصة التحليل الكيميائي والكروماتوغرافيا والمعلوماتية المختبرية';
  pptx.author = 'فريق ChromAI';
  const TOTAL = 18;

  // SLIDE 1 — COVER (ARABIC RTL · DARK NAVY)
  {
    const s = pptx.addSlide();
    s.background = { color: C.navy };
    s.addShape('rect', { x: 0, y: 0, w: 13.333, h: 0.08, fill: { color: C.cyan }, line: { color: C.cyan, width: 0 } });
    // Left visual panel (mirrored for RTL!)
    s.addShape('rect', { x: 0, y: 0.08, w: 5.95, h: 7.42, fill: { color: '0F1D3A' }, line: { color: '0F1D3A', width: 0 } });
    addFramedScreenshot(
      s,
      'assets/screenshots/ar-chromatogram.png',
      0.42,
      1.35,
      5.12,
      3.45,
      'واجهة ChromAI العربية الحقيقية — بيانات تجريبية اصطناعية (?demo=1)',
      true,
      true
    );
    addFramedScreenshot(s, 'assets/screenshots/ar-dashboard.png', 0.42, 5.15, 5.12, 1.75, undefined, true, true);

    // Right Hero Copy (RTL)
    s.addImage({ path: IMG('assets/branding/chromai-logo.png'), x: 11.7, y: 0.85, w: 0.88, h: 0.88 });
    s.addText('منصة التحليل الكيميائي والمعلوماتية المختبرية', {
      x: 6.35, y: 2.0, w: 6.23, h: 0.32, fontFace: FONT_AR, fontSize: 11.5, bold: true, color: C.tealLight, align: 'right', rtlMode: true,
    });
    s.addText('ChromAI — AI Lab Edition', {
      x: 6.35, y: 2.4, w: 6.23, h: 0.85, fontFace: FONT_EN, fontSize: 34, bold: true, color: C.white, align: 'right',
    });
    s.addText('تحليل علمي ذكي.\nسير عمل مخبري أكثر تنظيماً وموثوقية.', {
      x: 6.35, y: 3.32, w: 6.23, h: 0.98, fontFace: FONT_AR, fontSize: 20, bold: true, color: C.cyan, align: 'right', rtlMode: true, lineSpacingMultiple: 1.3,
    });
    s.addText(
      'معالجة حتمية لإشارات الكروماتوغرافيا، والتحليل الكمي، والذكاء الطيفي، والكيمياء القياسية، وضبط الجودة، ومساعد ذكي اختياري في بيئة واحدة تدعم العربية والإنجليزية.',
      { x: 6.35, y: 4.5, w: 6.23, h: 1.15, fontFace: FONT_AR, fontSize: 12, color: C.mutedLight, align: 'right', rtlMode: true, lineSpacingMultiple: 1.4 }
    );
    s.addShape('roundRect', { x: 6.55, y: 6.0, w: 6.03, h: 0.62, rectRadius: 0.06, fill: { color: C.navyCard }, line: { color: C.navyBorder, width: 1 } });
    s.addText('حسابات حتمية موثقة  ·  دعم كامل للعربية (RTL)  ·  وضع تجربة اصطناعي آمن', {
      x: 6.7, y: 6.13, w: 5.73, h: 0.36, fontFace: FONT_AR, fontSize: 10.5, bold: true, color: C.white, align: 'right', rtlMode: true,
    });
    s.addNotes('مرحباً بكم جميعاً. نقدم اليوم منصة ChromAI — AI Lab Edition التي توحد معالجة البيانات العلمية الحتمية، والتصوير التفاعلي، وضبط الجودة، والتفسير الذكي الاختياري في بيئة واحدة ثنائية اللغة.');
  }

  // SLIDE 2 — التحدي
  {
    const s = pptx.addSlide();
    addChrome(s, {
      rtl: true, slideNum: 2, totalSlides: TOTAL, kicker: 'التحدي في المختبرات التحليلية',
      title: 'البيانات التحليلية غنية ودقيقة — لكن سير العمل اليومي لا يزال مشتتاً',
      subtitle: 'تحديات شائعة تواجه الكيميائيين ومشرفي الجودة في المختبرات البحثية والصناعية.',
    });
    const challenges = [
      ['تعقيد وضوضاء الإشارات الخام', 'ملفات CSV القادمة من الأجهزة تحوي ضوضاء عالية وانحراف خط أساس وأزمنة مكررة قد تُنتج آلاف القمم الكاذبة في الأدوات البسيطة.', C.blue],
      ['تشتت الأدوات البرمجية', 'ينتقل الكيميائي يومياً بين برامج منفصلة لعرض الكروماتوجرام، وجداول إكسل للمعايرة، وأدوات أخرى للأطياف وضبط الجودة.', C.cyan],
      ['الحسابات اليدوية المتكررة', 'نقل مساحات القمم ومعاملات التخفيف ومعادلات الانحدار الموزون وحدود LOD/LOQ يدوياً يستهلك الوقت ويزيد احتمالية الخطأ.', C.teal],
      ['صعوبة تفسير النتائج الشاذة', 'تشخيص أسباب التذييل أو ضعف الاسترجاع أو تنبيهات Westgard يتطلب ربط مؤشرات متعددة في وقت واحد.', C.amber],
      ['تنظيم التقارير العلمية', 'إعداد تقارير A4 متسقة تحتوي على الرسوم البيانية وجداول القمم وفترة الارتياب وسجل التدقيق يتطلب مجهوداً متكرراً.', C.blue],
      ['محدودية الرؤية الإدارية', 'يحتاج مشرفو المختبرات إلى لوحة واضحة لمتابعة صلاحية المعايير، وطلبات المراجعة، وحالة الأجهزة وجودة القياسات.', C.slate],
    ];
    challenges.forEach(([h, b, col], idx) => {
      const colIdx = 2 - (idx % 3); // RTL right-to-left ordering
      const rowIdx = Math.floor(idx / 3);
      addCard(s, 0.65 + colIdx * 4.1, 1.85 + rowIdx * 2.42, 3.85, 2.15, h, b, col, false, true);
    });
    s.addNotes('تنتج المختبرات يومياً بيانات دقيقة، لكن تحويلها إلى قرارات موثقة غالباً ما يواجه تشتت الأدوات، وضوضاء الإشارات، والحسابات اليدوية المتكررة.');
  }

  // SLIDE 3 — تقديم ChromAI (DARK)
  {
    const s = pptx.addSlide();
    addChrome(s, {
      dark: true, rtl: true, slideNum: 3, totalSlides: TOTAL, kicker: 'تقديم المنصة',
      title: 'بيئة علمية موحدة تجمع دقة الحسابات الحتمية مع التفسير الذكي',
      subtitle: 'البيانات الخام تبقى محمية دون تعديل، والرياضيات شفافة، والقرار النهائي دائماً بيد الكيميائي.',
    });
    const pillars = [
      ['01', 'نواة الكيمياء التحليلية', 'الكروماتوغرافيا، والطيف، والكيمياء القياسية، وتقييم الطرق وفق ICH Q2.', C.cyan],
      ['02', 'معالجة علمية حتمية', 'خوارزميات TypeScript دقيقة للتنعيم وخط الأساس AsLS ومقاييس USP والانحدار الموزون.', C.tealLight],
      ['03', 'تصوير تفاعلي متقدم', 'تكبير تفاعلي، ومخططات بواقي، ومخططات ليفي-جينينغز، وواجهة عربية كاملة.', C.cyan],
      ['04', 'دقة التحليل الكمي', 'المعايرة الخارجية والداخلية والإضافة القياسية مع LOD/LOQ والاسترجاع و±U95.', C.tealLight],
      ['05', 'مساعد ذكي اختياري', 'يعمل بموافقة صريحة ومستنداً للأرقام المحسوبة فقط دون اختلاق أي قياسات.', C.amber],
    ];
    pillars.forEach(([num, h, b, col], idx) => {
      const colPos = 4 - idx; // RTL right-to-left
      const x = 0.65 + colPos * 2.45;
      s.addShape('roundRect', { x, y: 1.9, w: 2.28, h: 3.1, rectRadius: 0.08, fill: { color: C.navyCard }, line: { color: C.navyBorder, width: 1 } });
      s.addText(num, { x: x + 0.16, y: 2.06, w: 1.96, h: 0.36, fontFace: FONT_EN, fontSize: 18, bold: true, color: col, align: 'right' });
      s.addText(h, { x: x + 0.16, y: 2.52, w: 1.96, h: 0.62, fontFace: FONT_AR, fontSize: 12.5, bold: true, color: C.white, align: 'right', rtlMode: true });
      s.addText(b, { x: x + 0.16, y: 3.2, w: 1.96, h: 1.65, fontFace: FONT_AR, fontSize: 10.5, color: C.mutedLight, align: 'right', rtlMode: true, lineSpacingMultiple: 1.25 });
    });
    s.addShape('roundRect', { x: 0.65, y: 5.38, w: 12.03, h: 1.25, rectRadius: 0.08, fill: { color: '102A43' }, line: { color: C.tealLight, width: 1 } });
    s.addText('المبدأ العلمي الأساسي', { x: 0.9, y: 5.52, w: 11.5, h: 0.28, fontFace: FONT_AR, fontSize: 11.5, bold: true, color: C.tealLight, align: 'right', rtlMode: true });
    s.addText(
      'جميع مساحات القمم، وأزمنة الاحتجاز، ومعادلات المعايرة، وفترة الارتياب، وقواعد Westgard تُحسب حتمياً بالرياضيات ولا يُسمح للذكاء الاصطناعي بتخمينها. وتبقى الإشارة الخام محفوظة دون تعديل حتى التقرير النهائي.',
      { x: 0.9, y: 5.84, w: 11.5, h: 0.65, fontFace: FONT_AR, fontSize: 12, color: C.white, align: 'right', rtlMode: true, lineSpacingMultiple: 1.3 }
    );
    s.addNotes('صُممت ChromAI لتحافظ على شفافية الحسابات العلمية مع توفير تصور بصري تفاعلي ومساعد ذكي اختياري لتفسير النتائج.');
  }

  // SLIDE 4 — لمن صُممت المنصة؟
  {
    const s = pptx.addSlide();
    addChrome(s, {
      rtl: true, slideNum: 4, totalSlides: TOTAL, kicker: 'الفئات المستفيدة',
      title: 'مصممة لخدمة جميع أدوار المختبر التحليلي والبحثي',
      subtitle: 'تدعم التحليل اليومي والإشراف والتعليم والتقييم (البيئات المنظمة تتطلب تحققاً مخبرياً معتمداً لكل طريقة).',
    });
    const audiences = [
      ['الكيميائيون التحليليون', 'معالجة ملفات GC وHPLC المشوشة، وفحص خط الأساس، وتعديل حدود التكامل يدوياً، وحساب مقاييس USP بدقة.', C.blue, 'التحليل اليومي'],
      ['فرق ضبط وتأكيد الجودة (QC/QA)', 'مراقبة قراءات الضبط عبر مخططات ليفي-جينينغز وقواعد ويستغارد وتقييم معايير التحقق من الطرق ICH Q2(R2).', C.teal, 'مراقبة الجودة'],
      ['مشرفو ومديرو المختبرات', 'مراجعة التحاليل واعتماد النسخ المقفلة، ومتابعة صلاحية الكواشف، واستعراض سجلات التدقيق ومساحات العمل.', C.cyan, 'الإشراف والاعتماد'],
      ['الأساتذة والباحثون والطلاب', 'تدريس الكروماتوغرافيا والطيف والكيمياء القياسية عملياً باستخدام وضع التجربة الاصطناعي الآمن والاختبار التفاعلي.', C.amber, 'التعليم والبحث'],
      ['المختبرات الصناعية والبيئية', 'مقارنة الدفعات والكشف عن التلوث المتبقي (Carryover) وإدارة العينات وإصدار تقارير PDF ثنائية اللغة.', C.blue, 'العمليات الروتينية'],
      ['مختبرات التطوير الدوائي والبتروكيماوي', 'تقييم تصميم التجارب (DoE) والنماذج متعددة المتغيرات ضمن مرحلة التطوير والبحث قبل التأهيل التنظيمي الرسمي.', C.slate, 'البحث والتطوير'],
    ];
    audiences.forEach(([h, b, col, tag], idx) => {
      const colIdx = 2 - (idx % 3);
      const rowIdx = Math.floor(idx / 3);
      addCard(s, 0.65 + colIdx * 4.1, 1.85 + rowIdx * 2.42, 3.85, 2.15, h, b, col, false, true, tag);
    });
    s.addNotes('تخدم المنصة الكيميائيين وفرق الجودة والمشرفين والجامعات والمختبرات الصناعية والبحثية مع شفافية تامة حول متطلبات الاعتماد التنظيمي.');
  }

  // SLIDE 5 — نظرة شاملة على المنصة
  {
    const s = pptx.addSlide();
    addChrome(s, {
      rtl: true, slideNum: 5, totalSlides: TOTAL, kicker: 'هيكل المنصة الفعلي',
      title: 'تسع وحدات علمية وتشغيلية متكاملة ومتوفرة اليوم',
      subtitle: 'جميع الفئات أدناه مبنية ومُدققة فعلياً داخل التطبيق مع توضيح مستوى نضج كل وحدة.',
    });
    const mods = [
      ['نواة الكروماتوغرافيا', 'استيراد CSV/JCAMP/XLSX، وتنعيم الإشارة، وخط الأساس AsLS، وتدقيق القمم، والتكامل اليدوي ومقارنة الدفعات.', C.blue, 'متاح ومختبر'],
      ['التحليل الكمي والمعايرة', 'المعيار الخارجي والداخلي والإضافة القياسية، والانحدار الموزون (1/x، 1/x²)، والبواقي، وLOD/LOQ و±U95.', C.cyan, 'متاح ومختبر'],
      ['الذكاء الطيفي', 'عرض وتحليل أطياف FTIR وUV-Vis وRaman وMS، وإزالة خط الأساس، ومطابقة التشابه المرجعي.', C.teal, 'يتطلب تحققاً مخبرياً'],
      ['تطوير والتحقق من الطرق', 'تصميم التجارب DoE/CCD ونموذج الاستجابة السطحية + مصفوفة التحقق القابلة للتخصيص وفق ICH Q2(R2).', C.blue, 'يتطلب تحققاً مخبرياً'],
      ['الكيمياء القياسية (PCA/PLS)', 'معالجة SNV والمشتقة الأولى، وتحليل PCA وكشف الشواذ بـ Hotelling T²، ونماذج PLS1 وPLS-DA وK-Means.', C.cyan, 'متاح ومختبر'],
      ['ضبط الجودة (QC)', 'مخططات شيوهارت وليفي-جينينغز بحدود ±1σ/±2σ/±3σ وتقييم آلي لقواعد ويستغارد المتعددة.', C.teal, 'متاح ومختبر'],
      ['المساعد المخبري الذكي', 'تفسير علمي اختياري بموافقة صريحة ومرتبط بالنتائج المحسوبة ومعرفات القمم + وضع المدرس والاختبار.', C.amber, 'تجريبي / استشاري'],
      ['إدارة المختبر والحوكمة', 'سجل العينات والكواشف، الدفتر المخبري ELN، مكتبة الطرق، المراجعة بـ 6 مراحل، ومركز تحكم المالك.', C.slate, 'متاح ومختبر'],
      ['التقارير العلمية', 'توليد تقارير PDF بمقاس A4 باللغتين العربية (RTL) والإنجليزية مع رسوم متجهية وسجل التدقيق.', C.blue, 'متاح ومختبر'],
    ];
    mods.forEach(([h, b, col, status], idx) => {
      const colIdx = 2 - (idx % 3);
      const rowIdx = Math.floor(idx / 3);
      addCard(s, 0.65 + colIdx * 4.1, 1.75 + rowIdx * 1.72, 3.85, 1.54, h, b, col, false, true, status);
    });
    s.addNotes('تعرض هذه الشريحة جميع الوحدات الموجودة فعلياً في ChromAI مع التمييز الواضح بين الوحدات الحتمية المختبرة، والوحدات التي تتطلب تحققاً مخبرياً، والأدوات الاستشارية.');
  }

  // SLIDE 6 — الذكاء الكروماتوغرافي
  {
    const s = pptx.addSlide();
    addChrome(s, {
      rtl: true, slideNum: 6, totalSlides: TOTAL, kicker: 'الذكاء الكروماتوغرافي',
      title: 'من إشارات خام مشوشة إلى جداول قمم دقيقة وقابلة للتدقيق',
      subtitle: 'مصممة لاستبعاد القمم الضوضائية الكاذبة مع شفافية كاملة في كل خطوة معالجة.',
    });
    addFramedScreenshot(
      s,
      'assets/screenshots/ar-chromatogram.png',
      5.13,
      1.78,
      7.55,
      4.75,
      'لقطة حقيقية باللغة العربية (وضع التجربة الاصطناعي): الكروماتوجرام، خط الأساس، وفحص القمة P3 وحدود التكامل اليدوي.',
      false,
      true
    );
    const steps = [
      ['1. استيراد والتحقق', 'يدعم CSV وTSV وLabSolutions وXLSX وJCAMP-DX ويفحص القيم المفقودة والأزمنة المكررة.', C.blue],
      ['2. التنعيم وخط الأساس', 'مرشحات Savitzky-Golay وGaussian وMedian مع نماذج AsLS وairPLS وRolling Ball.', C.cyan],
      ['3. تدقيق القمم والضوضاء', 'تقدير ضوضاء MAD المتين مع البروز الطبوغرافي للفصل بين القمم المؤكدة والمرفوضة.', C.teal],
      ['4. مقاييس USP والتكامل', 'حساب RT والمساحة ومعامل التذييل Tf والأطباق N ودقة الفصل Rs مع تعديل يدوي فوري.', C.slate],
    ];
    steps.forEach(([h, b, col], idx) => {
      addCard(s, 0.65, 1.78 + idx * 1.24, 4.23, 1.12, h, b, col, false, true);
    });
    s.addNotes('يوضح عارض الكروماتوجرام العربي مسار المعالجة الكامل من الاستيراد والتحقق حتى استبعاد الضوضاء وحساب مقاييس USP وتعديل حدود التكامل يدوياً.');
  }

  // SLIDE 7 — التحليل الكمي
  {
    const s = pptx.addSlide();
    addChrome(s, {
      rtl: true, slideNum: 7, totalSlides: TOTAL, kicker: 'التحليل الكمي والمعايرة',
      title: 'انحدار خطي وموزون مع البواقي وحدود LOD/LOQ وفترة الارتياب ±U95',
      subtitle: 'انتقال سلس من مساحات القمم إلى حساب تراكيز العينات المجهولة بموثوقية إحصائية واضحة.',
    });
    addFramedScreenshot(
      s,
      'assets/screenshots/ar-quant.png',
      5.03,
      1.78,
      7.65,
      4.75,
      'لقطة حقيقية باللغة العربية: منحنى المعايرة (R² = 1.00000) ومخطط البواقي والإفصاح العلمي لحدود LOD/LOQ.',
      false,
      true
    );
    addCard(s, 0.65, 1.78, 4.13, 1.48, 'طرق المعايرة والترجيح', 'يدعم المعيار الخارجي والداخلي (A_analyte/A_IS) والإضافة القياسية مع الانحدار العادي والموزون 1/x و1/x².', C.blue, false, true);
    addCard(s, 0.65, 3.4, 4.13, 1.48, 'العينات المجهولة والارتياب ±U95', 'تطبيق معاملات التخفيف، وحساب فترة الارتياب ±U95، وتنبيه العينات خارج مدى المعايرة، وحساب نسبة الاسترجاع %.', C.teal, false, true);
    addCard(s, 0.65, 5.02, 4.13, 1.5, 'شفافية حدود LOD وLOQ', 'يحسب 3.3σ/S و10σ/S من انحراف العينة الفارغة أو خطأ الانحدار (n≥4) مع تنبيه صريح عند الحاجة للتحقق التجريبي.', C.amber, false, true);
    s.addNotes('تدعم وحدة التحليل الكمي طرق المعايرة الثلاث مع الأوزان الإحصائية، ومخطط البواقي، وحدود الكشف والتقدير الكمي، والارتياب العكسي ±U95.');
  }

  // SLIDE 8 — الذكاء الطيفي
  {
    const s = pptx.addSlide();
    addChrome(s, {
      rtl: true, slideNum: 8, totalSlides: TOTAL, kicker: 'الذكاء الطيفي',
      title: 'تحليل أطياف FTIR وUV-Vis وRaman وMS في نفس مساحة العمل',
      subtitle: 'تصحيح خط الأساس، واستخراج القمم الطيفية، ومقارنة التشابه المرجعي.',
    });
    addFramedScreenshot(
      s,
      'assets/screenshots/ar-spectral.png',
      5.13,
      1.78,
      7.55,
      4.75,
      'لقطة حقيقية باللغة العربية: معالجة طيف FTIR مع القمم التشخيصية ودرجات التشابه المرجعي.',
      false,
      true
    );
    addCard(s, 0.65, 1.78, 4.23, 1.45, 'دعم متعدد التقنيات', 'يعرض أطياف الأشعة تحت الحمراء FTIR والأشعة فوق البنفسجية UV-Vis ورامان والكتلة MS عبر JCAMP-DX وCSV.', C.cyan, false, true);
    addCard(s, 0.65, 3.38, 4.23, 1.45, 'تصحيح خط الأساس والمطابقة', 'يزيل انحراف خط الأساس ويستخرج القمم المميزة ويرتب المراجع وفق معامل تشابه جيب التمام وارتباط بيرسون.', C.teal, false, true);
    addCard(s, 0.65, 4.98, 4.23, 1.55, 'ملاحظة شفافية علمية', 'المكتبة المدمجة مرجع مدمج للتوضيح والفحص الأولي فقط ولا تغني عن مكتبات NIST/Wiley المرخصة أو المعايير القياسية النقية.', C.amber, false, true, 'يتطلب تحققاً مخبرياً');
    s.addNotes('توفر وحدة الذكاء الطيفي أدوات عرض ومقارنة الأطياف مع توضيح أن درجات التشابه مؤشر فرز أولي وليست تأكيداً نهائياً لهوية المركب.');
  }

  // SLIDE 9 — المساعد المخبري الذكي (DARK)
  {
    const s = pptx.addSlide();
    addChrome(s, {
      dark: true, rtl: true, slideNum: 9, totalSlides: TOTAL, kicker: 'المساعد المخبري الذكي (AI Lab Copilot)',
      title: 'مساندة علمية مستندة للأرقام المحسوبة — بموافقة صريحة وتحكم كامل',
      subtitle: 'معطل افتراضياً حتى يفوضه المستخدم، ويُخفي البيانات الحساسة قبل إرسال الملخصات المحسوبة.',
    });
    addFramedScreenshot(
      s,
      'assets/screenshots/ar-ai-copilot.png',
      5.23,
      1.78,
      7.45,
      4.68,
      'لقطة حقيقية باللغة العربية: مربع تفويض مشاركة البيانات، وسياق النتائج المرفقة، والاستفسارات التشخيصية.',
      true,
      true
    );
    addCard(s, 0.65, 1.78, 4.33, 1.38, 'كيف يساند عملك العلمي؟', 'يفسّر التذييل (Tf) وتداخل القمم (Rs) واستبعاد الضوضاء وانخفاض الاسترجاع وتنبيهات QC مع الاستشهاد بمعرفات القمم الدقيقة.', C.cyan, true, true);
    addCard(s, 0.65, 3.3, 4.33, 1.38, 'تجارب تحقق عملية وتعليم', 'يقترح خطوات تحقق مخبرية (فحص العمود والبطانة وإعادة الحقن) ويتضمن وضع المحلل والمدرس التفاعلي للطلاب والمتدربين.', C.tealLight, true, true);
    addCard(s, 0.65, 4.82, 4.33, 1.64, 'حدود واضحة ومعلنة', 'يدعم الذكاء الاصطناعي التفكير والتفسير العلمي فقط؛ ولا يحسب مساحات القمم ولا يحل محل التحقق التجريبي أو حكم الكيميائي أو الإجراءات المعتمدة.', C.amber, true, true, 'استشاري · بموافقة صريحة');
    s.addNotes('يعمل المساعد المخبري الذكي فقط بعد موافقة صريحة من المستخدم ويستند إلى الأرقام المحسوبة في مساحتك لمساعدتك في الفهم واقتراح تجارب التحقق دون استبدال حكم الكيميائي.');
  }

  // SLIDE 10 — ضبط الجودة والتحقق من الطرق
  {
    const s = pptx.addSlide();
    addChrome(s, {
      rtl: true, slideNum: 10, totalSlides: TOTAL, kicker: 'ضبط الجودة والتحقق من الطرق',
      title: 'مراقبة إحصائية لاستقرار الأجهزة وتقييم منظم للطرق التحليلية',
      subtitle: 'تجمع بين مخططات ليفي-جينينغز وقواعد ويستغارد، ومركز ICH Q2(R2)، وأدوات الكيمياء القياسية.',
    });
    addFramedScreenshot(s, 'assets/screenshots/ar-qc.png', 6.78, 1.78, 5.9, 3.55, 'مخطط ليفي-جينينغز وتنبيهات قواعد ويستغارد (1-2s، 1-3s، 2-2s، R-4s، 4-1s، 10x)', false, true);
    addFramedScreenshot(s, 'assets/screenshots/method-validation.png', 0.65, 1.78, 5.9, 3.55, 'مركز التحقق من الطرق التحليلية وفق معايير ICH Q2(R2) القابلة للتخصيص', false, true);
    s.addShape('roundRect', { x: 0.65, y: 5.75, w: 12.03, h: 1.12, rectRadius: 0.08, fill: { color: C.amberSoft }, line: { color: C.amber, width: 1 } });
    s.addText('إفصاح الامتثال التنظيمي', { x: 0.88, y: 5.87, w: 11.5, h: 0.25, fontFace: FONT_AR, fontSize: 11, bold: true, color: '92400E', align: 'right', rtlMode: true });
    s.addText(
      'توفر ChromAI قوالب حسابية وسجلات تدقيق وأقفال نسخ متوافقة مع أفضل الممارسات المخبرية، لكنها ليست حاصلة على شهادة اعتماد مستقلة لـ ISO/IEC 17025 أو GMP أو GLP أو FDA 21 CFR Part 11. وتقع مسؤولية التأهيل الرسمي (IQ/OQ/PQ) على عاتق المختبر.',
      { x: 0.88, y: 6.14, w: 11.5, h: 0.62, fontFace: FONT_AR, fontSize: 10.5, color: '78350F', align: 'right', rtlMode: true, lineSpacingMultiple: 1.25 }
    );
    s.addNotes('ترصد المنصة الانحرافات عبر مخططات ليفي-جينينغز وقواعد ويستغارد مع مركز التحقق من الطرق وفق ICH Q2(R2)، مع إفصاح واضح بعدم وجود شهادة اعتماد تنظيمية مستقلة.');
  }

  // SLIDE 11 — رحلة المستخدم الفعلية
  {
    const s = pptx.addSlide();
    addChrome(s, {
      rtl: true, slideNum: 11, totalSlides: TOTAL, kicker: 'سير العمل الفعلي',
      title: 'رحلة تحليلية واضحة وموجهة من 8 خطوات مترابطة',
      subtitle: 'مدعومة داخل التطبيق بشريط مراحل التحليل الكروماتوغرافي وأدلة الشرح السياقية.',
    });
    const journey = [
      ['1', 'فتح المنصة', 'تسجيل الدخول لمساحتك الخاصة أو بدء وضع التجربة الآمن (?demo=1).'],
      ['2', 'اختيار المسار', 'اختر الكروماتوغرافيا أو المعايرة أو الطيف أو الكيمياء القياسية أو QC.'],
      ['3', 'رفع البيانات', 'استورد ملفات CSV أو TSV أو LabSolutions أو XLSX أو JCAMP-DX.'],
      ['4', 'فحص جودة الملف', 'راجع تقارير القيم الشاذة والأزمنة المكررة ومعدل العينات تلقائياً.'],
      ['5', 'ضبط المعالجة', 'اختر ملف البداية (حساس/متوازن/صارم) أو خصّص SG وAsLS.'],
      ['6', 'معاينة النتائج', 'افحص القمم المقبولة والمرفوضة وحدود التكامل والمنحنى الكمي.'],
      ['7', 'استشارة المساعد الذكي', 'فعّل الموافقة الاختيارية لتدقيق الحسابات أو استكشاف الأسباب.'],
      ['8', 'الحفظ وإصدار التقرير', 'احفظ النسخة في قاعدة البيانات وصدّر تقرير PDF عربي أو إنجليزي.'],
    ];
    journey.forEach(([n, h, b], idx) => {
      const col = 3 - (idx % 4); // RTL right-to-left
      const row = Math.floor(idx / 4);
      const x = 0.65 + col * 3.05;
      const y = 1.8 + row * 1.5;
      s.addShape('roundRect', { x, y, w: 2.88, h: 1.32, rectRadius: 0.08, fill: { color: C.white }, line: { color: C.borderLight, width: 1 } });
      s.addShape('ellipse', { x: x + 2.4, y: y + 0.14, w: 0.34, h: 0.34, fill: { color: idx < 4 ? C.blue : C.teal }, line: { color: idx < 4 ? C.blue : C.teal, width: 0 } });
      s.addText(n, { x: x + 2.4, y: y + 0.15, w: 0.34, h: 0.32, fontFace: FONT_EN, fontSize: 11, bold: true, color: C.white, align: 'center', valign: 'middle' });
      s.addText(h, { x: x + 0.14, y: y + 0.16, w: 2.18, h: 0.3, fontFace: FONT_AR, fontSize: 11.5, bold: true, color: C.navy, align: 'right', rtlMode: true });
      s.addText(b, { x: x + 0.14, y: y + 0.54, w: 2.6, h: 0.7, fontFace: FONT_AR, fontSize: 9.5, color: C.slate, align: 'right', rtlMode: true, lineSpacingMultiple: 1.18 });
    });
    addFramedScreenshot(s, 'assets/screenshots/pdf-report.png', 0.65, 4.92, 3.85, 1.9, 'الخطوة 8: تصدير تقرير PDF علمي', false, true);
    addFramedScreenshot(s, 'assets/screenshots/peak-analysis.png', 4.74, 4.92, 3.85, 1.9, 'الخطوة 5–6: تدقيق القمم وضبط المعالجة', false, true);
    addFramedScreenshot(s, 'assets/screenshots/import-data.png', 8.83, 4.92, 3.85, 1.9, 'الخطوة 3–4: الاستيراد والتحقق', false, true);
    s.addNotes('يسير المستخدم بخطوات منظمة من فتح المنصة واستيراد البيانات وحتى توليد تقرير PDF ثنائي اللغة مع قابلية المراجعة الكاملة.');
  }

  // SLIDE 12 — تجربة المستخدم
  {
    const s = pptx.addSlide();
    addChrome(s, {
      rtl: true, slideNum: 12, totalSlides: TOTAL, kicker: 'تجربة المستخدم الحديثة',
      title: 'واجهة هادئة ومخصصة حسب الدور لتنظيم العمل العلمي',
      subtitle: 'جميع الصور حقيقية من التطبيق الفعلي وليست تصاميم تخيلية.',
    });
    addFramedScreenshot(s, 'assets/screenshots/ar-dashboard.png', 6.75, 1.78, 5.95, 3.6, 'لوحة التحكم المخصصة حسب الدور (محلل / مشرف / مالك) + قائمة المهام العاجلة', false, true);
    addFramedScreenshot(s, 'assets/screenshots/owner-control-center.png', 0.65, 1.78, 5.95, 3.6, 'مركز تحكم المالك الموحد (7 تبويبات حوكمة ببيانات حقيقية دون أرقام وهمية)', false, true);
    const uxHighlights = [
      ['تنقل سريع وذكي', 'تصفية فورية للأدوات في القائمة الجانبية، ومفضلة مثبتة، وبحث موحد (⌘K).'],
      ['ثنائية اللغة والمظهر', 'تبديل فوري بين العربية (RTL) والإنجليزية (LTR) والوضعين الليلي والنهاري.'],
      ['إرشاد تفاعلي مدمج', 'معالج إعداد لـ 5 أدوار مخبرية وجولة تفاعلية ودليل "كيف تعمل هذه الشاشة؟".'],
    ];
    uxHighlights.forEach(([h, b], idx) => {
      const colIdx = 2 - idx;
      addCard(s, 0.65 + colIdx * 4.1, 5.78, 3.85, 1.12, h, b, idx === 0 ? C.blue : idx === 1 ? C.cyan : C.teal, false, true);
    });
    s.addNotes('صُممت الواجهة لتكون واضحة وهادئة، وتدعم العربية RTL والوضع الليلي والتصفية السريعة ومركز تحكم المالك.');
  }

  // SLIDE 13 — البيانات والخصوصية والثقة (DARK)
  {
    const s = pptx.addSlide();
    addChrome(s, {
      dark: true, rtl: true, slideNum: 13, totalSlides: TOTAL, kicker: 'الأمن والخصوصية والعزل المؤسسي',
      title: 'معمارية متعددة الطبقات لحماية المساحات والتحكم بمشاركة البيانات',
      subtitle: 'تم التحقق عبر 12 اختبار أمان وعزل و8 اختبارات SaaS على PostgreSQL (دون إطلاق ضمانات أمنية مطلقة).',
    });
    addFramedScreenshot(s, 'assets/screenshots/security-privacy.png', 6.23, 1.78, 6.45, 4.7, 'لقطة حقيقية: مركز الأمن والخصوصية (تفويض AI، الجلسات، تصدير وحذف البيانات)', true, true);
    const secCards = [
      ['المصادقة والجلسات', 'ملفات تعريف HttpOnly مشفرة بـ SHA-256، وتشفير كلمات المرور بـ scrypt، والتحقق بـ Firebase ومفاتيح API محددة الصلاحيات.', C.cyan],
      ['العزل المؤسسي والصلاحيات', '32 جدولاً في PostgreSQL مع Drizzle ORM، وتحقق صارم للعضوية، وصلاحيات RBAC، وسياسات أمان الصفوف (RLS).', C.tealLight],
      ['خصوصية الذكاء الاصطناعي', 'مشاركة البيانات مع AI معطلة افتراضياً، ويقوم الخادم بإخفاء البريد والمفاتيح قبل إرسال الملخصات المحسوبة فقط.', C.amber],
      ['سجل التدقيق وحقوق المستخدم', 'سجلات تدقيق متسلسلة بـ SHA-256، وحفظ نسخ التحاليل، وتصدير بيانات المستخدم، وحذف الحساب ذاتياً.', C.cyan],
    ];
    secCards.forEach(([h, b, col], idx) => {
      addCard(s, 0.65, 1.78 + idx * 1.22, 5.33, 1.1, h, b, col, true, true);
    });
    s.addNotes('تشمل معمارية الأمان جلسات HttpOnly، وسياسات أمان الصفوف RLS في PostgreSQL، وصلاحيات RBAC، وسجلات التدقيق المتسلسلة، والموافقة الصريحة للذكاء الاصطناعي.');
  }

  // SLIDE 14 — ما تستطيع المنصة فعله وما يتطلب مراجعة بشرية
  {
    const s = pptx.addSlide();
    addChrome(s, {
      rtl: true, slideNum: 14, totalSlides: TOTAL, kicker: 'الشفافية العلمية وحدود الاستخدام',
      title: 'ما تنجزه ChromAI اليوم — وما يتطلب مراجعة بشرية أو تحققاً خارجياً',
      subtitle: 'الوضوح في الحدود التقنية والعلمية هو أساس الثقة في البرمجيات المخبرية.',
    });
    // Right Column (Primary in RTL): What ChromAI Can Do
    s.addShape('roundRect', { x: 6.83, y: 1.8, w: 5.85, h: 5.0, rectRadius: 0.08, fill: { color: C.white }, line: { color: C.teal, width: 1.5 } });
    s.addShape('rect', { x: 6.83, y: 1.8, w: 5.85, h: 0.56, fill: { color: C.teal }, line: { color: C.teal, width: 0 } });
    s.addText('ما تستطيع ChromAI فعله اليوم (مُتحقق منه)', { x: 7.03, y: 1.92, w: 5.45, h: 0.34, fontFace: FONT_AR, fontSize: 13.5, bold: true, color: C.white, align: 'right', rtlMode: true });
    const canList = [
      '• قراءة CSV وTSV وLabSolutions وXLSX وJCAMP-DX مع حفظ الإشارة الخام دون تعديل.',
      '• تنعيم الإشارات وتقدير الضوضاء بـ MAD وإزالة انحراف خط الأساس وقمع الضوضاء.',
      '• حساب USP Tf وAs وFWHM وN وRs والتكامل شبه المنحرف مع حدود يدوية.',
      '• بناء منحنيات المعايرة OLS/WLS والبواقي وحدود LOD/LOQ والاسترجاع و±U95.',
      '• تحليل أطياف FTIR/UV-Vis/Raman/MS ونماذج PCA/PLS وقواعد Westgard QC.',
      '• إدارة العينات والكواشف والدفتر المخبري والمراجعات وتصدير تقارير PDF ثنائية اللغة.',
      '• تقديم تفسيرات استشارية اختيارية بالذكاء الاصطناعي مستندة إلى الأرقام المحسوبة.',
    ];
    s.addText(canList.join('\n'), { x: 7.05, y: 2.52, w: 5.42, h: 4.1, fontFace: FONT_AR, fontSize: 11, color: C.slateDark, align: 'right', rtlMode: true, lineSpacingMultiple: 1.44 });

    // Left Column: Human Review / External Verification
    s.addShape('roundRect', { x: 0.65, y: 1.8, w: 5.85, h: 5.0, rectRadius: 0.08, fill: { color: C.white }, line: { color: C.amber, width: 1.5 } });
    s.addShape('rect', { x: 0.65, y: 1.8, w: 5.85, h: 0.56, fill: { color: C.amber }, line: { color: C.amber, width: 0 } });
    s.addText('ما يتطلب مراجعة بشرية أو تحققاً مخبرياً خارجياً', { x: 0.85, y: 1.92, w: 5.45, h: 0.34, fontFace: FONT_AR, fontSize: 13.5, bold: true, color: C.white, align: 'right', rtlMode: true });
    const cannotList = [
      '• التأكيد القطعي لهوية المركب الكيميائي (زمن الاحتجاز أو المكتبة المدمجة لا يكفيان وحدهما).',
      '• التحقق من القمم غير المتوقعة أو المتداخلة بشدة (Rs < 1.5) أو المشبعة عند الكاشف.',
      '• اعتماد قرارات الإفراج عن التشغيلات الحرجة أو النتائج السريرية والبيئية والجنائية.',
      '• التحقق التجريبي لحدود LOD وLOQ باستخدام عينات فارغة ومطعّمة فعلية.',
      '• إثبات الامتثال التنظيمي الرسمي لـ ISO 17025 أو GMP أو FDA 21 CFR Part 11.',
      '• المراجعة النقدية لجميع مقترحات وفرضيات الذكاء الاصطناعي قبل تطبيقها عملياً.',
      '• قراءة ملفات الأجهزة الثنائية المغلقة (.lcd، .D، .raw) قبل تصديرها لصيغ مفتوحة.',
    ];
    s.addText(cannotList.join('\n'), { x: 0.87, y: 2.52, w: 5.42, h: 4.1, fontFace: FONT_AR, fontSize: 11, color: C.slateDark, align: 'right', rtlMode: true, lineSpacingMultiple: 1.44 });
    s.addNotes('تعرض هذه الشريحة بكل شفافية ما تؤديه المنصة بدقة اليوم وما يظل مسؤولية الكيميائي والمختبر.');
  }

  // SLIDE 15 — القيمة العملية لمنصة ChromAI
  {
    const s = pptx.addSlide();
    addChrome(s, {
      rtl: true, slideNum: 15, totalSlides: TOTAL, kicker: 'القيمة العملية للمختبر',
      title: 'لماذا تختار المختبرات والفرق البحثية بيئة تحليلية موحدة؟',
      subtitle: 'قيمة تشغيلية وعلمية ملموسة دون وعود مالية أو نسب توفير غير موثقة.',
    });
    const values = [
      ['بيئة علمية متكاملة', 'توحيد الكروماتوغرافيا والمعايرة والطيف والكيمياء القياسية وضبط الجودة والتقارير في مكان واحد.', C.blue],
      ['حسابات شفافة قابلة للتدقيق', 'معاينة تقدير الضوضاء والمرشحين المرفوضين والبواقي بدلاً من نتائج مبهمة مغلقة.', C.teal],
      ['فحص أوضح للبيانات المعقدة', 'التكبير التفاعلي ومقارنة الدفعات ومقابض الحدود اليدوية تسهل اكتشاف الانحراف والتذييل.', C.cyan],
      ['تقارير احترافية ثنائية اللغة', 'إخراج تقارير A4 متسقة بالعربية والإنجليزية مباشرة من النتائج المحسوبة وسجل التدقيق.', C.blue],
      ['ذكاء اصطناعي منضبط ومسؤول', 'دعم للفهم واستكشاف الأسباب عند الطلب مع حماية الخصوصية وبقاء القرار بيد الكيميائي.', C.amber],
      ['جاهزية لحوكمة فرق العمل', 'عزل مساحات المختبرات وصلاحيات الأدوار والمراجعة العلمية وواجهات API مع توسع المؤسسة.', C.slate],
    ];
    values.forEach(([h, b, col], idx) => {
      const colIdx = 2 - (idx % 3);
      const rowIdx = Math.floor(idx / 3);
      addCard(s, 0.65 + colIdx * 4.1, 1.85 + rowIdx * 2.42, 3.85, 2.15, h, b, col, false, true);
    });
    s.addNotes('تكمن القيمة الحقيقية لـ ChromAI في توحيد سير العمل، وشفافية الحسابات، وسهولة الفحص والتوثيق ثنائي اللغة.');
  }

  // SLIDE 16 — عرض عملي متكامل (بيانات اصطناعية)
  {
    const s = pptx.addSlide();
    addChrome(s, {
      rtl: true, slideNum: 16, totalSlides: TOTAL, kicker: 'مثال عملي موثق (بيانات اختبار اصطناعية)',
      title: 'الإدخال ← المعالجة ← النتائج ← التفسير ← التقرير العلمي',
      subtitle: 'على مجموعة بيانات اصطناعية واضحة التسمية [Synthetic] لجهاز GC-2030 (1,501 نقطة) — ليست قياساً مخبرياً حقيقياً.',
    });
    const stages = [
      ['1. الإدخال', '1,501 نقطة GC-2030 · انحراف 14.5%'],
      ['2. المعالجة', 'SG (w=7) + AsLS + ضوضاء MAD'],
      ['3. النتائج', '6 قمم مؤكدة · رفض 83 ضوضاء'],
      ['4. التفسير', 'تداخل P3/P4 (Rs=0.57) · ذيل P4'],
      ['5. التقرير', 'معايرة R²=1.0000 ← PDF A4'],
    ];
    stages.forEach(([st, desc], i) => {
      const pos = 4 - i; // RTL right-to-left
      const x = 0.65 + pos * 2.44;
      s.addShape('roundRect', { x, y: 1.74, w: 2.28, h: 0.9, rectRadius: 0.06, fill: { color: i % 2 === 0 ? C.navy : C.blue }, line: { color: C.navy, width: 0 } });
      s.addText(st, { x: x + 0.1, y: 1.82, w: 2.08, h: 0.24, fontFace: FONT_AR, fontSize: 9.5, bold: true, color: C.cyan, align: 'right', rtlMode: true });
      s.addText(desc, { x: x + 0.1, y: 2.08, w: 2.08, h: 0.48, fontFace: FONT_AR, fontSize: 9, color: C.white, align: 'right', rtlMode: true });
    });

    addFramedScreenshot(s, 'assets/screenshots/ar-chromatogram.png', 6.48, 2.86, 6.2, 3.82, 'التشغيل الاصطناعي GC-2030: تكامل P1–P6 مع تنبيهات التداخل والتذييل تلقائياً.', false, true);

    s.addShape('roundRect', { x: 0.65, y: 2.86, w: 5.6, h: 3.82, rectRadius: 0.08, fill: { color: C.white }, line: { color: C.borderLight, width: 1 } });
    s.addText('رسم بياني قابل للتعديل: توزيع نسب مساحة القمم (%) — بيانات اصطناعية', {
      x: 0.82, y: 2.98, w: 5.25, h: 0.3, fontFace: FONT_AR, fontSize: 10.5, bold: true, color: C.navy, align: 'right', rtlMode: true,
    });
    s.addChart('bar', [
      {
        name: 'نسبة المساحة % (تجريبي اصطناعي)',
        labels: ['P1 (1.85m)', 'P2 (4.12m)', 'P3 (6.46m)', 'P4 (6.74m)', 'P5 (9.66m)', 'P6 (12.40m)'],
        values: [9.8, 17.4, 18.8, 13.6, 30.1, 10.3],
      },
    ], {
      x: 0.78, y: 3.34, w: 5.35, h: 2.95,
      barDir: 'col',
      chartColors: [C.blue],
      showLegend: false,
      showValue: true,
      dataLabelColor: C.navy,
      dataLabelFontSize: 9,
      catAxisLabelFontSize: 8.5,
      valAxisLabelFontSize: 8.5,
      valGridLine: { color: C.borderLight, style: 'dash' },
    });
    s.addText('ملاحظة: الأرقام مأخوذة من مجموعة الاختبار الاصطناعية المدمجة (?demo=1) وليست عينات حقيقية.', {
      x: 0.82, y: 6.34, w: 5.25, h: 0.28, fontFace: FONT_AR, fontSize: 8.5, color: C.muted, align: 'right', rtlMode: true,
    });
    s.addNotes('نستعرض هنا مساراً عملياً كاملاً على بيانات اختبار اصطناعية من الإدخال وحتى استبعاد 83 ضوضاء ورصد 6 قمم مؤكدة وتوليد التقرير.');
  }

  // SLIDE 17 — خارطة الطريق
  {
    const s = pptx.addSlide();
    addChrome(s, {
      rtl: true, slideNum: 17, totalSlides: TOTAL, kicker: 'خارطة الطريق بشفافية',
      title: 'القدرات المتاحة حالياً، والتحسينات الجارية، والأهداف المستقبلية',
      subtitle: 'تصنيف واضح دون اختلاق تواريخ إطلاق أو نسب إنجاز تقديرية.',
    });
    const cols = [
      {
        title: 'متاح ومختبر حالياً',
        color: C.teal,
        items: [
          '• نواة الكروماتوغرافيا الكاملة (CSV/JCAMP/XLSX، SG، AsLS، ضوضاء MAD، تدقيق القمم والحدود اليدوية).',
          '• التحليل الكمي (OLS/WLS، LOD/LOQ، الاسترجاع و±U95).',
          '• الذكاء الطيفي، والكيمياء القياسية (PCA/PLS)، وتصميم التجارب وقوالب ICH Q2.',
          '• ضبط الجودة Westgard، وLIMS/ELN، والمراجعة العلمية، ومكتبة الطرق.',
          '• المساعد الذكي الاختياري، وواجهة عربية/إنجليزية، وتقارير PDF A4.',
          '• عزل مؤسسي PostgreSQL + RLS، ومركز تحكم المالك، و51 اختباراً ناجحاً.',
        ],
      },
      {
        title: 'تحسينات قيد التطوير',
        color: C.blue,
        items: [
          '• توسيع مكتبات الأطياف المرجعية التعليمية ومجموعات الاختبار القياسية.',
          '• تفعيل بوابة الدفع الإلكتروني الحية للاشتراكات التجارية (البنية البرمجية مهيأة مسبقاً).',
          '• اختبارات تكامل إضافية لمؤشرات ذكاء الأعمال وبوابة العملاء الخارجية.',
          '• تعزيز إمكانية الوصول عبر لوحة المفاتيح والأدلة التفاعلية للمستخدمين الجدد.',
        ],
      },
      {
        title: 'قدرات مستقبلية مخطط لها',
        color: C.slate,
        items: [
          '• قارئات أصلية لملفات الأجهزة الثنائية المغلقة (.lcd، .D، .raw، .wiff) ودعم mzML/NetCDF المباشر.',
          '• تفكيك القمم المتداخلة تلقائياً (Gaussian / EMG Deconvolution).',
          '• موصلات ربط مباشر مع محطات عمل الأجهزة وأنظمة LIMS المؤسسية.',
          '• حزم وثائق التأهيل التنظيمي الرسمية (IQ/OQ/PQ) للمختبرات الخاضعة لـ GxP.',
        ],
      },
    ];
    cols.forEach((col, i) => {
      const pos = 2 - i; // RTL right-to-left
      const x = 0.65 + pos * 4.1;
      s.addShape('roundRect', { x, y: 1.82, w: 3.85, h: 4.95, rectRadius: 0.08, fill: { color: C.white }, line: { color: col.color, width: 1.25 } });
      s.addShape('rect', { x, y: 1.82, w: 3.85, h: 0.52, fill: { color: col.color }, line: { color: col.color, width: 0 } });
      s.addText(col.title, { x: x + 0.16, y: 1.93, w: 3.53, h: 0.3, fontFace: FONT_AR, fontSize: 12.5, bold: true, color: C.white, align: 'right', rtlMode: true });
      s.addText(col.items.join('\n\n'), { x: x + 0.18, y: 2.5, w: 3.5, h: 4.1, fontFace: FONT_AR, fontSize: 10, color: C.slateDark, align: 'right', rtlMode: true, lineSpacingMultiple: 1.24 });
    });
    s.addNotes('تفصل خارطة الطريق بشفافية بين ما هو متاح ومختبر اليوم وما هو قيد التحسين وما هو مخطط للمستقبل دون اختلاق تواريخ غير مؤكدة.');
  }

  // SLIDE 18 — الختام (DARK NAVY)
  {
    const s = pptx.addSlide();
    s.background = { color: C.navy };
    s.addShape('rect', { x: 0, y: 0, w: 13.333, h: 0.08, fill: { color: C.cyan }, line: { color: C.cyan, width: 0 } });
    s.addImage({ path: IMG('assets/branding/chromai-logo.png'), x: 6.1, y: 0.95, w: 1.12, h: 1.12 });
    s.addText('استكشف طريقة أذكى للعمل مع البيانات التحليلية.', {
      x: 1.0, y: 2.32, w: 11.33, h: 1.0, fontFace: FONT_AR, fontSize: 33, bold: true, color: C.white, align: 'center', rtlMode: true,
    });
    s.addText('ChromAI — AI Lab Edition', {
      x: 1.0, y: 3.38, w: 11.33, h: 0.5, fontFace: FONT_EN, fontSize: 20, bold: true, color: C.cyan, align: 'center',
    });
    s.addText(
      'جرّب جميع الأدوات العلمية فوراً عبر وضع التجربة الاصطناعي الآمن (?demo=1)\nببيانات اختبار حتمية — دون الحاجة لإعداد قاعدة بيانات أو إدخال بيانات حقيقية.',
      { x: 1.8, y: 4.12, w: 9.73, h: 0.9, fontFace: FONT_AR, fontSize: 14, color: C.mutedLight, align: 'center', rtlMode: true, lineSpacingMultiple: 1.4 }
    );
    s.addShape('roundRect', { x: 2.6, y: 5.25, w: 8.13, h: 1.0, rectRadius: 0.08, fill: { color: C.navyCard }, line: { color: C.tealLight, width: 1.2 } });
    s.addText('اطلب عرضاً تعريفياً موجهاً لمختبرك أو جامعتك', {
      x: 2.8, y: 5.4, w: 7.73, h: 0.34, fontFace: FONT_AR, fontSize: 14, bold: true, color: C.white, align: 'center', rtlMode: true,
    });
    s.addText('دعم كامل للعربية (RTL) والإنجليزية  ·  اختبارات تحقق حتمية  ·  حوكمة وشفافية علمية', {
      x: 2.8, y: 5.78, w: 7.73, h: 0.3, fontFace: FONT_AR, fontSize: 10.5, color: C.tealLight, align: 'center', rtlMode: true,
    });
    s.addText('18 / 18  ·  ChromAI — إصدار المختبر الذكي', {
      x: 0.65, y: 7.05, w: 12.03, h: 0.25, fontFace: FONT_AR, fontSize: 9.5, color: C.mutedLight, align: 'center', rtlMode: true,
    });
    s.addNotes('شكراً لحضوركم. ندعوكم لتجربة ChromAI في وضع التجربة الاصطناعي الآمن أو طلب عرض مخصص لفريق مختبركم.');
  }

  await pptx.writeFile({ fileName: path.join(ROOT, 'ChromAI_Introduction_AR.pptx') });
  console.log('Generated ChromAI_Introduction_AR.pptx (18 slides)');
}

async function main() {
  await buildEnglishDeck();
  await buildArabicDeck();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
