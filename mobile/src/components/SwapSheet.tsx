import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { INPUT_ASSETS } from '../config';
import { colors, radius, spacing, verdictColor } from '../theme';
import { atomsToUi, formatUsd, parseToAtoms, shortenAddress } from '../lib/format';
import { buildJupiterSwap, evaluateRiskGate, fetchJupiterQuote } from '../lib/jupiter';
import { isUserCancellation } from '../lib/wallet';
import type { useSeekerWallet } from '../hooks/useSeekerWallet';
import type { HealthInfo, JupiterQuote, TokenReport } from '../types';

type WalletApi = ReturnType<typeof useSeekerWallet>;
type InputAsset = (typeof INPUT_ASSETS)[number];

const MAX_PRICE_IMPACT_PCT = 10;

interface Props {
  visible: boolean;
  onClose: () => void;
  report: TokenReport;
  health: HealthInfo | null;
  wallet: WalletApi;
}

interface QuoteState {
  key: string;
  quote: JupiterQuote | null;
  error: string | null;
  settled: boolean;
}

export function SwapSheet({ visible, onClose, report, health, wallet }: Props) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.backdrop}>
        <Pressable style={styles.dismissArea} onPress={onClose} accessibilityLabel="Close swap sheet" />
        <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 16) + 12 }]}>
          <View style={styles.handle} />
          {/* Fresh mount per mint & per open resets form state without cascading effect setState. */}
          {visible && (
            <SwapSheetBody
              key={`${report.token.address}:${report.scannedAt}`}
              onClose={onClose}
              report={report}
              health={health}
              wallet={wallet}
            />
          )}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function SwapSheetBody({ onClose, report, health, wallet }: Omit<Props, 'visible'>) {
  const [inputAsset, setInputAsset] = useState<InputAsset>(INPUT_ASSETS[0]);
  const [amountText, setAmountText] = useState('0.1');
  const [acknowledged, setAcknowledged] = useState(false);
  const [quoteState, setQuoteState] = useState<QuoteState>({ key: '', quote: null, error: null, settled: false });
  const [submitting, setSubmitting] = useState(false);
  const [txSignature, setTxSignature] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const requestSeq = useRef(0);

  const gate = useMemo(
    () => evaluateRiskGate(report, wallet.perks, acknowledged),
    [report, wallet.perks, acknowledged],
  );

  const outputDecimals = report.token.decimals ?? 6;
  const symbol = report.token.symbol || shortenAddress(report.token.address);
  const atoms = useMemo(() => parseToAtoms(amountText, inputAsset.decimals), [amountText, inputAsset.decimals]);

  const useBackendRelay = Boolean(health?.jupiterProxyEnabled);
  const sessionToken = wallet.seekerSession?.sessionToken ?? null;
  const quoteActive = gate.allowed && atoms !== null && txSignature === null;
  const quoteKey = quoteActive
    ? `${inputAsset.mint}:${report.token.address}:${atoms?.toString()}:${gate.slippageBps}:${useBackendRelay}:${sessionToken ?? ''}`
    : '';

  const isCurrent = quoteActive && quoteState.key === quoteKey;
  const quote = isCurrent ? quoteState.quote : null;
  const quoteError = isCurrent ? quoteState.error : null;
  const quoting = quoteActive && (!isCurrent || !quoteState.settled);

  // Debounced, race-safe Jupiter quote fetch. All state updates happen inside async callbacks.
  useEffect(() => {
    if (!quoteActive || !atoms || !quoteKey) return;
    const seq = ++requestSeq.current;
    const key = quoteKey;
    const amountAtoms = atoms.toString();
    const slippageBps = gate.slippageBps;
    const inputMint = inputAsset.mint;
    const outputMint = report.token.address;

    const timer = setTimeout(() => {
      fetchJupiterQuote({
        inputMint,
        outputMint,
        amountAtoms,
        slippageBps,
        useBackendRelay,
        sessionToken,
      })
        .then((q) => {
          if (seq !== requestSeq.current) return;
          setQuoteState({ key, quote: q, error: null, settled: true });
        })
        .catch((err: unknown) => {
          if (seq !== requestSeq.current) return;
          setQuoteState({
            key,
            quote: null,
            error: (err as Error)?.message || 'No Jupiter route available for this amount.',
            settled: true,
          });
        });
    }, 450);

    return () => clearTimeout(timer);
  }, [quoteActive, atoms, quoteKey, gate.slippageBps, inputAsset.mint, report.token.address, useBackendRelay, sessionToken]);

  const priceImpactPct = quote ? Math.abs(Number(quote.priceImpactPct || '0')) : null;
  const impactTooHigh = priceImpactPct !== null && priceImpactPct > MAX_PRICE_IMPACT_PCT;
  const outUi = quote ? atomsToUi(quote.outAmount, outputDecimals) : null;
  const minOutUi = quote ? atomsToUi(quote.otherAmountThreshold, outputDecimals) : null;
  const outUsdEstimate =
    outUi && report.market.priceUsd !== null ? Number(outUi.replace(/,/g, '')) * report.market.priceUsd : null;
  const over1PctCap =
    report.risk.tradeGuardrails.maxTradeUsdFor1PctImpact !== null &&
    outUsdEstimate !== null &&
    outUsdEstimate > report.risk.tradeGuardrails.maxTradeUsdFor1PctImpact * 1.5;

  const canSubmit =
    gate.allowed &&
    Boolean(atoms && quote) &&
    !quoting &&
    !submitting &&
    !impactTooHigh &&
    !txSignature;

  async function handleSubmit() {
    if (!quote) return;
    setLocalError(null);
    setSubmitting(true);
    try {
      let acct = wallet.account;
      if (!acct) {
        acct = await wallet.connect();
      }
      if (!acct) return;

      const built = await buildJupiterSwap({
        quoteResponse: quote,
        userPublicKey: acct.address,
        perks: wallet.perks,
        useBackendRelay,
        sessionToken,
      });
      const sent = await wallet.signAndSendSwap(
        built.swapTransaction,
        built.lastValidBlockHeight,
        quote.contextSlot,
      );
      setTxSignature(sent.signature);
    } catch (err) {
      if (!isUserCancellation(err)) {
        setLocalError((err as Error)?.message || 'Swap failed before confirmation.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  const busy = submitting || wallet.busy === 'connecting' || wallet.busy === 'swapping';
  const ctaLabel = !gate.allowed
    ? gate.needsAcknowledgement
      ? 'Acknowledge Risk Above to Continue'
      : 'Swap Blocked by Risk Guard'
    : !wallet.connected
      ? 'Connect Seed Vault to Swap'
      : quoting
        ? 'Fetching Best Route…'
        : !quote
          ? 'Enter an Amount'
          : busy
            ? 'Approve in Seed Vault…'
            : `1-Tap Swap ${inputAsset.symbol} → ${symbol}`;

  return (
    <View style={styles.bodyWrap}>
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>1-Tap Protected Swap</Text>
          <Text style={styles.subtitle}>
            {symbol} ·{' '}
            <Text style={{ color: verdictColor(report.risk.verdict), fontWeight: '700' }}>
              {report.risk.verdict} ({report.risk.riskScore}/100)
            </Text>
            {wallet.isSeekerVip ? ' · SEEKER VIP' : ''}
          </Text>
        </View>
        <Pressable onPress={onClose} hitSlop={12} accessibilityRole="button" accessibilityLabel="Close">
          <Ionicons name="close-circle" size={28} color={colors.textMuted} />
        </Pressable>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        {txSignature ? (
          <View style={styles.successBox}>
            <Ionicons name="checkmark-circle" size={52} color={colors.solanaGreen} />
            <Text style={styles.successTitle}>Swap Submitted</Text>
            <Text style={styles.successSub}>
              Signed and sent through Mobile Wallet Adapter. Track finality on Solscan:
            </Text>
            <Text style={styles.sigText}>{shortenAddress(txSignature, 10)}</Text>
            <Pressable
              style={styles.solscanBtn}
              onPress={() => Linking.openURL(`https://solscan.io/tx/${txSignature}`)}
            >
              <Ionicons name="open-outline" size={16} color={colors.bg} />
              <Text style={styles.solscanBtnText}>View on Solscan</Text>
            </Pressable>
          </View>
        ) : (
          <>
            {gate.blockReason && (
              <View style={styles.blockBanner}>
                <Ionicons name="ban" size={20} color={colors.extreme} />
                <Text style={styles.blockText}>{gate.blockReason}</Text>
              </View>
            )}

            {gate.allowed && (
              <>
                <View style={styles.assetToggle}>
                  {INPUT_ASSETS.map((asset) => {
                    const active = asset.mint === inputAsset.mint;
                    return (
                      <Pressable
                        key={asset.mint}
                        onPress={() => {
                          setInputAsset(asset);
                          setAmountText(asset.presets[1]);
                        }}
                        style={[styles.assetChip, active && styles.assetChipActive]}
                      >
                        <Text style={[styles.assetChipText, active && styles.assetChipTextActive]}>
                          Pay with {asset.symbol}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>

                <View style={styles.amountCard}>
                  <Text style={styles.amountLabel}>You pay</Text>
                  <View style={styles.amountRow}>
                    <TextInput
                      value={amountText}
                      onChangeText={setAmountText}
                      keyboardType="decimal-pad"
                      placeholder="0.0"
                      placeholderTextColor={colors.textDim}
                      style={styles.amountInput}
                      selectTextOnFocus
                    />
                    <Text style={styles.amountUnit}>{inputAsset.symbol}</Text>
                  </View>
                  <View style={styles.presets}>
                    {inputAsset.presets.map((p) => (
                      <Pressable
                        key={p}
                        onPress={() => setAmountText(p)}
                        style={[styles.preset, amountText === p && styles.presetActive]}
                      >
                        <Text style={[styles.presetText, amountText === p && styles.presetTextActive]}>{p}</Text>
                      </Pressable>
                    ))}
                  </View>
                </View>

                <View style={styles.arrowRow}>
                  <Ionicons name="arrow-down-circle" size={24} color={colors.solanaPurple} />
                </View>

                <View style={styles.quoteCard}>
                  <View style={styles.quoteHeader}>
                    <Text style={styles.amountLabel}>You receive (est.)</Text>
                    {quoting && <ActivityIndicator size="small" color={colors.solanaGreen} />}
                  </View>
                  <Text style={styles.receiveValue}>{outUi ? `${outUi} ${symbol}` : '—'}</Text>
                  {outUsdEstimate !== null && <Text style={styles.receiveUsd}>≈ {formatUsd(outUsdEstimate)}</Text>}

                  {quote && (
                    <View style={styles.quoteDetails}>
                      <DetailRow
                        label="Price impact"
                        value={`${(priceImpactPct ?? 0).toFixed(2)}%`}
                        color={impactTooHigh || (priceImpactPct ?? 0) > 2 ? colors.extreme : colors.text}
                      />
                      <DetailRow
                        label={`Min. received (${(gate.slippageBps / 100).toFixed(2)}% slip)`}
                        value={minOutUi ? `${minOutUi} ${symbol}` : '—'}
                      />
                      <DetailRow
                        label="Route"
                        value={
                          quote.routePlan
                            ?.map((r) => r.swapInfo?.label)
                            .filter(Boolean)
                            .slice(0, 2)
                            .join(' → ') || 'Jupiter Aggregator'
                        }
                      />
                      <DetailRow
                        label="Priority fee tier"
                        value={wallet.isSeekerVip ? 'Seeker VIP · veryHigh' : 'Standard · medium'}
                        color={wallet.isSeekerVip ? colors.solanaGreen : colors.textMuted}
                      />
                    </View>
                  )}

                  {quoteError && <Text style={styles.errorText}>{quoteError}</Text>}
                  {impactTooHigh && (
                    <Text style={styles.errorText}>
                      Price impact exceeds {MAX_PRICE_IMPACT_PCT}% — reduce trade size to protect execution.
                    </Text>
                  )}
                  {over1PctCap && (
                    <Text style={styles.warnText}>
                      {report.risk.tradeGuardrails.estimatedImpactNote} Your order is larger than this buffer.
                    </Text>
                  )}
                </View>
              </>
            )}

            {gate.needsAcknowledgement && !gate.blockReason && (
              <Pressable
                onPress={() => setAcknowledged((v) => !v)}
                style={styles.ackBox}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: acknowledged }}
              >
                <Ionicons
                  name={acknowledged ? 'checkbox' : 'square-outline'}
                  size={22}
                  color={acknowledged ? colors.moderate : colors.textMuted}
                />
                <Text style={styles.ackText}>
                  I reviewed the CoinGecko risk flags ({report.risk.verdict}, {report.risk.riskScore}/100)
                  {wallet.isSeekerVip ? ' and override Seeker VIP Strict Guard' : ''}. I accept the risk of
                  partial or total loss.
                </Text>
              </Pressable>
            )}

            {gate.warnings.map((w) => (
              <Text key={w} style={styles.warnText}>• {w}</Text>
            ))}
            {(localError || wallet.lastError) && (
              <Text style={styles.errorText}>{localError || wallet.lastError}</Text>
            )}
          </>
        )}
      </ScrollView>

      {!txSignature && (
        <Pressable
          onPress={handleSubmit}
          disabled={!canSubmit}
          accessibilityRole="button"
          accessibilityState={{ disabled: !canSubmit }}
          style={({ pressed }) => [
            styles.cta,
            !canSubmit && styles.ctaDisabled,
            pressed && canSubmit && { opacity: 0.85 },
          ]}
        >
          {busy || quoting ? (
            <ActivityIndicator size="small" color={canSubmit ? colors.bg : colors.textMuted} />
          ) : (
            <Ionicons
              name={gate.allowed ? 'flash' : 'lock-closed'}
              size={18}
              color={canSubmit ? colors.bg : colors.textMuted}
            />
          )}
          <Text style={[styles.ctaText, !canSubmit && styles.ctaTextDisabled]}>{ctaLabel}</Text>
        </Pressable>
      )}
      <Text style={styles.disclaimer}>
        Powered by Jupiter Swap API · Non-custodial via Mobile Wallet Adapter · Not financial advice.
      </Text>
    </View>
  );
}

function DetailRow({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <View style={styles.detailRow}>
      <Text style={styles.detailLabel}>{label}</Text>
      <Text style={[styles.detailValue, color ? { color } : null]} numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.65)', justifyContent: 'flex-end' },
  dismissArea: { flex: 1 },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.borderBright,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    maxHeight: '92%',
  },
  bodyWrap: { flexShrink: 1 },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.borderBright,
    alignSelf: 'center',
    marginBottom: spacing.md,
  },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.md, gap: 8 },
  title: { color: colors.text, fontSize: 19, fontWeight: '800' },
  subtitle: { color: colors.textMuted, fontSize: 12, marginTop: 2 },
  blockBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.extremeBg,
    borderWidth: 1,
    borderColor: 'rgba(255,59,92,0.4)',
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  blockText: { color: '#FFB3C0', fontSize: 13, lineHeight: 18, flex: 1, fontWeight: '600' },
  assetToggle: { flexDirection: 'row', gap: 8, marginBottom: spacing.md },
  assetChip: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bg,
    alignItems: 'center',
  },
  assetChipActive: { borderColor: colors.solanaPurple, backgroundColor: 'rgba(153,69,255,0.15)' },
  assetChipText: { color: colors.textMuted, fontSize: 13, fontWeight: '700' },
  assetChipTextActive: { color: colors.text },
  amountCard: {
    backgroundColor: colors.bg,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
  },
  amountLabel: { color: colors.textMuted, fontSize: 12, fontWeight: '600' },
  amountRow: { flexDirection: 'row', alignItems: 'center', marginTop: 4 },
  amountInput: { flex: 1, color: colors.text, fontSize: 30, fontWeight: '800', paddingVertical: 4 },
  amountUnit: { color: colors.text, fontSize: 18, fontWeight: '800' },
  presets: { flexDirection: 'row', gap: 8, marginTop: spacing.sm },
  preset: {
    flex: 1,
    paddingVertical: 6,
    borderRadius: radius.sm,
    backgroundColor: colors.surfaceElevated,
    alignItems: 'center',
  },
  presetActive: { backgroundColor: 'rgba(20,241,149,0.16)' },
  presetText: { color: colors.textMuted, fontSize: 12, fontWeight: '700' },
  presetTextActive: { color: colors.solanaGreen },
  arrowRow: { alignItems: 'center', marginVertical: 4 },
  quoteCard: {
    backgroundColor: colors.bg,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
  },
  quoteHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  receiveValue: { color: colors.text, fontSize: 22, fontWeight: '800', marginTop: 4 },
  receiveUsd: { color: colors.textMuted, fontSize: 12, marginTop: 2 },
  quoteDetails: { marginTop: spacing.md, paddingTop: spacing.sm, borderTopWidth: 1, borderTopColor: colors.border, gap: 6 },
  detailRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  detailLabel: { color: colors.textMuted, fontSize: 12 },
  detailValue: { color: colors.text, fontSize: 12, fontWeight: '600', flexShrink: 1 },
  ackBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: colors.moderateBg,
    borderWidth: 1,
    borderColor: 'rgba(245,176,20,0.35)',
    borderRadius: radius.md,
    padding: spacing.md,
    marginTop: spacing.md,
  },
  ackText: { color: '#FFE3A3', fontSize: 12, lineHeight: 18, flex: 1 },
  warnText: { color: colors.moderate, fontSize: 12, lineHeight: 17, marginTop: spacing.sm },
  errorText: { color: colors.extreme, fontSize: 12, lineHeight: 17, marginTop: spacing.sm },
  cta: {
    marginTop: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.solanaGreen,
    borderRadius: radius.md,
    paddingVertical: 15,
  },
  ctaDisabled: { backgroundColor: colors.surfaceElevated, borderWidth: 1, borderColor: colors.border },
  ctaText: { color: colors.bg, fontSize: 15, fontWeight: '800' },
  ctaTextDisabled: { color: colors.textMuted },
  disclaimer: { color: colors.textDim, fontSize: 10, textAlign: 'center', marginTop: spacing.sm },
  successBox: { alignItems: 'center', paddingVertical: spacing.xl },
  successTitle: { color: colors.text, fontSize: 22, fontWeight: '800', marginTop: spacing.md },
  successSub: { color: colors.textMuted, fontSize: 13, textAlign: 'center', marginTop: spacing.sm, lineHeight: 19 },
  sigText: { color: colors.solanaGreen, fontSize: 14, fontFamily: 'monospace', marginTop: spacing.md },
  solscanBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.solanaGreen,
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: radius.md,
    marginTop: spacing.lg,
  },
  solscanBtnText: { color: colors.bg, fontWeight: '800', fontSize: 14 },
});
