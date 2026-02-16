import { useState, useMemo } from 'react';
import { formatFileSize } from '../lib/utils';
import type { Content } from '../lib/types';

interface ContentPickerModalProps {
  contentItems: Content[];
  onConfirm: (selectedIds: string[]) => void;
  onClose: () => void;
}

export function ContentPickerModal({ contentItems, onConfirm, onClose }: ContentPickerModalProps) {
  const [selected, setSelected] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>('');

  const filtered = useMemo(() => {
    return contentItems.filter((c) => {
      if (search && !c.name.toLowerCase().includes(search.toLowerCase())) return false;
      if (typeFilter && c.type !== typeFilter) return false;
      return true;
    });
  }, [contentItems, search, typeFilter]);

  const toggle = (id: string) => {
    setSelected((prev) =>
      prev.includes(id) ? prev.filter((s) => s !== id) : [...prev, id]
    );
  };

  const handleConfirm = () => {
    if (selected.length > 0) {
      onConfirm(selected);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-black/40"
        onClick={onClose}
      />

      {/* Modal */}
      <div className="relative bg-white rounded-lg border border-surface-200 w-full max-w-md mx-4 flex flex-col max-h-[70vh]">
        {/* Header */}
        <div className="px-4 py-3 border-b border-surface-200 flex items-center justify-between shrink-0">
          <h3 className="text-sm font-medium text-surface-900">Add Content</h3>
          <button
            onClick={onClose}
            className="p-1 text-surface-400 hover:text-surface-600"
          >
            <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M18 6L6 18M6 6l12 12"/></svg>
          </button>
        </div>

        {/* Search + filter */}
        <div className="px-4 py-2 border-b border-surface-100 flex gap-2 shrink-0">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search content..."
            className="h-8 flex-1 px-2.5 rounded-md border border-surface-300 bg-white text-[13px] text-surface-700 placeholder:text-surface-400 focus:outline-none focus:ring-1 focus:ring-primary-500"
            autoFocus
          />
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="h-8 w-24 px-2 rounded-md border border-surface-300 bg-white text-[13px] text-surface-600 focus:outline-none focus:ring-1 focus:ring-primary-500"
          >
            <option value="">All</option>
            <option value="image">Images</option>
            <option value="video">Videos</option>
          </select>
        </div>

        {/* Content list */}
        <div className="flex-1 overflow-y-auto">
          {filtered.length === 0 && (
            <div className="px-4 py-8 text-center text-[13px] text-surface-400">
              {contentItems.length === 0 ? 'No media uploaded yet.' : 'No matching content.'}
            </div>
          )}
          {filtered.map((item) => (
            <label
              key={item.id}
              className="flex items-center gap-2.5 px-4 py-2 hover:bg-surface-50 cursor-pointer border-b border-surface-100 last:border-b-0"
            >
              <input
                type="checkbox"
                checked={selected.includes(item.id)}
                onChange={() => toggle(item.id)}
                className="rounded border-surface-300 text-primary-600 focus:ring-primary-500"
              />
              <span className="text-[13px] text-surface-700 truncate flex-1">{item.name}</span>
              <span className="text-[11px] text-surface-400 shrink-0">{item.type}</span>
              <span className="text-[11px] text-surface-400 shrink-0">{formatFileSize(item.file_size)}</span>
            </label>
          ))}
        </div>

        {/* Footer */}
        <div className="px-4 py-3 border-t border-surface-200 flex items-center justify-between shrink-0">
          <span className="text-[11px] text-surface-400">
            {selected.length > 0 ? `${selected.length} selected` : 'Select items to add'}
          </span>
          <div className="flex gap-2">
            <button
              onClick={onClose}
              className="h-7 px-3 rounded-md border border-surface-300 text-[13px] text-surface-600 hover:bg-surface-50"
            >
              Cancel
            </button>
            <button
              onClick={handleConfirm}
              disabled={selected.length === 0}
              className="h-7 px-3 rounded-md bg-primary-600 text-white text-[13px] font-medium hover:bg-primary-700 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Add {selected.length > 0 ? `(${selected.length})` : ''}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
