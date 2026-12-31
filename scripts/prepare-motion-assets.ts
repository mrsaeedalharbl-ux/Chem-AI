/**
 * Prepares HTML5/SVG animated motion scenes (Scene 1 Intro & Scene 7 Outro)
 * and transparent 1920x1080 Arabic/English HUD header overlays for Scenes 2–6
 * so Chromium renders crisp native HarfBuzz Arabic RTL typography without FFmpeg font glitches.
 */
import fs from 'node:fs';
import path from 'node:path';

const BUILD_DIR = path.join(process.cwd(), '.video-build');
fs.mkdirSync(path.join(BUILD_DIR, 'html'), { recursive: true });
fs.mkdirSync(path.join(BUILD_DIR, 'overlays'), { recursive: true });

const logoB64 = fs.readFileSync(path.join(process.cwd(), 'assets/branding/chromai-logo.png')).toString('base64');

const introHtml = `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    width: 1920px; height: 1080px; overflow: hidden;
    background: radial-gradient(circle at 22% 20%, #162a52 0%, #0b132b 58%, #060b19 100%);
    font-family: system-ui, -apple-system, "Segoe UI", Tahoma, sans-serif;
    color: #f8fafc; position: relative;
  }
  .grid {
    position: absolute; inset: 0;
    background-image:
      linear-gradient(to right, rgba(56,189,248,0.06) 1px, transparent 1px),
      linear-gradient(to bottom, rgba(56,189,248,0.06) 1px, transparent 1px);
    background-size: 80px 80px;
    animation: panGrid 24s linear infinite;
  }
  @keyframes panGrid { from { transform: translateX(0); } to { transform: translateX(80px); } }
  .top-bar {
    position: absolute; top: 56px; right: 96px; left: 96px;
    display: flex; align-items: center; justify-content: space-between;
    opacity: 0; animation: fadeUp 1s ease-out 0.3s forwards;
  }
  .brand { display: flex; align-items: center; gap: 18px; direction: ltr; }
  .brand img { width: 64px; height: 64px; border-radius: 14px; box-shadow: 0 12px 32px rgba(14,165,233,0.3); }
  .brand-name { font-size: 32px; font-weight: 800; letter-spacing: -0.02em; }
  .brand-name span { color: #38bdf8; }
  .kicker {
    font-size: 18px; font-weight: 700; color: #2dd4bf;
    letter-spacing: 0.04em; background: rgba(20,184,166,0.12);
    border: 1px solid rgba(45,212,191,0.35); padding: 10px 22px; border-radius: 8px;
  }
  .hero {
    position: absolute; top: 195px; right: 96px; left: 96px; text-align: right;
  }
  .hero h1 {
    font-size: 64px; font-weight: 800; line-height: 1.25;
    opacity: 0; animation: fadeUp 1.1s ease-out 0.8s forwards;
  }
  .hero h1 .accent { color: #38bdf8; }
  .hero p {
    margin-top: 22px; font-size: 28px; color: #94a3b8; max-width: 1200px; line-height: 1.5;
    opacity: 0; animation: fadeUp 1.1s ease-out 1.6s forwards;
  }
  .wave-stage {
    position: absolute; top: 440px; left: 96px; right: 96px; height: 310px;
    background: rgba(15, 29, 58, 0.72); border: 1px solid rgba(56,189,248,0.22);
    border-radius: 18px; overflow: hidden;
    opacity: 0; animation: fadeUp 1s ease-out 2.0s forwards;
  }
  .wave-label {
    position: absolute; top: 18px; left: 28px; font-family: monospace; font-size: 16px; color: #38bdf8; direction: ltr;
  }
  .wave-label-ar {
    position: absolute; top: 18px; right: 28px; font-size: 18px; font-weight: 600; color: #e2e8f0;
  }
  .draw-noise {
    stroke-dasharray: 2400; stroke-dashoffset: 2400;
    animation: drawLine 5.5s ease-out 2.6s forwards;
  }
  .draw-clean {
    stroke-dasharray: 2400; stroke-dashoffset: 2400;
    animation: drawLine 5.0s ease-out 8.0s forwards;
  }
  .draw-base {
    stroke-dasharray: 1800; stroke-dashoffset: 1800;
    animation: drawLine 4.0s ease-out 6.5s forwards;
  }
  @keyframes drawLine { to { stroke-dashoffset: 0; } }
  .cards {
    position: absolute; bottom: 72px; left: 96px; right: 96px;
    display: grid; grid-template-columns: repeat(4, 1fr); gap: 24px;
  }
  .card {
    background: rgba(19, 32, 62, 0.88); border: 1px solid rgba(56,189,248,0.22);
    border-right: 5px solid #0ea5e9; border-radius: 14px; padding: 22px 24px;
    opacity: 0; transform: translateY(24px);
  }
  .c1 { animation: fadeUp 0.9s ease-out 6.0s forwards; }
  .c2 { animation: fadeUp 0.9s ease-out 8.5s forwards; border-right-color: #14b8a6; }
  .c3 { animation: fadeUp 0.9s ease-out 11.0s forwards; border-right-color: #f59e0b; }
  .c4 { animation: fadeUp 0.9s ease-out 13.5s forwards; border-right-color: #38bdf8; }
  .card h3 { font-size: 22px; font-weight: 700; color: #f8fafc; margin-bottom: 8px; }
  .card p { font-size: 16px; color: #94a3b8; line-height: 1.45; }
  @keyframes fadeUp {
    from { opacity: 0; transform: translateY(24px); }
    to { opacity: 1; transform: translateY(0); }
  }
</style>
</head>
<body>
  <div class="grid"></div>
  <div class="top-bar">
    <div class="kicker">التحليل الكيميائي الذكي · AI Lab Edition</div>
    <div class="brand">
      <img src="data:image/png;base64,${logoB64}" />
      <div class="brand-name">Chrom<span>AI</span></div>
    </div>
  </div>
  <div class="hero">
    <h1>من <span class="accent">الإشارات الخام</span> إلى قرارات علمية موثوقة</h1>
    <p>في كل مختبر تحليلي، يواجه الكيميائيون بيانات معقدة، ضوضاء في خط الأساس، وحسابات متفرقة تستهلك وقت المراجعة والتوثيق.</p>
  </div>
  <div class="wave-stage">
    <div class="wave-label">RAW DETECTOR SIGNAL → SAVITZKY-GOLAY + AsLS BASELINE</div>
    <div class="wave-label-ar">تحويل الإشارة الخام إلى قمم تحليلية دقيقة</div>
    <svg viewBox="0 0 1728 310" width="1728" height="310">
      <line x1="40" y1="260" x2="1688" y2="260" stroke="#1e293b" stroke-width="2"/>
      <line x1="40" y1="180" x2="1688" y2="180" stroke="#1e293b" stroke-dasharray="6 8" stroke-width="1"/>
      <line x1="40" y1="100" x2="1688" y2="100" stroke="#1e293b" stroke-dasharray="6 8" stroke-width="1"/>
      <path class="draw-noise" fill="none" stroke="rgba(245,158,11,0.55)" stroke-width="2.5"
        d="M40 245 L70 238 L95 250 L125 235 L155 247 L190 232 L220 242 L250 185 L270 112 L292 178 L320 236 L360 228 L400 240 L440 222 L485 233 L520 140 L550 75 L582 148 L620 225 L665 215 L710 226 L760 209 L810 220 L860 135 L895 88 L925 148 L955 110 L995 192 L1040 212 L1095 202 L1150 214 L1200 118 L1245 55 L1295 145 L1345 204 L1410 194 L1475 206 L1520 155 L1555 128 L1595 196 L1688 188"/>
      <path class="draw-base" fill="none" stroke="#f59e0b" stroke-width="2" stroke-dasharray="10 8"
        d="M40 248 Q 550 232, 950 214 T 1688 190"/>
      <path class="draw-clean" fill="none" stroke="#38bdf8" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"
        d="M40 255 L215 255 C242 255 252 115 270 115 C288 115 298 255 326 255 L490 255 C518 255 530 72 550 72 C570 72 582 255 612 255 L830 255 C860 255 872 90 894 90 C912 90 918 168 930 168 C942 168 946 118 962 118 C980 118 996 255 1030 255 L1175 255 C1210 255 1222 54 1246 54 C1270 54 1286 255 1325 255 L1495 255 C1522 255 1536 135 1556 135 C1576 135 1592 255 1625 255 L1688 255"/>
    </svg>
  </div>
  <div class="cards">
    <div class="card c1"><h3>بيانات خام مشوشة</h3><p>ضوضاء عالية وانحراف خط أساس وأزمنة مكررة.</p></div>
    <div class="card c2"><h3>أدوات متفرقة</h3><p>تنقل مستمر بين برامج الأجهزة وجداول إكسل.</p></div>
    <div class="card c3"><h3>حسابات يدوية</h3><p>جهد متكرر في المعايرة وحدود LOD/LOQ.</p></div>
    <div class="card c4"><h3>تقارير غير موحدة</h3><p>صعوبة توثيق النتائج وسجلات التدقيق بسرعة.</p></div>
  </div>
</body>
</html>`;

