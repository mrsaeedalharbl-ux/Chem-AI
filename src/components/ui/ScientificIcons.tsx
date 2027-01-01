import React from 'react';

export interface ScientificIconProps extends React.SVGProps<SVGSVGElement> {
  className?: string;
}

const baseProps = {
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.75,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true as const,
};

/** Distinctive ChromAI laboratory brand mark (chromatographic peaks + precision node) */
export const ChromAiLogoMark: React.FC<{ size?: number; className?: string }> = ({
  size = 30,
  className = '',
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 36 36"
    fill="none"
    aria-hidden="true"
    className={`shrink-0 ${className}`}
  >
    <rect width="36" height="36" rx="8" fill="#0B1526" />
    <rect x="0.75" y="0.75" width="34.5" height="34.5" rx="7.25" stroke="#1E3A5F" strokeWidth="1.5" />
    <line x1="5" y1="26.5" x2="31" y2="26.5" stroke="#334E6F" strokeWidth="1.25" strokeLinecap="round" />
    <path
      d="M5.5 26H9.5C11.1 26 11.8 16.5 13.3 16.5C14.8 16.5 15.5 26 17.1 26H18.4C20.2 26 21.1 8.5 22.8 8.5C24.5 8.5 25.4 26 27.2 26H30.5"
      stroke="#38BDF8"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <circle cx="22.8" cy="8.5" r="2.4" fill="#10B981" stroke="#0B1526" strokeWidth="1.1" />
    <circle cx="13.3" cy="16.5" r="1.8" fill="#60A5FA" />
  </svg>
);

/** Analytical Chromatogram: baseline axis with resolved peaks */
export const ChromatogramIcon: React.FC<ScientificIconProps> = ({ className = 'w-4 h-4', ...rest }) => (
  <svg {...baseProps} className={className} {...rest}>
    <path d="M3 19h18" />
    <path d="M3 5v14" />
    <path d="M5 19h2c1 0 1.4-6 2.5-6s1.5 6 2.5 6h1c1.1 0 1.6-11 2.9-11s1.8 11 2.9 11H21" />
  </svg>
);

/** Peak Detection & Integration: peak with shaded integration baseline bounds */
export const PeakIntegrationIcon: React.FC<ScientificIconProps> = ({ className = 'w-4 h-4', ...rest }) => (
  <svg {...baseProps} className={className} {...rest}>
    <path d="M3 19h18" />
    <path
      d="M7 19c1.6 0 2.6-12 5-12s3.4 12 5 12Z"
      fill="currentColor"
      fillOpacity="0.16"
    />
    <path d="M4 19h3c1.6 0 2.6-12 5-12s3.4 12 5 12h3" />
    <path d="M7 16v5" />
    <path d="M17 16v5" />
  </svg>
);

/** HPLC / UHPLC Analytical Column */
export const HplcColumnIcon: React.FC<ScientificIconProps> = ({ className = 'w-4 h-4', ...rest }) => (
  <svg {...baseProps} className={className} {...rest}>
    <path d="M12 2v3" />
    <path d="M12 19v3" />
    <rect x="8.5" y="5" width="7" height="14" rx="1.5" />
    <path d="M8.5 9h7" />
    <path d="M8.5 15h7" />
    <circle cx="12" cy="12" r="0.8" fill="currentColor" />
  </svg>
);

/** GC / GC-MS Capillary & Mass Analyzer */
export const GcMsIcon: React.FC<ScientificIconProps> = ({ className = 'w-4 h-4', ...rest }) => (
  <svg {...baseProps} className={className} {...rest}>
    <circle cx="9.5" cy="12" r="5.5" />
    <circle cx="9.5" cy="12" r="2.3" />
    <path d="M15 12h2.5" />
    <path d="M17.5 18V8" />
    <path d="M20.5 18v-6" />
    <path d="M16 18h5.5" />
  </svg>
);

/** FTIR / Raman Spectral Waveform */
export const SpectraWaveIcon: React.FC<ScientificIconProps> = ({ className = 'w-4 h-4', ...rest }) => (
  <svg {...baseProps} className={className} {...rest}>
    <path d="M3 6h18" />
    <path d="M4 6h2.2l1.2 9.5L9 6h2.2l1.3 6.5L14 6h1.6l1.3 12L18.4 6H20" />
    <path d="M3 20h18" strokeOpacity="0.45" />
  </svg>
);

/** UV-Vis Absorbance & Optical Spectrum */
export const UvVisSpectrumIcon: React.FC<ScientificIconProps> = ({ className = 'w-4 h-4', ...rest }) => (
  <svg {...baseProps} className={className} {...rest}>
    <path d="M3 19h18" />
    <path d="M4 19c2 0 3.5-11 6.5-11 2.2 0 3.1 4.2 4.8 4.2 1.7 0 2.7-2.6 4.7-2.6" />
    <circle cx="10.5" cy="8" r="1.4" fill="currentColor" />
    <path d="M10.5 4v2" />
  </svg>
);

/** Calibration Curve: linear regression line with calibration standards */
export const CalibrationCurveIcon: React.FC<ScientificIconProps> = ({ className = 'w-4 h-4', ...rest }) => (
  <svg {...baseProps} className={className} {...rest}>
    <path d="M4 4v16h16" />
    <path d="M6.5 17.5L18.5 6.5" />
    <circle cx="8" cy="16" r="1.25" fill="currentColor" />
    <circle cx="12.5" cy="12" r="1.25" fill="currentColor" />
    <circle cx="17" cy="8" r="1.25" fill="currentColor" />
  </svg>
);

/** Molecular Intelligence: aromatic hexagonal ring with heteroatom branches */
export const MoleculeStructureIcon: React.FC<ScientificIconProps> = ({ className = 'w-4 h-4', ...rest }) => (
  <svg {...baseProps} className={className} {...rest}>
    <polygon points="12,5 17.5,8.2 17.5,14.6 12,17.8 6.5,14.6 6.5,8.2" />
    <circle cx="12" cy="11.4" r="2.2" strokeOpacity="0.6" />
    <path d="M12 5V2.5" />
    <path d="M17.5 8.2L20 6.8" />
    <path d="M6.5 14.6L4 16" />
    <circle cx="20.5" cy="6.5" r="1.1" fill="currentColor" />
  </svg>
);

/** Chemometrics: PCA/PLS multivariate cluster scatter plot */
export const ChemometricsIcon: React.FC<ScientificIconProps> = ({ className = 'w-4 h-4', ...rest }) => (
  <svg {...baseProps} className={className} {...rest}>
    <path d="M4 12h16" strokeOpacity="0.45" />
    <path d="M12 4v16" strokeOpacity="0.45" />
    <circle cx="7.5" cy="8" r="1.3" fill="currentColor" />
    <circle cx="9.2" cy="6.5" r="1.1" />
    <circle cx="16.5" cy="15.5" r="1.3" fill="currentColor" />
    <circle cx="15" cy="17.2" r="1.1" />
    <circle cx="16.8" cy="8.2" r="1.2" />
  </svg>
);

/** Benchtop Analytical Instrument (GC / HPLC stack) */
export const LabInstrumentIcon: React.FC<ScientificIconProps> = ({ className = 'w-4 h-4', ...rest }) => (
  <svg {...baseProps} className={className} {...rest}>
    <rect x="3.5" y="4" width="17" height="6.5" rx="1.5" />
    <rect x="3.5" y="13" width="17" height="7" rx="1.5" />
    <path d="M7 7.25h4" />
    <circle cx="16.5" cy="7.25" r="1" fill="currentColor" />
    <path d="M7 16.5h6" />
    <path d="M16 16.5h1.5" />
  </svg>
);

/** Laboratory Autosampler Vial / Sample Management */
export const LabSampleVialIcon: React.FC<ScientificIconProps> = ({ className = 'w-4 h-4', ...rest }) => (
  <svg {...baseProps} className={className} {...rest}>
    <path d="M9 3h6" />
    <path d="M10 3v3.5L6.5 18a2 2 0 0 0 1.9 2.6h7.2a2 2 0 0 0 1.9-2.6L14 6.5V3" />
    <path d="M8 14h8" />
  </svg>
);

/** Quality Control Chart (Shewhart / Levey-Jennings limits) */
export const QcChartIcon: React.FC<ScientificIconProps> = ({ className = 'w-4 h-4', ...rest }) => (
  <svg {...baseProps} className={className} {...rest}>
    <path d="M3 6h18" strokeDasharray="2 2" strokeOpacity="0.55" />
    <path d="M3 18h18" strokeDasharray="2 2" strokeOpacity="0.55" />
    <path d="M3 12h18" strokeOpacity="0.35" />
    <polyline points="4,13 8,9.5 12,14.5 16,8.5 20,11.5" />
    <circle cx="8" cy="9.5" r="1" fill="currentColor" />
    <circle cx="16" cy="8.5" r="1" fill="currentColor" />
  </svg>
);

/** AI Lab Copilot: analytical intelligence lattice */
export const AiLabCopilotIcon: React.FC<ScientificIconProps> = ({ className = 'w-4 h-4', ...rest }) => (
  <svg {...baseProps} className={className} {...rest}>
    <rect x="4" y="4" width="16" height="16" rx="3.5" />
    <path d="M8.5 15l2.2-6 2.2 6" />
    <path d="M9.2 13.2h3" />
    <path d="M15.8 9v6" />
    <circle cx="15.8" cy="7.2" r="0.7" fill="currentColor" />
  </svg>
);
