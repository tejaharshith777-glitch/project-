import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Stop } from 'react-native-svg';
import { colors, radius, verdictBg, verdictColor } from '../theme';
import type { Verdict } from '../types';

interface Props {
  score: number;
  verdict: Verdict;
  isReferenceAsset?: boolean;
}

const VERDICT_LABEL: Record<Verdict, string> = {
  LOW: 'LOW RISK',
  MODERATE: 'MODERATE',
  HIGH: 'HIGH RISK',
  EXTREME: 'EXTREME',
};

export function RiskGauge({ score, verdict, isReferenceAsset = false }: Props) {
  const size = 188;
  const strokeWidth = 14;
  const radiusPx = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radiusPx;
  const arcFraction = 0.75; // 270-degree gauge
  const trackLength = circumference * arcFraction;
  const clamped = Math.max(0, Math.min(100, score));
  const progressLength = (clamped / 100) * trackLength;
  const accent = verdictColor(verdict);

  return (
    <View style={styles.wrapper}>
      <View style={{ width: size, height: size }}>
        <Svg width={size} height={size} style={styles.svg}>
          <Defs>
            <LinearGradient id="gaugeGrad" x1="0%" y1="0%" x2="100%" y2="100%">
              <Stop offset="0%" stopColor={colors.solanaPurple} />
              <Stop offset="100%" stopColor={accent} />
            </LinearGradient>
          </Defs>
          <Circle
            cx={size / 2}
            cy={size / 2}
            r={radiusPx}
            stroke={colors.border}
            strokeWidth={strokeWidth}
            fill="none"
            strokeDasharray={`${trackLength} ${circumference}`}
            strokeLinecap="round"
            rotation={135}
            origin={`${size / 2}, ${size / 2}`}
          />
          {clamped > 0 && (
            <Circle
              cx={size / 2}
              cy={size / 2}
              r={radiusPx}
              stroke="url(#gaugeGrad)"
              strokeWidth={strokeWidth}
              fill="none"
              strokeDasharray={`${Math.max(2, progressLength)} ${circumference}`}
              strokeLinecap="round"
              rotation={135}
              origin={`${size / 2}, ${size / 2}`}
            />
          )}
        </Svg>
        <View style={styles.center} pointerEvents="none">
          <Text style={styles.caption}>RUG RISK</Text>
          <Text style={[styles.score, { color: accent }]}>{clamped}</Text>
          <Text style={styles.outOf}>/ 100</Text>
        </View>
      </View>
      <View style={[styles.pill, { backgroundColor: verdictBg(verdict), borderColor: accent }]}>
        <View style={[styles.dot, { backgroundColor: accent }]} />
        <Text style={[styles.pillText, { color: accent }]}>
          {isReferenceAsset ? 'REFERENCE ASSET' : VERDICT_LABEL[verdict]}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: { alignItems: 'center', marginVertical: 4 },
  svg: { position: 'absolute', top: 0, left: 0 },
  center: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    paddingBottom: 6,
  },
  caption: { color: colors.textMuted, fontSize: 11, fontWeight: '700', letterSpacing: 1.6 },
  score: { fontSize: 54, fontWeight: '800', lineHeight: 60, fontVariant: ['tabular-nums'] },
  outOf: { color: colors.textDim, fontSize: 12, fontWeight: '600' },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: -18,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: radius.full,
    borderWidth: 1,
  },
  dot: { width: 7, height: 7, borderRadius: 4 },
  pillText: { fontSize: 12, fontWeight: '800', letterSpacing: 1 },
});