const outroHtml = `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    width: 1920px; height: 1080px; overflow: hidden;
    background: radial-gradient(circle at 50% 35%, #162e5c 0%, #0b132b 58%, #050a18 100%);
    font-family: system-ui, -apple-system, "Segoe UI", Tahoma, sans-serif;
    color: #f8fafc; display: flex; flex-direction: column; align-items: center; justify-content: center;
    position: relative;
  }
  .ring {
    position: absolute; width: 680px; height: 680px; border-radius: 50%;
    border: 1px solid rgba(56,189,248,0.14);
    animation: pulse 6s ease-in-out infinite;
  }
  @keyframes pulse { 0%,100% { transform: scale(0.96); opacity: 0.45; } 50% { transform: scale(1.06); opacity: 0.9; } }
  .logo {
    width: 132px; height: 132px; border-radius: 26px;
    box-shadow: 0 18px 48px rgba(14,165,233,0.38);
    opacity: 0; animation: popIn 1s ease-out 0.3s forwards;
  }
  h1 {
    margin-top: 34px; font-size: 62px; font-weight: 800; text-align: center;
    opacity: 0; animation: fadeUp 1s ease-out 0.9s forwards;
  }
  .en-sub {
    margin-top: 14px; font-size: 30px; font-weight: 600; color: #38bdf8; direction: ltr;
    opacity: 0; animation: fadeUp 1s ease-out 1.4s forwards;
  }
  .brand-line {
    margin-top: 28px; font-size: 38px; font-weight: 800; letter-spacing: 0.02em; direction: ltr;
    color: #e2e8f0; opacity: 0; animation: fadeUp 1s ease-out 2.0s forwards;
  }
  .brand-line span { color: #2dd4bf; }
  .cta {
    margin-top: 44px; padding: 22px 48px; border-radius: 14px;
    background: rgba(19,32,62,0.92); border: 1.5px solid rgba(45,212,191,0.55);
    text-align: center; opacity: 0; animation: fadeUp 1s ease-out 2.8s forwards;
  }
  .cta-ar { font-size: 26px; font-weight: 700; color: #ffffff; }
  .cta-en { margin-top: 8px; font-size: 18px; color: #5eead4; direction: ltr; font-family: monospace; }
  .wave-foot {
    position: absolute; bottom: 0; left: 0; right: 0; height: 180px; opacity: 0.7;
  }
  .draw-wave { stroke-dasharray: 2400; stroke-dashoffset: 2400; animation: draw 4.5s ease-out 1.2s forwards; }
  @keyframes draw { to { stroke-dashoffset: 0; } }
  @keyframes popIn { from { opacity: 0; transform: scale(0.8); } to { opacity: 1; transform: scale(1); } }
  @keyframes fadeUp { from { opacity: 0; transform: translateY(22px); } to { opacity: 1; transform: translateY(0); } }
</style>
</head>
<body>
  <div class="ring"></div>
  <img class="logo" src="data:image/png;base64,${logoB64}" />
  <h1>استكشف طريقة أذكى للعمل مع البيانات التحليلية</h1>
  <div class="en-sub">Explore a Smarter Way to Work with Analytical Data.</div>
  <div class="brand-line">Chrom<span>AI</span> — AI Lab Edition</div>
  <div class="cta">
    <div class="cta-ar">جرّب المنصة فوراً عبر وضع التجربة الاصطناعي الآمن</div>
    <div class="cta-en">Safe Synthetic Demo Mode (?demo=1) · Bilingual EN / AR · Deterministic Scientific Engine</div>
  </div>
  <svg class="wave-foot" viewBox="0 0 1920 180" width="1920" height="180">
    <path class="draw-wave" fill="none" stroke="#38bdf8" stroke-width="3.5"
      d="M0 150 L280 150 C315 150 328 75 350 75 C372 75 385 150 420 150 L690 150 C725 150 740 35 765 35 C790 35 805 150 845 150 L1080 150 C1120 150 1135 55 1160 55 C1185 55 1200 150 1240 150 L1460 150 C1495 150 1510 25 1538 25 C1566 25 1582 150 1620 150 L1920 150"/>
  </svg>
</body>
</html>`;

