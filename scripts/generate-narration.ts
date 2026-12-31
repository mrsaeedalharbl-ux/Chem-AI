/**
 * Synthesizes natural Arabic narration clips for all 7 scenes of ChromAI_Product_Introduction.mp4
 * using Gemini TTS (gemini-3.8-flash-lite-tts via v1beta Interactions API), measures exact WAV
 * durations via ffprobe, and generates synchronized Arabic & English SRT subtitle files.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';

const audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

export interface VideoSceneScript {
  id: number;
  name: string;
  arLines: string[];
  enLines: string[];
}

export const VIDEO_SCENES: VideoSceneScript[] = [
  {
    id: 1,
    name: 'intro_challenge',
    arLines: [
      'في كل مختبر تحليلي، تبدأ القصة ببيانات دقيقة تخرج من أجهزة الكروماتوغرافيا والطيف.',
      'لكن تحويل هذه الإشارات الخام إلى نتائج موثوقة غالباً ما يضيع بين ملفات متفرقة، وضوضاء في خط الأساس، وحسابات يدوية متكررة، وتقارير تستغرق وقتاً طويلاً لإعدادها ومراجعتها.',
    ],
    enLines: [
      'In every analytical laboratory, the story begins with rich signals coming off chromatography and spectroscopy instruments.',
      'Yet turning raw traces into trustworthy results often slows down across disconnected files, drifting baselines, manual spreadsheets, and time-consuming reports.',
    ],
  },
  {
    id: 2,
    name: 'introducing_chromai',
    arLines: [
      'من هنا جاءت كروم إيه آي — إصدار المختبر الذكي.',
      'منصة علمية متكاملة صُممت لمساندة الكيميائيين التحليليين، وفرق ضبط الجودة، والباحثين، ومديري المختبرات؛ لتوحيد معالجة البيانات، والتحليل الكمي، والمراقبة الإحصائية، والتفسير الذكي في مساحة عمل واحدة تدعم العربية والإنجليزية.',
    ],
    enLines: [
      'Meet ChromAI — AI Lab Edition.',
      'An integrated scientific platform for analytical chemists, QC teams, researchers, and lab managers—unifying deterministic processing, quantitation, monitoring, and opt-in AI in one bilingual workspace.',
    ],
  },
  {
    id: 3,
    name: 'chromatography_workflow',
    arLines: [
      'تبدأ التجربة باستيراد ملفات سي إس في أو جيكامب مع الحفاظ الكامل على الإشارة الخام دون تعديل.',
      'تعالج كروم إيه آي الضوضاء تلقائياً، وتزيل انحراف خط الأساس بخوارزميات دقيقة، وتميز بين القمم التحليلية الحقيقية وتموجات الضوضاء، مع سجل واضح لكل مرشح مستبعد.',
      'كما تحسب معامل التذييل، وعدد الأطباق النظرية، ودقة الفصل، مع إمكانية تعديل حدود التكامل يدوياً بكل سلاسة.',
    ],
    enLines: [
      'Every run begins by importing CSV or JCAMP-DX files while preserving raw detector traces completely unmodified.',
      'ChromAI denoises signals, removes baseline drift with AsLS, and separates true analytical peaks from noise ripples with an auditable rejected-candidate log.',
      'It computes USP tailing factor, theoretical plates, and resolution—while keeping manual integration bounds at the chemist’s fingertips.',
    ],
  },
  {
    id: 4,
    name: 'quant_spectral_qc',
    arLines: [
      'وفي خطوة واحدة، تنتقل من مساحات القمم إلى منحنيات المعايرة الخطية والموزونة، مع حساب حدود الكشف والتقدير الكمي، وفترة الارتياب، ونسبة الاسترجاع للعينات المجهولة.',
      'كما تضم المنصة أدوات الذكاء الطيفي للأشعة تحت الحمراء وفوق البنفسجية ورامان، والكيمياء القياسية، ومخططات ضبط الجودة ليفي جينينغز وقواعد ويستغارد لاكتشاف الانحرافات مبكراً.',
    ],
    enLines: [
      'Move seamlessly from peak areas to unweighted or weighted calibration curves with ICH Q2 LOD/LOQ estimates, uncertainty ±U95, and spike recovery.',
      'Within the same workspace, inspect FTIR, UV-Vis, and Raman spectra, run PCA and PLS chemometrics, and monitor stability with Levey-Jennings charts and Westgard rules.',
    ],
  },
  {
    id: 5,
    name: 'ai_copilot',
    arLines: [
      'وعندما تحتاج إلى نظرة أعمق، يعمل المساعد المخبري الذكي بموافقة صريحة واختيارية من المستخدم، مستنداً إلى الأرقام المحسوبة فعلياً في مساحتك.',
      'يساعدك في تفسير تداخل القمم أو أسباب التذييل، ويقترح تجارب تحقق عملية، مع وضوح تام بأنه أداة مساندة للتفكير العلمي ولا يحل محل حكم الكيميائي أو التحقق المخبري.',
    ],
    enLines: [
      'When deeper insight is needed, the AI Laboratory Copilot operates only with explicit user consent—grounded strictly in your workspace’s computed metrics.',
      'It cites exact peak IDs to explain tailing or overlap and suggests practical verification experiments—supporting scientific reasoning without replacing chemist judgment.',
    ],
  },
  {
    id: 6,
    name: 'trust_reports',
    arLines: [
      'بُنيت كروم إيه آي بعزل متعدد المؤسسات، وصلاحيات واضحة لكل دور، وسجلات تدقيق متسلسلة، وتصدير فوري لتقارير بي دي إف علمية جاهزة باللغتين العربية والإنجليزية.',
      'ومع التزامنا بالشفافية الكاملة، نوضح دائماً أن القرارات الحرجة والتحقق التنظيمي تبقى بيد المختبر والكيميائي المختص.',
    ],
    enLines: [
      'ChromAI is engineered with multi-tenant workspace isolation, role-based access control, hash-chained audit logs, and instant bilingual A4 PDF reports in English and Arabic.',
      'With full transparency, critical release decisions and formal regulatory validation always remain the responsibility of the laboratory and qualified analyst.',
    ],
  },
  {
    id: 7,
    name: 'closing',
    arLines: [
      'استكشف طريقة أذكى وأكثر تنظيماً للعمل مع البيانات التحليلية.',
      'جرّب كروم إيه آي — إصدار المختبر الذكي الآن عبر وضع التجربة الاصطناعي الآمن، واكتشف كيف تجتمع الدقة العلمية مع بساطة التجربة.',
    ],
    enLines: [
      'Explore a smarter, more structured way to work with analytical data.',
      'Experience ChromAI — AI Lab Edition today in Safe Synthetic Demo Mode—where deterministic scientific precision meets modern laboratory clarity.',
    ],
  },
];

function fmtSrtTime(sec: number): string {
  const ms = Math.max(0, Math.round(sec * 1000));
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const r = ms % 1000;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(r).padStart(3, '0')}`;
}

function probeDuration(filePath: string): number {
  const out = execFileSync(
    'ffprobe',
    ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', filePath],
    { encoding: 'utf8' }
  ).trim();
  return parseFloat(out);
}

async function synthesizeScene(scene: VideoSceneScript, outDir: string): Promise<number> {
  const wavPath = path.join(outDir, `scene${scene.id}.wav`);
  const fullText = scene.arLines.join(' ');
  console.log(`[TTS] Synthesizing Scene ${scene.id} (${scene.name})...`);
  const interaction = await audioAi.interactions.create({
    model: 'gemini-3.8-flash-lite-tts',
    input: [
      {
        type: 'text',
        text: fullText,
        annotations: [
          {
            type: 'speech_metadata',
            style: 'Clear, calm, authoritative Modern Standard Arabic scientific presenter for a flagship laboratory technology launch video. Natural pacing with brief pauses between sentences.',
          },
        ],
      },
    ],
    response_format: { type: 'audio' },
    generation_config: {
      speech_config: [
        {
          language: 'ar-XA',
          voice: 'Charon',
        },
      ],
    },
    store: false,
  });

  const audio = interaction.output_audio;
  if (!audio?.data) {
    throw new Error(`No audio returned for scene ${scene.id}`);
  }
  const wavBuffer = Buffer.from(audio.data, 'base64');
  fs.writeFileSync(wavPath, wavBuffer);
  const dur = probeDuration(wavPath);
  console.log(`[TTS] Saved ${wavPath} (${dur.toFixed(2)}s, ${(wavBuffer.length / 1024).toFixed(0)} KB)`);
  return dur;
}

async function main() {
  const outDir = path.join(process.cwd(), '.video-build', 'audio');
  fs.mkdirSync(outDir, { recursive: true });

  const manifest: {
    id: number;
    name: string;
    wavPath: string;
    audioDuration: number;
    sceneDuration: number;
    startOffset: number;
  }[] = [];

  let cursor = 0;
  const xfade = 0.5;
  const srtAr: string[] = [];
  const srtEn: string[] = [];
  let cueIdx = 1;

  for (let i = 0; i < VIDEO_SCENES.length; i++) {
    const sc = VIDEO_SCENES[i];
    const audioDur = await synthesizeScene(sc, outDir);
    // Add a clean visual breathing buffer (1.4s lead/tail; 2.2s for closing)
    const pad = sc.id === 7 ? 2.4 : 1.5;
    const sceneDur = Number((audioDur + pad).toFixed(2));
    const startOffset = i === 0 ? 0 : Number((cursor - xfade).toFixed(2));

    manifest.push({
      id: sc.id,
      name: sc.name,
      wavPath: path.join(outDir, `scene${sc.id}.wav`),
      audioDuration: Number(audioDur.toFixed(2)),
      sceneDuration: sceneDur,
      startOffset,
    });

    // Distribute subtitle cues proportionally by character length over audioDur
    const totalChars = sc.arLines.reduce((acc, l) => acc + l.length, 0) || 1;
    let lineStart = startOffset + 0.35;
    for (let j = 0; j < sc.arLines.length; j++) {
      const share = (sc.arLines[j].length / totalChars) * audioDur;
      const lineEnd = lineStart + share;
      srtAr.push(`${cueIdx}\n${fmtSrtTime(lineStart)} --> ${fmtSrtTime(lineEnd)}\n${sc.arLines[j]}\n`);
      srtEn.push(`${cueIdx}\n${fmtSrtTime(lineStart)} --> ${fmtSrtTime(lineEnd)}\n${sc.enLines[j] ?? sc.enLines[0]}\n`);
      cueIdx++;
      lineStart = lineEnd;
    }

    cursor = startOffset + sceneDur;
  }

  fs.writeFileSync(path.join(process.cwd(), '.video-build', 'manifest.json'), JSON.stringify({ totalDuration: Number(cursor.toFixed(2)), xfade, scenes: manifest }, null, 2));
  fs.writeFileSync(path.join(process.cwd(), 'ChromAI_Subtitles_AR.srt'), srtAr.join('\n'), 'utf8');
  fs.writeFileSync(path.join(process.cwd(), 'ChromAI_Subtitles_EN.srt'), srtEn.join('\n'), 'utf8');
  console.log(`Manifest written. Total planned video duration: ${cursor.toFixed(2)}s`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
