import { useFieldHelpers, useConfigData, SlideshowTimeline, IdleScreenToggle, FIT_OPTIONS, TRANSITION_OPTIONS, type ConfigPanelProps } from './SharedConfigFields';

export function App03CarouselConfig({ config, onChange, siteId }: ConfigPanelProps) {
  const { numberField, selectField, checkboxField } = useFieldHelpers(config, onChange);
  const { contentItems, videos, images } = useConfigData(siteId);

  return (
    <div className="space-y-3">
      <SlideshowTimeline config={config} onChange={onChange} contentItems={contentItems} />
      <div className="grid grid-cols-2 gap-3 max-w-sm">
        {numberField('defaultDuration', 'Default Duration (sec)')}
        {selectField('transition', 'Default Transition', TRANSITION_OPTIONS)}
      </div>
      <div className="grid grid-cols-2 gap-3 max-w-sm">
        {numberField('transitionDuration', 'Transition (ms)')}
        {selectField('fit', 'Fit', FIT_OPTIONS)}
      </div>
      <div className="grid grid-cols-2 gap-3 max-w-sm">
        {numberField('carouselTimeout', 'Carousel Auto-Hide (sec)', { min: 1, max: 30 })}
        {numberField('inactivityTimeout', 'Resume Auto-Play After (sec)', { min: 5, max: 120 })}
      </div>
      <div className="flex gap-4">
        {checkboxField('shuffle', 'Shuffle')}
        {checkboxField('loop', 'Loop')}
      </div>
      <IdleScreenToggle config={config} onChange={onChange} images={images} videos={videos} siteId={siteId} />
    </div>
  );
}