fs.writeFileSync(path.join(BUILD_DIR, 'html', 'intro.html'), introHtml, 'utf8');
fs.writeFileSync(path.join(BUILD_DIR, 'html', 'outro.html'), outroHtml, 'utf8');

// Transparent 1920x1080 frame overlays for live app recordings (Scenes 2–6)
const hudScenes = [
  { id: 2, tagAr: 'تقديم المنصة · لوحة التحكم', titleAr: 'بيئة علمية موحدة تدعم العربية والإنجليزية', subEn: 'ChromAI — AI Lab Edition · Role-Personalized Workbench (?demo=1)' },
  { id: 3, tagAr: 'الذكاء الكروماتوغرافي', titleAr: 'تنعيم الإشارة، إزالة خط الأساس، وتدقيق القمم الحتمي', subEn: 'Savitzky-Golay · AsLS Baseline · Robust MAD Noise · Manual Bounds' },
  { id: 4, tagAr: 'التحليل الكمي والطيف وضبط الجودة', titleAr: 'المعايرة الموزونة، الذكاء الطيفي، الكيمياء القياسية وقواعد ويستغارد', subEn: 'OLS/WLS Calibration · FTIR/UV-Vis/Raman · PCA/PLS · Westgard QC' },
  { id: 5, tagAr: 'المساعد المخبري الذكي (اختياري)', titleAr: 'تفسير علمي مستند للأرقام المحسوبة — بموافقة صريحة وتحكم كامل', subEn: 'Opt-In AI Lab Copilot · Supports Reasoning · Chemist Always Decides' },
  { id: 6, tagAr: 'الحوكمة والتقارير والشفافية', titleAr: 'عزل متعدد المؤسسات، سجلات تدقيق، وتقارير PDF ثنائية اللغة', subEn: 'Multi-Tenant RLS · Hash-Chained Audit · Bilingual A4 PDF · Human Verification Required' },
];

