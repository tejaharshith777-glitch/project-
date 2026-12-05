import type { Verdict, CheckStatus } from './types';

export const colors = {
  bg: '#070B14',
  surface: '#0E1524',
  surfaceElevated: '#141E33',
  border: '#1E2A44',
  borderBright: '#2D3E63',
  text: '#F2F6FF',
  textMuted: '#8B98B8',
  textDim: '#5A6785',
  solanaGreen: '#14F195',
  solanaPurple: '#9945FF',
  cyan: '#19FB9B',
  low: '#14F195',
  moderate: '#F5B014',
  high: '#FF7A1A',
  extreme: '#FF3B5C',
  info: '#4DA3FF',
  lowBg: 'rgba(20, 241, 149, 0.12)',
  moderateBg: 'rgba(245, 176, 20, 0.12)',
  highBg: 'rgba(255, 122, 26, 0.14)',
  extremeBg: 'rgba(255, 59, 92, 0.14)',
  infoBg: 'rgba(77, 163, 255, 0.12)',
} as const;

export function verdictColor(verdict: Verdict): string {
  switch (verdict) {
    case 'LOW':
      return colors.low;
    case 'MODERATE':
      return colors.moderate;
    case 'HIGH':
      return colors.high;
    case 'EXTREME':
      return colors.extreme;
    default:
      return colors.textMuted;
  }
}

export function verdictBg(verdict: Verdict): string {
  switch (verdict) {
    case 'LOW':
      return colors.lowBg;
    case 'MODERATE':
      return colors.moderateBg;
    case 'HIGH':
      return colors.highBg;
    case 'EXTREME':
      return colors.extremeBg;
    default:
      return colors.surfaceElevated;
  }
}

export function statusColor(status: CheckStatus): string {
  switch (status) {
    case 'pass':
      return colors.low;
    case 'warn':
      return colors.moderate;
    case 'fail':
      return colors.extreme;
    case 'unknown':
      return colors.textMuted;
    case 'info':
      return colors.info;
    default:
      return colors.textMuted;
  }
}

export function statusIcon(status: CheckStatus): 'checkmark-circle' | 'warning' | 'close-circle' | 'help-circle' | 'information-circle' {
  switch (status) {
    case 'pass':
      return 'checkmark-circle';
    case 'warn':
      return 'warning';
    case 'fail':
      return 'close-circle';
    case 'unknown':
      return 'help-circle';
    case 'info':
      return 'information-circle';
    default:
      return 'help-circle';
  }
}

export const radius = {
  sm: 8,
  md: 14,
  lg: 20,
  xl: 28,
  full: 999,
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
} as const;
