# ChromAI — Product Introduction Video Storyboard & Production Guide

**Deliverable Video File:** `ChromAI_Product_Introduction.mp4`  
**Resolution & Frame Rate:** `1920 × 1080` (16:9 Full HD), `30 fps`, H.264 (`yuv420p`) + AAC stereo audio  
**Primary Narration Language:** Natural Arabic (synthesized via Gemini TTS / studio-ready script in `ChromAI_Arabic_Narration.md`)  
**Subtitles:** Arabic (`ChromAI_Subtitles_AR.srt`) & English (`ChromAI_Subtitles_EN.srt`)  
**Visual Design Palette:** Deep Navy `#0B132B`, Slate `#1E293B`, Crisp White `#F8FAFC`, Scientific Cyan `#0EA5E9`, Precision Teal `#14B8A6`

---

## Scene-by-Scene Production Storyboard

| Scene | Timecode (Approx.) | Visual Content & Real App Footage | Motion Graphics & Transitions | On-Screen Callout / Subtitle Focus |
| --- | --- | --- | --- | --- |
| **1. Opening & The Challenge** | `00:00 – 00:22` | Dark navy kinetic canvas: animated noisy raw chromatographic waveform drawing left-to-right; floating challenge tags (Disconnected Files, Noisy Baselines, Manual Spreadsheets, Scattered QC) resolving into focus. | Smooth SVG stroke-dashoffset reveal + subtle cyan grid parallax + gentle crossfade (`0.6s`). | *"From Raw Detector Signals to Reliable Scientific Decisions"* / *«من الإشارات الخام إلى قرارات علمية موثوقة»* |
| **2. Introducing ChromAI** | `00:22 – 00:40` | ChromAI vector emblem animates in cleanly, transitioning into a **live interactive screen recording** of the ChromAI Dashboard (`?demo=1`) switching smoothly between Analyst / Supervisor / Owner perspectives. | Zoom-in reveal from logo into live desktop browser frame with subtle glowing cyan border (`0.6s` dissolve). | *ChromAI — AI Lab Edition · Unified Bilingual Scientific Workspace* |
| **3. Chromatography Intelligence** | `00:40 – 01:08` | **Live interactive screen recording** of Chromatogram Viewer & Peak Detection: toggling Baseline/Integration overlays, clicking Peak `P3` (`RT 6.46 min`, `Rs 0.57`) to inspect USP `Tf`, `N`, `SNR`, and viewing the 83 rejected noise candidates. | Smooth pan/zoom spotlight over interactive chart + animated bottom workflow stepper callout (`Import → Denoise → Baseline → Peaks → Integrate`). | *Savitzky-Golay · AsLS Baseline · Robust MAD Noise · Manual Bounds* |
| **4. Quantitation, Spectral & QC** | `01:08 – 01:36` | **Live interactive screen recording** transitioning across Quantitative Calibration (`R² = 1.0000`, residuals, LOD/LOQ), Spectral Intelligence (FTIR baseline + reference match), Chemometrics (PCA), and Quality Control (Levey-Jennings + Westgard rules). | Crisp horizontal slide / dissolve transitions (`0.5s`) with floating module identifier bar at top-right. | *OLS/WLS Calibration · FTIR/UV-Vis/Raman · PCA/PLS · Westgard QC* |
| **5. AI Lab Copilot** | `01:36 – 02:00` | **Live interactive screen recording** of AI Laboratory Copilot showing the explicit Opt-In Data Authorization checkbox, attached computed workspace metrics panel, and grounded diagnostic prompt buttons. | Subtle teal pulse ring on the Opt-In Privacy Consent card + clean lower-third transparency banner. | *Opt-In AI Copilot · Grounded in Computed Metrics · Chemist Always Decides* |
| **6. Trust, Governance & Reports** | `02:00 – 02:22` | **Live interactive screen recording** of Bilingual A4 PDF Report generation + Owner Control Center & Security/Privacy module, followed by a clean animated split card showing **Verified Capabilities vs. Human Review**. | Slide-up glass transparency card over dark navy scientific backdrop. | *Multi-Tenant RLS · Hash-Chained Audit · Bilingual EN/AR A4 PDF* |
| **7. Closing & Call to Explore** | `02:22 – 02:40` | Return to deep navy brand canvas: animated clean multi-peak chromatogram waveform settling beneath the ChromAI emblem, tagline *"Explore a Smarter Way to Work with Analytical Data"*, and verified Safe Synthetic Demo Mode invitation. | Smooth fade-in kinetic lockup + soft audio tail fade-out (`1.5s`). | *ChromAI — AI Lab Edition · Safe Synthetic Demo Mode (`?demo=1`)* |

---

## Screen Recording & Editing Reproduction Instructions

If a video editor wishes to re-record or localize this video in Premiere Pro, DaVinci Resolve, or FFmpeg:
1. Launch ChromAI in **Safe Synthetic Demo Mode** (`http://localhost:3000/?demo=1`) at `1920 × 1080` (or `1440 × 900` scaled cleanly) — never record real customer accounts.
2. Record 4 modular clips:
   - `clip_dashboard.webm` (Dashboard perspectives + quick nav filter)
   - `clip_chromatogram.webm` (Chromatogram Viewer overlays + Peak `P3` inspection + Peak Detection)
   - `clip_science_suite.webm` (Quantitative Analysis → Spectral Intelligence → Chemometrics → QC)
   - `clip_copilot_reports.webm` (AI Lab Copilot consent & prompts → Reports → Owner Control Center)
3. Record or replace the Arabic narration track using `ChromAI_Arabic_Narration.md` (or English voiceover using `ChromAI_English_Narration.md`), normalize speech to `-16 LUFS`, and duck background ambient music to `-32 LUFS`.
4. Attach `ChromAI_Subtitles_AR.srt` (or `ChromAI_Subtitles_EN.srt`) for accessibility and silent social playback.
