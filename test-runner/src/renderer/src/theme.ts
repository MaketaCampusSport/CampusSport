import { useEffect, useState } from 'react';
import type { SuiteId } from '@shared/types';

/**
 * Chart colours (dataviz reference palette). Each suite keeps its categorical slot whatever is selected,
 * so a filter never repaints a suite. Light and dark are separate validated steps, not a flip.
 */
export interface ChartTheme {
  mode: 'light' | 'dark';
  surface: string;
  ink: string;
  ink2: string;
  grid: string;
  axis: string;
  suite: Record<SuiteId, string>;
  passed: string;
  failed: string;
  skipped: string;
  /** Label colour inside a filled block. */
  onFill: Record<'passed' | 'failed' | 'skipped', string>;
  /** Label colour inside a suite-coloured block (near-black on light yellow, per the palette). */
  onSuite: Record<SuiteId, string>;
  /** Status fills for error and cancelled (passed/failed above), with their label colours. */
  error: string;
  cancelled: string;
  onStatus: Record<'error' | 'cancelled', string>;
}

const LIGHT: ChartTheme = {
  mode: 'light',
  surface: '#ffffff',
  ink: '#191919',
  ink2: '#666666',
  grid: '#e7e7e7',
  axis: '#c2c2c2',
  suite: { 'backend-unit': '#257de0', 'frontend-unit': '#f47230', 'backend-e2e': '#00b894', 'backend-security': '#f2a600' },
  passed: '#0aac23',
  failed: '#dc3c3d',
  skipped: '#c2c2c2',
  onFill: { passed: '#ffffff', failed: '#ffffff', skipped: '#0b0b0b' },
  onSuite: { 'backend-unit': '#ffffff', 'frontend-unit': '#ffffff', 'backend-e2e': '#ffffff', 'backend-security': '#0b0b0b' },
  error: '#f18a59',
  cancelled: '#fbb315',
  onStatus: { error: '#0b0b0b', cancelled: '#0b0b0b' },
};

const DARK: ChartTheme = {
  mode: 'dark',
  surface: '#191919',
  ink: '#efefef',
  ink2: '#9c9c9c',
  grid: '#303030',
  axis: '#474747',
  suite: { 'backend-unit': '#338ced', 'frontend-unit': '#e76624', 'backend-e2e': '#00a888', 'backend-security': '#d28e05' },
  passed: '#0aac23',
  failed: '#dc3c3d',
  skipped: '#5c5c5c',
  onFill: { passed: '#ffffff', failed: '#ffffff', skipped: '#ffffff' },
  onSuite: { 'backend-unit': '#ffffff', 'frontend-unit': '#ffffff', 'backend-e2e': '#ffffff', 'backend-security': '#ffffff' },
  error: '#f18a59',
  cancelled: '#fbb315',
  onStatus: { error: '#0b0b0b', cancelled: '#0b0b0b' },
};

const query = () => window.matchMedia('(prefers-color-scheme: dark)');

export function useChartTheme(): ChartTheme {
  const [dark, setDark] = useState(() => query().matches);
  useEffect(() => {
    const mq = query();
    const update = () => setDark(mq.matches);
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);
  return dark ? DARK : LIGHT;
}
