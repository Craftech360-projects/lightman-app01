// Moved to a shared location so both app03-touch-carousel and app06-media-browser
// can use the carousel thumbnail strip. Kept here as a thin re-export shim so
// existing imports (`./CarouselStrip`) keep working.
export { CarouselStrip } from '@/components/interactive/CarouselStrip';
export type { CarouselStripProps } from '@/components/interactive/CarouselStrip';
