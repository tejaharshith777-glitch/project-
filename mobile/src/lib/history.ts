import AsyncStorage from '@react-native-async-storage/async-storage';
import type { ScanHistoryItem, TokenReport } from '../types';

const HISTORY_KEY = '@seekerlens/scan_history_v1';
const MAX_ITEMS = 25;

export async function loadHistory(): Promise<ScanHistoryItem[]> {
  try {
    const raw = await AsyncStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as ScanHistoryItem[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function recordScan(report: TokenReport): Promise<ScanHistoryItem[]> {
  const item: ScanHistoryItem = {
    mint: report.token.address,
    symbol: report.token.symbol,
    name: report.token.name,
    imageUrl: report.token.imageUrl,
    riskScore: report.risk.riskScore,
    verdict: report.risk.verdict,
    scannedAt: report.scannedAt,
  };
  const existing = await loadHistory();
  const next = [item, ...existing.filter((x) => x.mint !== item.mint)].slice(0, MAX_ITEMS);
  try {
    await AsyncStorage.setItem(HISTORY_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
  return next;
}

export async function clearHistory(): Promise<void> {
  try {
    await AsyncStorage.removeItem(HISTORY_KEY);
  } catch {
    // ignore
  }
}
