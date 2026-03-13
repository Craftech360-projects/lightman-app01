'use client';

import { useState, useRef, useCallback } from 'react';

interface UseCarouselInteractionOptions {
  carouselTimeout?: number;    // ms before carousel strip auto-hides (default 5000)
  inactivityTimeout?: number;  // ms before auto-play resumes (default 30000)
}

interface UseCarouselInteractionReturn {
  isCarouselVisible: boolean;
  isAutoPlaying: boolean;
  showCarousel: () => void;
  resetCarouselTimer: () => void;
  hideCarousel: () => void;
  setTouchActive: (active: boolean) => void;
}

export function useCarouselInteraction(options?: UseCarouselInteractionOptions): UseCarouselInteractionReturn {
  var carouselTimeout = (options && options.carouselTimeout) || 5000;
  var inactivityTimeout = (options && options.inactivityTimeout) || 30000;

  var visibleTuple = useState(false);
  var isCarouselVisible = visibleTuple[0];
  var setIsCarouselVisible = visibleTuple[1];

  var autoPlayTuple = useState(true);
  var isAutoPlaying = autoPlayTuple[0];
  var setIsAutoPlaying = autoPlayTuple[1];

  var carouselTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  var inactivityTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  var touchActiveRef = useRef(false);

  var clearTimers = useCallback(function () {
    if (carouselTimerRef.current) {
      clearTimeout(carouselTimerRef.current);
      carouselTimerRef.current = null;
    }
    if (inactivityTimerRef.current) {
      clearTimeout(inactivityTimerRef.current);
      inactivityTimerRef.current = null;
    }
  }, []);

  var startInactivityTimer = useCallback(function () {
    if (inactivityTimerRef.current) {
      clearTimeout(inactivityTimerRef.current);
    }
    inactivityTimerRef.current = setTimeout(function () {
      setIsAutoPlaying(true);
      inactivityTimerRef.current = null;
    }, inactivityTimeout);
  }, [inactivityTimeout]);

  var startCarouselTimer = useCallback(function () {
    if (carouselTimerRef.current) {
      clearTimeout(carouselTimerRef.current);
    }
    carouselTimerRef.current = setTimeout(function () {
      // Don't hide while user is still touching the carousel
      if (touchActiveRef.current) {
        // Retry after another full timeout period
        startCarouselTimer();
        return;
      }
      setIsCarouselVisible(false);
      carouselTimerRef.current = null;
      // Carousel hidden — start inactivity timer for auto-play resume
      startInactivityTimer();
    }, carouselTimeout);
  }, [carouselTimeout, startInactivityTimer]);

  var showCarousel = useCallback(function () {
    clearTimers();
    setIsCarouselVisible(true);
    setIsAutoPlaying(false);
    startCarouselTimer();
  }, [clearTimers, startCarouselTimer]);

  var resetCarouselTimer = useCallback(function () {
    startCarouselTimer();
  }, [startCarouselTimer]);

  var hideCarousel = useCallback(function () {
    clearTimers();
    setIsCarouselVisible(false);
    startInactivityTimer();
  }, [clearTimers, startInactivityTimer]);

  var setTouchActive = useCallback(function (active: boolean) {
    touchActiveRef.current = active;
    if (!active) {
      // Finger lifted — restart the hide timer from now
      startCarouselTimer();
    }
  }, [startCarouselTimer]);

  return {
    isCarouselVisible: isCarouselVisible,
    isAutoPlaying: isAutoPlaying,
    showCarousel: showCarousel,
    resetCarouselTimer: resetCarouselTimer,
    hideCarousel: hideCarousel,
    setTouchActive: setTouchActive,
  };
}
