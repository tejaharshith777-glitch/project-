import React, { useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, radius, spacing } from '../theme';
import {
  formatAge,
  formatCompact,
  formatPct,
  formatPrice,
  formatUsd,
  shortenAddress,
} from '../lib/format';
import { RiskGauge } from '../components/RiskGauge';
import { CheckCard } from '../components/CheckCard';
import { MetricTile } from '../components/MetricTile';
import { PoolCard } from '../components/PoolCard';
import { SeekerVipCard } from '../components/SeekerVipCard';
import { SwapSheet } from '../components/SwapSheet';
import type { useSeekerWallet } from '../hooks/useSeekerWallet';
import type { HealthInfo, TokenReport } from '../types';

type WalletApi = ReturnType<typeof useSeekerWallet>;

interface Props {
  report: TokenReport;
  health: HealthInfo | null;
  wallet: WalletApi;
  onBack: () => void;
  onRefresh: () => void;
  refreshing: boolean;
}

export function ReportScreen({ report, health, wallet, onBack, onRefresh, refreshing }: Props) {
  const insets = useSafeAreaInsets();
  const [swapVisible, setSwapVisible] = useState(false);
  const [copied, setCopied] = useState(false);
  const [tab, setTab] = useState<'checks' | 'pools' | 'holders'>('checks');

  const { token, market, security, risk, pools } = report;
  const symbol = token.symbol || shortenAddress(token.address);
  const changeColor =
    market.priceChange24hPct === null
      ? colors.text
      : market.priceChange24hPct >= 0
        ? colors.low
        : colors.extreme;
  const blocked = !risk.tradeGuardrails.swapAllowed;

  async function copyMint() {
    await Clipboard.setStringAsync(token.address);
    setCopied(true);
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setTimeout(() => setCopied(false), 1600);
  }

  return (
    <View style={styles.root}>
      <View style={styles.topBar}>
        <Pressable onPress={onBack} style={styles.backBtn} accessibilityRole="button" accessibilityLabel="Back to scanner">
          <Ionicons name="arrow-back" size={20} color={colors.text} />
          <Text style={styles.backText}>Scan</Text>
        </Pressable>
        <Pressable onPress={onRefresh} disabled={refreshing} style={styles.refreshBtn}>
          <Ionicons
            name="refresh"
            size={18}
            color={refreshing ? colors.textDim : colors.solanaGreen}
          />
          <Text style={[styles.refreshText, refreshing && { color: colors.textDim }]}>
            {refreshing ? 'Updating…' : 'Refresh'}
          </Text>
        </Pressable>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        {report.isDemoData && (
          <View style={styles.demoBanner}>
            <Ionicons name="flask" size={16} color={colors.moderate} />
            <Text style={styles.demoText}>
              {report.usedDemoFallback ? 'DEMO FALLBACK' : 'OFFLINE DEMO DATA'} — Set COINGECKO_API_KEY on the
              proxy for live mainnet data.
            </Text>
          </View>
        )}

        <View style={styles.tokenHeader}>
          {token.imageUrl ? (
            <Image source={{ uri: token.imageUrl }} style={styles.tokenLogo} contentFit="cover" transition={150} />
          ) : (
            <View style={[styles.tokenLogo, styles.tokenLogoFallback]}>
              <Text style={styles.tokenLogoLetter}>{symbol.slice(0, 2).toUpperCase()}</Text>
            </View>
          )}
          <View style={{ flex: 1 }}>
            <Text style={styles.tokenName} numberOfLines={1}>{token.name || 'Unknown Token'}</Text>
            <Pressable onPress={copyMint} style={styles.mintRow}>
              <Text style={styles.mintText}>{shortenAddress(token.address, 6)}</Text>
              <Ionicons name={copied ? 'checkmark' : 'copy-outline'} size={12} color={copied ? colors.low : colors.textMuted} />
            </Pressable>
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={styles.price}>{formatPrice(market.priceUsd)}</Text>
            <Text style={[styles.change, { color: changeColor }]}>{formatPct(market.priceChange24hPct, true)} 24h</Text>
          </View>
        </View>

        <View style={styles.gaugeCard}>
          <RiskGauge score={risk.riskScore} verdict={risk.verdict} isReferenceAsset={risk.isReferenceAsset} />
          <Text style={styles.headline}>{risk.headline}</Text>
          <View style={styles.metaBadges}>
            <View style={styles.metaBadge}>
              <Ionicons name="analytics-outline" size={12} color={colors.textMuted} />
              <Text style={styles.metaBadgeText}>{risk.coveragePct}% signal coverage</Text>
            </View>
            <View style={styles.metaBadge}>
              <Ionicons
                name={report.solanaVerification.verified ? 'checkmark-done' : 'cloud-outline'}
                size={12}
                color={report.solanaVerification.verified ? colors.low : colors.textMuted}
              />
              <Text style={styles.metaBadgeText}>
                {report.solanaVerification.verified ? 'Solana RPC verified' : 'CoinGecko indexer view'}
              </Text>
            </View>
          </View>
        </View>

        {blocked && (
          <View style={styles.hardBlockBox}>
            <Ionicons name="hand-left" size={22} color={colors.extreme} />
            <View style={{ flex: 1 }}>
              <Text style={styles.hardBlockTitle}>1-Tap Swaps Hard-Blocked</Text>
              <Text style={styles.hardBlockSub}>
                Critical sellability/liquidity hazard detected. SeekerLens will not build a swap transaction for
                this mint.
              </Text>
            </View>
          </View>
        )}

        <View style={styles.metricsGrid}>
          <MetricTile label="DEX Liquidity" value={formatUsd(market.liquidityUsd)} sub={`${pools.count} tracked pools`} />
          <MetricTile label="24h Volume" value={formatUsd(market.volume24hUsd)} sub={`${market.buys24h} buys · ${market.sells24h} sells`} />
          <MetricTile label="FDV" value={formatUsd(market.fdvUsd)} sub={market.marketCapUsd !== null ? `MCap ${formatUsd(market.marketCapUsd)}` : undefined} />
          <MetricTile
            label="GT Score"
            value={security.gtScore !== null ? `${security.gtScore.toFixed(1)}` : '—'}
            sub="GeckoTerminal / 100"
          />
          <MetricTile
            label="Top 10 Holders"
            value={security.top10Pct !== null ? `${security.top10Pct.toFixed(1)}%` : '—'}
            sub={security.holdersCount !== null ? `${formatCompact(security.holdersCount, 1)} holders` : 'Holders unknown'}
            valueColor={security.top10Pct !== null && security.top10Pct >= 60 ? colors.extreme : undefined}
          />
          <MetricTile label="Main Pool Age" value={formatAge(pools.mainPoolAgeHours).replace(' ago', '')} sub={pools.top[0]?.dexName || 'No pool'} />
        </View>

        {!blocked && (
          <View style={styles.guardrailBox}>
            <Ionicons name="speedometer-outline" size={18} color={colors.solanaPurple} />
            <Text style={styles.guardrailText}>{risk.tradeGuardrails.estimatedImpactNote}</Text>
          </View>
        )}

        <View style={styles.tabs}>
          {(['checks', 'pools', 'holders'] as const).map((t) => (
            <Pressable
              key={t}
              onPress={() => setTab(t)}
              style={[styles.tabBtn, tab === t && styles.tabBtnActive]}
            >
              <Text style={[styles.tabText, tab === t && styles.tabTextActive]}>
                {t === 'checks' ? `Risk Checks (${risk.checks.length})` : t === 'pools' ? `Pools (${pools.top.length})` : `Holders (${security.topHolders.length})`}
              </Text>
            </Pressable>
          ))}
        </View>

        {tab === 'checks' && (
          <View>
            {risk.checks.map((c) => (
              <CheckCard key={c.id} check={c} />
            ))}
          </View>
        )}

        {tab === 'pools' && (
          <View>
            {pools.top.length === 0 ? (
              <Text style={styles.emptyText}>No tracked DEX pools returned by CoinGecko.</Text>
            ) : (
              pools.top.map((p, i) => <PoolCard key={p.address || i} pool={p} index={i} />)
            )}
          </View>
        )}

        {tab === 'holders' && (
          <View>
            {security.topHolders.length === 0 ? (
              <View style={styles.emptyBox}>
                <Text style={styles.emptyText}>
                  Per-holder breakdown unavailable from CoinGecko for this mint.
                  {security.top10Pct !== null
                    ? ` Aggregate top-10 bucket is ${security.top10Pct.toFixed(1)}%.`
                    : ''}
                </Text>
              </View>
            ) : (
              security.topHolders.map((h, i) => (
                <View key={h.address || i} style={styles.holderRow}>
                  <Text style={styles.holderRank}>#{i + 1}</Text>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.holderAddr}>{shortenAddress(h.address, 6)}</Text>
                    {h.label && <Text style={styles.holderLabel}>{h.label}</Text>}
                    {h.excludedFromConcentration && (
                      <Text style={styles.holderExcluded}>Excluded from rug concentration</Text>
                    )}
                  </View>
                  <Text style={styles.holderPct}>{h.percentage !== null ? `${h.percentage.toFixed(2)}%` : '—'}</Text>
                </View>
              ))
            )}
          </View>
        )}

        {report.notes.length > 0 && (
          <View style={styles.notesBox}>
            <Text style={styles.notesTitle}>Data notes</Text>
            {report.notes.map((n) => (
              <Text key={n} style={styles.noteItem}>• {n}</Text>
            ))}
          </View>
        )}

        <View style={{ marginTop: spacing.md }}>
          <SeekerVipCard
            connected={wallet.connected}
            session={wallet.seekerSession}
            verifying={wallet.busy === 'verifying'}
            verifyStep={wallet.verifyStep}
            onVerify={() => {
              wallet.clearError();
              void wallet.verifySeeker();
            }}
            compact
          />
        </View>

        <Pressable
          onPress={() => Linking.openURL(`https://www.geckoterminal.com/solana/tokens/${token.address}`)}
          style={styles.gtLink}
        >
          <Ionicons name="open-outline" size={14} color={colors.textMuted} />
          <Text style={styles.gtLinkText}>View live charts on GeckoTerminal · {report.attribution}</Text>
        </Pressable>
      </ScrollView>

      <View style={[styles.bottomBar, { paddingBottom: Math.max(insets.bottom, 12) }]}>
        <View style={{ flex: 1 }}>
          <Text style={styles.bottomLabel}>Recommended slippage</Text>
          <Text style={styles.bottomValue}>
            {blocked ? 'Disabled' : `${(Math.min(risk.tradeGuardrails.recommendedSlippageBps, wallet.perks?.maxSlippageCapBps ?? 300) / 100).toFixed(2)}%`}
            {wallet.isSeekerVip && !blocked ? ' · VIP' : ''}
          </Text>
        </View>
        <Pressable
          onPress={() => setSwapVisible(true)}
          style={({ pressed }) => [
            styles.swapBtn,
            blocked && styles.swapBtnBlocked,
            pressed && { opacity: 0.85 },
          ]}
        >
          <Ionicons name={blocked ? 'ban' : 'flash'} size={18} color={blocked ? '#FFB3C0' : colors.bg} />
          <Text style={[styles.swapBtnText, blocked && { color: '#FFB3C0' }]}>
            {blocked ? 'Swap Blocked' : risk.tradeGuardrails.requiresHighRiskConfirm ? 'Review & Swap' : '1-Tap Swap'}
          </Text>
        </Pressable>
      </View>

      <SwapSheet
        visible={swapVisible}
        onClose={() => setSwapVisible(false)}
        report={report}
        health={health}
        wallet={wallet}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  topBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  backBtn: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  backText: { color: colors.text, fontSize: 14, fontWeight: '700' },
  refreshBtn: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  refreshText: { color: colors.solanaGreen, fontSize: 13, fontWeight: '700' },
  scroll: { flex: 1 },
  content: { padding: spacing.lg, paddingBottom: 24 },
  demoBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.moderateBg,
    borderRadius: radius.md,
    padding: 10,
    marginBottom: spacing.md,
    borderWidth: 1,
    borderColor: 'rgba(245,176,20,0.3)',
  },
  demoText: { color: '#FFE3A3', fontSize: 11, lineHeight: 16, flex: 1, fontWeight: '600' },
  tokenHeader: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: spacing.lg },
  tokenLogo: { width: 46, height: 46, borderRadius: 23 },
  tokenLogoFallback: {
    backgroundColor: 'rgba(153,69,255,0.2)',
    borderWidth: 1,
    borderColor: colors.solanaPurple,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tokenLogoLetter: { color: '#D8BCFF', fontWeight: '800', fontSize: 15 },
  tokenName: { color: colors.text, fontSize: 17, fontWeight: '800' },
  mintRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 3 },
  mintText: { color: colors.textMuted, fontSize: 12, fontFamily: 'monospace' },
  price: { color: colors.text, fontSize: 16, fontWeight: '800' },
  change: { fontSize: 12, fontWeight: '700', marginTop: 2 },
  gaugeCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    alignItems: 'center',
  },
  headline: { color: colors.text, fontSize: 14, lineHeight: 20, textAlign: 'center', marginTop: spacing.lg, fontWeight: '600' },
  metaBadges: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, marginTop: spacing.md },
  metaBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.bg,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radius.sm,
  },
  metaBadgeText: { color: colors.textMuted, fontSize: 11, fontWeight: '600' },
  hardBlockBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: colors.extremeBg,
    borderWidth: 1,
    borderColor: 'rgba(255,59,92,0.4)',
    borderRadius: radius.md,
    padding: spacing.md,
    marginTop: spacing.md,
  },
  hardBlockTitle: { color: colors.extreme, fontSize: 14, fontWeight: '800' },
  hardBlockSub: { color: '#FFC2CC', fontSize: 12, lineHeight: 18, marginTop: 3 },
  metricsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: spacing.md },
  guardrailBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: 'rgba(153,69,255,0.10)',
    borderRadius: radius.md,
    padding: spacing.md,
    marginTop: spacing.md,
  },
  guardrailText: { color: '#D8C8FF', fontSize: 12, lineHeight: 18, flex: 1 },
  tabs: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: 4,
    marginTop: spacing.xl,
    marginBottom: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  tabBtn: { flex: 1, paddingVertical: 8, borderRadius: radius.sm, alignItems: 'center' },
  tabBtnActive: { backgroundColor: colors.surfaceElevated },
  tabText: { color: colors.textMuted, fontSize: 11, fontWeight: '700' },
  tabTextActive: { color: colors.text },
  emptyBox: { backgroundColor: colors.surface, borderRadius: radius.md, padding: spacing.lg, borderWidth: 1, borderColor: colors.border },
  emptyText: { color: colors.textMuted, fontSize: 13, lineHeight: 19, textAlign: 'center' },
  holderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    marginBottom: spacing.sm,
  },
  holderRank: { color: colors.textDim, fontSize: 12, fontWeight: '700', width: 26 },
  holderAddr: { color: colors.text, fontSize: 13, fontFamily: 'monospace' },
  holderLabel: { color: colors.solanaPurple, fontSize: 11, marginTop: 2 },
  holderExcluded: { color: colors.low, fontSize: 10, marginTop: 2 },
  holderPct: { color: colors.text, fontSize: 14, fontWeight: '800', fontVariant: ['tabular-nums'] },
  notesBox: { backgroundColor: colors.surface, borderRadius: radius.md, padding: spacing.md, marginTop: spacing.md, borderWidth: 1, borderColor: colors.border },
  notesTitle: { color: colors.text, fontSize: 12, fontWeight: '800', marginBottom: 6 },
  noteItem: { color: colors.textMuted, fontSize: 11, lineHeight: 17, marginTop: 3 },
  gtLink: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: spacing.xl, paddingHorizontal: 8 },
  gtLinkText: { color: colors.textDim, fontSize: 10, lineHeight: 15, textAlign: 'center', flexShrink: 1 },
  bottomBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: spacing.lg,
    paddingTop: 12,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.borderBright,
  },
  bottomLabel: { color: colors.textMuted, fontSize: 11 },
  bottomValue: { color: colors.text, fontSize: 15, fontWeight: '800', marginTop: 2 },
  swapBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.solanaGreen,
    paddingHorizontal: 22,
    paddingVertical: 13,
    borderRadius: radius.md,
  },
  swapBtnBlocked: { backgroundColor: colors.extremeBg, borderWidth: 1, borderColor: colors.extreme },
  swapBtnText: { color: colors.bg, fontSize: 15, fontWeight: '800' },
});
