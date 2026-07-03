import type { PlaylistItem } from './types';

export type MediaKind = 'image' | 'video' | 'pdf' | 'tiff';

/**
 * Classify a playlist item into a renderable media kind.
 *
 * PDFs arrive as content type 'document'; TIFFs arrive as content type 'image'
 * (the browser can't render them natively, so the media browser decodes them
 * with UTIF). Both are detected by extension / type / mime so they get the
 * right renderer instead of a broken <img> or blank thumbnail.
 */
export function getMediaType(item: PlaylistItem): MediaKind {
  if (item.type === 'video') return 'video';

  const url = (item.url || '').toLowerCase().split(/[?#]/)[0];
  const meta = item.metadata as Record<string, unknown> | undefined;
  const t = item.type as string;
  const metaType = meta?.type as string | undefined;
  const mime = (meta?.mimeType as string | undefined)?.toLowerCase();

  if (url.endsWith('.tif') || url.endsWith('.tiff') || metaType === 'tiff' || mime === 'image/tiff' || mime === 'image/tif') {
    return 'tiff';
  }
  if (url.endsWith('.pdf') || t === 'pdf' || t === 'document' || metaType === 'pdf' || mime === 'application/pdf') {
    return 'pdf';
  }
  if (
    t === 'video' || metaType === 'video' || (mime && mime.startsWith('video/')) ||
    /\.(mp4|m4v|mov|webm|mpe?g|m2v|avi|mkv|ogv|3gp|ts|wmv|flv)$/.test(url)
  ) {
    return 'video';
  }
  return 'image';
}
