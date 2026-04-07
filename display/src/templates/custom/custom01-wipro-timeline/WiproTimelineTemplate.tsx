import { useState, useCallback, useEffect, useRef } from 'react';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';
import { TimelineDataProvider, useTimelineData } from './context/TimelineDataContext';
import FullscreenContainer from './components/shared/FullscreenContainer';
import BackgroundGradient from './components/shared/BackgroundGradient';
import AmbientScene from './components/ambient/AmbientScene';
import SectorDetailView from './components/sector/SectorDetailView';
import { CENTERED_DANDELION_SIZE } from './constants/animation';
import type { AppState, SectorConfig } from './types';
import { usePresenceSensor } from '@/hooks/usePresenceSensor';
import './styles/global.css';

gsap.registerPlugin(useGSAP);

interface WiproTimelineConfig {
  inactivityTimeoutSec?: number;
  dandelionAnimationMode?: string;
  dandelionAnimationParams?: Record<string, number>;
  dandelionScaleMin?: number;
  dandelionScaleMax?: number;
  timelineData?: { dandelions: Array<{ sector: { id: string; label: string; color: string; glowColor: string }; placement: { x: number; y: number; size: number; delay: number } }>; milestones: Array<{ id: string; year: number; description: string; sectorId: string; decade: string }> } | null;
  [key: string]: unknown;
}

interface WiproTimelineTemplateProps {
  config: WiproTimelineConfig;
  instanceId: string;
}

interface DandelionAnimConfig {
  mode: string;
  params: Record<string, number>;
  scaleMin: number;
  scaleMax: number;
}

interface TimelineAppProps {
  inactivityTimeoutSec: number;
  dandelionAnim: DandelionAnimConfig;
}

function TimelineApp({ inactivityTimeoutSec, dandelionAnim }: TimelineAppProps) {
  const [appState, setAppState] = useState<AppState>('idle');
  const [selectedSector, setSelectedSector] = useState<SectorConfig | null>(null);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [currentDecade, setCurrentDecade] = useState<string | null>(null);
  const idleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTouchTime = useRef(0);
  const sensorClearTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sensorClearDebounced = useRef(false);
  const { data } = useTimelineData();

  // ── Presence sensor ──
  const { isPresent, sensorConnected } = usePresenceSensor({ enabled: true });

  const resetToIdle = useCallback(() => {
    setSelectedSector(null);
    setSelectedIndex(null);
    setCurrentDecade(null);
    setAppState('idle');
  }, []);

  // Check if idle conditions are met: no recent touch AND (sensor clear OR sensor offline)
  const checkIdle = useCallback(() => {
    const touchAge = Date.now() - lastTouchTime.current;
    const touchExpired = touchAge >= inactivityTimeoutSec * 1000;
    const sensorSaysClear = !sensorConnected || sensorClearDebounced.current;

    if (touchExpired && sensorSaysClear) {
      resetToIdle();
    }
  }, [inactivityTimeoutSec, sensorConnected, resetToIdle]);

  // Start or restart the idle countdown
  const scheduleIdleCheck = useCallback(() => {
    if (idleTimer.current) clearTimeout(idleTimer.current);
    idleTimer.current = setTimeout(checkIdle, inactivityTimeoutSec * 1000);
  }, [inactivityTimeoutSec, checkIdle]);

  // ── Sensor: wake on present, debounce clear ──
  useEffect(() => {
    if (!sensorConnected) return;

    if (isPresent) {
      // Sensor sees someone — cancel any clear debounce, wake from idle
      sensorClearDebounced.current = false;
      if (sensorClearTimer.current) {
        clearTimeout(sensorClearTimer.current);
        sensorClearTimer.current = null;
      }
      setAppState(function (prev) { return prev === 'idle' ? 'active' : prev; });
      // Clear idle timer — someone is here
      if (idleTimer.current) clearTimeout(idleTimer.current);
    } else {
      // Sensor says clear — debounce for 3s before believing it
      if (sensorClearTimer.current) clearTimeout(sensorClearTimer.current);
      sensorClearTimer.current = setTimeout(function () {
        sensorClearDebounced.current = true;
        scheduleIdleCheck();
      }, 3000);
    }
  }, [isPresent, sensorConnected, scheduleIdleCheck]);

  // ── Touch/mouse/keyboard activity — strongest keep-alive signal ──
  useEffect(() => {
    var handleActivity = function () {
      lastTouchTime.current = Date.now();
      setAppState(function (prev) { return prev === 'idle' ? 'active' : prev; });
      scheduleIdleCheck();
    };

    window.addEventListener('mousemove', handleActivity);
    window.addEventListener('keydown', handleActivity);
    window.addEventListener('touchstart', handleActivity);

    return function () {
      window.removeEventListener('mousemove', handleActivity);
      window.removeEventListener('keydown', handleActivity);
      window.removeEventListener('touchstart', handleActivity);
      if (idleTimer.current) clearTimeout(idleTimer.current);
      if (sensorClearTimer.current) clearTimeout(sensorClearTimer.current);
    };
  }, [scheduleIdleCheck]);

  const handleSelectSector = useCallback((sector: SectorConfig, index: number) => {
    setSelectedSector(sector);
    setSelectedIndex(index);
    setAppState('sector');
  }, []);

  const handleBack = resetToIdle;

  // ── Horizontal swipe between sectors ──
  const handleSwipeSector = useCallback((direction: -1 | 1) => {
    if (selectedIndex === null) return;
    const newIndex = selectedIndex + direction;
    if (newIndex < 0 || newIndex >= data.dandelions.length) return;
    const d = data.dandelions[newIndex];
    setSelectedSector({
      id: d.sector.id as SectorConfig['id'],
      label: d.sector.label,
      color: d.sector.color,
      glowColor: d.sector.glowColor,
    });
    setSelectedIndex(newIndex);
  }, [selectedIndex, data.dandelions]);

  return (
    <FullscreenContainer>
      <BackgroundGradient sectorColor={selectedSector?.color ?? null} />
      <AmbientScene
        appState={appState}
        selectedSector={selectedSector}
        selectedIndex={selectedIndex}
        onSelectSector={handleSelectSector}
        dandelionAnim={dandelionAnim}
      />
      {appState === 'sector' && selectedSector && (
        <SectorDetailView
          sector={selectedSector}
          dandelionSize={CENTERED_DANDELION_SIZE}
          onBack={handleBack}
          onSwipeSector={handleSwipeSector}
          initialDecade={currentDecade}
          onDecadeChange={setCurrentDecade}
        />
      )}
    </FullscreenContainer>
  );
}

export function WiproTimelineTemplate({ config }: WiproTimelineTemplateProps) {
  var dandelionAnim: DandelionAnimConfig = {
    mode: config.dandelionAnimationMode ?? 'breathing',
    params: config.dandelionAnimationParams ?? { scale: 1.05, duration: 3, delaySpread: 3 },
    scaleMin: config.dandelionScaleMin ?? 0.8,
    scaleMax: config.dandelionScaleMax ?? 1.5,
  };

  return (
    <div className="custom01-wipro-timeline" style={{ width: '100%', height: '100%' }}>
      <TimelineDataProvider initialData={config.timelineData ?? undefined}>
        <TimelineApp inactivityTimeoutSec={config.inactivityTimeoutSec ?? 15} dandelionAnim={dandelionAnim} />
      </TimelineDataProvider>
    </div>
  );
}
