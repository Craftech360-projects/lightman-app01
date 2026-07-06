import {
  useConfigData, contentPicker, LABEL_CLS, INPUT_CLS,
  ConfigSection, ConfigPageLayout, type ConfigPanelProps, type SectionDef,
} from './SharedConfigFields';
import type { Content } from '../../lib/types';
import {
  getWebglBuildSchema, knownBuildIds, type WebglField,
} from './webgl/buildSchemas';

// ==========================================
// WebGL (unity-webgl) config editor
// ==========================================
// Build selection + presentation + a per-build, schema-driven content form.
// Content values are stored under config.content and served to the running
// build by GET /api/apps/:id/webgl-content.

export function WebglConfig({ config, onChange, siteId }: ConfigPanelProps) {
  const { contentItems, videos, images } = useConfigData(siteId);

  const buildId = (config.buildId as string) || '';
  const schema = getWebglBuildSchema(buildId);
  const content = (config.content as Record<string, unknown>) ?? {};

  const set = (key: string, value: unknown) => onChange({ ...config, [key]: value });
  const setContent = (next: Record<string, unknown>) => onChange({ ...config, content: next });
  const setContentKey = (key: string, value: unknown) => setContent({ ...content, [key]: value });

  const audios = contentItems.filter((c) => c.type === 'audio');

  const sections: SectionDef[] = [
    { id: 'build', title: 'Build', color: '#2563eb' },
    { id: 'display', title: 'Display', color: '#7c3aed' },
    ...(schema?.groups ?? []).map((g, i) => ({
      id: `content-${i}`,
      title: g.title,
      color: '#c2185b',
    })),
  ];

  return (
    <ConfigPageLayout sections={sections}>

      {/* Build */}
      <ConfigSection id="build" title="Build" accentColor="#2563eb"
        description="Which hosted WebGL build to load (folder name under builds/)">
        <div className="space-y-3">
          <div>
            <label className={LABEL_CLS}>Build ID</label>
            <input
              type="text"
              list="webgl-build-ids"
              value={buildId}
              placeholder="e.g. mygame"
              onChange={(e) => set('buildId', e.target.value.trim())}
              className={`${INPUT_CLS} font-mono`}
            />
            <datalist id="webgl-build-ids">
              {knownBuildIds().map((id) => <option key={id} value={id} />)}
            </datalist>
          </div>

          {buildId && schema && (
            <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 text-[13px] text-emerald-800">
              <span className="font-semibold">{schema.title}</span>
              {schema.description ? <span className="block text-emerald-700/90 mt-0.5">{schema.description}</span> : null}
            </div>
          )}
          {buildId && !schema && (
            <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-[13px] text-amber-800">
              No content schema registered for <span className="font-mono font-semibold">{buildId}</span>.
              The build will still be hosted and shown, but there are no editable content
              fields until a schema is added in <span className="font-mono">buildSchemas.ts</span>.
            </div>
          )}
          {!buildId && (
            <p className="text-[13px] text-surface-500">
              Enter the build folder name. Registered builds:{' '}
              {knownBuildIds().length ? knownBuildIds().map((id) => (
                <button key={id} type="button" onClick={() => set('buildId', id)}
                  className="font-mono text-blue-600 hover:underline mr-2">{id}</button>
              )) : <span className="italic">none yet</span>}
            </p>
          )}
        </div>
      </ConfigSection>

      {/* Display */}
      <ConfigSection id="display" title="Display" accentColor="#7c3aed"
        description="Background shown behind the build canvas">
        <div>
          <label className={LABEL_CLS}>Background Color</label>
          <div className="flex items-center gap-2">
            <input type="color" value={(config.backgroundColor as string) || '#000000'}
              onChange={(e) => set('backgroundColor', e.target.value)}
              className="h-10 w-10 rounded-xl border border-surface-200 cursor-pointer p-0.5" />
            <input type="text" value={(config.backgroundColor as string) || '#000000'}
              onChange={(e) => set('backgroundColor', e.target.value)}
              className={`${INPUT_CLS} max-w-[130px] font-mono`} />
          </div>
        </div>
      </ConfigSection>

      {/* Per-build content groups */}
      {(schema?.groups ?? []).map((group, gi) => (
        <ConfigSection key={gi} id={`content-${gi}`} title={group.title} accentColor="#c2185b"
          description="Content served to the build at runtime">
          <div className="space-y-4">
            {group.fields.map((field) => (
              <WebglFieldInput
                key={field.key}
                field={field}
                content={content}
                setContentKey={setContentKey}
                setContent={setContent}
                siteId={siteId}
                items={{ images, videos, audios, all: contentItems }}
              />
            ))}
          </div>
        </ConfigSection>
      ))}

    </ConfigPageLayout>
  );
}

// ==========================================
// Single schema field renderer
// ==========================================

function WebglFieldInput({
  field, content, setContentKey, setContent, siteId, items,
}: {
  field: WebglField;
  content: Record<string, unknown>;
  setContentKey: (key: string, value: unknown) => void;
  setContent: (next: Record<string, unknown>) => void;
  siteId: string;
  items: { images: Content[]; videos: Content[]; audios: Content[]; all: Content[] };
}) {
  const value = content[field.key];

  // Media fields reuse the shared content picker (reads/writes content[key]).
  if (field.type === 'image' || field.type === 'video' || field.type === 'audio' || field.type === 'file') {
    const list =
      field.type === 'image' ? items.images :
      field.type === 'video' ? items.videos :
      field.type === 'audio' ? items.audios : items.all;
    const accept =
      field.type === 'image' ? 'image/*' :
      field.type === 'video' ? 'video/*' :
      field.type === 'audio' ? 'audio/*' : undefined;
    return (
      <div>
        {contentPicker(field.key, field.label, list, 'Select…', content, setContent, siteId, accept)}
        {field.help ? <p className="text-xs text-surface-400 mt-1">{field.help}</p> : null}
      </div>
    );
  }

  return (
    <div>
      <label className={LABEL_CLS}>{field.label}</label>
      {field.type === 'textarea' ? (
        <textarea
          value={(value as string) ?? ''}
          onChange={(e) => setContentKey(field.key, e.target.value)}
          rows={3}
          className={INPUT_CLS}
        />
      ) : field.type === 'number' ? (
        <input type="number"
          value={value === undefined || value === null ? '' : (value as number)}
          onChange={(e) => setContentKey(field.key, e.target.value === '' ? '' : Number(e.target.value))}
          className={INPUT_CLS}
        />
      ) : field.type === 'color' ? (
        <div className="flex items-center gap-2">
          <input type="color" value={(value as string) || '#000000'}
            onChange={(e) => setContentKey(field.key, e.target.value)}
            className="h-10 w-10 rounded-xl border border-surface-200 cursor-pointer p-0.5" />
          <input type="text" value={(value as string) || '#000000'}
            onChange={(e) => setContentKey(field.key, e.target.value)}
            className={`${INPUT_CLS} max-w-[130px] font-mono`} />
        </div>
      ) : field.type === 'boolean' ? (
        <label className="inline-flex items-center gap-2 cursor-pointer">
          <input type="checkbox" checked={Boolean(value)}
            onChange={(e) => setContentKey(field.key, e.target.checked)} />
          <span className="text-sm text-surface-600">Enabled</span>
        </label>
      ) : (
        <input type="text"
          value={(value as string) ?? ''}
          onChange={(e) => setContentKey(field.key, e.target.value)}
          className={INPUT_CLS}
        />
      )}
      {field.help ? <p className="text-xs text-surface-400 mt-1">{field.help}</p> : null}
    </div>
  );
}