for (const sc of hudScenes) {
  const hudHtml = `<!doctype html>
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
  .header {
    position: absolute; top: 0; left: 0; right: 0; height: 108px;
    background: linear-gradient(180deg, rgba(11,19,43,0.97) 0%, rgba(11,19,43,0.92) 100%);
    border-bottom: 2px solid rgba(56,189,248,0.45);
    padding: 0 56px; display: flex; align-items: center; justify-content: space-between;
  }
  .right-text { text-align: right; }
  .tag {
    display: inline-block; font-size: 14px; font-weight: 700; color: #2dd4bf;
    letter-spacing: 0.03em; margin-bottom: 4px;
  }
  .title { font-size: 28px; font-weight: 800; color: #f8fafc; }
  .left-brand { display: flex; align-items: center; gap: 14px; direction: ltr; }
  .left-brand img { width: 46px; height: 46px; border-radius: 10px; }
  .left-brand .btext { font-size: 22px; font-weight: 800; color: #f8fafc; }
  .left-brand .btext span { color: #38bdf8; }
  .left-brand .sub { font-size: 13px; color: #94a3b8; font-family: monospace; margin-top: 2px; }
  .footer {
    position: absolute; bottom: 0; left: 0; right: 0; height: 64px;
    background: linear-gradient(0deg, rgba(11,19,43,0.96) 0%, rgba(11,19,43,0.88) 100%);
    border-top: 1px solid rgba(56,189,248,0.28);
    padding: 0 56px; display: flex; align-items: center; justify-content: space-between;
    font-size: 15px; color: #cbd5e1;
  }
  .demo-pill { color: #fbbf24; font-weight: 600; }
  .en-foot { direction: ltr; font-family: monospace; color: #7dd3fc; font-size: 14px; }
</style>
</head>
<body>
  <div class="header">
    <div class="right-text">
      <div class="tag">${sc.tagAr}</div>
      <div class="title">${sc.titleAr}</div>
    </div>
    <div class="left-brand">
      <img src="data:image/png;base64,${logoB64}" />
      <div>
        <div class="btext">Chrom<span>AI</span></div>
        <div class="sub">${sc.subEn}</div>
      </div>
    </div>
  </div>
  <div class="footer">
    <div class="demo-pill">لقطة حية من التطبيق الفعلي · وضع التجربة الاصطناعي الآمن (?demo=1)</div>
    <div class="en-foot">LIVE APPLICATION RECORDING · SYNTHETIC REFERENCE DATA</div>
  </div>
</body>
</html>`;
  fs.writeFileSync(path.join(BUILD_DIR, 'html', `hud_${sc.id}.html`), hudHtml, 'utf8');
}

console.log('Prepared motion HTML scenes and HUD overlay templates.');
