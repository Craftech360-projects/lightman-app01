import { useEffect, useRef } from 'react';
import { useFieldHelpers, useConfigData, ContentMultiSelect, type ConfigPanelProps } from './SharedConfigFields';

export function App06BrowserConfig({ config, onChange, siteId }: ConfigPanelProps) {
  const { numberField, selectField, checkboxField } = useFieldHelpers(config, onChange);
  const { contentItems, playlistDetail } = useConfigData(siteId, 'app06-media-browser', config);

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
      {checkboxField('searchEnabled', 'Enable Search / Filter')}
      {checkboxField('audioEnabled', 'Enable Audio Playback')}
    </div>
  );
}
