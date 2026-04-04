import { useState, useEffect, useRef } from 'react';
import { useAppShell } from '@/components/core/AppShell';
import { TransitionLayer } from '@/components/core/TransitionLayer';
import { IdleScreen } from '@/components/core/IdleScreen';
import { VideoPlayer } from '@/components/core/VideoPlayer';
import { useIdleTimer } from '@/hooks/useIdleTimer';
import { useHeartbeat } from '@/hooks/useHeartbeat';
import { useContentUpdates } from '@/hooks/useContentUpdates';
import { config } from '@/lib/config';
import type { ScreenContent, WelcomeSlide, InfoSlide, TimelineItem } from './types';

// ==========================================
// Config interface
// ==========================================

interface ReceptionProgramConfig {
  instanceId: string;
  templateType: string;
  deviceId: string;

  // Which screen this display instance represents (0, 1, or 2)
  screenIndex: number;

  // Per-screen content (all 3 screens' data — this device renders its screenIndex)
  screens: ScreenContent[];

  // Timing
  welcomeSlideDuration: number;   // seconds per welcome slide (default 8)
  infoSlideDuration: number;      // seconds per info slide (default 10)
  stateCycleDuration: number;     // seconds to stay in each state before switching (default 30)
  transition: string;             // 'fade' | 'slide-left' | 'dissolve' | 'none'
  transitionDuration: number;     // ms (default 800)

  // Appearance
  backgroundColor: string;        // default '#0f172a'
  accentColor: string;             // default '#3b82f6'
  textColor: string;               // default '#ffffff'
  logoUrl?: string;                // museum logo (shown on all screens)
  footerText?: string;             // e.g. "Wipro Heritage Museum"

  // Clock
  showClock: boolean;              // default true
  showDate: boolean;               // default true
  dateFormat: string;              // 'short' | 'long' (default 'long')

  // Idle
  idle?: { type: 'image' | 'video'; url: string; transitionDuration: number };
  schedule?: { activeFrom: string; activeTo: string; timezone: string };
}

interface ReceptionProgramTemplateProps {
  config: ReceptionProgramConfig;
  instanceId: string;
}

// ==========================================
// Clock
// ==========================================

