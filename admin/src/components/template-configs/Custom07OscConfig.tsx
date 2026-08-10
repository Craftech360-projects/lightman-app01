import { useState } from 'react';
import {
  useConfigData, contentPicker, IdleScreenToggle, InputSourceConfig, SegmentedControl,
  LABEL_CLS, INPUT_CLS, ContentMultiUpload,
  ConfigSection, ConfigPageLayout, type ConfigPanelProps, type SectionDef,
} from './SharedConfigFields';
import { SearchableContentPicker } from '../SearchableContentPicker';
import { api } from '../../lib/api';

interface SlideshowImage {
  id: string;
  url: string;
}

interface IdleSlideshow {
  images?: SlideshowImage[];
  durationSec?: number;
  transition?: string;
  transitionMs?: number;
}

interface IdleGifBuilder {
  sourceImages?: SlideshowImage[];
  delayMs?: number;
  generatedUrl?: string;
  generatedAt?: string;
  /** Snapshot of the source image URLs the last generation was produced from. */
  generatedFromUrls?: string[];
  /** Snapshot of delayMs the last generation was produced from. */
  generatedFromDelayMs?: number;
}

const SECTIONS: SectionDef[] = [
  { id: 'input', title: 'Input Source', color: '#d97706' },
  { id: 'content', title: 'Content', color: '#c2185b' },
  { id: 'idle', title: 'Idle Screen', color: '#0891b2' },
];

const IDLE_MODE_OPTIONS = [
  { value: 'image', label: 'Single Image' },
  { value: 'slideshow', label: 'Slideshow' },
  { value: 'video-loop', label: 'Video Loop' },
  { value: 'gif', label: 'GIF' },
];

const DEFAULT_GIF_DELAY_MS = 800;

const TRANSITION_OPTIONS = [
  { value: 'fade', label: 'Fade (cross-fade)' },
  { value: 'dissolve', label: 'Dissolve (out, then in)' },
  { value: 'cut', label: 'Cut (instant)' },
  { value: 'slide-left', label: 'Slide Left' },
  { value: 'slide-right', label: 'Slide Right' },
];

