import { ProcessedChromatogram } from '../engine/types';
import type { OverlaySeries } from '../components/ChromatogramChart';

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Clone an SVG DOM node, inline computed Tailwind strokes/fills/fonts so the exported SVG
 * and rasterized PNG render identically outside the browser DOM.
 */
function serializeStyledSvg(svgEl: SVGSVGElement, background = '#ffffff'): {
  svgString: string;
  width: number;
  height: number;
} {
  const clone = svgEl.cloneNode(true) as SVGSVGElement;
  const vb = svgEl.viewBox.baseVal;
  const width = vb && vb.width > 0 ? vb.width : svgEl.clientWidth || 1000;
  const height = vb && vb.height > 0 ? vb.height : svgEl.clientHeight || 420;

  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('width', String(width));
  clone.setAttribute('height', String(height));
  clone.setAttribute('viewBox', `0 0 ${width} ${height}`);

  // Add explicit opaque background rect
  const bg = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
  bg.setAttribute('x', '0');
  bg.setAttribute('y', '0');
  bg.setAttribute('width', String(width));
  bg.setAttribute('height', String(height));
  bg.setAttribute('fill', background);
  clone.insertBefore(bg, clone.firstChild);

  const origNodes = svgEl.querySelectorAll('*');
  const cloneNodes = clone.querySelectorAll('*');
  // Offset by +1 because we inserted the background rect at index 0
  const offset = cloneNodes.length - origNodes.length;
  for (let i = 0; i < origNodes.length; i++) {
    const orig = origNodes[i];
    const target = cloneNodes[i + offset];
    if (!target) continue;
    const cs = window.getComputedStyle(orig);
    const props = [
      'fill',
      'fill-opacity',
      'stroke',
      'stroke-width',
      'stroke-opacity',
      'stroke-dasharray',
      'font-family',
      'font-size',
      'font-weight',
      'paint-order',
    ];
    for (const prop of props) {
      const val = cs.getPropertyValue(prop);
      if (val && val !== 'none' && val !== 'normal' && val !== '0px') {
        (target as SVGElement).style.setProperty(prop, val);
      } else if ((prop === 'fill' || prop === 'stroke') && val === 'none') {
        (target as SVGElement).style.setProperty(prop, 'none');
      }
    }
  }

  const serializer = new XMLSerializer();
  const svgString = serializer.serializeToString(clone);
  return { svgString, width, height };
}

export function exportSvgElementAsSvg(
  svgEl: SVGSVGElement | null,
  filename: string,
  darkMode = false
): boolean {
  if (!svgEl) return false;
  const { svgString } = serializeStyledSvg(svgEl, darkMode ? '#0f172a' : '#ffffff');
  const blob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
  triggerDownload(blob, filename.endsWith('.svg') ? filename : `${filename}.svg`);
  return true;
}

export async function exportSvgElementAsPng(
  svgEl: SVGSVGElement | null,
  filename: string,
  darkMode = false,
  scale = 2
): Promise<boolean> {
  if (!svgEl) return false;
  const { svgString, width, height } = serializeStyledSvg(svgEl, darkMode ? '#0f172a' : '#ffffff');
  const svgBlob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(svgBlob);

  return new Promise<boolean>((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(width * scale);
        canvas.height = Math.round(height * scale);
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(url);
          resolve(false);
          return;
        }
        ctx.fillStyle = darkMode ? '#0f172a' : '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.scale(scale, scale);
        ctx.drawImage(img, 0, 0, width, height);
        canvas.toBlob(
          (pngBlob) => {
            URL.revokeObjectURL(url);
            if (!pngBlob) {
              resolve(false);
              return;
            }
            triggerDownload(pngBlob, filename.endsWith('.png') ? filename : `${filename}.png`);
            resolve(true);
          },
          'image/png',
          1.0
        );
      } catch {
        URL.revokeObjectURL(url);
        resolve(false);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(false);
    };
    img.src = url;
  });
}

export function exportPlottedDataAsCsv(
  processed: ProcessedChromatogram,
  overlaySeries?: OverlaySeries[],
  filename?: string
): boolean {
  const safeBase = (filename || processed.raw.name).replace(/[^a-zA-Z0-9._-]+/g, '_');
  const lines: string[] = [];

  if (overlaySeries && overlaySeries.length > 0) {
    const maxLen = Math.max(...overlaySeries.map((s) => s.times.length));
    const header = overlaySeries.flatMap((s) => [`"${s.name}_Time"`, `"${s.name}_Signal"`]);
    lines.push(header.join(','));
    for (let i = 0; i < maxLen; i++) {
      const row = overlaySeries.flatMap((s) => [
        i < s.times.length ? s.times[i].toFixed(5) : '',
        i < s.values.length ? s.values[i].toFixed(5) : '',
      ]);
      lines.push(row.join(','));
    }
  } else {
    lines.push(
      `Time (${processed.raw.timeUnit}),Raw Signal (${processed.raw.signalUnit}),Smoothed Signal,Baseline,Baseline-Corrected Signal`
    );
    const n = processed.raw.times.length;
    for (let i = 0; i < n; i++) {
      lines.push(
        [
          processed.raw.times[i].toFixed(5),
          processed.raw.signals[i].toFixed(5),
          (processed.smoothed[i] ?? 0).toFixed(5),
          (processed.baseline[i] ?? 0).toFixed(5),
          (processed.corrected[i] ?? 0).toFixed(5),
        ].join(',')
      );
    }
  }

  const blob = new Blob([`\uFEFF${lines.join('\n')}`], { type: 'text/csv;charset=utf-8' });
  triggerDownload(blob, `${safeBase}_plotted_data.csv`);
  return true;
}
