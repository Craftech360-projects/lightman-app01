import React from 'react';
import { withAlpha } from '@/lib/color';

// ==========================================
// OnScreenKeyboard
// Simple touch QWERTY keyboard for the quote search.
// ==========================================

interface OnScreenKeyboardProps {
  onKey: (char: string) => void;
  onBackspace: () => void;
  onClear: () => void;
  accentColor: string;
  /** Text/key color — derived from the template's configured text color so the
   *  keyboard stays readable on any background. */
  textColor?: string;
}

const ROWS: string[][] = [
  ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'],
  ['Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I', 'O', 'P'],
  ['A', 'S', 'D', 'F', 'G', 'H', 'J', 'K', 'L'],
  ['Z', 'X', 'C', 'V', 'B', 'N', 'M'],
];

export function OnScreenKeyboard(props: OnScreenKeyboardProps) {
  const { onKey, onBackspace, onClear, accentColor } = props;
  const textColor = props.textColor || '#ffffff';

  const keyBaseStyle: React.CSSProperties = {
    minWidth: '64px',
    height: '64px',
    flex: '1 1 0',
    border: 'none',
    borderRadius: '12px',
    backgroundColor: withAlpha(textColor, 0.1),
    color: textColor,
    fontSize: '1.5rem',
    fontWeight: 600,
    fontFamily: 'inherit',
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    touchAction: 'manipulation',
    WebkitTapHighlightColor: 'transparent',
    userSelect: 'none',
  };

  const handlePress = (fn: () => void) => (event: React.PointerEvent) => {
    event.preventDefault();
    fn();
  };

  return (
    <div
      style={{
        width: '100%',
        maxWidth: '900px',
        margin: '0 auto',
        display: 'flex',
        flexDirection: 'column',
        gap: '10px',
        padding: '12px',
        boxSizing: 'border-box',
      }}
    >
      {ROWS.map((row, rowIndex) => (
        <div key={rowIndex} style={{ display: 'flex', gap: '10px', justifyContent: 'center' }}>
          {row.map((char) => (
            <button
              key={char}
              type="button"
              onPointerDown={handlePress(() => onKey(char.toLowerCase()))}
              style={keyBaseStyle}
            >
              {char}
            </button>
          ))}
        </div>
      ))}

      <div style={{ display: 'flex', gap: '10px', justifyContent: 'center' }}>
        <button
          type="button"
          onPointerDown={handlePress(onClear)}
          style={{ ...keyBaseStyle, flex: '0 0 140px', fontSize: '1.1rem', backgroundColor: withAlpha(textColor, 0.06) }}
        >
          Clear
        </button>
        <button
          type="button"
          onPointerDown={handlePress(() => onKey(' '))}
          style={{ ...keyBaseStyle, flex: '1 1 0', fontSize: '1.1rem' }}
        >
          Space
        </button>
        <button
          type="button"
          onPointerDown={handlePress(onBackspace)}
          style={{ ...keyBaseStyle, flex: '0 0 140px', fontSize: '1.5rem', backgroundColor: `${accentColor}33` }}
        >
          {'⌫'}
        </button>
      </div>
    </div>
  );
}