function genId(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  return `s-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function Custom07OscConfig({ config, onChange, siteId }: ConfigPanelProps) {
  const { images, videos } = useConfigData(siteId);
  const set = (key: string, value: unknown) => onChange({ ...config, [key]: value });

  const idleMode = (config.idleMode as string) || 'image';
  const slideshow: IdleSlideshow = (config.idleSlideshow as IdleSlideshow) || {};
  const slides: SlideshowImage[] = Array.isArray(slideshow.images) ? slideshow.images : [];

  const setSlideshow = (patch: Partial<IdleSlideshow>) =>
    set('idleSlideshow', { ...slideshow, ...patch });
  const setSlides = (next: SlideshowImage[]) => setSlideshow({ images: next });

  const addSlide = () => setSlides([...slides, { id: genId(), url: '' }]);
  const updateSlide = (index: number, url: string) =>
    setSlides(slides.map((s, i) => (i === index ? { ...s, url } : s)));
  const removeSlide = (index: number) => setSlides(slides.filter((_, i) => i !== index));
  const moveSlide = (from: number, to: number) => {
    if (to < 0 || to >= slides.length) return;
    const next = [...slides];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    setSlides(next);
  };

  const idleVideoLoopUrl = (config.idleVideoLoopUrl as string) || '';

  const idleGif: IdleGifBuilder = (config.idleGif as IdleGifBuilder) || {};
  const gifSourceImages: SlideshowImage[] = Array.isArray(idleGif.sourceImages) ? idleGif.sourceImages : [];
  const gifDelayMs = idleGif.delayMs ?? DEFAULT_GIF_DELAY_MS;

  const setIdleGif = (patch: Partial<IdleGifBuilder>) =>
    set('idleGif', { ...idleGif, ...patch });

  const addGifImage = () => setIdleGif({ sourceImages: [...gifSourceImages, { id: genId(), url: '' }] });
  // Regenerates the row id (not just the url) so a manually re-picked row can't keep
  // a stale id from a previous selection (e.g. an uploaded content id) — see
  // resolveGifImageContentId, which trusts `id` first and would otherwise silently
  // resolve to the old image while the UI shows the newly picked one.
  const updateGifImage = (index: number, url: string) =>
    setIdleGif({ sourceImages: gifSourceImages.map((s, i) => (i === index ? { id: genId(), url } : s)) });
  const removeGifImage = (index: number) =>
    setIdleGif({ sourceImages: gifSourceImages.filter((_, i) => i !== index) });
  const moveGifImage = (from: number, to: number) => {
    if (to < 0 || to >= gifSourceImages.length) return;
    const next = [...gifSourceImages];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    setIdleGif({ sourceImages: next });
  };
  // `images` comes from a React Query cache that ContentMultiUpload invalidates but
  // does not synchronously refetch before calling back — so newly uploaded ids won't
  // resolve via images.find() yet. Store the real content id (not url) so the entry
  // resolves itself once the cache updates, the same pattern App06BrowserConfig uses
  // for _selectedContentIds. resolveGifImageUrl() does the lookup wherever a URL is needed.
  const addUploadedGifImages = (contentIds: string[]) => {
    const newImages = contentIds.map((id) => ({ id, url: '' }));
    if (newImages.length) setIdleGif({ sourceImages: [...gifSourceImages, ...newImages] });
  };
  const resolveGifImageUrl = (s: SlideshowImage) =>
    s.url || images.find((img) => img.id === s.id)?.url || '';
  // Resolves the underlying content id for a source image: uploaded entries store
  // the real content id directly (see addUploadedGifImages); manually-picked entries
  // (via SearchableContentPicker) store a synthetic row id and a real url, so those
  // are matched by url against the live content cache instead.
  const resolveGifImageContentId = (s: SlideshowImage) =>
    images.find((img) => img.id === s.id)?.id || images.find((img) => img.url === s.url)?.id;

  const gifResolvedUrls = gifSourceImages.map(resolveGifImageUrl);
  const filledGifImages = gifResolvedUrls.filter((url) => !!url).length;

  const [gifGenerating, setGifGenerating] = useState(false);
  const [gifError, setGifError] = useState('');

  // Compares the current builder state against the snapshot the last
  // generation was produced from, to prompt "regenerate" after edits (images or timing).
  const gifStaleSinceGeneration = !!idleGif.generatedUrl && (
    idleGif.generatedAt === undefined ||
    JSON.stringify(gifResolvedUrls) !== JSON.stringify(idleGif.generatedFromUrls || []) ||
    gifDelayMs !== idleGif.generatedFromDelayMs
  );

  const generateGif = async () => {
    const urls = gifResolvedUrls.filter((url) => !!url);
    if (urls.length < 2 || !siteId) return;
    const imageIds = gifSourceImages
      .map(resolveGifImageContentId)
      .filter((id): id is string => !!id);
    if (imageIds.length < 2) {
      setGifError('Selected images must be uploaded content, not external URLs.');
      return;
    }
    setGifGenerating(true);
    setGifError('');
    try {
      const result = await api.post<{ url: string }>('/content/generate-gif', {
        site_id: siteId,
        image_ids: imageIds,
        delay_ms: gifDelayMs,
      });
      // Single combined onChange: `onChange` in the parent (AppEditorPage) is a raw,
      // non-merging state setter, so two sequential onChange(...) calls in the same
      // tick would each spread the same stale `config` and the second would clobber
      // the first's patch. Must write idleGif and idleGifUrl in one call.
      onChange({
        ...config,
        idleGif: {
          ...idleGif,
          generatedUrl: result.url,
          generatedAt: new Date().toISOString(),
          generatedFromUrls: urls,
          generatedFromDelayMs: gifDelayMs,
        },
        idleGifUrl: result.url,
      });
    } catch (err) {
      setGifError(err instanceof Error ? err.message : 'Failed to generate GIF');
    } finally {
      setGifGenerating(false);
    }
  };

  const filledSlides = slides.filter((s) => s.url).length;

  return (
    <ConfigPageLayout sections={SECTIONS}>

      {/* Input Source */}
      <ConfigSection id="input" title="Input Source" accentColor="#d97706"
        description="Choose how this app receives trigger signals — via COM (serial) or OSC (Open Sound Control)">
        <InputSourceConfig config={config} onChange={onChange} />
      </ConfigSection>

      {/* Content */}
      <ConfigSection id="content" title="Content" accentColor="#c2185b"
        description="Video to play on trigger, and what shows while idle">
        <div className="space-y-4">
          {contentPicker('videoUrl', 'Trigger Video', videos, 'Select video...', config, onChange, siteId, 'video/*')}

          <div className="pt-2 border-t border-surface-100 space-y-4">
            <SegmentedControl
              label="Idle Content"
              value={idleMode}
              options={IDLE_MODE_OPTIONS}
              onChange={(v) => set('idleMode', v)}
            />

            {idleMode === 'image' && (
              contentPicker('idleImageUrl', 'Idle Image', images, 'Select idle image...', config, onChange, siteId, 'image/*')
            )}

            {idleMode === 'video-loop' && (
              <div className="space-y-3">
                {contentPicker('idleVideoLoopUrl', 'Idle Video Loop', videos, 'Select video...', config, onChange, siteId, 'video/*')}
                <p className="text-xs text-surface-500 bg-surface-50 border border-surface-100 rounded-lg px-3 py-2 leading-relaxed">
                  Upload a short MP4 to loop on the idle screen. It plays muted in a continuous loop until a trigger starts the main video.
                </p>
              </div>
            )}

            {idleMode === 'gif' && (
              <div className="space-y-3">
                {gifSourceImages.length === 0 && (
                  <div className="px-4 py-8 text-center text-sm text-surface-400 border border-dashed border-surface-200 rounded-xl">
                    No images yet. Add at least 2 images to build a GIF.
                  </div>
                )}

                {gifSourceImages.map((s, idx) => (
                  <div key={s.id || idx} className="flex items-start gap-3 p-3 rounded-xl border border-surface-200 bg-surface-50/60">
                    <div className="flex flex-col gap-1 pt-1 shrink-0">
                      <button type="button" onClick={() => moveGifImage(idx, idx - 1)} disabled={idx === 0}
                        className="text-surface-400 hover:text-surface-600 disabled:opacity-30 text-xs leading-none" title="Move up">▲</button>
                      <span className="text-xs text-surface-400 text-center">{idx + 1}</span>
                      <button type="button" onClick={() => moveGifImage(idx, idx + 1)} disabled={idx === gifSourceImages.length - 1}
                        className="text-surface-400 hover:text-surface-600 disabled:opacity-30 text-xs leading-none" title="Move down">▼</button>
                    </div>

                    <div className="flex-1 min-w-0">
                      <SearchableContentPicker
                        label=""
                        value={resolveGifImageUrl(s)}
                        onChange={(url) => updateGifImage(idx, url)}
                        items={images}
                        placeholder="Select image..."
                      />
                    </div>

                    <button type="button" onClick={() => removeGifImage(idx)}
                      className="p-1.5 mt-1 text-surface-400 hover:text-red-500 transition-colors shrink-0" title="Remove image">
                      <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M18 6L6 18M6 6l12 12" /></svg>
                    </button>
                  </div>
                ))}

                <div className="flex items-center gap-3">
                  <button type="button" onClick={addGifImage}
                    className="h-9 px-4 rounded-xl border border-surface-300 text-sm font-medium text-surface-600 hover:bg-surface-50 inline-flex items-center gap-1.5">
                    <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 5v14M5 12h14" /></svg>
                    Add Image
                  </button>
                  <ContentMultiUpload siteId={siteId} accept="image/*" onUploaded={addUploadedGifImages} />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                  <div>
                    <label className={LABEL_CLS}>Ms per Frame</label>
                    <input
                      type="number"
                      value={gifDelayMs}
                      onChange={(e) => setIdleGif({ delayMs: Math.max(100, Math.min(10000, Number(e.target.value) || DEFAULT_GIF_DELAY_MS)) })}
                      min={100}
                      max={10000}
                      className={INPUT_CLS}
                      title="How long each frame is held before advancing, in milliseconds"
                    />
                  </div>
                </div>

                {filledGifImages < 2 && (
                  <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 leading-relaxed">
                    Add at least 2 images to enable GIF generation.
                  </p>
                )}

                <button
                  type="button"
                  disabled={filledGifImages < 2 || gifGenerating}
                  onClick={generateGif}
                  className="h-10 px-4 rounded-xl bg-primary-600 text-white text-sm font-semibold hover:bg-primary-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                >
                  {gifGenerating ? 'Generating…' : 'Generate GIF'}
                </button>

                {gifError && (
                  <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2 leading-relaxed">{gifError}</p>
                )}

                {idleGif.generatedUrl && (
                  <div className="space-y-2">
                    {gifStaleSinceGeneration && (
                      <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 leading-relaxed">
                        Images or timing changed since the last generation — click &quot;Generate GIF&quot; again to update the preview below.
                      </p>
                    )}
                    <label className={LABEL_CLS}>Preview</label>
                    <img src={idleGif.generatedUrl} alt="Generated GIF preview" className="max-w-full max-h-64 rounded-xl border border-surface-200" />
                  </div>
                )}
              </div>
            )}

            {idleMode === 'slideshow' && (
              <div className="space-y-3">
                {slides.length === 0 && (
                  <div className="px-4 py-8 text-center text-sm text-surface-400 border border-dashed border-surface-200 rounded-xl">
                    No images yet. Click &quot;Add Image&quot; to build the idle slideshow.
                  </div>
                )}

                {slides.map((s, idx) => (
                  <div key={s.id || idx} className="flex items-start gap-3 p-3 rounded-xl border border-surface-200 bg-surface-50/60">
                    <div className="flex flex-col gap-1 pt-1 shrink-0">
                      <button type="button" onClick={() => moveSlide(idx, idx - 1)} disabled={idx === 0}
                        className="text-surface-400 hover:text-surface-600 disabled:opacity-30 text-xs leading-none" title="Move up">▲</button>
                      <span className="text-xs text-surface-400 text-center">{idx + 1}</span>
                      <button type="button" onClick={() => moveSlide(idx, idx + 1)} disabled={idx === slides.length - 1}
                        className="text-surface-400 hover:text-surface-600 disabled:opacity-30 text-xs leading-none" title="Move down">▼</button>
                    </div>

                    <div className="flex-1 min-w-0">
                      <SearchableContentPicker
                        label=""
                        value={s.url || ''}
                        onChange={(url) => updateSlide(idx, url)}
                        items={images}
                        placeholder="Select image..."
                      />
                    </div>

                    <button type="button" onClick={() => removeSlide(idx)}
                      className="p-1.5 mt-1 text-surface-400 hover:text-red-500 transition-colors shrink-0" title="Remove image">
                      <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M18 6L6 18M6 6l12 12" /></svg>
                    </button>
                  </div>
                ))}

                <button type="button" onClick={addSlide}
                  className="h-9 px-4 rounded-xl border border-surface-300 text-sm font-medium text-surface-600 hover:bg-surface-50 inline-flex items-center gap-1.5">
                  <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 5v14M5 12h14" /></svg>
                  Add Image
                </button>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                  <div>
                    <label className={LABEL_CLS}>Seconds per Image</label>
                    <input
                      type="number"
                      value={slideshow.durationSec ?? 8}
                      onChange={(e) => setSlideshow({ durationSec: Math.max(1, Number(e.target.value) || 1) })}
                      min={1}
                      max={300}
                      className={INPUT_CLS}
                      title="How long each image is held before advancing"
                    />
                  </div>
                  <div>
                    <label className={LABEL_CLS}>Transition</label>
                    <select
                      value={slideshow.transition || 'fade'}
                      onChange={(e) => setSlideshow({ transition: e.target.value })}
                      className={INPUT_CLS}
                    >
                      {TRANSITION_OPTIONS.map((o) => (<option key={o.value} value={o.value}>{o.label}</option>))}
                    </select>
                  </div>
                </div>

                {filledSlides < 2 && (
                  <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 leading-relaxed">
                    {filledSlides === 1
                      ? 'Only one image selected — it will be shown as a static idle image, with no cycling. Add another to start the slideshow.'
                      : 'No images selected yet — the app will fall back to the Idle Image, then the attract screen below.'}
                  </p>
                )}

                {filledSlides >= 2 && (
                  <p className="text-xs text-surface-500 bg-surface-50 border border-surface-100 rounded-lg px-3 py-2 leading-relaxed">
                    {filledSlides} images cycle every {slideshow.durationSec ?? 8}s while idle. A trigger stops the
                    slideshow and plays the video; when it ends, the slideshow restarts from the first image.
                  </p>
                )}
              </div>
            )}
          </div>
        </div>
      </ConfigSection>

      {/* Idle Screen */}
      <ConfigSection id="idle" title="Idle Screen" accentColor="#0891b2"
        description="Fallback attract screen when no idle image or slideshow is set">
        <IdleScreenToggle config={config} onChange={onChange} images={images} videos={videos} siteId={siteId} />
      </ConfigSection>

    </ConfigPageLayout>
  );
}
