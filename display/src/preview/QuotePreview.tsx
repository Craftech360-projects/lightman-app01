import React, { useMemo } from 'react';
import { AppShellContext, type AppShellContextValue } from '@/components/core/AppShell';
import { initFromProvisioning } from '@/lib/config';
import type { QuoteScrollConfig } from '@/lib/types';
import { QuoteScrollTemplate } from '@/templates/app08-quote-scroll/QuoteScrollTemplate';

// ==========================================
// QuotePreview — LOCAL REVIEW ONLY
// Renders app08-quote-scroll with sample data and a mock AppShell context so the
// new in-place search UI can be reviewed in the browser without a running server.
// Open at: http://localhost:3403/display/preview?preview=quote-scroll
// (Temporary harness — safe to delete once the change is approved.)
// ==========================================

const SAMPLE_QUOTES = [
  { id: '1', quote: 'The only way to do great work is to love what you do.', author: 'Steve Jobs' },
  { id: '2', quote: 'In the middle of every difficulty lies opportunity.', author: 'Albert Einstein' },
  { id: '3', quote: 'The future belongs to those who believe in the beauty of their dreams.', author: 'Eleanor Roosevelt' },
  { id: '4', quote: 'It always seems impossible until it is done.', author: 'Nelson Mandela' },
  { id: '5', quote: 'Whether you think you can or you think you cannot, you are right.', author: 'Henry Ford' },
  { id: '6', quote: 'The best way to predict the future is to invent it.', author: 'Alan Kay' },
  { id: '7', quote: 'Simplicity is the ultimate sophistication.', author: 'Leonardo da Vinci' },
  { id: '8', quote: 'Stay hungry, stay foolish.', author: 'Stewart Brand' },
  { id: '9', quote: 'What we think, we become.', author: 'Buddha' },
  { id: '10', quote: 'Quality is not an act, it is a habit.', author: 'Aristotle' },
];

export function QuotePreview() {
  // Dummy credentials so config()/useHeartbeat don't throw. Heartbeat POSTs will
  // fail silently (no server) — that's expected and harmless in preview.
  initFromProvisioning('preview-device', 'preview-key');

  const cfg = useMemo<QuoteScrollConfig>(() => ({
    instanceId: 'preview-instance',
    templateType: 'app08-quote-scroll',
    deviceId: 'preview-device',
    name: 'Quote Preview',
    quotes: SAMPLE_QUOTES,
    scrollSpeed: 40,
    searchEnabled: true,
    backgroundColor: '#0f172a',
    textColor: '#f8fafc',
    accentColor: '#c3b47d',
    quoteFontSizeRem: 2.6,
    searchInactivityTimeout: 60,
  }), []);

  const ctx = useMemo<AppShellContextValue>(() => ({
    instanceId: 'preview-instance',
    templateType: 'app08-quote-scroll',
    config: cfg,
    isIdle: false,
    connectionState: 'disconnected',
    send: () => {},
  }), [cfg]);

  return React.createElement(
    'div',
    { style: { position: 'fixed', inset: 0, overflow: 'hidden', background: '#000' } },
    React.createElement(
      AppShellContext.Provider,
      { value: ctx },
      React.createElement(QuoteScrollTemplate, { config: cfg, instanceId: 'preview-instance' })
    )
  );
}
