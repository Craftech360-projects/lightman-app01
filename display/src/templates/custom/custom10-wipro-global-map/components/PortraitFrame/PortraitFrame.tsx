import { useEffect, useState, type ReactNode } from 'react';
import { DESIGN_W, DESIGN_H, PHOTO, BG_COLOR } from '../../data/portraitLayout';
import './PortraitFrame.css';

interface PortraitFrameProps {
  /** The interactive portrait map, rendered full-bleed behind the photo. */
  children: ReactNode;
  /**
   * What fills the photo frame. Left unset, the shipped still is rendered, so a
   * device with no media configured looks exactly as it always has.
   */
  photo?: ReactNode;
}

/**
 * Portrait (1080 x 1920) shell.
 *
 * `portrait.svg` already contains the full composition — world map, callouts,
 * legend, the faded Americas backdrop and the headline / paragraph copy — so
 * this frame only scales that artwork to the screen and overlays the photo,
 * which is supplied separately as a raster asset.
 *
 * The stage is a fixed 387 x 689 design box scaled with a transform, so every
 * Figma coordinate can be used verbatim.
 */
export function PortraitFrame({ children, photo }: PortraitFrameProps) {
  const [scale, setScale] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });

  useEffect(() => {
    const fit = () => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      // `cover` so the artwork always fills the screen edge-to-edge.
      const s = Math.max(vw / DESIGN_W, vh / DESIGN_H);
      setScale(s);
      // Centre the overflow so cropping is symmetric on non-9:16 screens.
      setOffset({ x: (vw - DESIGN_W * s) / 2, y: (vh - DESIGN_H * s) / 2 });
    };
    fit();
    window.addEventListener('resize', fit);
    window.addEventListener('orientationchange', fit);
    return () => {
      window.removeEventListener('resize', fit);
      window.removeEventListener('orientationchange', fit);
    };
  }, []);

  return (
    <div className="gm-portrait" style={{ ['--gm-bg' as string]: BG_COLOR }}>
      {/* The stage is sized in REAL pixels rather than being a 387x689 box blown
          up with `transform: scale()`. A CSS transform rasterises the layer at
          its small layout size and then magnifies the bitmap, which visibly
          softens the artwork's vector text. Laying out at the final size lets
          the SVG rasterise once, at full resolution. Design coordinates are
          still used verbatim — they are simply multiplied by `scale`. */}
      <div
        className="gm-portrait__stage"
        style={{
          width: DESIGN_W * scale,
          height: DESIGN_H * scale,
          transform: `translate(${offset.x}px, ${offset.y}px)`,
        }}
      >
        {/* Full-bleed artwork + interaction layer. */}
        <div className="gm-portrait__map">{children}</div>

        {/* Photo — position and size supplied from Figma (194x128 at 155,58).
            The frame only places and sizes the box; what plays inside it is the
            caller's business, so the trigger media and the static still share
            one set of coordinates. */}
        <div
          className="gm-portrait__photo"
          style={{
            left: PHOTO.x * scale,
            top: PHOTO.y * scale,
            width: PHOTO.w * scale,
            height: PHOTO.h * scale,
          }}
        >
          {photo ?? (
            <img
              className="gm-portrait__photo-img"
              src="/display/map_photo.svg"
              alt="Wipro Infrastructure Engineering factory floor"
            />
          )}
        </div>
      </div>
    </div>
  );
}
