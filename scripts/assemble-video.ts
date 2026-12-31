/**
 * Assembles ChromAI_Product_Introduction.mp4 (Full-HD 1920x1080 @ 30fps, H.264/AAC)
 * from the 7 synthesized Arabic narration tracks, 5 live interactive ChromAI screen
 * recordings (?demo=1), 2 animated HTML5/SVG motion scenes, 5 transparent Arabic/English
 * studio HUD overlays, and crisp HarfBuzz-rendered Arabic caption overlays.
 *
 * Usage:
 *   npx tsx scripts/assemble-video.ts --prep     # tempo-adjust WAVs, write SRTs + caption HTMLs
 *   npx tsx scripts/assemble-video.ts --render   # composite scenes, xfade, ambient bed, final MP4
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const BUILD_DIR = path.join(ROOT, '.video-build');
const AUDIO_DIR = path.join(BUILD_DIR, 'audio');
const CLIPS_DIR = path.join(BUILD_DIR, 'clips');
const OVERLAYS_DIR = path.join(BUILD_DIR, 'overlays');
const SUB_HTML_DIR = path.join(BUILD_DIR, 'sub-html');
const SUB_PNG_DIR = path.join(BUILD_DIR, 'subs');
const NORM_DIR = path.join(BUILD_DIR, 'norm');

const TEMPO = 1.18;
const XFADE = 0.5;

interface SceneCaptions {
  id: number;
  name: string;
  trimStart: number; // seconds to skip at start of raw clip (e.g. about:blank settle)
  hasHud: boolean;
  arCues: string[];
  enCues: string[];
}

const SCENES: SceneCaptions[] = [
  {
    id: 1,
    name: 'intro_challenge',
    trimStart: 2.0,
    hasHud: false,
    arCues: [
      'في كل مختبر تحليلي، تبدأ القصة ببيانات دقيقة تخرج من أجهزة الكروماتوغرافيا والطيف.',
      'لكن تحويل الإشارات الخام إلى نتائج موثوقة يضيع بين ملفات متفرقة وضوضاء في خط الأساس،',
      'وحسابات يدوية متكررة وتقارير تستغرق وقتاً طويلاً لإعدادها ومراجعتها.',
    ],
    enCues: [
      'In every analytical laboratory, the story begins with rich signals from chromatography and spectroscopy.',
      'Yet turning raw traces into trustworthy results slows down across disconnected files and drifting baselines,',
      'along with repetitive manual spreadsheets and time-consuming scientific reports.',
    ],
  },
  {
    id: 2,
    name: 'introducing_chromai',
    trimStart: 0.4,
    hasHud: true,
    arCues: [
      'من هنا جاءت كروم إيه آي — إصدار المختبر الذكي.',
      'منصة علمية متكاملة صُممت لمساندة الكيميائيين التحليليين، وفرق ضبط الجودة، والباحثين، ومديري المختبرات،',
      'لتوحيد المعالجة والتحليل الكمي والمراقبة الإحصائية والتفسير الذكي بواجهة عربية وإنجليزية.',
    ],
    enCues: [
      'Meet ChromAI — AI Lab Edition.',
      'An integrated scientific platform for analytical chemists, QC teams, researchers, and lab managers,',
      'unifying processing, quantitation, statistical QC, and opt-in AI in one bilingual workspace.',
    ],
  },
  {
    id: 3,
    name: 'chromatography_workflow',
    trimStart: 0.4,
    hasHud: true,
    arCues: [
      'تبدأ التجربة باستيراد ملفات CSV أو JCAMP مع الحفاظ الكامل على الإشارة الخام دون تعديل.',
      'تعالج كروم إيه آي الضوضاء وتزيل انحراف خط الأساس بخوارزميات دقيقة، وتميز القمم الحقيقية مع سجل للمرشحات المستبعدة.',
      'كما تحسب معامل التذييل، وعدد الأطباق النظرية، ودقة الفصل، مع إمكانية تعديل حدود التكامل يدوياً بسلاسة.',
    ],
    enCues: [
      'Every run starts by importing CSV or JCAMP-DX files while keeping raw detector traces unmodified.',
      'ChromAI denoises signals, removes AsLS baseline drift, and audits accepted vs. rejected peak candidates.',
      'It computes USP tailing factor, theoretical plates, and resolution—with smooth manual integration bounds.',
    ],
  },
  {
    id: 4,
    name: 'quant_spectral_qc',
    trimStart: 0.4,
    hasHud: true,
    arCues: [
      'وفي خطوة واحدة، تنتقل إلى منحنيات المعايرة الخطية والموزونة، مع حدود LOD وLOQ، وفترة الارتياب، ونسبة الاسترجاع.',
      'كما تضم أدوات الذكاء الطيفي (FTIR وUV-Vis وRaman)، والكيمياء القياسية، ومخططات ليفي جينينغز وقواعد ويستغارد.',
    ],
    enCues: [
      'Move directly to unweighted or weighted calibration curves with ICH LOD/LOQ, ±U95 uncertainty, and recovery.',
      'Explore FTIR, UV-Vis, and Raman spectra, PCA/PLS chemometrics, and Levey-Jennings charts with Westgard rules.',
    ],
  },
  {
    id: 5,
    name: 'ai_copilot',
    trimStart: 0.4,
    hasHud: true,
    arCues: [
      'يعمل المساعد المخبري الذكي بموافقة صريحة واختيارية، مستنداً إلى الأرقام المحسوبة فعلياً في مساحة عملك.',
      'يفسر تداخل القمم وأسباب التذييل ويقترح تجارب تحقق عملية، كأداة مساندة لا تحل محل حكم الكيميائي.',
    ],
    enCues: [
      'The AI Laboratory Copilot operates only with explicit consent, strictly grounded in your computed metrics.',
      'It explains tailing or overlap and suggests verification steps—supporting reasoning while the chemist decides.',
    ],
  },
  {
    id: 6,
    name: 'trust_reports',
    trimStart: 0.4,
    hasHud: true,
    arCues: [
      'بُنيت كروم إيه آي بعزل متعدد المؤسسات، وصلاحيات واضحة، وسجلات تدقيق متسلسلة، وتقارير PDF عربية وإنجليزية.',
      'وبشفافية كاملة، تبقى القرارات الحرجة والتحقق التنظيمي بيد المختبر والكيميائي المختص.',
    ],
    enCues: [
      'Engineered with multi-tenant isolation, role-based access, hash-chained audits, and bilingual A4 PDF reports.',
      'With full transparency, critical release decisions and formal validation always remain with the laboratory.',
    ],
  },
  {
    id: 7,
    name: 'closing',
    trimStart: 2.0,
    hasHud: false,
    arCues: [
      'استكشف طريقة أذكى وأكثر تنظيماً للعمل مع البيانات التحليلية.',
      'جرّب كروم إيه آي الآن عبر وضع التجربة الاصطناعي الآمن، حيث تجتمع الدقة العلمية مع بساطة التجربة.',
    ],
    enCues: [
      'Explore a smarter, more structured way to work with analytical data.',
      'Try ChromAI today in Safe Synthetic Demo Mode—where scientific precision meets modern clarity.',
    ],
  },
];

interface CueScheduleItem {
  cueId: number;
  sceneId: number;
  localStart: number;
  localEnd: number;
  globalStart: number;
  globalEnd: number;
  arText: string;
  enText: string;
  bottomPx: number;
}

interface SceneTiming {
  id: number;
  name: string;
  trimStart: number;
  hasHud: boolean;
  fastWav: string;
  audioDuration: number;
  sceneDuration: number;
  startOffset: number;
  cues: CueScheduleItem[];
}

function runFfmpeg(args: string[]) {
  execFileSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', ...args], { stdio: 'inherit' });
}

function probeDuration(filePath: string): number {
  const out = execFileSync(
    'ffprobe',
    ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', filePath],
    { encoding: 'utf8' }
  ).trim();
  return parseFloat(out);
}

function fmtSrtTime(sec: number): string {
  const ms = Math.max(0, Math.round(sec * 1000));
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const r = ms % 1000;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(r).padStart(3, '0')}`;
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function prepareAudioAndSubtitles() {
  fs.mkdirSync(SUB_HTML_DIR, { recursive: true });
  fs.mkdirSync(SUB_PNG_DIR, { recursive: true });
  fs.mkdirSync(NORM_DIR, { recursive: true });

  const timings: SceneTiming[] = [];
  const srtAr: string[] = [];
  const srtEn: string[] = [];
  let cursor = 0;
  let cueId = 1;

  for (let i = 0; i < SCENES.length; i++) {
    const sc = SCENES[i];
    const rawWav = path.join(AUDIO_DIR, `scene${sc.id}.wav`);
    const fastWav = path.join(AUDIO_DIR, `scene${sc.id}_fast.wav`);

    console.log(`[Audio] Tempo-adjusting & normalizing Scene ${sc.id} (${TEMPO}x)...`);
    runFfmpeg([
      '-i', rawWav,
      '-af', `atempo=${TEMPO},loudnorm=I=-16:TP=-1.5:LRA=11`,
      '-ar', '48000',
      '-ac', '2',
      fastWav,
    ]);

    const audioDuration = Number(probeDuration(fastWav).toFixed(3));
    const pad = sc.id === 7 ? 2.2 : 1.3;
    const sceneDuration = Number((audioDuration + pad).toFixed(3));
    const startOffset = i === 0 ? 0 : Number((cursor - XFADE).toFixed(3));

    const totalChars = sc.arCues.reduce((sum, line) => sum + line.length, 0) || 1;
    let localCursor = 0.35;
    const cues: CueScheduleItem[] = [];
    const bottomPx = sc.hasHud ? 74 : 16;

    for (let j = 0; j < sc.arCues.length; j++) {
      const share = (sc.arCues[j].length / totalChars) * audioDuration;
      const localStart = Number(localCursor.toFixed(3));
      const localEnd = Number((localCursor + share).toFixed(3));
      const globalStart = Number((startOffset + localStart).toFixed(3));
      const globalEnd = Number((startOffset + localEnd).toFixed(3));

      const item: CueScheduleItem = {
        cueId,
        sceneId: sc.id,
        localStart,
        localEnd,
        globalStart,
        globalEnd,
        arText: sc.arCues[j],
        enText: sc.enCues[j] ?? sc.enCues[0],
        bottomPx,
      };
      cues.push(item);

      srtAr.push(`${cueId}\n${fmtSrtTime(globalStart)} --> ${fmtSrtTime(globalEnd)}\n${item.arText}\n`);
      srtEn.push(`${cueId}\n${fmtSrtTime(globalStart)} --> ${fmtSrtTime(globalEnd)}\n${item.enText}\n`);

      const subHtml = `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    width: 1920px; height: 1080px; background: transparent;
    font-family: system-ui, -apple-system, "Segoe UI", Tahoma, sans-serif;
    position: relative; overflow: hidden;
  }
  .bar {
    position: absolute; bottom: ${bottomPx}px; left: 50%; transform: translateX(-50%);
    max-width: 1520px; padding: 11px 30px; border-radius: 10px;
    background: rgba(8, 15, 34, 0.88);
    border: 1px solid rgba(56, 189, 248, 0.42);
    border-top: 2px solid #38bdf8;
    box-shadow: 0 10px 28px rgba(0, 0, 0, 0.48);
    color: #f8fafc; font-size: 24px; font-weight: 700; line-height: 1.45;
    text-align: center; white-space: normal;
  }
</style>
</head>
<body><div class="bar">${escapeHtml(item.arText)}</div></body>
</html>`;
      fs.writeFileSync(path.join(SUB_HTML_DIR, `sub_${cueId}.html`), subHtml, 'utf8');

      cueId++;
      localCursor += share;
    }

    timings.push({
      id: sc.id,
      name: sc.name,
      trimStart: sc.trimStart,
      hasHud: sc.hasHud,
      fastWav,
      audioDuration,
      sceneDuration,
      startOffset,
      cues,
    });

    cursor = startOffset + sceneDuration;
  }

  const schedule = {
    tempo: TEMPO,
    xfade: XFADE,
    totalDuration: Number(cursor.toFixed(3)),
    totalCues: cueId - 1,
    scenes: timings,
  };

  fs.writeFileSync(path.join(BUILD_DIR, 'schedule.json'), JSON.stringify(schedule, null, 2), 'utf8');
  fs.writeFileSync(path.join(ROOT, 'ChromAI_Subtitles_AR.srt'), srtAr.join('\n'), 'utf8');
  fs.writeFileSync(path.join(ROOT, 'ChromAI_Subtitles_EN.srt'), srtEn.join('\n'), 'utf8');
  console.log(`[Prep] Complete! Planned final runtime: ${schedule.totalDuration.toFixed(2)}s (${Math.floor(schedule.totalDuration / 60)}:${String(Math.round(schedule.totalDuration % 60)).padStart(2, '0')}), ${schedule.totalCues} cues.`);
}

function renderVideo() {
  const schedulePath = path.join(BUILD_DIR, 'schedule.json');
  const schedule = JSON.parse(fs.readFileSync(schedulePath, 'utf8')) as {
    xfade: number;
    totalDuration: number;
    scenes: SceneTiming[];
  };

  const normVideos: string[] = [];

  // Step 1: Normalize each scene clip to 1920x1080 @ 30fps with HUD + HarfBuzz captions
  for (const sc of schedule.scenes) {
    const rawClip = path.join(CLIPS_DIR, `scene${sc.id}_raw.webm`);
    const outClip = path.join(NORM_DIR, `scene${sc.id}_norm.mp4`);
    if (fs.existsSync(outClip) && fs.statSync(outClip).size > 100_000) {
      console.log(`[Video] Reusing normalized Scene ${sc.id}: ${outClip}`);
      normVideos.push(outClip);
      continue;
    }
    const inputs: string[] = [];
    const filterSteps: string[] = [];

    if (!sc.hasHud) {
      // Full-screen 1920x1080 animated motion scene
      inputs.push('-ss', String(sc.trimStart), '-i', rawClip);
      filterSteps.push(
        `[0:v]scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2:color=#0B132B,fps=30,format=rgba,tpad=stop_mode=clone:stop_duration=10,trim=duration=${sc.sceneDuration},setpts=PTS-STARTPTS[base]`
      );
    } else {
      // Live ChromAI recording centered inside studio dark-navy 1920x1080 canvas + HUD overlay
      const hudPng = path.join(OVERLAYS_DIR, `hud_${sc.id}.png`);
      inputs.push('-f', 'lavfi', '-i', `color=c=#0B132B:s=1920x1080:r=30:d=${sc.sceneDuration}`);
      inputs.push('-ss', String(sc.trimStart), '-i', rawClip);
      inputs.push('-loop', '1', '-t', String(sc.sceneDuration), '-i', hudPng);
      filterSteps.push(
        `[1:v]scale=1780:908:force_original_aspect_ratio=decrease,fps=30,format=rgba,tpad=stop_mode=clone:stop_duration=10,trim=duration=${sc.sceneDuration},setpts=PTS-STARTPTS[app]`
      );
      filterSteps.push(`[0:v][app]overlay=(W-w)/2:108:shortest=1[stage]`);
      filterSteps.push(`[stage][2:v]overlay=0:0:shortest=1[base]`);
    }

    let curLabel = 'base';
    let nextInputIdx = sc.hasHud ? 3 : 1;

    for (const cue of sc.cues) {
      const subPng = path.join(SUB_PNG_DIR, `sub_${cue.cueId}.png`);
      if (fs.existsSync(subPng)) {
        inputs.push('-loop', '1', '-t', String(sc.sceneDuration), '-i', subPng);
        const nextLabel = `sub${cue.cueId}`;
        filterSteps.push(
          `[${curLabel}][${nextInputIdx}:v]overlay=0:0:enable='between(t,${cue.localStart},${cue.localEnd})'[${nextLabel}]`
        );
        curLabel = nextLabel;
        nextInputIdx++;
      }
    }

    filterSteps.push(`[${curLabel}]format=yuv420p[vout]`);

    console.log(`[Video] Compositing Scene ${sc.id} (${sc.name}, ${sc.sceneDuration.toFixed(2)}s)...`);
    runFfmpeg([
      ...inputs,
      '-filter_complex', filterSteps.join(';'),
      '-map', '[vout]',
      '-t', String(sc.sceneDuration),
      '-c:v', 'libx264',
      '-preset', 'veryfast',
      '-crf', '18',
      '-pix_fmt', 'yuv420p',
      '-r', '30',
      '-an',
      outClip,
    ]);
    normVideos.push(outClip);
  }

  // Step 2: Chain all 7 normalized clips with smooth 0.5s xfade transitions
  const videoMaster = path.join(NORM_DIR, 'video_master.mp4');
  if (fs.existsSync(videoMaster) && fs.statSync(videoMaster).size > 1_000_000) {
    console.log(`[Video] Reusing master crossfaded video: ${videoMaster}`);
  } else {
    const vInputs: string[] = [];
    for (const v of normVideos) vInputs.push('-i', v);

    const xfadeSteps: string[] = [];
    let prev = '0:v';
    for (let i = 1; i < schedule.scenes.length; i++) {
      const offset = schedule.scenes[i].startOffset;
      const outLabel = i === schedule.scenes.length - 1 ? 'vfinal' : `xf${i}`;
      xfadeSteps.push(`[${prev}][${i}:v]xfade=transition=fade:duration=${schedule.xfade}:offset=${offset}[${outLabel}]`);
      prev = outLabel;
    }

    console.log(`[Video] Applying smooth 0.5s crossfade transitions across all 7 scenes...`);
    runFfmpeg([
      ...vInputs,
      '-filter_complex', xfadeSteps.join(';'),
      '-map', '[vfinal]',
      '-c:v', 'libx264',
      '-preset', 'veryfast',
      '-crf', '20',
      '-pix_fmt', 'yuv420p',
      '-r', '30',
      videoMaster,
    ]);
  }

  // Step 3: Build unified synchronized voiceover + subtle warm harmonic ambient music bed
  const audioMaster = path.join(NORM_DIR, 'audio_master.m4a');
  const aInputs: string[] = [];
  const aSteps: string[] = [];

  for (let i = 0; i < schedule.scenes.length; i++) {
    const sc = schedule.scenes[i];
    aInputs.push('-i', sc.fastWav);
    const delayMs = Math.round((sc.startOffset + 0.35) * 1000);
    aSteps.push(`[${i}:a]adelay=${delayMs}|${delayMs},apad=whole_dur=${schedule.totalDuration}[va${i}]`);
  }

  // Subtle warm scientific ambient pad (C3 + G3 + D4 + E4 soft harmonic shimmer, lowpassed at 620Hz, -24 dB)
  const padIdx = schedule.scenes.length;
  const dur = schedule.totalDuration;
  const fadeOutStart = Math.max(0, dur - 3.2).toFixed(2);
  aInputs.push(
    '-f', 'lavfi',
    '-i', `aevalsrc='0.28*sin(2*PI*130.81*t)+0.22*sin(2*PI*196.00*t)+0.18*sin(2*PI*293.66*t)*(0.7+0.3*sin(2*PI*0.12*t))+0.14*sin(2*PI*329.63*t)*(0.7+0.3*cos(2*PI*0.09*t))':s=48000:d=${dur}`
  );
  aSteps.push(
    `[${padIdx}:a]aformat=channel_layouts=stereo,lowpass=f=620,volume=0.055,afade=t=in:st=0:d=2.0,afade=t=out:st=${fadeOutStart}:d=3.0[bed]`
  );

  const voiceLabels = schedule.scenes.map((_, i) => `[va${i}]`).join('');
  aSteps.push(`${voiceLabels}amix=inputs=${schedule.scenes.length}:duration=longest:normalize=0[voice]`);
  aSteps.push(`[voice][bed]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.95[aout]`);

  console.log(`[Audio] Mixing synchronized Arabic narration + subtle warm ambient music bed...`);
  runFfmpeg([
    ...aInputs,
    '-filter_complex', aSteps.join(';'),
    '-map', '[aout]',
    '-t', String(dur),
    '-c:a', 'aac',
    '-b:a', '192k',
    '-ar', '48000',
    '-ac', '2',
    audioMaster,
  ]);

  // Step 4: Final mux with faststart + embedded Arabic & English soft subtitle tracks
  const finalMp4 = path.join(ROOT, 'ChromAI_Product_Introduction.mp4');
  console.log(`[Mux] Writing final Full-HD deliverable: ${finalMp4}`);
  runFfmpeg([
    '-i', videoMaster,
    '-i', audioMaster,
    '-i', path.join(ROOT, 'ChromAI_Subtitles_AR.srt'),
    '-i', path.join(ROOT, 'ChromAI_Subtitles_EN.srt'),
    '-map', '0:v:0',
    '-map', '1:a:0',
    '-map', '2:s:0',
    '-map', '3:s:0',
    '-c:v', 'copy',
    '-c:a', 'copy',
    '-c:s', 'mov_text',
    '-metadata:s:a:0', 'language=ara',
    '-metadata:s:a:0', 'title=Arabic Narration',
    '-metadata:s:s:0', 'language=ara',
    '-metadata:s:s:0', 'title=Arabic Subtitles',
    '-metadata:s:s:1', 'language=eng',
    '-metadata:s:s:1', 'title=English Subtitles',
    '-metadata', 'title=ChromAI — AI Lab Edition | Product Introduction',
    '-movflags', '+faststart',
    finalMp4,
  ]);

  const finalDur = probeDuration(finalMp4);
  const sizeMb = (fs.statSync(finalMp4).size / (1024 * 1024)).toFixed(2);
  console.log(`[DONE] ${finalMp4} — ${finalDur.toFixed(2)}s, ${sizeMb} MB`);
}

const mode = process.argv[2];
if (mode === '--prep') {
  prepareAudioAndSubtitles();
} else if (mode === '--render') {
  renderVideo();
} else {
  console.error('Usage: npx tsx scripts/assemble-video.ts --prep | --render');
  process.exit(1);
}
