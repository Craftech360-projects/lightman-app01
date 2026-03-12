import { useFieldHelpers, useConfigData, contentPicker, IdleScreenToggle, type ConfigPanelProps } from './SharedConfigFields';

export function App02VideoConfig({ config, onChange, siteId }: ConfigPanelProps) {
  const { textField, numberField, selectField, checkboxField } = useFieldHelpers(config, onChange);
  const { videos, images } = useConfigData(siteId);

  return (
    <div className="space-y-3">
      {textField('controllerId', 'Hardware Controller ID', { placeholder: 'e.g. ESP32-001' })}
      {contentPicker('videoUrl', 'Video', videos, 'Select a video...', config, onChange, siteId, 'video/*')}
      {contentPicker('idleFrame', 'Idle Frame / Poster Image', images, 'Select poster image...', config, onChange, siteId, 'image/*')}
      {selectField('transition', 'Transition', [
        { value: 'fade-color', label: 'Fade through Color' },
        { value: 'fade-black', label: 'Fade to Black' },
        { value: 'dissolve', label: 'Dissolve' },
      ])}
      {numberField('delay', 'Startup Delay (sec)', { min: 0, max: 10 })}
      {selectField('selectionMode', 'Selection Mode', [
        { value: 'single', label: 'Single Video (handset triggers one video)' },
        { value: 'button', label: 'Button Select (physical buttons choose video)' },
      ])}
      {checkboxField('backgroundLoop', 'Background Video Loop (always playing behind)')}
      <IdleScreenToggle config={config} onChange={onChange} images={images} videos={videos} siteId={siteId} />
    </div>
  );
}
