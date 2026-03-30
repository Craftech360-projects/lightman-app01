import type { CategoryId } from '../../types';
import { categoryCardPositions } from '../../data/mapViewports';
import './CategoryInfoPanel.css';

interface GalleryLine {
  readonly num: number;
  readonly name: string;
  readonly color: string;
}

interface PanelData {
  readonly viewingTime: string;
  readonly galleries: readonly GalleryLine[];
}

var panelData: Record<CategoryId, PanelData> = {
  origin: {
    viewingTime: '20-25',
    galleries: [
      { num: 1, name: 'The Wipro Ethos', color: '#C96D69' },
      { num: 2, name: 'A Very Small Company', color: '#A67C5A' },
      { num: 3, name: 'People Garden', color: '#A67C5A' },
    ],
  },
  businesses: {
    viewingTime: '40-45',
    galleries: [
      { num: 4, name: 'A Factory Experience', color: '#639A93' },
      { num: 5, name: 'Wipro Consumer Care & Lighting Group', color: '#FFC474' },
      { num: 6, name: 'Wipro Infrastructure Engineering', color: '#7877C9' },
      { num: 7, name: 'Wipro Ltd.', color: '#6393D7' },
    ],
  },
  community: {
    viewingTime: '20-25',
    galleries: [
      { num: 8, name: 'Spirit of Wipro', color: '#57B276' },
      { num: 9, name: 'Azim Premji Foundation', color: '#5CB8D2' },
    ],
  },
};

interface CategoryInfoPanelProps {
  readonly visible: boolean;
  readonly categoryId: CategoryId | null;
}

export function CategoryInfoPanel({ visible, categoryId }: CategoryInfoPanelProps) {
  if (!visible || !categoryId) return null;

  var cardPos = categoryCardPositions[categoryId];
  var data = panelData[categoryId];
  if (!data) return null;

  var posStyle: Record<string, string> = { top: cardPos.top };
  if (cardPos.right) {
    posStyle.right = cardPos.right;
  } else if (cardPos.left) {
    posStyle.left = cardPos.left;
  }

  return (
    <div
      className={'category-info-panel' + (cardPos.right ? ' category-info-panel--right' : '')}
      style={posStyle}
    >
      {/* Viewing Time */}
      <div className="cip__viewing-time">
        <span className="cip__viewing-time-label">Viewing Time: </span>
        <span className="cip__viewing-time-value">{data.viewingTime}</span>
        <span className="cip__viewing-time-unit"> MIN</span>
      </div>

      {/* Gallery List */}
      <div className="cip__gallery-list">
        {data.galleries.map(function(g) {
          return (
            <div key={g.num} className="cip__gallery-row">
              <span className="cip__gallery-label">GALLERY</span>
              <span className="cip__gallery-num"> {g.num}</span>
              <span className="cip__gallery-colon">: </span>
              <span
                className="cip__gallery-name"
                style={{ color: g.color }}
              >
                {g.name}
              </span>
            </div>
          );
        })}
      </div>

      {/* Gallery Highlights */}
      <div className="cip__highlights">
        <span className="cip__highlights-text">Gallery Highlights</span>
        <svg className="cip__highlights-icon" viewBox="0 0 32 32" width="24" height="24">
          <circle cx="16" cy="16" r="14" fill="none" stroke="#494949" strokeWidth="1" />
          <polygon fill="none" stroke="#494949" strokeWidth="1" points="16,5 19,13 27,13 21,18 23,26 16,22 9,26 11,18 5,13 13,13" />
        </svg>
      </div>
    </div>
  );
}
