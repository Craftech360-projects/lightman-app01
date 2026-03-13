import { useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useFieldHelpers, useConfigData, contentPicker, IdleScreenToggle, INPUT_CLS, LABEL_CLS, type ConfigPanelProps } from './SharedConfigFields';
import { SearchableContentPicker } from '../SearchableContentPicker';
import { Plus, Trash2, GripVertical, Upload, Loader2, Check } from 'lucide-react';
import { useAuthStore } from '../../stores/auth';
import type { Content } from '../../lib/types';

interface ButtonEntry {
  buttonId: number;
  label: string;
  audioUrl: string;
  imageUrl?: string;
  videoUrl?: string;
}

// Inline upload for a single audio file per button
function InlineAudioUpload({ buttonId, siteId, appName, onUploaded }: {
  buttonId: number;
  siteId: string;
  appName?: string;
  onUploaded: (url: string) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [done, setDone] = useState(false);
  const token = useAuthStore((s) => s.token);
  const queryClient = useQueryClient();

  const handleFile = async (file: File) => {
    setUploading(true);
    try {
      // Auto-generate name from app name + button context + filename
      const baseName = file.name.replace(/\.[^.]+$/, '');
      const prefix = appName ? `${appName}-` : '';
      const autoName = `${prefix}btn${buttonId}-${baseName}`;

      const formData = new FormData();
      formData.append('file', file);
      formData.append('name', autoName);
      formData.append('site_id', siteId);

      const result = await new Promise<{ url: string }>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('POST', '/api/content');
        if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);
        xhr.addEventListener('load', () => {
          if (xhr.status >= 200 && xhr.status < 300) {
            const json = JSON.parse(xhr.responseText);
            resolve(json.data);
          } else {
            try {
              const json = JSON.parse(xhr.responseText);
              reject(new Error(json.error || 'Upload failed'));
            } catch {
              reject(new Error('Upload failed'));
            }
          }
        });
        xhr.addEventListener('error', () => reject(new Error('Network error')));
        xhr.send(formData);
      });

      onUploaded(result.url);
      queryClient.invalidateQueries({ queryKey: ['content', siteId] });
      setDone(true);
      setTimeout(() => setDone(false), 2000);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <div className="flex items-center gap-1.5">
      <button
        type="button"
        disabled={uploading}
        onClick={() => fileRef.current?.click()}
        className="flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-primary-600 hover:text-primary-700 border border-primary-200 rounded hover:border-primary-300 transition-colors disabled:opacity-50"
      >
        {uploading ? (
          <><Loader2 className="h-3 w-3 animate-spin" /> Uploading...</>
        ) : done ? (
          <><Check className="h-3 w-3 text-emerald-500" /> Uploaded</>
        ) : (
          <><Upload className="h-3 w-3" /> Upload</>
        )}
      </button>
      <input
        ref={fileRef}
        type="file"
        className="hidden"
        accept="audio/*"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleFile(f);
        }}
      />
    </div>
  );
}

