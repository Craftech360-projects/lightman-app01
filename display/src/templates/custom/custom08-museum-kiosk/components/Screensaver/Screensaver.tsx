import './Screensaver.css';

interface ScreensaverProps {
  readonly visible: boolean;
  readonly onTap: () => void;
}

export function Screensaver({ visible, onTap }: ScreensaverProps) {
  if (!visible) return null;

  return (
    <div className="screensaver" onPointerUp={onTap}>
      <img
        className="screensaver__layer screensaver__bg"
        src="/display/templates/custom08/elements/idle-screen-bg.svg"
        alt=""
        draggable={false}
      />
      <img
        className="screensaver__layer screensaver__map"
        src="/display/templates/custom08/elements/idle-screen-map.svg"
        alt=""
        draggable={false}
      />
      <img
        className="screensaver__layer screensaver__text"
        src="/display/templates/custom08/elements/idle-screen-text.svg"
        alt=""
        draggable={false}
      />
    </div>
  );
}
