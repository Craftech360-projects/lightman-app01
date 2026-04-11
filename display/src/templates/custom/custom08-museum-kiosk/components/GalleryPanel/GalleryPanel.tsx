import type { GalleryId } from '../../types';
import { galleriesById } from '../../data/galleries';
import { galleryCardPositions } from '../../data/mapViewports';
import './GalleryPanel.css';

// Same star path used by POI markers in MuseumMap
const STAR_PATH = 'M12 2 L14.25 8.91 L21.51 8.91 L15.63 13.18 L17.88 20.09 L12 15.82 L6.12 20.09 L8.37 13.18 L2.49 8.91 L9.75 8.91 Z';

interface GalleryPanelProps {
  readonly galleryId: GalleryId | null;
  readonly visible: boolean;
}

export function GalleryPanel({ galleryId, visible }: GalleryPanelProps) {
  if (!visible || !galleryId) return null;

  const gallery = galleriesById[galleryId];
  if (!gallery) return null;

  const position = galleryCardPositions[galleryId] || { top: '50%', left: '48px' };

  return (
    <div
      className="gallery-card"
      style={{
        '--gallery-color': gallery.cardColor,
        top: position.top,
        left: position.left,
      } as React.CSSProperties}
    >
      <h2 className="gallery-card__title">{gallery.name}</h2>
      <p className="gallery-card__desc">{gallery.description}</p>
    </div>
  );
}
