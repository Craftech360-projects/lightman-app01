// Mirror of the server snapshot shape (server/src/services/ipPortfolio.ts).
export interface LabelCount {
  label: string;
  count: number;
}

export interface YearCount {
  year: number;
  count: number;
}

export interface PortfolioSnapshot {
  patents: {
    total: number;
    granted: number;
    pending: number;
    families: number;
    byTechnologyArea: LabelCount[];
    byCountry: LabelCount[];
    byFilingYear: YearCount[];
    cumulativeByGrantYear: YearCount[];
    latestYear: number | null;
    latestYearCount: number;
    prevYear: number | null;
    prevYearCount: number;
    growthMultiple: number | null;
    growthFrom: { year: number; value: number } | null;
    growthTo: { year: number; value: number } | null;
  };
  ipAssets: {
    total: number;
    byGbl: LabelCount[];
    byMarketSegment: LabelCount[];
  };
  meta: {
    siteId: string | null;
    hasData: boolean;
  };
}

export interface IpPortfolioConfig {
  templateType?: 'custom12-ip-portfolio';
  deviceId?: string;
  // Optional: pin the dashboard to a specific site's imported data.
  siteId?: string;
  // Optional: how many technology-area bars to show (default 20).
  maxTechnologyBars?: number;
  // Optional: seconds the finished board rests before the charts redraw.
  // 0 (the default) keeps the original continuous, back-to-back animation.
  animationGapSeconds?: number;
  // Optional: embed a snapshot directly (used by the local preview / static setups).
  snapshot?: PortfolioSnapshot;
  [key: string]: unknown;
}
