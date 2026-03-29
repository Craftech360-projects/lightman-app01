'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import type { Playlist, PlaylistItem } from '@/lib/types';
import { getPlaylist } from '@/lib/api';

interface UsePlaylistOptions {
  playlistId: string;
  defaultDuration: number; // seconds, for images
  shuffle: boolean;
  loop: boolean;
  enabled?: boolean;
  autoAdvance?: boolean; // default true — set false to pause auto-advance timer
}

interface UsePlaylistReturn {
  items: PlaylistItem[];
  currentItem: PlaylistItem | null;
  currentIndex: number;
  nextItem: PlaylistItem | null;
  isLoading: boolean;
  error: Error | null;
  next: () => void;
  previous: () => void;
  goTo: (index: number) => void;
  refresh: () => Promise<void>;
  /** Call this when the current item finishes (video ended or image duration elapsed) */
  onItemComplete: () => void;
}

export function usePlaylist(options: UsePlaylistOptions): UsePlaylistReturn {
  var playlistId = options.playlistId;
  var defaultDuration = options.defaultDuration;
  var shuffle = options.shuffle;
  var loop = options.loop;
  var enabled = options.enabled !== undefined ? options.enabled : true;

  var itemsTuple = useState<PlaylistItem[]>([]);
  var items = itemsTuple[0];
  var setItems = itemsTuple[1];

  var indexTuple = useState(0);
  var currentIndex = indexTuple[0];
  var setCurrentIndex = indexTuple[1];

  var loadingTuple = useState(true);
  var isLoading = loadingTuple[0];
  var setIsLoading = loadingTuple[1];

  var errorTuple = useState<Error | null>(null);
  var error = errorTuple[0];
  var setError = errorTuple[1];

  var autoAdvanceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  var mountedRef = useRef(true);
  var fetchSeqRef = useRef(0);

  // Fisher-Yates shuffle for proper randomization
  function shuffleArray(arr: PlaylistItem[]): PlaylistItem[] {
    var shuffled = arr.slice();
    for (var i = shuffled.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var temp = shuffled[i];
      shuffled[i] = shuffled[j];
      shuffled[j] = temp;
    }
    return shuffled;
  }

  // Fetch playlist from API
  var fetchPlaylist = useCallback(async function () {
    if (!playlistId || !enabled) return;

    fetchSeqRef.current = fetchSeqRef.current + 1;
    var seq = fetchSeqRef.current;

    setIsLoading(true);
    setError(null);

    try {
      var playlist: Playlist = await getPlaylist(playlistId);
      if (!mountedRef.current) return;
      // Discard stale response if playlist ID changed during fetch
      if (seq !== fetchSeqRef.current) return;

      var playlistItems = playlist.items || [];
      if (shuffle) {
        playlistItems = shuffleArray(playlistItems);
      }
      setItems(playlistItems);
      setIsLoading(false);
    } catch (err) {
      if (!mountedRef.current) return;
      // Discard stale error if playlist ID changed during fetch
      if (seq !== fetchSeqRef.current) return;
      setError(err instanceof Error ? err : new Error('Failed to fetch playlist'));
      setIsLoading(false);
    }
  }, [playlistId, shuffle, enabled]);

  // Initial fetch and cleanup
  useEffect(function () {
    mountedRef.current = true;
    fetchPlaylist();
    return function () {
      mountedRef.current = false;
    };
  }, [fetchPlaylist]);

  // Navigate to next item
  var next = useCallback(function () {
    setCurrentIndex(function (prev) {
      if (items.length === 0) return 0;
      var nextIdx = prev + 1;
      if (nextIdx >= items.length) {
        if (loop) return 0;
        return prev; // Stay on last item
      }
      return nextIdx;
    });
  }, [items.length, loop]);

  // Navigate to previous item
  var previous = useCallback(function () {
    setCurrentIndex(function (prev) {
      if (items.length === 0) return 0;
      var prevIdx = prev - 1;
      if (prevIdx < 0) {
        if (loop) return items.length - 1;
        return 0;
      }
      return prevIdx;
    });
  }, [items.length, loop]);

  // Go to specific index
  var goTo = useCallback(function (index: number) {
    if (index >= 0 && index < items.length) {
      setCurrentIndex(index);
    }
  }, [items.length]);

  // Called when current item finishes (video ended or image timer)
  var onItemComplete = useCallback(function () {
    next();
  }, [next]);

  // Derive current item
  var currentItem: PlaylistItem | null = items.length > 0
    ? (items[currentIndex] || null)
    : null;

  // Auto-advance timer for images
  var autoAdvance = options.autoAdvance !== undefined ? options.autoAdvance : true;
  useEffect(function () {
    if (autoAdvance === false) return;
    if (!currentItem) return;
    if (currentItem.type !== 'image') return;

    // Clear any existing timer
    if (autoAdvanceTimerRef.current) {
      clearTimeout(autoAdvanceTimerRef.current);
    }

    var duration = (currentItem.duration || defaultDuration) * 1000;
    autoAdvanceTimerRef.current = setTimeout(function () {
      onItemComplete();
    }, duration);

    return function () {
      if (autoAdvanceTimerRef.current) {
        clearTimeout(autoAdvanceTimerRef.current);
        autoAdvanceTimerRef.current = null;
      }
    };
  }, [autoAdvance, currentItem, currentIndex, defaultDuration, onItemComplete]);

  // Preload next 2 items
  useEffect(function () {
    if (items.length === 0) return;

    var indicesToPreload: number[] = [];
    for (var i = 1; i <= 2; i++) {
      var idx = currentIndex + i;
      if (idx < items.length) {
        indicesToPreload.push(idx);
      } else if (loop) {
        indicesToPreload.push(idx % items.length);
      }
    }

    indicesToPreload.forEach(function (idx) {
      var item = items[idx];
      if (!item) return;

      if (item.type === 'image') {
        var img = new Image();
        img.src = item.url;
      }
      // For videos, we rely on the browser's preload when the element is created
    });
  }, [currentIndex, items, loop]);

  // Refresh playlist (for WebSocket playlist:updated events)
  // Preserves current position by matching item ID in the new list
  var refresh = useCallback(async function () {
    var currentId = currentItem ? currentItem.id : null;
    await fetchPlaylist();
    // Try to find the same item in the new playlist
    if (currentId) {
      setItems(function (latestItems) {
        var newIndex = latestItems.findIndex(function (item) {
          return item.id === currentId;
        });
        if (newIndex >= 0) {
          setCurrentIndex(newIndex);
        }
        return latestItems;
      });
    }
  }, [fetchPlaylist, currentItem]);

  // Derive next item
  var nextItem: PlaylistItem | null = items.length > 0
    ? (items[currentIndex + 1] || (loop ? items[0] : null))
    : null;

  return {
    items: items,
    currentItem: currentItem,
    currentIndex: currentIndex,
    nextItem: nextItem,
    isLoading: isLoading,
    error: error,
    next: next,
    previous: previous,
    goTo: goTo,
    refresh: refresh,
    onItemComplete: onItemComplete,
  };
}
