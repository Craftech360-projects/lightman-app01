import React, { useMemo } from 'react';
import { initFromProvisioning } from '@/lib/config';
import { Custom12IpPortfolioTemplate } from '@/templates/custom/custom12-ip-portfolio';
import type { IpPortfolioConfig, PortfolioSnapshot } from '@/templates/custom/custom12-ip-portfolio/types';

// ==========================================
// IpPortfolioPreview — LOCAL REVIEW ONLY
// Renders custom12-ip-portfolio (Page-2 dashboard) with a sample snapshot so the
// layout can be reviewed without a running server or imported data.
// Open at: http://localhost:3403/display/preview?preview=ip-portfolio
// (Temporary harness — safe to delete once approved.)
// ==========================================

const SAMPLE: PortfolioSnapshot = {
  patents: {
    total: 2053,
    granted: 1880,
    pending: 173,
    families: 1017,
    byTechnologyArea: [
      { label: 'Artificial Intelligence (AI)/Machine Learning (ML)', count: 612 },
      { label: 'Process Automation', count: 291 },
      { label: 'Telecom (5G)', count: 214 },
      { label: 'Autonomous Vehicle', count: 128 },
      { label: 'Cybersecurity', count: 121 },
      { label: 'Data Management', count: 92 },
      { label: 'Image Analytics', count: 74 },
      { label: 'Internet of Things (IoT)', count: 66 },
      { label: 'Business Process Automation', count: 61 },
      { label: 'Data Analytics', count: 58 },
      { label: 'Application Management Tech', count: 47 },
      { label: 'Augmented Reality (AR) / Virtual Reality (VR)', count: 41 },
      { label: 'Human-Machine Interaction (HMI)', count: 33 },
      { label: 'Storage Area Network (SAN)', count: 29 },
      { label: 'Health Tech', count: 27 },
      { label: 'Blockchain', count: 24 },
      { label: 'Semiconductor', count: 21 },
      { label: 'Video Analytics', count: 18 },
      { label: 'Robotic Process Automation (RPA)', count: 15 },
      { label: 'Cloud', count: 12 },
    ],
    byCountry: [
      { label: 'US', count: 980 },
      { label: 'IN', count: 760 },
      { label: 'EP', count: 160 },
      { label: 'CN', count: 120 },
    ],
    byFilingYear: [
      { year: 2018, count: 210 },
      { year: 2019, count: 240 },
      { year: 2020, count: 260 },
      { year: 2021, count: 90 },
      { year: 2023, count: 30 },
      { year: 2024, count: 49 },
    ],
    cumulativeByGrantYear: [
      { year: 2012, count: 159 },
      { year: 2014, count: 320 },
      { year: 2016, count: 560 },
      { year: 2018, count: 920 },
      { year: 2020, count: 1320 },
      { year: 2022, count: 1680 },
      { year: 2024, count: 1900 },
      { year: 2025, count: 1999 },
    ],
    latestYear: 2024,
    latestYearCount: 49,
    prevYear: 2023,
    prevYearCount: 30,
    growthMultiple: 12,
    growthFrom: { year: 2012, value: 159 },
    growthTo: { year: 2025, value: 1999 },
  },
  ipAssets: {
    total: 869,
    byGbl: [
      { label: 'WEE -ENGG', count: 240 },
      { label: 'FSC - WDC', count: 150 },
      { label: 'FSC - CIS', count: 120 },
      { label: 'WEF - ENTERPRISE APPLICATIONS', count: 110 },
      { label: 'WC - D&C', count: 95 },
      { label: 'WEF - DOP', count: 60 },
      { label: 'WEF - CRS', count: 40 },
      { label: 'LAB45', count: 30 },
      { label: 'WEF-DA&AI', count: 24 },
    ],
    byMarketSegment: [{ label: 'All', count: 300 }],
  },
  meta: { siteId: null, hasData: true },
};

export function IpPortfolioPreview() {
  initFromProvisioning('preview-device', 'preview-key');

  const cfg = useMemo<IpPortfolioConfig>(
    () => ({
      templateType: 'custom12-ip-portfolio',
      deviceId: 'preview-device',
      snapshot: SAMPLE,
      maxTechnologyBars: 12,
    }),
    [],
  );

  return React.createElement(
    'div',
    { style: { position: 'fixed', inset: 0, overflow: 'hidden', background: '#fff' } },
    React.createElement(Custom12IpPortfolioTemplate, { config: cfg, instanceId: 'preview-instance' }),
  );
}
