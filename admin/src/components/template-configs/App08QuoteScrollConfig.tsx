import {
  useFieldHelpers, LABEL_CLS, INPUT_CLS,
  ConfigSection, ConfigPageLayout, type ConfigPanelProps, type SectionDef,
} from './SharedConfigFields';

interface QuoteItem {
  id: string;
  quote: string;
  author: string;
}

const SECTIONS: SectionDef[] = [
  { id: 'quotes', title: 'Quotes', color: '#c2185b' },
  { id: 'playback', title: 'Scroll & Search', color: '#ea580c' },
  { id: 'appearance', title: 'Appearance', color: '#7c3aed' },
];

function genId(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  return `q-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function ColorField({ label, value, fallback, onChange }: {
  label: string;
  value: string;
  fallback: string;
  onChange: (v: string) => void;
}) {
  const current = value || fallback;
  return (
    <div>
      <label className={LABEL_CLS}>{label}</label>
      <div className="flex items-center gap-2">
        <input
          type="color"
          value={current}
          onChange={(e) => onChange(e.target.value)}
          className="h-10 w-10 rounded-xl border border-surface-200 cursor-pointer p-0.5"
        />
        <input
          type="text"
          value={current}
          onChange={(e) => onChange(e.target.value)}
          className={`${INPUT_CLS} max-w-[130px] font-mono`}
        />
      </div>
    </div>
  );
}

export function App08QuoteScrollConfig({ config, onChange }: ConfigPanelProps) {
  const { numberField, checkboxField, note } = useFieldHelpers(config, onChange);
  const set = (key: string, value: unknown) => onChange({ ...config, [key]: value });

  const quotes: QuoteItem[] = Array.isArray(config.quotes) ? (config.quotes as QuoteItem[]) : [];

  const setQuotes = (next: QuoteItem[]) => set('quotes', next);

  const addQuote = () => {
    setQuotes([...quotes, { id: genId(), quote: '', author: '' }]);
  };

  const updateQuote = (index: number, field: 'quote' | 'author', value: string) => {
    setQuotes(quotes.map((q, i) => (i === index ? { ...q, [field]: value } : q)));
  };

  const removeQuote = (index: number) => {
    setQuotes(quotes.filter((_, i) => i !== index));
  };

  const moveQuote = (from: number, to: number) => {
    if (to < 0 || to >= quotes.length) return;
    const next = [...quotes];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    setQuotes(next);
  };

  return (
    <ConfigPageLayout sections={SECTIONS}>

      {/* Quotes */}
      <ConfigSection id="quotes" title="Quotes" accentColor="#c2185b"
        description="Each quote scrolls up the screen, one after another">
        <div className="space-y-3">
          {quotes.length === 0 && (
            <div className="px-4 py-8 text-center text-sm text-surface-400 border border-dashed border-surface-200 rounded-xl">
              No quotes yet. Click &quot;Add Quote&quot; to create the first one.
            </div>
          )}

          {quotes.map((q, idx) => (
            <div key={q.id || idx} className="flex items-start gap-3 p-3 rounded-xl border border-surface-200 bg-surface-50/60">
              <div className="flex flex-col gap-1 pt-1 shrink-0">
                <button type="button" onClick={() => moveQuote(idx, idx - 1)} disabled={idx === 0}
                  className="text-surface-400 hover:text-surface-600 disabled:opacity-30 text-xs leading-none" title="Move up">▲</button>
                <span className="text-xs text-surface-400 text-center">{idx + 1}</span>
                <button type="button" onClick={() => moveQuote(idx, idx + 1)} disabled={idx === quotes.length - 1}
                  className="text-surface-400 hover:text-surface-600 disabled:opacity-30 text-xs leading-none" title="Move down">▼</button>
              </div>
              <div className="flex-1 min-w-0 space-y-2">
                <textarea
                  value={q.quote}
                  onChange={(e) => updateQuote(idx, 'quote', e.target.value)}
                  placeholder="Quote text…"
                  rows={2}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-surface-200 bg-white text-sm text-surface-800 placeholder:text-surface-400 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-400 transition-all resize-y"
                />
                <input
                  type="text"
                  value={q.author}
                  onChange={(e) => updateQuote(idx, 'author', e.target.value)}
                  placeholder="Author"
                  className={INPUT_CLS}
                />
              </div>
              <button type="button" onClick={() => removeQuote(idx)}
                className="p-1.5 mt-1 text-surface-400 hover:text-red-500 transition-colors shrink-0" title="Remove quote">
                <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M18 6L6 18M6 6l12 12" /></svg>
              </button>
            </div>
          ))}

          <button type="button" onClick={addQuote}
            className="h-9 px-4 rounded-xl border border-surface-300 text-sm font-medium text-surface-600 hover:bg-surface-50 inline-flex items-center gap-1.5">
            <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 5v14M5 12h14" /></svg>
            Add Quote
          </button>

          {quotes.length > 0 && (
            <p className="text-sm text-surface-400">{quotes.length} quote{quotes.length === 1 ? '' : 's'}</p>
          )}
        </div>
      </ConfigSection>

      {/* Scroll & Search */}
      <ConfigSection id="playback" title="Scroll & Search" accentColor="#ea580c"
        description="Scroll speed and the visitor search button">
        <div className="space-y-4">
          {numberField('scrollSpeed', 'Scroll Speed (pixels / second)', { min: 5, max: 400 })}
          <div className="space-y-1">
            {checkboxField('searchEnabled', 'Show search button (search by author or keyword)')}
            {note('When enabled, an on-screen touch keyboard lets visitors search across author names and quote text.')}
          </div>
          {!!config.searchEnabled && numberField('searchInactivityTimeout', 'Close search after inactivity (seconds)', { min: 5, max: 600 })}
        </div>
      </ConfigSection>

      {/* Appearance */}
      <ConfigSection id="appearance" title="Appearance" accentColor="#7c3aed"
        description="Colors and text size">
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <ColorField label="Background" value={config.backgroundColor as string} fallback="#0f172a"
              onChange={(v) => set('backgroundColor', v)} />
            <ColorField label="Quote Text" value={config.textColor as string} fallback="#f8fafc"
              onChange={(v) => set('textColor', v)} />
            <ColorField label="Author / Accent" value={config.accentColor as string} fallback="#c3b47d"
              onChange={(v) => set('accentColor', v)} />
          </div>
          <div className="max-w-[260px]">
            {numberField('quoteFontSizeRem', 'Quote Font Size (rem)', { min: 1, max: 8 })}
          </div>
        </div>
      </ConfigSection>

    </ConfigPageLayout>
  );
}
