import './HandHint.css';

interface HandHintProps {
  readonly positionX: number;
  readonly positionY: number;
  readonly isTapping: boolean;
}

export function HandHint({ positionX, positionY, isTapping }: HandHintProps) {
  return (
    <div
      className={'hand-hint' + (isTapping ? ' hand-hint--tapping' : '')}
      style={{
        left: positionX + '%',
        top: positionY + '%',
      }}
    >
      <img
        className="hand-hint__image"
        src="/display/templates/custom08/elements/hand-hint.png"
        alt=""
        draggable={false}
      />
    </div>
  );
}
