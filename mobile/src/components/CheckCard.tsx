import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius, spacing, statusColor, statusIcon } from '../theme';
import type { RiskCheck } from '../types';

export function CheckCard({ check }: { check: RiskCheck }) {
  const [expanded, setExpanded] = useState(false);
  const accent = statusColor(check.status);
  const icon = statusIcon(check.status);
  const showPoints = check.maxPoints > 0;

  return (
    <Pressable
      onPress={() => setExpanded((v) => !v)}
      accessibilityRole="button"
      accessibilityState={{ expanded }}
      style={({ pressed }) => [styles.card, pressed && styles.pressed]}
    >
      <View style={styles.row}>
        <Ionicons name={icon} size={22} color={accent} style={styles.icon} />
        <View style={styles.body}>
          <Text style={styles.label}>{check.label}</Text>
          <Text style={styles.summary} numberOfLines={expanded ? undefined : 2}>
            {check.summary}
          </Text>
        </View>
        <View style={styles.right}>
          {showPoints ? (
            <View style={[styles.pointsBadge, { backgroundColor: check.points > 0 ? 'rgba(255,59,92,0.12)' : colors.lowBg }]}>
              <Text style={[styles.pointsText, { color: check.points > 0 ? (check.status === 'warn' ? colors.moderate : colors.extreme) : colors.low }]}>
                {check.points > 0 ? `+${check.points}` : '0'}
              </Text>
            </View>
          ) : null}
          <Ionicons
            name={expanded ? 'chevron-up' : 'chevron-down'}
            size={16}
            color={colors.textDim}
          />
        </View>
      </View>
      {expanded && (
        <View style={styles.details}>
          <Text style={styles.detailText}>{check.detail}</Text>
          <Text style={styles.sourceText}>Source: {check.source}</Text>
        </View>
      )}
    </Pressable>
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
  pressed: { backgroundColor: colors.surfaceElevated },
  row: { flexDirection: 'row', alignItems: 'flex-start' },
  icon: { marginTop: 1, marginRight: 10 },
  body: { flex: 1, paddingRight: 8 },
  label: { color: colors.text, fontSize: 14, fontWeight: '700', marginBottom: 3 },
  summary: { color: colors.textMuted, fontSize: 13, lineHeight: 18 },
  right: { alignItems: 'flex-end', gap: 6 },
  pointsBadge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: radius.sm },
  pointsText: { fontSize: 12, fontWeight: '800', fontVariant: ['tabular-nums'] },
  details: {
    marginTop: spacing.md,
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  detailText: { color: colors.textMuted, fontSize: 13, lineHeight: 19 },
  sourceText: {
    color: colors.textDim,
    fontSize: 11,
    fontFamily: 'monospace',
    marginTop: spacing.sm,
  },
});
