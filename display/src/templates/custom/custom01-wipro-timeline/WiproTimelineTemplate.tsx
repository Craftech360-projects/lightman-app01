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
  const inactivityTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { data } = useTimelineData();

  // ── Presence sensor: hardware-driven activity detection ──
  const { isPresent, sensorConnected } = usePresenceSensor({ enabled: true });

  // Reset everything back to idle
  const resetToIdle = useCallback(() => {
    setSelectedSector(null);
    setSelectedIndex(null);
    setCurrentDecade(null);
    setAppState('idle');
  }, []);

  // Sensor-driven: wake on presence, idle on absence
  useEffect(() => {
    if (!sensorConnected) return;

    if (isPresent) {
      setAppState((prev) => (prev === 'idle' ? 'active' : prev));
      if (inactivityTimer.current) clearTimeout(inactivityTimer.current);
    } else {
      if (inactivityTimer.current) clearTimeout(inactivityTimer.current);
      inactivityTimer.current = setTimeout(() => {
        resetToIdle();
      }, inactivityTimeoutSec * 1000);
    }
  }, [isPresent, sensorConnected, inactivityTimeoutSec, resetToIdle]);

  // ── Touch/mouse fallback: always active as complement ──
  useEffect(() => {
    const resetTimer = () => {
      if (inactivityTimer.current) clearTimeout(inactivityTimer.current);
      inactivityTimer.current = setTimeout(() => {
        resetToIdle();
      }, inactivityTimeoutSec * 1000);
    };

    const handleActivity = () => {
      setAppState((prev) => {
        if (prev === 'idle') return 'active';
        return prev;
      });
      resetTimer();
    };

    window.addEventListener('mousemove', handleActivity);
    window.addEventListener('keydown', handleActivity);
    window.addEventListener('touchstart', handleActivity);

    return () => {
      window.removeEventListener('mousemove', handleActivity);
      window.removeEventListener('keydown', handleActivity);
      window.removeEventListener('touchstart', handleActivity);
      if (inactivityTimer.current) clearTimeout(inactivityTimer.current);
    };
  }, [inactivityTimeoutSec, resetToIdle]);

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

  // Debug overlay — shows viewport dimensions on screen
  const [debugInfo, setDebugInfo] = useState('');
  useEffect(() => {
    const update = () => setDebugInfo(`${window.innerWidth}x${window.innerHeight} dpr=${window.devicePixelRatio} scr=${screen.width}x${screen.height}`);
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);

  return (
    <FullscreenContainer>
      <div style={{
        position: 'absolute',
        bottom: 12,
        left: 12,
        zIndex: 9999,
        background: 'rgba(0, 0, 0, 0.85)',
        color: '#0f0',
        padding: '4px 12px',
        borderRadius: 6,
        fontSize: 14,
        fontFamily: 'monospace',
        pointerEvents: 'none',
      }}>
        {debugInfo}
      </div>
      {!sensorConnected && (
        <div style={{
          position: 'absolute',
          top: 12,
          right: 12,
          zIndex: 9999,
          background: 'rgba(255, 60, 60, 0.85)',
          color: '#fff',
          padding: '4px 12px',
          borderRadius: 6,
          fontSize: 12,
          fontFamily: 'monospace',
          pointerEvents: 'none',
        }}>
          Sensor offline
        </div>
      )}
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