function ButtonEditor({ buttons, contentItems, siteId, appName, onChange }: {
  buttons: ButtonEntry[];
  contentItems: Content[];
  siteId: string;
  appName?: string;
  onChange: (buttons: ButtonEntry[]) => void;
}) {
  const addButton = () => {
    const nextId = buttons.length > 0 ? Math.max(...buttons.map(b => b.buttonId)) + 1 : 1;
    onChange([...buttons, { buttonId: nextId, label: '', audioUrl: '' }]);
  };

  const removeButton = (index: number) => {
    onChange(buttons.filter((_, i) => i !== index));
  };

  const updateButton = (index: number, field: keyof ButtonEntry, value: string | number) => {
    const updated = buttons.map((b, i) => i === index ? { ...b, [field]: value } : b);
    onChange(updated);
  };

  return (
    <div>
      <label className={LABEL_CLS}>Buttons</label>
      <div className="space-y-2 max-w-lg">
        {buttons.map((btn, index) => (
          <div key={index} className="border border-surface-200 rounded-md p-3 bg-surface-50 space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <GripVertical className="h-3.5 w-3.5 text-surface-300" />
                <span className="text-xs font-medium text-surface-500">Button {btn.buttonId}</span>
              </div>
              <button
                type="button"
                onClick={() => removeButton(index)}
                className="p-1 text-surface-400 hover:text-red-500 transition-colors"
                title="Remove button"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] text-surface-400 mb-0.5">Button ID</label>
                <input
                  type="number"
                  value={btn.buttonId}
                  onChange={(e) => updateButton(index, 'buttonId', Number(e.target.value))}
                  min={1}
                  className={`${INPUT_CLS} !h-7 text-xs`}
                />
              </div>
              <div>
                <label className="block text-[11px] text-surface-400 mb-0.5">Label</label>
                <input
                  type="text"
                  value={btn.label}
                  onChange={(e) => updateButton(index, 'label', e.target.value)}
                  placeholder="e.g. Story A"
                  className={`${INPUT_CLS} !h-7 text-xs`}
                />
              </div>
            </div>
            <div>
              <div className="flex items-center justify-between mb-0.5">
                <label className="block text-[11px] text-surface-400">Audio File</label>
                <InlineAudioUpload
                  buttonId={btn.buttonId}
                  siteId={siteId}
                  appName={appName}
                  onUploaded={(url) => updateButton(index, 'audioUrl', url)}
                />
              </div>
              <SearchableContentPicker
                label=""
                value={btn.audioUrl}
                onChange={(url) => updateButton(index, 'audioUrl', url)}
                items={contentItems}
                placeholder="Select audio..."
              />
            </div>
          </div>
        ))}
        <button
          type="button"
          onClick={addButton}
          className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-primary-600 hover:text-primary-700 border border-dashed border-primary-300 rounded-md hover:border-primary-400 transition-colors w-full justify-center"
        >
          <Plus className="h-3.5 w-3.5" />
          Add Button
        </button>
      </div>
    </div>
  );
}

// Welcome message also needs inline upload
function WelcomeUpload({ siteId, contentItems, appName, config, onChange }: {
  siteId: string;
  contentItems: Content[];
  appName?: string;
  config: Record<string, unknown>;
  onChange: (config: Record<string, unknown>) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [done, setDone] = useState(false);
  const token = useAuthStore((s) => s.token);
  const queryClient = useQueryClient();

  const handleFile = async (file: File) => {
    setUploading(true);
    try {
      const baseName = file.name.replace(/\.[^.]+$/, '');
      const prefix = appName ? `${appName}-` : '';
      const autoName = `${prefix}welcome-${baseName}`;

      const formData = new FormData();
      formData.append('file', file);
      formData.append('name', autoName);
      formData.append('site_id', siteId);

      const result = await new Promise<{ url: string }>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('POST', '/api/content');
        if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);
        xhr.addEventListener('load', () => {
          if (xhr.status >= 200 && xhr.status < 300) {
            const json = JSON.parse(xhr.responseText);
            resolve(json.data);
          } else {
            try {
              const json = JSON.parse(xhr.responseText);
              reject(new Error(json.error || 'Upload failed'));
            } catch {
              reject(new Error('Upload failed'));
            }
          }
        });
        xhr.addEventListener('error', () => reject(new Error('Network error')));
        xhr.send(formData);
      });

      onChange({ ...config, welcomeMessage: result.url });
      queryClient.invalidateQueries({ queryKey: ['content', siteId] });
      setDone(true);
      setTimeout(() => setDone(false), 2000);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <div>
      <div className="flex items-center justify-between mb-1">
        <label className={LABEL_CLS + ' !mb-0'}>Welcome Message Audio (optional)</label>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileRef.current?.click()}
            className="flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-primary-600 hover:text-primary-700 border border-primary-200 rounded hover:border-primary-300 transition-colors disabled:opacity-50"
          >
            {uploading ? (
              <><Loader2 className="h-3 w-3 animate-spin" /> Uploading...</>
            ) : done ? (
              <><Check className="h-3 w-3 text-emerald-500" /> Uploaded</>
            ) : (
              <><Upload className="h-3 w-3" /> Upload</>
            )}
          </button>
          <input
            ref={fileRef}
            type="file"
            className="hidden"
            accept="audio/*"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleFile(f);
            }}
          />
        </div>
      </div>
      <SearchableContentPicker
        label=""
        value={(config.welcomeMessage as string) || ''}
        onChange={(url) => onChange({ ...config, welcomeMessage: url })}
        items={contentItems}
        placeholder="Select welcome audio..."
      />
    </div>
  );
}

