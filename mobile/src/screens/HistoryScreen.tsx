import React from 'react';
import { Alert, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius, spacing, verdictBg, verdictColor } from '../theme';
import { formatRelativeTime, shortenAddress } from '../lib/format';
import type { ScanHistoryItem } from '../types';

interface Props {
  history: ScanHistoryItem[];
  onSelect: (mint: string) => void;
  onClear: () => void;
}

export function HistoryScreen({ history, onSelect, onClear }: Props) {
  function confirmClear() {
    Alert.alert('Clear scan history?', 'This removes locally stored recent scans from this device.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Clear', style: 'destructive', onPress: onClear },
    ]);
  }

  return (
    <View style={styles.root}>
      <View style={styles.header}>
        <View>
          <Text style={styles.title}>Scan History</Text>
          <Text style={styles.sub}>{history.length} recent {history.length === 1 ? 'scan' : 'scans'} on this device</Text>
        </View>
        {history.length > 0 && (
          <Pressable onPress={confirmClear} style={styles.clearBtn}>
            <Ionicons name="trash-outline" size={15} color={colors.extreme} />
            <Text style={styles.clearText}>Clear</Text>
          </Pressable>
        )}
      </View>

      <FlatList
        data={history}
        keyExtractor={(item) => item.mint}
        contentContainerStyle={styles.list}
        ListEmptyComponent={
          <View style={styles.empty}>
            <Ionicons name="time-outline" size={44} color={colors.textDim} />
            <Text style={styles.emptyTitle}>No scans yet</Text>
            <Text style={styles.emptySub}>Scanned tokens will appear here with their last rug-risk score.</Text>
          </View>
        }
        renderItem={({ item }) => (
          <Pressable
            onPress={() => onSelect(item.mint)}
            style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.surfaceElevated }]}
          >
            <View style={[styles.scoreBadge, { backgroundColor: verdictBg(item.verdict) }]}>
              <Text style={[styles.scoreText, { color: verdictColor(item.verdict) }]}>{item.riskScore}</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.symbol}>{item.symbol || shortenAddress(item.mint)}</Text>
              <Text style={styles.mint} numberOfLines={1}>{item.name || shortenAddress(item.mint, 8)}</Text>
              <Text style={styles.time}>{formatRelativeTime(item.scannedAt)} · {item.verdict}</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.textDim} />
          </Pressable>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: spacing.lg },
  title: { color: colors.text, fontSize: 22, fontWeight: '800' },
  sub: { color: colors.textMuted, fontSize: 12, marginTop: 2 },
  clearBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, padding: 8 },
  clearText: { color: colors.extreme, fontSize: 13, fontWeight: '700' },
  list: { paddingHorizontal: spacing.lg, paddingBottom: 24 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.sm,
  },
  scoreBadge: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  scoreText: { fontSize: 16, fontWeight: '800' },
  symbol: { color: colors.text, fontSize: 15, fontWeight: '800' },
  mint: { color: colors.textMuted, fontSize: 12, marginTop: 2 },
  time: { color: colors.textDim, fontSize: 11, marginTop: 3 },
  empty: { alignItems: 'center', paddingTop: 80, paddingHorizontal: 32 },
  emptyTitle: { color: colors.text, fontSize: 17, fontWeight: '800', marginTop: 12 },
  emptySub: { color: colors.textMuted, fontSize: 13, textAlign: 'center', marginTop: 6, lineHeight: 19 },
});
