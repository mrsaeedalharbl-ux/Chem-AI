import React, { useState } from 'react';
import { apiFetch } from '../lib/apiClient';
import {
  AlertTriangle,
  BookOpen,
  ExternalLink,
  Globe,
  Loader2,
  Search,
  Sparkles,
} from 'lucide-react';
import { Language } from '../i18n/translations';

interface ResearchAssistantViewProps {
  language: Language;
  aiDataAuthorized: boolean;
  onToggleAiDataAuthorized: (next: boolean) => void;
}

interface ResearchResponse {
  answer: string;
  sources: { url: string; title: string }[];
  groundedSearchUsed: boolean;
  citationNote: string;
}

const RESEARCH_TOPICS = [
  'Chromatography (HPLC / UHPLC / GC)',
  'Spectroscopy (FTIR / UV-Vis / Raman / MS)',
  'Method Validation (ICH Q2(R2) / ICH Q14 / USP)',
  'Sample Preparation & Extraction',
  'Chemometrics & Calibration Statistics',
  'Regulatory Standards (EPA / AOAC / ISO 17025)',
];

const SUGGESTED_QUERIES = [
  'Compare ICH Q2(R2) and ICH Q14 guidance for establishing a Method Operable Design Region (MODR) in RP-HPLC.',
  'Best practices for minimizing secondary silanol tailing of basic pharmaceuticals on C18 columns.',
  'When should weighted least squares (1/x or 1/x²) be preferred over OLS in LC-MS/MS bioanalytical calibration curves?',
  'Explain ATR-FTIR penetration depth dependence on wavenumber and how it differs from transmission FTIR spectra.',
];

export const ResearchAssistantView: React.FC<ResearchAssistantViewProps> = ({
  language,
  aiDataAuthorized,
  onToggleAiDataAuthorized,
}) => {
  const isAr = language === 'ar';
  const [topic, setTopic] = useState<string>(RESEARCH_TOPICS[0]);
  const [query, setQuery] = useState<string>('');
  const [useWebSearch, setUseWebSearch] = useState<boolean>(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ResearchResponse | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    if (!aiDataAuthorized) {
      setError(
        isAr
          ? 'يرجى تفعيل تفويض إرسال الاستعلام إلى مساعد المعرفة العلمية أولاً.'
          : 'Please enable AI query authorization before submitting a literature search.'
      );
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch('/api/ai/research', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: query.trim(),
          topic,
          useWebSearch,
          language,
          userAuthorizedDataShare: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Research request failed');
      setResult(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Research request failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-200 dark:border-slate-800 pb-4">
        <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-50">
          {isAr
            ? 'مساعد المعرفة والأدبيات العلمية (Scientific Knowledge Assistant)'
            : 'Scientific Knowledge & Literature Research Assistant'}
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
          {isAr
            ? 'بحث موثّق في الكيمياء التحليلية ومعايير ICH/USP/EPA مع فصل صريح بين المصادر المسترجعة والشرح العلمي العام دون اختلاق مراجع أو DOIs.'
            : 'Web-grounded analytical chemistry research assistant separating verified retrieved literature links from general scientific explanations — never fabricates papers or DOIs.'}
        </p>
      </div>

      {/* Zero-Hallucination Citation Integrity Banner */}
      <div className="px-4 py-2.5 rounded-md border border-amber-200 dark:border-amber-900/70 bg-amber-50/70 dark:bg-amber-950/20 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
        <span>
          {isAr
            ? 'ضمان النزاهة العلمية: يتم عرض الروابط المسترجعة فعلياً من البحث فقط. تحقق دائماً من النص الكامل للأوراق المحكّمة ومعايير USP/ICH الأصلية قبل الاستشهاد التنظيمي.'
            : 'Citation Integrity Guardrail: Only verified URLs returned by live Google Search grounding appear in the Retrieved Sources panel. Always verify primary peer-reviewed articles and official USP/ICH/EPA texts directly.'}
        </span>
      </div>

      {/* Query Panel */}
      <form
        onSubmit={handleSubmit}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-4"
      >
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center text-xs">
          <div className="md:col-span-5">
            <label className="block text-slate-500 mb-1">Analytical Domain</label>
            <select
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              className="w-full px-2.5 py-1.5 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
            >
              {RESEARCH_TOPICS.map((tp) => (
                <option key={tp} value={tp}>
                  {tp}
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-7 flex flex-wrap items-center gap-4 pt-4">
            <label className="inline-flex items-center gap-2 text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={useWebSearch}
                onChange={(e) => setUseWebSearch(e.target.checked)}
                className="accent-blue-700"
              />
              <Globe className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400" />
              <span>Enable Live Google Search Grounding</span>
            </label>
            <label className="inline-flex items-center gap-2 text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={aiDataAuthorized}
                onChange={(e) => onToggleAiDataAuthorized(e.target.checked)}
                className="accent-blue-700"
              />
              <span>Authorize External AI Query</span>
            </label>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={
              isAr
                ? 'اكتب سؤالك العلمي في الكروماتوغرافيا أو الطيفية أو معايير التحقق...'
                : 'Ask a scientific question on chromatography, spectroscopy, method validation, or sample prep...'
            }
            className="flex-1 px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
          />
          <button
            type="submit"
            disabled={loading || !query.trim()}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-md whitespace-nowrap"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
            {isAr ? 'بحث وتوليف علمي' : 'Search & Synthesize'}
          </button>
        </div>

        {/* Starter Prompts */}
        <div className="flex flex-wrap gap-1.5">
          {SUGGESTED_QUERIES.map((sq, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => setQuery(sq)}
              className="text-start px-2.5 py-1 text-[11px] text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded hover:border-blue-400"
            >
              {sq}
            </button>
          ))}
        </div>
      </form>

      {error && (
        <div className="p-3 rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/30 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {/* Results Split: Retrieved Literature Citations vs. Scientific Synthesis */}
      {result && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
          <div className="xl:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2.5">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50 flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                Analytical Chemistry Synthesis
              </h2>
              <span className="text-[11px] font-mono text-slate-500">
                {result.groundedSearchUsed ? 'Google Search Grounded' : 'General Scientific Explanation'}
              </span>
            </div>
            <div className="text-sm text-slate-800 dark:text-slate-200 whitespace-pre-wrap leading-relaxed">
              {result.answer}
            </div>
          </div>

          <div className="xl:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-3 h-fit">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50 flex items-center gap-1.5">
              <BookOpen className="w-4 h-4 text-blue-700 dark:text-blue-400" />
              Retrieved Web Sources ({result.sources.length})
            </h2>
            <p className="text-[11px] text-slate-500">{result.citationNote}</p>

            {result.sources.length === 0 ? (
              <div className="p-3 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                No external web URLs were returned for this query. Treat the synthesis as general AI analytical chemistry explanation.
              </div>
            ) : (
              <div className="space-y-2">
                {result.sources.map((src, i) => (
                  <a
                    key={src.url}
                    href={src.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block p-2.5 rounded border border-slate-200 dark:border-slate-800 hover:border-blue-500 bg-slate-50/50 dark:bg-slate-950/50 transition-colors"
                  >
                    <div className="flex items-start justify-between gap-2 text-xs font-medium text-blue-700 dark:text-blue-400">
                      <span className="line-clamp-2">
                        [{i + 1}] {src.title}
                      </span>
                      <ExternalLink className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    </div>
                    <div className="text-[10px] font-mono text-slate-500 truncate mt-1">{src.url}</div>
                  </a>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
