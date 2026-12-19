import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  Search,
  Download,
  Printer,
  ShieldCheck,
  ArrowRight,
  ChevronRight,
  Lock,
} from 'lucide-react';
import {
  DOCUMENTATION_CHAPTERS,
  DocLang,
  DocSection,
  buildChapterMarkdown,
} from '../data/documentation';

interface DocumentationScreenProps {
  onOpenFeature?: (chapterId: string) => void;
}

export const DocumentationScreen: React.FC<DocumentationScreenProps> = ({ onOpenFeature }) => {
  const [lang, setLang] = useState<DocLang>('hi');
  const [activeId, setActiveId] = useState<string>('studio-tts');
  const [searchQuery, setSearchQuery] = useState<string>('');

  const chapters = DOCUMENTATION_CHAPTERS[lang];

  const filteredChapters = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return chapters;
    return chapters.filter((ch) => {
      const hay = [
        ch.number,
        ch.title,
        ch.category,
        ch.subtitle,
        ch.overview,
        ...ch.workflowSteps.map((s) => `${s.title} ${s.summary}`),
        ...ch.techMatrix.map((t) => `${t.capability} ${t.howItWorks}`),
        ...(ch.plannedTopics || []),
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [chapters, searchQuery]);

  const activeChapter: DocSection =
    chapters.find((c) => c.id === activeId) || chapters[0];

  const handleDownloadMarkdown = () => {
    const md = buildChapterMarkdown(activeChapter, lang);
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `voxtube-docs-${activeChapter.number}-${activeChapter.id}-${lang}.md`;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  };

  const handlePrintGuide = () => {
    window.print();
  };

  return (
    <div className="max-w-6xl mx-auto">
      {/* Top Documentation Intro Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800 pb-5 mb-8">
        <div>
          <p className="text-xs font-medium text-slate-400">
            {lang === 'hi'
              ? 'पब्लिक प्रोडक्ट डॉक्यूमेंटेशन · सुरक्षित गाइड पूर्वावलोकन (फ़ीचर 01)'
              : 'Public Product Documentation · Safe Architecture & User Guide Preview (Feature 01)'}
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold text-white tracking-tight mt-1 text-balance">
            {lang === 'hi'
              ? 'सिस्टम कैसे काम करता है — यूज़र व आर्किटेक्चर डॉक्यूमेंटेशन'
              : 'How VoxTube Works — User & System Guide'}
          </h1>
        </div>

        {/* Language Segmented Control */}
        <div className="flex items-center gap-1 bg-slate-900 border border-slate-800 p-1 rounded-xl shrink-0 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setLang('hi')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition whitespace-nowrap shrink-0 ${
              lang === 'hi'
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            हिन्दी / Hinglish
          </button>
          <button
            type="button"
            onClick={() => setLang('en')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition whitespace-nowrap shrink-0 ${
              lang === 'en'
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            English
          </button>
        </div>
      </div>

      {/* 2-Column Documentation Workspace (Sidebar + Main Article) */}
      <div className="grid grid-cols-1 lg:grid-cols-[270px_minmax(0,1fr)] gap-8 items-start">
        {/* Sidebar Navigation */}
        <aside className="space-y-4 lg:sticky lg:top-24">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={lang === 'hi' ? 'गाइड में खोजें...' : 'Search documentation...'}
              aria-label="Search documentation chapters"
              className="w-full bg-slate-900 border border-slate-800 rounded-xl pl-8 pr-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-indigo-500"
            />
          </div>

          <nav aria-label="Documentation chapters" className="space-y-1">
            {filteredChapters.length === 0 ? (
              <div className="px-3 py-4 text-xs text-slate-500 border border-slate-800 rounded-xl">
                {lang === 'hi'
                  ? 'इस खोज से जुड़ा कोई अध्याय नहीं मिला।'
                  : 'No documentation chapter matched your search.'}
              </div>
            ) : (
              filteredChapters.map((ch) => {
                const isSelected = ch.id === activeChapter.id;
                return (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => setActiveId(ch.id)}
                    className={`w-full text-left px-3.5 py-2.5 rounded-xl border transition flex items-start justify-between gap-2 ${
                      isSelected
                        ? 'bg-slate-900 border-indigo-500/60 text-white'
                        : 'bg-transparent border-transparent hover:bg-slate-900/60 hover:border-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-[11px] font-mono tabular-nums text-slate-500">
                        <span>{ch.number}</span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {ch.status === 'ready'
                            ? lang === 'hi'
                              ? 'तैयार गाइड'
                              : 'Complete'
                            : lang === 'hi'
                            ? 'प्रस्तावित रूपरेखा'
                            : 'Planned'}
                        </span>
                      </div>
                      <p className="text-xs font-semibold mt-0.5 leading-snug">
                        {ch.title}
                      </p>
                    </div>
                    <ChevronRight
                      className={`w-3.5 h-3.5 shrink-0 mt-1 transition-transform ${
                        isSelected ? 'text-indigo-400 translate-x-0.5' : 'text-slate-600'
                      }`}
                    />
                  </button>
                );
              })
            )}
          </nav>

          {/* Privacy Guarantee Summary (Quiet Hairline Block) */}
          <div className="border border-slate-800 bg-slate-900/40 rounded-xl p-4 space-y-2 text-xs">
            <div className="flex items-center gap-2 font-semibold text-emerald-300">
              <Lock className="w-3.5 h-3.5 shrink-0" />
              <span>
                {lang === 'hi' ? 'सुरक्षा-प्रथम डॉक्यूमेंटेशन' : 'Security-Safe Documentation'}
              </span>
            </div>
            <p className="text-slate-400 leading-relaxed text-[11px]">
              {lang === 'hi'
                ? 'यह गाइड केवल कार्यप्रणाली और उपयोग समझाती है। कोई भी प्राइवेट API कुंजी, बैकएंड रूट, या सर्वर सीक्रेट यहाँ प्रदर्शित नहीं किया गया है।'
                : 'This guide explains user workflows and high-level capabilities without exposing private keys, backend endpoints, or server internals.'}
            </p>
          </div>
        </aside>

        {/* Main Article Surface (Single-Elevation Depth) */}
        <article className="bg-slate-900/50 border border-slate-800 rounded-2xl p-6 sm:p-8 space-y-8">
          {/* Article Header */}
          <header className="space-y-4 border-b border-slate-800 pb-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs text-slate-400 font-mono tabular-nums">
                <span>Chapter {activeChapter.number}</span>
                <span aria-hidden="true">·</span>
                <span>{activeChapter.category}</span>
                <span aria-hidden="true">·</span>
                <span>{activeChapter.readTime}</span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleDownloadMarkdown}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-medium transition whitespace-nowrap shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{lang === 'hi' ? '.MD डाउनलोड करें' : 'Download .MD'}</span>
                </button>
                <button
                  type="button"
                  onClick={handlePrintGuide}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-medium transition whitespace-nowrap shrink-0"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>{lang === 'hi' ? 'प्रिंट / PDF' : 'Print / PDF'}</span>
                </button>
                {onOpenFeature && (
                  <button
                    type="button"
                    onClick={() => onOpenFeature(activeChapter.id)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition whitespace-nowrap shrink-0"
                  >
                    <span>{lang === 'hi' ? 'टूल खोलें' : 'Open Feature'}</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            <h2 className="text-xl sm:text-2xl font-bold text-white tracking-tight text-balance">
              {activeChapter.number}. {activeChapter.title}
            </h2>
            <p className="text-sm text-slate-300 leading-relaxed max-w-3xl">
              {activeChapter.subtitle}
            </p>
          </header>

          {activeChapter.status === 'ready' ? (
            <>
              {/* 1. Overview */}
              <section className="space-y-2.5 max-w-3xl">
                <h3 className="text-base font-semibold text-white">
                  {lang === 'hi' ? 'यह फ़ीचर क्या करता है (Overview)' : 'Overview'}
                </h3>
                <p className="text-sm text-slate-300 leading-7">
                  {activeChapter.overview}
                </p>
              </section>

              <hr className="border-slate-800" />

              {/* 2. How It Works Workflow */}
              <section className="space-y-5">
                <div className="space-y-1">
                  <h3 className="text-base font-semibold text-white">
                    {lang === 'hi'
                      ? 'सिस्टम अंदर से कैसे काम करता है (Safe Architecture Flow)'
                      : 'How It Works (Safe End-to-End Flow)'}
                  </h3>
                  <p className="text-xs text-slate-400">
                    {lang === 'hi'
                      ? 'स्क्रिप्ट से लेकर साफ़ व कोमल ऑडियो बनने तक के 5 सुरक्षित चरण।'
                      : 'Five transparent stages from script preparation to mastered local export.'}
                  </p>
                </div>

                <ol className="space-y-5 max-w-3xl">
                  {activeChapter.workflowSteps.map((step) => (
                    <li
                      key={step.stepNumber}
                      className="grid grid-cols-[36px_minmax(0,1fr)] gap-4 items-start"
                    >
                      <span className="w-9 h-9 rounded-lg bg-slate-950 border border-slate-800 text-indigo-300 font-mono tabular-nums text-xs font-bold flex items-center justify-center">
                        {step.stepNumber}
                      </span>
                      <div className="space-y-1">
                        <h4 className="text-sm font-semibold text-white">{step.title}</h4>
                        <p className="text-sm text-slate-300 leading-relaxed">{step.summary}</p>
                        <p className="text-xs text-slate-400 pt-0.5">
                          <span className="text-slate-500">
                            {lang === 'hi' ? 'सक्रिय नियंत्रण:' : 'Active Control:'}
                          </span>{' '}
                          <span className="text-indigo-300">{step.userControl}</span>
                        </p>
                      </div>
                    </li>
                  ))}
                </ol>
              </section>

              <hr className="border-slate-800" />

              {/* 3. Technology & Privacy Summary Table */}
              <section className="space-y-3">
                <div className="space-y-1">
                  <h3 className="text-base font-semibold text-white">
                    {lang === 'hi'
                      ? 'किस तकनीक का उपयोग हो रहा है (Technology & Privacy Matrix)'
                      : 'What Technology Is Used (High-Level Matrix)'}
                  </h3>
                  <p className="text-xs text-slate-400">
                    {lang === 'hi'
                      ? 'सिर्फ़ यूज़र-स्तरीय कार्यप्रणाली—कोई भी संवेदनशील सर्वर जानकारी शामिल नहीं।'
                      : 'Public-safe breakdown of user capabilities and privacy boundaries.'}
                  </p>
                </div>

                <div className="overflow-x-auto border border-slate-800 rounded-xl">
                  <table className="w-full text-left border-collapse text-xs sm:text-sm">
                    <thead>
                      <tr className="bg-slate-950 border-b border-slate-800 text-slate-400 text-xs">
                        <th className="py-3 px-4 font-semibold">
                          {lang === 'hi' ? 'क्षमता' : 'Capability'}
                        </th>
                        <th className="py-3 px-4 font-semibold">
                          {lang === 'hi' ? 'कार्यप्रणाली' : 'How It Works'}
                        </th>
                        <th className="py-3 px-4 font-semibold">
                          {lang === 'hi' ? 'सुरक्षा व प्राइवेसी दायरा' : 'Privacy Scope'}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/80">
                      {activeChapter.techMatrix.map((row) => (
                        <tr key={row.capability} className="hover:bg-slate-950/40 transition-colors">
                          <td className="py-3 px-4 font-medium text-white">{row.capability}</td>
                          <td className="py-3 px-4 text-slate-300">{row.howItWorks}</td>
                          <td className="py-3 px-4 text-emerald-300">{row.privacyScope}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              <hr className="border-slate-800" />

              {/* 4. User How-To Guide */}
              <section className="space-y-3 max-w-3xl">
                <h3 className="text-base font-semibold text-white">
                  {lang === 'hi'
                    ? 'यूज़र इसे कैसे इस्तेमाल करें (Step-by-Step Guide)'
                    : 'How to Use This Feature (Step-by-Step)'}
                </h3>
                <ol className="space-y-2.5 text-sm text-slate-300">
                  {activeChapter.quickUsageSteps.map((line, i) => (
                    <li key={i} className="flex items-start gap-3">
                      <span className="font-mono tabular-nums text-xs text-indigo-400 font-semibold mt-1">
                        {String(i + 1).padStart(2, '0')}.
                      </span>
                      <span className="leading-relaxed">{line}</span>
                    </li>
                  ))}
                </ol>
              </section>

              <hr className="border-slate-800" />

              {/* 5. Security Boundaries */}
              <section className="space-y-3 max-w-3xl">
                <h3 className="text-base font-semibold text-white flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-400" />
                  <span>
                    {lang === 'hi'
                      ? 'सुरक्षा और गोपनीयता गारंटी (Public Trust Policy)'
                      : 'Security & Privacy Guarantees'}
                  </span>
                </h3>
                <ul className="space-y-2 text-sm text-slate-300 list-disc pl-5">
                  {activeChapter.securityBoundaries.map((rule, idx) => (
                    <li key={idx} className="leading-relaxed">
                      {rule}
                    </li>
                  ))}
                </ul>
              </section>
            </>
          ) : (
            /* Planned Outline View for Upcoming Chapters */
            <section className="space-y-5 max-w-3xl">
              <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-5 space-y-3">
                <div className="flex items-center gap-2 text-indigo-300 text-xs font-semibold">
                  <BookOpen className="w-4 h-4" />
                  <span>
                    {lang === 'hi'
                      ? 'प्रस्तावित अध्याय रूपरेखा (आपके अनुमोदन के बाद पूरा लिखा जाएगा)'
                      : 'Planned Chapter Outline (Ready to Expand Upon Approval)'}
                  </span>
                </div>
                <p className="text-sm text-slate-300 leading-relaxed">
                  {activeChapter.overview}
                </p>
                {activeChapter.plannedTopics && activeChapter.plannedTopics.length > 0 && (
                  <div className="pt-2 border-t border-slate-800 space-y-2">
                    <p className="text-xs font-semibold text-slate-400">
                      {lang === 'hi' ? 'इस अध्याय में शामिल बिंदु:' : 'Topics to be documented:'}
                    </p>
                    <ul className="space-y-1.5 text-sm text-slate-300 list-disc pl-5">
                      {activeChapter.plannedTopics.map((topic, idx) => (
                        <li key={idx}>{topic}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => setActiveId('studio-tts')}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-semibold transition"
              >
                <span>
                  {lang === 'hi'
                    ? 'अध्याय 01 (तैयार गाइड) देखें'
                    : 'View Completed Chapter 01'}
                </span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </section>
          )}
        </article>
      </div>
    </div>
  );
};
