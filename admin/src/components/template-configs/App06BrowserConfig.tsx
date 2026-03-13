import { useEffect, useRef } from 'react';
import { useFieldHelpers, useConfigData, ContentMultiSelect, IdleScreenToggle, type ConfigPanelProps } from './SharedConfigFields';

const AUDIO_OUTPUT_OPTIONS = [
  { value: 'none', label: 'No Audio Output' },
  { value: 'monophone', label: 'Monophone (audio via handset)' },
  { value: 'screen', label: 'Screen Speakers' },
  { value: 'directional-speaker', label: 'Directional / Shower Speaker' },
];

export function App06BrowserConfig({ config, onChange, siteId }: ConfigPanelProps) {
  const { numberField, selectField, checkboxField, textField, note } = useFieldHelpers(config, onChange);
  const { contentItems, images, videos, playlistDetail } = useConfigData(siteId, 'app06-media-browser', config);

  // One-time sync: seed _selectedContentIds from existing playlist
  const seededRef = useRef(false);
  useEffect(() => {
    if (playlistDetail && !seededRef.current && !(config._selectedContentIds as string[] | undefined)?.length) {
      const ids = playlistDetail.items.map((item: { contentId: string }) => item.contentId);
      if (ids.length > 0) {
        onChange({ ...config, _selectedContentIds: ids });
        seededRef.current = true;
      }
    }
  }, [playlistDetail]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="space-y-3">
      <ContentMultiSelect label="Content" contentItems={contentItems} config={config} onChange={onChange} />
      {numberField('inactivityTimeout', 'Idle Timeout (sec)', { min: 5, max: 120 })}
      {selectField('layout', 'Layout', [
        { value: 'grid', label: 'Grid' },
        { value: 'list', label: 'List' },
      ])}

      {/* Media Type Support */}
      <div className="space-y-2">
        <h3 className="text-xs font-semibold text-surface-600 uppercase tracking-wider border-b border-surface-200 pb-1">Media Types</h3>
        {checkboxField('searchEnabled', 'Enable Search / Filter')}
        {checkboxField('audioEnabled', 'Enable Audio Playback')}
        {checkboxField('pdfEnabled', 'Enable PDF Viewing')}
        {checkboxField('videoEnabled', 'Enable Video Playback')}
        {note('Enable the media types available in this installation. Videos/audio will play through the selected audio output.')}
      </div>

      {/* Audio Output / Monophone */}
      <div className="space-y-2">
        <h3 className="text-xs font-semibold text-surface-600 uppercase tracking-wider border-b border-surface-200 pb-1">
          Audio Output <span className="font-normal text-surface-400">(for installations with monophone/speaker)</span>
        </h3>
        {selectField('audioOutput', 'Audio Output', AUDIO_OUTPUT_OPTIONS)}
        {(config.audioOutput as string) === 'monophone' && (
          <>
            {textField('controllerId', 'Controller ID', { placeholder: 'e.g. ESP32-001' })}
            {note('Audio from videos and audio files will be routed to the monophone handset.')}
          </>
        )}
        {(config.audioOutput as string) === 'directional-speaker' && note('Audio plays through overhead directional/shower speaker.')}
      </div>

      <IdleScreenToggle config={config} onChange={onChange} images={images} videos={videos} siteId={siteId} />
    </div>
  );
}
