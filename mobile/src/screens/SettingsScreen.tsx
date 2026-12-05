import React from 'react';
import { Alert, Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { API_BASE_URL, SOLANA_CHAIN, SOLANA_RPC_URL } from '../config';
import { colors, radius, spacing } from '../theme';
import { shortenAddress } from '../lib/format';
import { SeekerVipCard } from '../components/SeekerVipCard';
import type { useSeekerWallet } from '../hooks/useSeekerWallet';
import type { HealthInfo } from '../types';

type WalletApi = ReturnType<typeof useSeekerWallet>;

interface Props {
  health: HealthInfo | null;
  healthError: string | null;
  onRetryHealth: () => void;
  wallet: WalletApi;
}

export function SettingsScreen({ health, healthError, onRetryHealth, wallet }: Props) {
  function confirmDisconnect() {
    if (!wallet.connected) return;
    Alert.alert('Disconnect wallet?', 'Revokes the Mobile Wallet Adapter authorization token for SeekerLens.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Disconnect', style: 'destructive', onPress: () => void wallet.disconnect() },
    ]);
  }

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.content}>
      <Text style={styles.title}>Wallet & Seeker</Text>

      <View style={styles.card}>
        <View style={styles.rowBetween}>
          <View style={{ flex: 1 }}>
            <Text style={styles.cardTitle}>
              {wallet.connected ? wallet.account?.label || 'Connected Wallet' : 'No Wallet Connected'}
            </Text>
            <Text style={styles.muted}>
              {wallet.connected ? wallet.account?.address : 'Uses Mobile Wallet Adapter (Seed Vault / Phantom / Solflare)'}
            </Text>
          </View>
          {wallet.connected && (
            <View style={styles.chainPill}>
              <Text style={styles.chainText}>{SOLANA_CHAIN}</Text>
            </View>
          )}
        </View>
        <View style={styles.btnRow}>
          {!wallet.connected ? (
            <Pressable style={styles.primaryBtn} onPress={() => void wallet.connect()} disabled={wallet.busy !== 'idle'}>
              <Ionicons name="wallet" size={16} color={colors.bg} />
              <Text style={styles.primaryBtnText}>Connect Wallet</Text>
            </Pressable>
          ) : (
            <>
              <Pressable style={styles.secondaryBtn} onPress={() => void wallet.connect()} disabled={wallet.busy !== 'idle'}>
                <Text style={styles.secondaryBtnText}>Switch Account</Text>
              </Pressable>
              <Pressable style={styles.dangerBtn} onPress={confirmDisconnect} disabled={wallet.busy !== 'idle'}>
                <Text style={styles.dangerBtnText}>Disconnect</Text>
              </Pressable>
            </>
          )}
        </View>
      </View>

      <View style={{ marginTop: spacing.md }}>
        <SeekerVipCard
          connected={wallet.connected}
          session={wallet.seekerSession}
          verifying={wallet.busy === 'verifying'}
          verifyStep={wallet.verifyStep}
          onVerify={() => void wallet.verifySeeker()}
        />
      </View>

      {wallet.lastError && <Text style={styles.errorText}>{wallet.lastError}</Text>}

      <Text style={[styles.title, { marginTop: spacing.xl }]}>Backend & Data Sources</Text>
      <View style={styles.card}>
        <InfoRow label="Proxy URL" value={API_BASE_URL} mono />
        <InfoRow
          label="Proxy status"
          value={
            health
              ? `Online · ${health.mode.toUpperCase()} (${health.coingeckoPlan})`
              : healthError
                ? 'Unreachable'
                : 'Checking…'
          }
          color={health ? (health.mode === 'live' ? colors.low : colors.moderate) : colors.extreme}
        />
        <InfoRow label="Solana RPC cross-check" value={health?.solanaRpcEnabled ? 'Enabled' : 'Disabled'} />
        <InfoRow
          label="Jupiter routing"
          value={health?.jupiterProxyEnabled ? 'Server relay (API key server-side)' : 'Keyless lite-api.jup.ag/swap/v1'}
        />
        <InfoRow label="Risk model" value={`v${health ? '1.0.0' : '1.0.0'} · 0–100 rug risk`} />
        <InfoRow
          label="Solana RPC"
          value={shortenAddress(SOLANA_RPC_URL.split('?')[0].replace(/^https?:\/\//, ''), 14)}
        />

        {healthError && <Text style={styles.errorText}>{healthError}</Text>}
        <Pressable style={[styles.secondaryBtn, { marginTop: spacing.md }]} onPress={onRetryHealth}>
          <Text style={styles.secondaryBtnText}>Re-check Proxy Connection</Text>
        </Pressable>
      </View>

      <View style={[styles.card, { marginTop: spacing.md }]}>
        <Text style={styles.cardTitle}>CoinGecko Onchain Endpoints Used</Text>
        <Text style={styles.code}>GET /onchain/networks/solana/tokens/{'{address}'}?include=top_pools</Text>
        <Text style={styles.code}>GET /onchain/networks/solana/tokens/{'{address}'}/info</Text>
        <Text style={styles.code}>GET /onchain/networks/solana/tokens/{'{address}'}/pools?page=1</Text>
        <Text style={styles.code}>GET /onchain/networks/solana/tokens/{'{address}'}/top_holders</Text>
        <Text style={[styles.muted, { marginTop: spacing.sm }]}>
          API keys live only on the proxy. No secrets are compiled into the APK.
        </Text>
      </View>

      <View style={[styles.card, { marginTop: spacing.md }]}>
        <Text style={styles.cardTitle}>About SeekerLens</Text>
        <Text style={styles.aboutText}>
          Built for the Solana Mobile Track · CoinGecko Long Tail Hackathon. Risk scores are transparent
          heuristics from onchain data — they cannot guarantee safety or detect off-chain multisig LP control.
          Always verify before trading.
        </Text>
        <Pressable
          onPress={() => Linking.openURL('https://github.com/tejaharshith777-glitch/project-')}
          style={styles.linkRow}
        >
          <Ionicons name="logo-github" size={16} color={colors.solanaGreen} />
          <Text style={styles.linkText}>github.com/tejaharshith777-glitch/project-</Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}

function InfoRow({ label, value, mono, color }: { label: string; value: string; mono?: boolean; color?: string }) {
  return (
    <View style={styles.infoRow}>
      <Text style={styles.infoLabel}>{label}</Text>
      <Text
        style={[styles.infoValue, mono && { fontFamily: 'monospace', fontSize: 11 }, color ? { color } : null]}
        numberOfLines={2}
      >
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { padding: spacing.lg, paddingBottom: 32 },
  title: { color: colors.text, fontSize: 20, fontWeight: '800', marginBottom: spacing.md },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
  },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  cardTitle: { color: colors.text, fontSize: 15, fontWeight: '800', marginBottom: 4 },
  muted: { color: colors.textMuted, fontSize: 12, lineHeight: 18 },
  chainPill: { backgroundColor: colors.lowBg, paddingHorizontal: 8, paddingVertical: 4, borderRadius: radius.sm },
  chainText: { color: colors.solanaGreen, fontSize: 10, fontWeight: '700' },
  btnRow: { flexDirection: 'row', gap: 8, marginTop: spacing.md },
  primaryBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.solanaGreen,
    borderRadius: radius.md,
    paddingVertical: 11,
  },
  primaryBtnText: { color: colors.bg, fontSize: 13, fontWeight: '800' },
  secondaryBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.borderBright,
    borderRadius: radius.md,
    paddingVertical: 11,
    paddingHorizontal: 12,
  },
  secondaryBtnText: { color: colors.text, fontSize: 13, fontWeight: '700' },
  dangerBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.extremeBg,
    borderWidth: 1,
    borderColor: 'rgba(255,59,92,0.4)',
    borderRadius: radius.md,
    paddingVertical: 11,
  },
  dangerBtnText: { color: colors.extreme, fontSize: 13, fontWeight: '700' },
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 12,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  infoLabel: { color: colors.textMuted, fontSize: 12, flexShrink: 0 },
  infoValue: { color: colors.text, fontSize: 12, fontWeight: '600', textAlign: 'right', flexShrink: 1 },
  code: { color: '#C49BFF', fontSize: 11, fontFamily: 'monospace', marginTop: 6 },
  aboutText: { color: colors.textMuted, fontSize: 12, lineHeight: 18 },
  linkRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: spacing.md },
  linkText: { color: colors.solanaGreen, fontSize: 12, fontWeight: '600' },
  errorText: { color: colors.extreme, fontSize: 12, lineHeight: 18, marginTop: spacing.sm },
});
