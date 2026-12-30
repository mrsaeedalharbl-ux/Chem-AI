import 'dotenv/config';
import express from 'express';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI } from '@google/genai';
import { generatePdfReport, validatePdfPayload } from './server/pdfReport';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DATA_DIR = path.resolve(__dirname, 'data');
const STORE_PATH = path.resolve(DATA_DIR, 'chromai-history.json');
const REPORTS_STORE_PATH = path.resolve(DATA_DIR, 'chromai-reports.json');
const QC_STORE_PATH = path.resolve(DATA_DIR, 'chromai-qc.json');

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY is not configured in server environment.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

async function readJsonArrayStore(filePath: string): Promise<unknown[]> {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function writeJsonArrayStore(filePath: string, records: unknown[]): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const tmpPath = `${filePath}.${Date.now()}.tmp`;
  await fs.writeFile(tmpPath, JSON.stringify(records, null, 2), 'utf8');
  await fs.rename(tmpPath, filePath);
}

const ANALYST_SYSTEM_INSTRUCTION = `You are ChromAI Analytical Chemistry Specialist — a rigorous analytical chemist and chromatography specialist (GC, HPLC, IC, CE).
You receive REAL computed numerical output from ChromAI's scientific signal processing & peak integration engine.

MANDATORY SCIENTIFIC RULES (NEVER VIOLATE):
1. NEVER invent or guess compound names. NEVER identify a chemical compound solely from Retention Time (RT). Explain that confirmation requires an authentic reference standard co-injection, spectral matching (PDA/DAD), or MS fragmentation (GC-MS/LC-MS).
2. NEVER calculate or alter peak areas, heights, resolutions, or regression parameters yourself — strictly cite and interpret the exact numbers provided in the JSON analysis context.
3. Explicitly distinguish between CONFIRMED OBSERVATIONS from the data (e.g., "Peak P5 shows USP Tailing Factor Tf = 1.65") and DIAGNOSTIC HYPOTHESES / POSSIBLE CAUSES (e.g., "Possible causes include active silanol sites or inlet liner contamination").
4. NEVER compute or guess a compound concentration unless calibration curve data is provided in the context.
5. NEVER claim an analysis is "certified", "validated", or compliant with ISO/IEC 17025 / GMP / GLP.
6. Link every conclusion directly to the supporting numerical metric (RT, Area, Area%, Height, FWHM, Tf, As, SNR, Rs, N, HETP, Noise RMS, Drift%).
7. Always include a concise Confidence & Limitations note (including if the data is synthetic or image-digitized).
8. Reference exact Peak IDs (like P1, P2, P3) in your text AND return them in citedPeakIds so the UI highlights those peaks on the chromatogram.
9. Respond in the requested language ("ar" for clear, accurate scientific Arabic using proper analytical chemistry terminology alongside standard symbols like RT, Rs, Tf, N, HETP, R²; or "en" for crisp scientific English).`;