const AUDIO_OUTPUT_OPTIONS = [
  { value: 'monophone', label: 'Monophone (audio via handset)' },
  { value: 'screen', label: 'Screen Speakers' },
  { value: 'directional-speaker', label: 'Directional / Shower Speaker' },
];

export function App01AudioConfig({ config, onChange, siteId }: ConfigPanelProps) {
  const { textField, numberField, selectField, checkboxField, note } = useFieldHelpers(config, onChange);
  const { contentItems, videos, images } = useConfigData(siteId);
  const audioMode = (config.mode as string) || 'single';
  const buttons = (config.buttons as ButtonEntry[]) || [];
  const appName = (config._appName as string) || '';

  return (
    <div className="space-y-3">
      {selectField('mode', 'Mode', [
        { value: 'single', label: 'Single Story (one handset = one audio)' },
        { value: 'multi', label: 'Multi-Button (physical buttons select stories)' },
      ])}
      {textField('controllerId', 'Hardware Controller ID', { placeholder: 'e.g. ESP32-001' })}
      <div className="grid grid-cols-2 gap-3 max-w-lg">
        {numberField('delay', 'Startup Delay (sec)', { min: 0, max: 10 })}
        {checkboxField('loop', 'Auto-replay when story ends')}
      </div>
      {numberField('fadeOutDuration', 'Fade Out (ms)', { min: 0, max: 5000 })}

      {/* Audio Output */}
      {selectField('audioOutput', 'Audio Output', AUDIO_OUTPUT_OPTIONS)}
      {(config.audioOutput as string) === 'directional-speaker' && note('Audio plays on overhead directional/shower speaker instead of monophone.')}

      {/* Reset Delay */}
      {numberField('resetDelay', 'Reset Delay (sec)', { min: 0, max: 60 })}
      {note('Cooldown after hangup before the next pickup triggers playback. Prevents immediate re-trigger.')}

      {audioMode === 'single' && (
        <>
          {contentPicker('audioUrl', 'Audio File', contentItems, 'Select audio...', config, onChange, siteId, 'audio/*')}
          {contentPicker('idleImageUrl', 'Idle Image', images, 'Select an image...', config, onChange, siteId, 'image/*')}
          {contentPicker('idleVideoUrl', 'Idle Video (optional)', videos, 'Select a video...', config, onChange, siteId, 'video/*')}
        </>
      )}

      {audioMode === 'multi' && (
        <>
          {numberField('silenceGap', 'Silence Gap (sec)', { min: 0, max: 30 })}
          <p className="text-[11px] text-surface-400 -mt-2">Seconds of silence after a story ends before welcome message replays (default 3)</p>
          <WelcomeUpload
            siteId={siteId}
            contentItems={contentItems}
            appName={appName}
            config={config}
            onChange={onChange}
          />
          <ButtonEditor
            buttons={buttons}
            contentItems={contentItems}
            siteId={siteId}
            appName={appName}
            onChange={(newButtons) => onChange({ ...config, buttons: newButtons })}
          />
        </>
      )}

      <IdleScreenToggle config={config} onChange={onChange} images={images} videos={videos} siteId={siteId} />
    </div>
  );
}
