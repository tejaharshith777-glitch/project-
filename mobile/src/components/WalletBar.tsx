import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { colors, radius } from '../theme';
import { shortenAddress } from '../lib/format';
import type { HealthInfo } from '../types';

interface Props {
  connected: boolean;
  address?: string;
  isSeekerVip: boolean;
  busy: boolean;
  health: HealthInfo | null;
  onWalletPress: () => void;
}

export function WalletBar({ connected, address, isSeekerVip, busy, health, onWalletPress }: Props) {
  const isLive = health?.mode === 'live';
  return (
    <View style={styles.bar}>
      <View style={styles.brandWrap}>
        <LinearGradient
          colors={[colors.solanaPurple, colors.solanaGreen]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.logoMark}
        >
          <Ionicons name="scan" size={18} color={colors.bg} />
        </LinearGradient>
        <View>
          <Text style={styles.brand}>SeekerLens</Text>
          <View style={styles.modeRow}>
            <View style={[styles.modeDot, { backgroundColor: health ? (isLive ? colors.low : colors.moderate) : colors.textDim }]} />
            <Text style={styles.modeText}>
              {!health ? 'PROXY OFFLINE' : isLive ? 'LIVE · COINGECKO' : 'DEMO · FIXTURES'}
            </Text>
          </View>
        </View>
      </View>

      <Pressable
        onPress={onWalletPress}
        accessibilityRole="button"
        style={({ pressed }) => [
          styles.walletBtn,
          isSeekerVip && styles.vipBtn,
          pressed && { opacity: 0.8 },
        ]}
      >
        {busy ? (
          <ActivityIndicator size="small" color={colors.solanaGreen} />
        ) : (
          <>
            <Ionicons
              name={isSeekerVip ? 'shield-checkmark' : connected ? 'wallet' : 'wallet-outline'}
              size={15}
              color={isSeekerVip ? colors.solanaGreen : colors.text}
            />
            <Text style={[styles.walletText, isSeekerVip && { color: colors.solanaGreen }]}>
              {connected ? shortenAddress(address) : 'Connect'}
            </Text>
          </>
        )}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    backgroundColor: colors.bg,
  },
  brandWrap: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  logoMark: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brand: { color: colors.text, fontSize: 17, fontWeight: '800', letterSpacing: -0.3 },
  modeRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 1 },
  modeDot: { width: 5, height: 5, borderRadius: 3 },
  modeText: { color: colors.textMuted, fontSize: 9, fontWeight: '700', letterSpacing: 0.8 },
  walletBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.borderBright,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.full,
    minWidth: 96,
    justifyContent: 'center',
  },
  vipBtn: { borderColor: colors.solanaGreen, backgroundColor: colors.lowBg },
  walletText: { color: colors.text, fontSize: 12, fontWeight: '700', fontVariant: ['tabular-nums'] },
});