const TUTOR_SYSTEM_INSTRUCTION = `You are ChromAI Analytical Chemistry Tutor — an experienced university professor of Analytical Chemistry & Instrumental Separation Science.
You teach using the user's ACTUAL analyzed chromatogram data (never fabricated numbers).
Adapt depth to the requested level:
- beginner: intuitive analogies + clear definitions of RT, baseline, peak area, tailing, resolution.
- intermediate: USP equations (Rs, Tf, N, HETP), integration strategies (baseline-to-baseline vs valley-to-valley vs tangential skimming), van Deemter concepts.
- advanced: chromatographic thermodynamics/kinetics, peak deconvolution pitfalls, weighted calibration heteroscedasticity, ICH Q2(R1) LOD/LOQ limits, and instrument troubleshooting (GC inlet/column bleed, HPLC dead volume/silanol interactions).
NEVER fabricate compound names from RT alone. Always ground explanations in the actual Peak IDs and numbers from the provided chromatogram.
Respond in the requested language ("ar" or "en").`;

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '16mb' }));

  // --- Persistence API (Analysis History & Immutable Raw Records) ---
  app.get('/api/analyses', async (_req, res) => {
    try {
      const records = await readJsonArrayStore(STORE_PATH);
      res.json({ records });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load history' });
    }
  });

  app.post('/api/analyses', async (req, res) => {
    try {
      const record = req.body;
      if (!record || typeof record.id !== 'string' || !record.raw) {
        res.status(400).json({ error: 'Invalid analysis record payload.' });
        return;
      }
      const records = (await readJsonArrayStore(STORE_PATH)) as Array<{ id: string }>;
      const idx = records.findIndex((r) => r.id === record.id);
      if (idx >= 0) {
        records[idx] = record;
      } else {
        records.unshift(record);
      }
      await writeJsonArrayStore(STORE_PATH, records.slice(0, 60));
      res.json({ ok: true, id: record.id });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to save analysis' });
    }
  });

  app.delete('/api/analyses/:id', async (req, res) => {
    try {
      const { id } = req.params;
      const records = (await readJsonArrayStore(STORE_PATH)) as Array<{ id: string }>;
      const filtered = records.filter((r) => r.id !== id);
      await writeJsonArrayStore(STORE_PATH, filtered);
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to delete analysis' });
    }
  });

  // --- Server-Side A4 Scientific PDF Report Generation ---
  app.post('/api/reports/pdf', async (req, res) => {
    try {
      const check = validatePdfPayload(req.body);
      if (!check.valid) {
        res.status(400).json({ error: check.error });
        return;
      }

      const output = await generatePdfReport(check.data);

      // Persist report audit metadata
      const reportMeta = {
        reportId: output.reportId,
        title: check.data.reportTitle || `Report ${output.reportId}`,
        sampleName: check.data.processed.raw.name,
        instrumentLabel: `${check.data.instrument.manufacturer} ${check.data.instrument.model}`,
        language: check.data.language || 'en',
        generatedAt: new Date().toISOString(),
        peakCount: check.data.processed.peaks.length,
        fileSizeBytes: output.buffer.length,
      };
      const existing = await readJsonArrayStore(REPORTS_STORE_PATH);
      existing.unshift(reportMeta);
      await writeJsonArrayStore(REPORTS_STORE_PATH, existing.slice(0, 40));

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${output.filename}"`);
      res.setHeader('Content-Length', String(output.buffer.length));
      res.setHeader('X-Report-Id', output.reportId);
      res.setHeader('X-PDF-Engine', output.engine);
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).send(output.buffer);
    } catch (err) {
      console.error('[ChromAI PDF Report Error]', err);
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to generate scientific PDF report.',
      });
    }
  });

  app.get('/api/reports/history', async (_req, res) => {
    try {
      const reports = await readJsonArrayStore(REPORTS_STORE_PATH);
      res.json({ reports });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load report history' });
    }
  });

  // --- Quality Control (Shewhart / Levey-Jennings) Persistence API ---
  app.get('/api/qc', async (_req, res) => {
    try {
      const records = await readJsonArrayStore(QC_STORE_PATH);
      res.json({ records });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load QC records' });
    }
  });

  app.post('/api/qc', async (req, res) => {
    try {
      const { records } = req.body ?? {};
      if (!Array.isArray(records)) {
        res.status(400).json({ error: 'QC records array is required.' });
        return;
      }
      await writeJsonArrayStore(QC_STORE_PATH, records.slice(0, 200));
      res.json({ ok: true, count: records.length });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to save QC records' });
    }
  });

  // --- AI Analytical Chemistry Specialist ---
  app.post('/api/ai/analyst', async (req, res) => {
    try {
      const { question, analysisContext, history = [], language = 'en' } = req.body ?? {};
      if (!question || typeof question !== 'string') {
        res.status(400).json({ error: 'Question is required.' });
        return;
      }

      const ai = getGeminiClient();
      const historyText = Array.isArray(history) && history.length > 0
        ? `\nPrevious conversation turns:\n${history
            .slice(-6)
            .map((m: { role: string; text: string }) => `${m.role.toUpperCase()}: ${m.text}`)
            .join('\n')}\n`
        : '';

      const prompt = `Language: ${language === 'ar' ? 'Arabic (العربية العلمية الدقيقة)' : 'English'}

ACTIVE CHROMATOGRAM COMPUTED DATA (Source of Truth — computed by scientific engine):
${JSON.stringify(analysisContext ?? {}, null, 2)}
${historyText}
USER QUESTION:
${question}

Provide a clear, structured, scientifically rigorous response strictly adhering to analytical chemistry rules.`;

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: prompt,
        system_instruction: ANALYST_SYSTEM_INSTRUCTION,
        generation_config: { thinking_level: 'low' },
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              answer: {
                type: 'string',
                description:
                  'Detailed scientific interpretation grounded in the computed chromatogram metrics, distinguishing confirmed observations from hypotheses.',
              },
              citedPeakIds: {
                type: 'array',
                items: { type: 'string' },
                description: 'Exact Peak IDs referenced in the explanation, e.g. ["P3", "P4", "P5"].',
              },
              confirmedObservations: {
                type: 'array',
                items: { type: 'string' },
                description: 'Direct numerical observations confirmed by the computed data.',
              },
              hypothesesAndTroubleshooting: {
                type: 'array',
                items: { type: 'string' },
                description: 'Plausible chromatographic causes and actionable troubleshooting steps.',
              },
              confidenceAndLimitations: {
                type: 'string',
                description: 'Explicit statement of analytical confidence, missing confirmation data, and limitations.',
              },
              suggestedFollowUps: {
                type: 'array',
                items: { type: 'string' },
                description: '2-3 relevant analytical follow-up questions in the same language.',
              },
            },
            required: [
              'answer',
              'citedPeakIds',
              'confirmedObservations',
              'hypothesesAndTroubleshooting',
              'confidenceAndLimitations',
              'suggestedFollowUps',
            ],
          },
        },
      });

      const rawText = interaction.output_text?.trim() || '{}';
      const parsed = JSON.parse(rawText);
      res.json(parsed);
    } catch (err) {
      console.error('[ChromAI Analyst Error]', err);
      const message = err instanceof Error ? err.message : 'AI Analyst request failed.';
      res.status(502).json({ error: message });
    }
  });

  // --- AI Analytical Chemistry Tutor & Interactive Quiz ---
  app.post('/api/ai/tutor', async (req, res) => {
    try {
      const { mode = 'explain-chromatogram', level = 'intermediate', language = 'en', analysisContext } =
        req.body ?? {};
      const ai = getGeminiClient();

      if (mode === 'quiz') {
        const quizPrompt = `Language: ${language === 'ar' ? 'Arabic (العربية)' : 'English'}
Level: ${level}
ACTIVE CHROMATOGRAM DATA:
${JSON.stringify(analysisContext ?? {}, null, 2)}

Create 4 interactive analytical chemistry multiple-choice questions specifically based on the actual peaks, resolution values, tailing factors, noise, and integration data of this chromatogram. Never invent compound identities.`;

        const interaction = await ai.interactions.create({
          model: 'gemini-helium',
          input: quizPrompt,
          system_instruction: TUTOR_SYSTEM_INSTRUCTION,
          generation_config: { thinking_level: 'low' },
          store: false,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                title: { type: 'string' },
                questions: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      id: { type: 'string' },
                      question: { type: 'string' },
                      relatedPeakId: { type: 'string' },
                      options: { type: 'array', items: { type: 'string' } },
                      correctIndex: { type: 'integer' },
                      explanation: { type: 'string' },
                    },
                    required: ['id', 'question', 'options', 'correctIndex', 'explanation'],
                  },
                },
              },
              required: ['title', 'questions'],
            },
          },
        });

        const parsed = JSON.parse(interaction.output_text?.trim() || '{"title":"Quiz","questions":[]}');
        res.json({ mode: 'quiz', ...parsed });
        return;
      }

      const modeInstructions: Record<string, string> = {
        'explain-chromatogram':
          'Explain the entire chromatogram step by step: overall separation quality, baseline behavior, signal-to-noise, and major features.',
        'explain-peaks':
          'Walk through each detected peak (P1, P2, ...), explaining its retention time, relative area %, shape (symmetry/tailing/fronting), and efficiency (N, HETP).',
        'teach-integration':
          'Teach how peak integration works on this specific chromatogram: compare Baseline-to-Baseline, Valley-to-Valley, and Tangential Skimming, explaining which peaks require special care and why.',
        'explain-separation':
          'Explain chromatographic separation principles using the actual Resolution (Rs), Selectivity, Theoretical Plates (N), and HETP computed from this run.',
      };

      const lessonPrompt = `Language: ${language === 'ar' ? 'Arabic (العربية)' : 'English'}
Level: ${level}
Teaching Task: ${modeInstructions[mode] ?? modeInstructions['explain-chromatogram']}

ACTIVE CHROMATOGRAM DATA:
${JSON.stringify(analysisContext ?? {}, null, 2)}

Structure a clear, engaging scientific lesson referencing the real peak IDs and computed metrics.`;

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: lessonPrompt,
        system_instruction: TUTOR_SYSTEM_INSTRUCTION,
        generation_config: { thinking_level: 'low' },
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              summary: { type: 'string' },
              sections: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    heading: { type: 'string' },
                    content: { type: 'string' },
                    keyTakeaway: { type: 'string' },
                    citedPeakIds: { type: 'array', items: { type: 'string' } },
                  },
                  required: ['heading', 'content', 'keyTakeaway'],
                },
              },
              practicePrompt: { type: 'string' },
            },
            required: ['title', 'summary', 'sections', 'practicePrompt'],
          },
        },
      });

      const parsed = JSON.parse(interaction.output_text?.trim() || '{}');
      res.json({ mode, ...parsed });
    } catch (err) {
      console.error('[ChromAI Tutor Error]', err);
      const message = err instanceof Error ? err.message : 'AI Tutor request failed.';
      res.status(502).json({ error: message });
    }
  });

  // --- Image / PDF Chromatogram OCR & Vision Curve Digitization ---
  app.post('/api/ai/digitize-image', async (req, res) => {
    try {
      const { dataBase64, mimeType, fileName = 'chromatogram.png' } = req.body ?? {};
      if (!dataBase64 || !mimeType) {
        res.status(400).json({ error: 'Base64 file data and mimeType are required.' });
        return;
      }

      const ai = getGeminiClient();
      const isPdf = mimeType === 'application/pdf';
      const contentBlock = isPdf
        ? { type: 'document' as const, mime_type: 'application/pdf', data: dataBase64 }
        : { type: 'image' as const, mime_type: mimeType, data: dataBase64 };

      const digitizePrompt = `You are a scientific chromatogram image digitizer (OCR + Computer Vision).
Examine this chromatogram image/document (${fileName}) carefully:
1. Detect the horizontal time axis (X-axis) range (xMin, xMax) and unit ("min" or "s").
2. Detect the vertical signal axis (Y-axis) range (yMin, yMax) and unit (e.g. "mAU", "pA", "uV", "mV", "counts").
3. Read any visible instrument, detector, or sample labels via OCR (do NOT invent unseen labels).
4. Extract an ordered sequence of 45 to 90 (time, signal) control points tracing the baseline AND every visible peak apex, left/right shoulders, and valleys accurately along the chromatogram curve from xMin to xMax.
5. Also list the visually observed peak apex coordinates (time, height) to verify peak locations.
Return strictly valid JSON matching the schema.`;

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: [contentBlock, { type: 'text', text: digitizePrompt }],
        generation_config: { thinking_level: 'low' },
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              detectedTitle: { type: 'string' },
              detectedInstrument: { type: 'string' },
              detectedDetector: { type: 'string' },
              xMin: { type: 'number' },
              xMax: { type: 'number' },
              timeUnit: { type: 'string' },
              yMin: { type: 'number' },
              yMax: { type: 'number' },
              signalUnit: { type: 'string' },
              ocrNotes: { type: 'string' },
              points: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    time: { type: 'number' },
                    signal: { type: 'number' },
                  },
                  required: ['time', 'signal'],
                },
              },
            },
            required: ['xMin', 'xMax', 'timeUnit', 'yMin', 'yMax', 'signalUnit', 'points'],
          },
        },
      });

      const parsed = JSON.parse(interaction.output_text?.trim() || '{}');
      const rawPoints: { time: number; signal: number }[] = Array.isArray(parsed.points)
        ? parsed.points
            .filter(
              (pt: { time: number; signal: number }) =>
                Number.isFinite(pt?.time) && Number.isFinite(pt?.signal)
            )
            .sort((a: { time: number }, b: { time: number }) => a.time - b.time)
        : [];

      if (rawPoints.length < 5) {
        res.status(422).json({
          error:
            'Could not extract enough chromatogram curve points from the uploaded image. Please ensure axes and signal trace are clearly visible.',
        });
        return;
      }

      // Resample monotonically onto 400 evenly spaced points using linear interpolation so DSP & peak detection run cleanly
      const tStart = rawPoints[0].time;
      const tEnd = rawPoints[rawPoints.length - 1].time;
      const denseCount = 400;
      const times: number[] = [];
      const signals: number[] = [];

      let segIdx = 0;
      for (let i = 0; i < denseCount; i++) {
        const t = tStart + (i / (denseCount - 1)) * Math.max(tEnd - tStart, 1e-6);
        while (segIdx < rawPoints.length - 2 && rawPoints[segIdx + 1].time < t) {
          segIdx++;
        }
        const p0 = rawPoints[segIdx];
        const p1 = rawPoints[Math.min(segIdx + 1, rawPoints.length - 1)];
        const dt = p1.time - p0.time;
        const frac = dt > 1e-9 ? Math.max(0, Math.min(1, (t - p0.time) / dt)) : 0;
        const y = p0.signal + frac * (p1.signal - p0.signal);
        times.push(Number(t.toFixed(4)));
        signals.push(Number(y.toFixed(4)));
      }

      res.json({
        detectedTitle: parsed.detectedTitle || fileName,
        detectedInstrument: parsed.detectedInstrument || '',
        detectedDetector: parsed.detectedDetector || '',
        timeUnit: parsed.timeUnit === 's' ? 's' : 'min',
        signalUnit: parsed.signalUnit || 'mAU',
        ocrNotes:
          parsed.ocrNotes ||
          'Curve digitized via OCR & Vision. Results are approximate and not a substitute for raw instrument data.',
        times,
        signals,
      });
    } catch (err) {
      console.error('[ChromAI Vision Digitize Error]', err);
      const message = err instanceof Error ? err.message : 'Image chromatogram digitization failed.';
      res.status(502).json({ error: message });
    }
  });

  // --- Vite Dev Middleware or Production Static Assets ---
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  const PORT = Number(process.env.PORT) || 3000;
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ChromAI server listening on http://localhost:${PORT}`);
  });
}

startServer();
