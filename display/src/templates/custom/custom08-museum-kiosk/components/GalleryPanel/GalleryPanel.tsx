import type { GalleryId } from '../../types';
import { galleriesById } from '../../data/galleries';
import { galleryCardPositions } from '../../data/mapViewports';
import './GalleryPanel.css';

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
