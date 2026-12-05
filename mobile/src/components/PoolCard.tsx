import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius, spacing } from '../theme';
import { formatAge, formatUsd, shortenAddress } from '../lib/format';
import type { PoolSummary } from '../types';

export function PoolCard({ pool, index }: { pool: PoolSummary; index: number }) {
  const total = pool.buys24h + pool.sells24h;
  const buyFrac = total > 0 ? pool.buys24h / total : 0.5;
  const fresh = pool.ageHours !== null && pool.ageHours < 24;

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <View style={styles.titleWrap}>
          {index === 0 && (
            <View style={styles.mainBadge}>
              <Text style={styles.mainBadgeText}>DEEPEST</Text>
            </View>
          )}
          <Text style={styles.title}>{pool.name || 'Pool'}</Text>
          <Text style={styles.dex}>{pool.dexName}</Text>
        </View>
        <View style={styles.liqWrap}>
          <Text style={styles.liq}>{formatUsd(pool.liquidityUsd)}</Text>
          <Text style={styles.liqLabel}>reserves</Text>
        </View>
      </View>

      <View style={styles.metaRow}>
        <View style={styles.metaItem}>
          <Ionicons name="time-outline" size={13} color={fresh ? colors.moderate : colors.textMuted} />
          <Text style={[styles.metaText, fresh && { color: colors.moderate }]}>{formatAge(pool.ageHours)}</Text>
        </View>
        <Text style={styles.metaText}>24h Vol {formatUsd(pool.volume24hUsd)}</Text>
        <Text style={styles.addr}>{shortenAddress(pool.address)}</Text>
      </View>

      <View style={styles.barTrack}>
        <View style={[styles.barBuy, { flex: buyFrac }]} />
        <View style={[styles.barSell, { flex: 1 - buyFrac }]} />
      </View>
      <View style={styles.bsRow}>
        <Text style={styles.buys}>{pool.buys24h} buys</Text>
        <Text style={styles.sells}>{pool.sells24h} sells</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    marginBottom: spacing.sm,
  },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  titleWrap: { flex: 1, paddingRight: 8 },
  mainBadge: {
    alignSelf: 'flex-start',
    backgroundColor: 'rgba(153,69,255,0.18)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    marginBottom: 4,
  },
  mainBadgeText: { color: '#C49BFF', fontSize: 9, fontWeight: '800', letterSpacing: 0.8 },
  title: { color: colors.text, fontSize: 14, fontWeight: '700' },
  dex: { color: colors.textMuted, fontSize: 12, marginTop: 2 },
  liqWrap: { alignItems: 'flex-end' },
  liq: { color: colors.text, fontSize: 16, fontWeight: '800', fontVariant: ['tabular-nums'] },
  liqLabel: { color: colors.textDim, fontSize: 10 },
  metaRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 10, gap: 8 },
  metaItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  metaText: { color: colors.textMuted, fontSize: 11 },
  addr: { color: colors.textDim, fontSize: 10, fontFamily: 'monospace' },
  barTrack: { flexDirection: 'row', height: 5, borderRadius: 3, overflow: 'hidden', marginTop: 10, backgroundColor: colors.border },
  barBuy: { backgroundColor: colors.solanaGreen },
  barSell: { backgroundColor: colors.extreme },
  bsRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 5 },
  buys: { color: colors.low, fontSize: 11, fontWeight: '600' },
  sells: { color: colors.extreme, fontSize: 11, fontWeight: '600' },
});