function Clock({ textColor, showDate, dateFormat }: { textColor: string; showDate: boolean; dateFormat: string }) {
  var [now, setNow] = useState(new Date());

  useEffect(function () {
    var interval = setInterval(function () { setNow(new Date()); }, 1000);
    return function () { clearInterval(interval); };
  }, []);

  var timeStr = now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });
  var dateStr = showDate
    ? now.toLocaleDateString('en-IN', dateFormat === 'short'
      ? { day: 'numeric', month: 'short', year: 'numeric' }
      : { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
    : '';

  return (
    <div style={{ textAlign: 'right', color: textColor }}>
      <div style={{ fontSize: '2.5rem', fontWeight: 300, lineHeight: 1.1, letterSpacing: '-0.02em' }}>{timeStr}</div>
      {showDate && <div style={{ fontSize: '0.95rem', opacity: 0.6, marginTop: 4 }}>{dateStr}</div>}
    </div>
  );
}

// ==========================================
// State 1: Branding & Welcome View
// ==========================================

function WelcomeView({ slide, accentColor, textColor }: { slide: WelcomeSlide; accentColor: string; textColor: string }) {
  var bg = slide.backgroundColor || 'transparent';
  var fg = slide.textColor || textColor;

  return (
    <div style={{
      width: '100%', height: '100%',
      display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
      backgroundColor: bg, color: fg,
      backgroundImage: slide.backgroundImageUrl ? ('url(' + slide.backgroundImageUrl + ')') : undefined,
      backgroundSize: 'cover', backgroundPosition: 'center',
      position: 'relative',
    }}>
      {/* Overlay for background images */}
      {slide.backgroundImageUrl && (
        <div style={{ position: 'absolute', inset: 0, backgroundColor: 'rgba(0,0,0,0.5)' }} />
      )}
      <div style={{ position: 'relative', zIndex: 1, textAlign: 'center', padding: '40px 60px' }}>
        {slide.logoUrl && (
          <img src={slide.logoUrl} alt="" style={{ maxHeight: 80, maxWidth: 280, objectFit: 'contain', marginBottom: 40 }} />
        )}
        <h1 style={{
          fontSize: '4rem', fontWeight: 700, lineHeight: 1.1, margin: 0, letterSpacing: '-0.03em',
        }}>
          {slide.greeting}
        </h1>
        {slide.subtitle && (
          <p style={{ fontSize: '1.5rem', fontWeight: 300, marginTop: 20, opacity: 0.75, lineHeight: 1.4 }}>
            {slide.subtitle}
          </p>
        )}
        <div style={{ width: 60, height: 3, backgroundColor: accentColor, margin: '36px auto 0', borderRadius: 2 }} />
      </div>
    </div>
  );
}

// ==========================================
// State 2: Visitor Information View
// ==========================================

function PreInfoView({ slide, textColor }: { slide: InfoSlide; textColor: string }) {
  var fg = slide.textColor || textColor;

  return (
    <div style={{
      width: '100%', height: '100%',
      display: 'flex', flexDirection: slide.imageUrl ? 'row' : 'column',
      alignItems: 'center', justifyContent: 'center',
      backgroundColor: slide.backgroundColor || 'transparent',
      color: fg, padding: '50px 60px',
    }}>
      <div style={{ flex: 1, maxWidth: slide.imageUrl ? '55%' : '80%' }}>
        {slide.title && (
          <h2 style={{ fontSize: '2.2rem', fontWeight: 700, lineHeight: 1.15, margin: 0, letterSpacing: '-0.02em' }}>
            {slide.title}
          </h2>
        )}
        {slide.body && (
          <p style={{ fontSize: '1.1rem', marginTop: 24, opacity: 0.7, lineHeight: 1.8, whiteSpace: 'pre-line' }}>
            {slide.body}
          </p>
        )}
      </div>
      {slide.imageUrl && (
        <div style={{ flex: 1, display: 'flex', justifyContent: 'center', padding: '0 30px' }}>
          <img src={slide.imageUrl} alt="" style={{ maxWidth: '100%', maxHeight: '70vh', objectFit: 'contain', borderRadius: 16 }} />
        </div>
      )}
    </div>
  );
}

function TimelineView({ slide, accentColor, textColor }: { slide: InfoSlide; accentColor: string; textColor: string }) {
  var items = slide.timelineItems || [];
  var fg = slide.textColor || textColor;

  return (
    <div style={{
      width: '100%', height: '100%',
      display: 'flex', flexDirection: 'column',
      backgroundColor: slide.backgroundColor || 'transparent',
      color: fg, padding: '50px 60px',
    }}>
      {slide.title && (
        <h2 style={{ fontSize: '2rem', fontWeight: 700, marginBottom: 8, letterSpacing: '-0.01em' }}>
          {slide.title}
        </h2>
      )}
      <div style={{
        flex: 1, display: 'flex', flexDirection: 'column', gap: 4,
        overflow: 'hidden', marginTop: 20,
      }}>
        {items.map(function (item: TimelineItem, idx: number) {
          var sectionColor = item.color || accentColor;
          return (
            <div key={idx} style={{
              display: 'flex', alignItems: 'center',
              padding: '18px 24px', borderRadius: 14,
              backgroundColor: 'rgba(255,255,255,0.04)',
              borderLeft: '4px solid ' + sectionColor,
            }}>
              {/* Section color dot */}
              <div style={{
                width: 40, height: 40, borderRadius: 10,
                backgroundColor: sectionColor + '20',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                flexShrink: 0,
              }}>
                <div style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: sectionColor }} />
              </div>
              <div style={{ flex: 1, marginLeft: 20 }}>
                <div style={{ fontSize: '1.15rem', fontWeight: 600 }}>{item.section}</div>
                {item.description && (
                  <div style={{ fontSize: '0.85rem', opacity: 0.5, marginTop: 3 }}>{item.description}</div>
                )}
              </div>
              <div style={{
                fontSize: '1.1rem', fontWeight: 600, color: sectionColor,
                backgroundColor: sectionColor + '15', padding: '6px 16px', borderRadius: 8,
              }}>
                {item.duration}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function InfoView({ slide, accentColor, textColor }: { slide: InfoSlide; accentColor: string; textColor: string }) {
  if (slide.type === 'timeline') {
    return <TimelineView slide={slide} accentColor={accentColor} textColor={textColor} />;
  }
  return <PreInfoView slide={slide} textColor={textColor} />;
}

// ==========================================
// State Indicator
// ==========================================

function StateIndicator({ currentState, accentColor, textColor }: { currentState: 'welcome' | 'info'; accentColor: string; textColor: string }) {
  return (
    <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
      <div style={{
        width: currentState === 'welcome' ? 20 : 8, height: 8, borderRadius: 4,
        backgroundColor: currentState === 'welcome' ? accentColor : (textColor + '30'),
        transition: 'all 400ms ease',
      }} />
      <div style={{
        width: currentState === 'info' ? 20 : 8, height: 8, borderRadius: 4,
        backgroundColor: currentState === 'info' ? accentColor : (textColor + '30'),
        transition: 'all 400ms ease',
      }} />
    </div>
  );
}

// ==========================================
// Main Template
// ==========================================

function ReceptionProgramTemplate(props: ReceptionProgramTemplateProps) {
  var appShell = useAppShell();
  var cfg = props.config;

  var screenIndex = cfg.screenIndex || 0;
  var screens = cfg.screens || [];
  var myScreen = screens.find(function (s) { return s.screenIndex === screenIndex; }) || screens[0];
  var screenMode = myScreen && myScreen.mode === 'video' ? 'video' : 'slides';
  var screenVideoUrl = myScreen && myScreen.videoUrl ? myScreen.videoUrl : '';

  var welcomeSlides = myScreen ? myScreen.welcomeSlides || [] : [];
  var infoSlides = myScreen ? myScreen.infoSlides || [] : [];
  var hasSlideContent = welcomeSlides.length > 0 || infoSlides.length > 0;
  var hasVideoModeContent = screenMode === 'video' && Boolean(screenVideoUrl);
  var hasPlayableContent = hasSlideContent || hasVideoModeContent;

  var welcomeSlideDuration = (cfg.welcomeSlideDuration || 8) * 1000;
  var infoSlideDuration = (cfg.infoSlideDuration || 10) * 1000;
  var stateCycleDuration = (cfg.stateCycleDuration || 30) * 1000;
  var backgroundColor = cfg.backgroundColor || '#0f172a';
  var accentColor = cfg.accentColor || '#3b82f6';
  var textColor = cfg.textColor || '#ffffff';
  var showClock = cfg.showClock !== false;
  var showDate = cfg.showDate !== false;
  var dateFormat = cfg.dateFormat || 'long';

  var hasIdle = cfg.idle && cfg.idle.url;

  // State machine: cycle between 'welcome' and 'info'
  var [currentState, setCurrentState] = useState<'welcome' | 'info'>('welcome');
  var [slideIndex, setSlideIndex] = useState(0);
  var stateTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  var slideTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  var idle = useIdleTimer({
    enabled: Boolean(hasIdle),
    schedule: cfg.schedule,
    inactivityTimeout: config().idleTimeout || 300000,
    hasContent: hasPlayableContent,
    hasContentError: false,
  });

  var { setStatus, setCurrentContent } = useHeartbeat({
    deviceId: config().deviceId,
    templateType: 'custom06-reception-program',
    instanceId: props.instanceId,
  });

  useContentUpdates({});

  // State cycling: welcome -> info -> welcome -> ...
  useEffect(function () {
    if (screenMode === 'video') return;

    var hasWelcome = welcomeSlides.length > 0;
    var hasInfo = infoSlides.length > 0;

    // If only one state has content, stay there
    if (!hasWelcome && !hasInfo) return;
    if (!hasWelcome) { setCurrentState('info'); return; }
    if (!hasInfo) { setCurrentState('welcome'); return; }

    stateTimerRef.current = setTimeout(function () {
      setCurrentState(function (prev) {
        return prev === 'welcome' ? 'info' : 'welcome';
      });
      setSlideIndex(0);
    }, stateCycleDuration);

    return function () {
      if (stateTimerRef.current) clearTimeout(stateTimerRef.current);
    };
  }, [screenMode, currentState, stateCycleDuration, welcomeSlides.length, infoSlides.length]);

  // Slide cycling within current state
  useEffect(function () {
    if (screenMode === 'video') return;

    var slides = currentState === 'welcome' ? welcomeSlides : infoSlides;
    if (slides.length <= 1) return;

    var duration = currentState === 'welcome' ? welcomeSlideDuration : infoSlideDuration;

    slideTimerRef.current = setInterval(function () {
      setSlideIndex(function (prev) {
        return (prev + 1) % slides.length;
      });
    }, duration);

    return function () {
      if (slideTimerRef.current) clearInterval(slideTimerRef.current);
    };
  }, [screenMode, currentState, welcomeSlides.length, infoSlides.length, welcomeSlideDuration, infoSlideDuration]);

  // Heartbeat
  useEffect(function () {
    if (hasIdle && idle.isIdle) {
      setStatus('idle');
    } else if (hasVideoModeContent) {
      setStatus('playing');
      setCurrentContent('video-only');
    } else if (hasSlideContent) {
      setStatus('playing');
      setCurrentContent(currentState + '-' + slideIndex);
    } else {
      setStatus('idle');
    }
  }, [hasIdle, idle.isIdle, hasVideoModeContent, hasSlideContent, currentState, slideIndex, setStatus, setCurrentContent]);

  // WebSocket idle command
  useEffect(function () {
    if (hasIdle && appShell.isIdle) {
      idle.deactivate('command');
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appShell.isIdle]);

  // Empty state
  if (!hasPlayableContent) {
    return (
      <div style={{
        width: '100%', height: '100%',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        backgroundColor, color: textColor, fontFamily: 'system-ui, sans-serif',
      }}>
        <div style={{ textAlign: 'center', opacity: 0.4 }}>
          <div style={{ fontSize: '1.5rem', fontWeight: 300 }}>Screen {screenIndex + 1}</div>
          <div style={{ fontSize: '0.9rem', marginTop: 8 }}>No content configured — update via admin panel</div>
        </div>
      </div>
    );
  }

  // Current slide
  var currentSlides = currentState === 'welcome' ? welcomeSlides : infoSlides;
  var safeIndex = slideIndex < currentSlides.length ? slideIndex : 0;
  var currentSlide = currentSlides[safeIndex];

  return (
    <div style={{
      position: 'relative', width: '100%', height: '100%',
      backgroundColor, fontFamily: 'system-ui, -apple-system, sans-serif', overflow: 'hidden',
    }}>
      {screenMode === 'video' && screenVideoUrl ? (
        <VideoPlayer
          src={screenVideoUrl}
          fit="cover"
          backgroundColor={backgroundColor}
          loop
          autoPlay
        />
      ) : (
        <>
          {/* Header: logo + clock */}
          <div style={{
            position: 'absolute', top: 0, left: 0, right: 0, zIndex: 10,
            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
            padding: '24px 40px',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
              {cfg.logoUrl && <img src={cfg.logoUrl} alt="" style={{ height: 36, objectFit: 'contain' }} />}
            </div>
            {showClock && <Clock textColor={textColor} showDate={showDate} dateFormat={dateFormat} />}
          </div>

          {/* Slide content */}
          <TransitionLayer
            contentKey={currentState + '-' + safeIndex + '-' + (currentSlide?.id || '')}
            transition={(cfg.transition || 'fade') as 'fade' | 'slide-left' | 'dissolve' | 'none'}
            transitionDuration={cfg.transitionDuration || 800}
          >
            <div style={{ width: '100%', height: '100%', paddingTop: 90 }}>
              {currentState === 'welcome' && currentSlide ? (
                <WelcomeView
                  slide={currentSlide as WelcomeSlide}
                  accentColor={accentColor}
                  textColor={textColor}
                />
              ) : currentSlide ? (
                <InfoView
                  slide={currentSlide as InfoSlide}
                  accentColor={accentColor}
                  textColor={textColor}
                />
              ) : null}
            </div>
          </TransitionLayer>

          {/* Footer: state indicator + footer text */}
          <div style={{
            position: 'absolute', bottom: 0, left: 0, right: 0, zIndex: 10,
            padding: '16px 40px',
            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          }}>
            <div style={{ fontSize: '0.8rem', color: textColor, opacity: 0.35 }}>
              {cfg.footerText || ''}
            </div>
            <StateIndicator currentState={currentState} accentColor={accentColor} textColor={textColor} />
          </div>
        </>
      )}

      {/* Idle overlay */}
      {hasIdle && cfg.idle && <IdleScreen isIdle={idle.isIdle} idle={cfg.idle} />}
    </div>
  );
}

export { ReceptionProgramTemplate };
export type { ReceptionProgramTemplateProps, ReceptionProgramConfig };
