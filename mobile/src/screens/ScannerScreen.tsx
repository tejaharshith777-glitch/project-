import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius, spacing, verdictColor } from '../theme';
import { fetchDemoTokens } from '../lib/api';
import { extractMintClient } from '../lib/address';
import { formatRelativeTime, shortenAddress } from '../lib/format';
import { SeekerVipCard } from '../components/SeekerVipCard';
import type { useSeekerWallet } from '../hooks/useSeekerWallet';
import type { DemoTokenInfo, HealthInfo, ScanHistoryItem } from '../types';

type WalletApi = ReturnType<typeof useSeekerWallet>;

const FALLBACK_DEMOS: DemoTokenInfo[] = [
  { mint: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263', symbol: 'BONK', label: 'BONK · Established', expected: 'LOW' },
  { mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', symbol: 'USDC', label: 'USDC · Issuer', expected: 'ISSUER' },
  { mint: '7mHuSNnTjZGCdRoDMWzkUXKN2UUfTbRqAGvjq3g49ex', symbol: 'GECKO', label: 'GECKO · Fresh (Demo)', expected: 'HIGH' },
  { mint: '88kJXB5jEYzFWxM8tZxs5pLMnGSxhsh6yL59uMtMqtW', symbol: 'MOONX', label: 'MOONX · Rug (Demo)', expected: 'EXTREME' },
];

interface Props {
  onSubmitInput: (input: string) => Promise<boolean>;
  loading: boolean;
  error: string | null;
  onClearError: () => void;
  health: HealthInfo | null;
  history: ScanHistoryItem[];
  wallet: WalletApi;
}

export function ScannerScreen({ onSubmitInput, loading, error, onClearError, health, history, wallet }: Props) {
  const [permission, requestPermission] = useCameraPermissions();
  const [torch, setTorch] = useState(false);
  const [cameraActive, setCameraActive] = useState(true);
  const [manualInput, setManualInput] = useState('');
  const [demos, setDemos] = useState<DemoTokenInfo[]>(FALLBACK_DEMOS);
  const [scanLockedState, setScanLockedState] = useState(false);
  const scanLocked = useRef(false);

  useEffect(() => {
    fetchDemoTokens().then(setDemos).catch(() => {});
  }, []);

  useEffect(() => {
    if (loading) return;
    // Allow rescanning after an error (or once idle) so a rejected QR doesn't soft-lock the camera.
    const delay = error ? 2200 : 0;
    const t = setTimeout(() => {
      scanLocked.current = false;
      setScanLockedState(false);
    }, delay);
    return () => clearTimeout(t);
  }, [loading, error]);

  async function submit(value: string) {
    if (!value.trim() || loading) return;
    Keyboard.dismiss();
    scanLocked.current = true;
    setScanLockedState(true);
    onClearError();
    await onSubmitInput(value.trim());
  }

  async function handlePaste() {
    const text = await Clipboard.getStringAsync();
    if (text) {
      setManualInput(text.trim());
      void Haptics.selectionAsync();
    }
  }

  const parsedPreview = manualInput ? extractMintClient(manualInput) : null;

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.heroRow}>
        <Text style={styles.heading}>Point. Scan. Know before you swap.</Text>
        <Text style={styles.subheading}>
          Scan any Solana mint QR or DEX link for an instant CoinGecko onchain rug-risk score.
        </Text>
      </View>

      <View style={styles.viewfinder}>
        {permission?.granted && cameraActive ? (
          <CameraView
            style={StyleSheet.absoluteFill}
            facing="back"
            enableTorch={torch}
            barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
            onBarcodeScanned={
              loading || scanLockedState
                ? undefined
                : ({ data }) => {
                    if (scanLocked.current || !data) return;
                    scanLocked.current = true;
                    setScanLockedState(true);
                    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                    void submit(data);
                  }
            }
          />
        ) : (
          <View style={styles.permissionBox}>
            <Ionicons name="camera-outline" size={36} color={colors.textMuted} />
            <Text style={styles.permissionTitle}>
              {cameraActive ? 'Camera access needed' : 'Camera paused'}
            </Text>
            <Text style={styles.permissionText}>
              SeekerLens only reads QR codes in real time. Nothing is recorded or uploaded.
            </Text>
            <Pressable
              style={styles.permissionBtn}
              onPress={async () => {
                if (!cameraActive) {
                  setCameraActive(true);
                  return;
                }
                const res = await requestPermission();
                if (res.granted) setCameraActive(true);
              }}
            >
              <Text style={styles.permissionBtnText}>
                {cameraActive ? 'Enable Camera' : 'Resume Camera'}
              </Text>
            </Pressable>
          </View>
        )}

        {permission?.granted && cameraActive && (
          <View style={styles.frameOverlay} pointerEvents="box-none">
            <View style={styles.cornerFrame} />
            {loading && (
              <View style={styles.scanningOverlay}>
                <ActivityIndicator size="large" color={colors.solanaGreen} />
                <Text style={styles.scanningTitle}>Analyzing onchain signals…</Text>
                <Text style={styles.scanningSub}>CoinGecko pools · holders · authorities · Solana RPC</Text>
              </View>
            )}
          </View>
        )}

        <View style={styles.cameraControls}>
          <Pressable
            onPress={() => setTorch((v) => !v)}
            style={[styles.iconBtn, torch && styles.iconBtnActive]}
            accessibilityLabel="Toggle flashlight"
          >
            <Ionicons name={torch ? 'flash' : 'flash-off'} size={18} color={torch ? colors.bg : colors.text} />
          </Pressable>
          {permission?.granted && (
            <Pressable
              onPress={() => setCameraActive((v) => !v)}
              style={styles.iconBtn}
              accessibilityLabel={cameraActive ? 'Pause camera' : 'Resume camera'}
            >
              <Ionicons name={cameraActive ? 'pause' : 'play'} size={18} color={colors.text} />
            </Pressable>
          )}
        </View>
      </View>

      {error && (
        <View style={styles.errorBanner}>
          <Ionicons name="alert-circle" size={18} color={colors.extreme} />
          <Text style={styles.errorText}>{error}</Text>
          <Pressable onPress={onClearError} hitSlop={8}>
            <Ionicons name="close" size={18} color={colors.textMuted} />
          </Pressable>
        </View>
      )}

      <View style={styles.manualCard}>
        <Text style={styles.sectionLabel}>OR PASTE MINT / DEX LINK</Text>
        <View style={styles.inputRow}>
          <TextInput
            value={manualInput}
            onChangeText={setManualInput}
            placeholder="Mint address, jup.ag/swap/…, raydium.io/…"
            placeholderTextColor={colors.textDim}
            autoCapitalize="none"
            autoCorrect={false}
            style={styles.input}
          />
          <Pressable onPress={handlePaste} style={styles.pasteBtn} accessibilityRole="button">
            <Ionicons name="clipboard-outline" size={16} color={colors.text} />
            <Text style={styles.pasteText}>Paste</Text>
          </Pressable>
        </View>
        {parsedPreview && (
          <Text style={styles.previewHint}>
            Detected {parsedPreview.kind === 'pool_or_mint' ? 'Dexscreener pool/token' : 'mint'}:{' '}
            {shortenAddress(parsedPreview.mint, 8)}
          </Text>
        )}
        <Pressable
          onPress={() => submit(manualInput)}
          disabled={!manualInput.trim() || loading}
          style={({ pressed }) => [
            styles.analyzeBtn,
            (!manualInput.trim() || loading) && styles.disabled,
            pressed && { opacity: 0.85 },
          ]}
        >
          {loading ? (
            <ActivityIndicator size="small" color={colors.bg} />
          ) : (
            <Ionicons name="shield-half" size={17} color={colors.bg} />
          )}
          <Text style={styles.analyzeBtnText}>Compute Rug Risk Score</Text>
        </Pressable>
      </View>

      <Text style={styles.sectionTitle}>
        {health?.mode === 'live' ? 'Try a live mint or demo scenario' : 'Try a demo scenario'}
      </Text>
      <View style={styles.chipsWrap}>
        {demos.map((d) => (
          <Pressable
            key={d.mint}
            onPress={() => {
              void Haptics.selectionAsync();
              void submit(d.mint);
            }}
            disabled={loading}
            style={({ pressed }) => [styles.demoChip, pressed && { opacity: 0.8 }]}
          >
            <View
              style={[
                styles.chipDot,
                {
                  backgroundColor:
                    d.expected === 'LOW' || d.expected === 'ISSUER'
                      ? colors.low
                      : d.expected === 'HIGH'
                        ? colors.high
                        : colors.extreme,
                },
              ]}
            />
            <Text style={styles.demoChipText}>{d.label}</Text>
          </Pressable>
        ))}
      </View>

      {history.length > 0 && (
        <>
          <Text style={styles.sectionTitle}>Recent scans</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.recentRow}>
            {history.slice(0, 8).map((h) => (
              <Pressable
                key={h.mint}
                onPress={() => submit(h.mint)}
                style={styles.recentCard}
              >
                <View style={styles.recentTop}>
                  <Text style={styles.recentSymbol}>{h.symbol || shortenAddress(h.mint)}</Text>
                  <Text style={[styles.recentScore, { color: verdictColor(h.verdict) }]}>{h.riskScore}</Text>
                </View>
                <Text style={styles.recentMint}>{shortenAddress(h.mint, 5)}</Text>
                <Text style={styles.recentTime}>{formatRelativeTime(h.scannedAt)}</Text>
              </Pressable>
            ))}
          </ScrollView>
        </>
      )}

      <View style={{ marginTop: spacing.lg }}>
        <SeekerVipCard
          connected={wallet.connected}
          session={wallet.seekerSession}
          verifying={wallet.busy === 'verifying'}
          verifyStep={wallet.verifyStep}
          onVerify={() => {
            wallet.clearError();
            void wallet.verifySeeker();
          }}
        />
      </View>

      {wallet.lastError && (
        <View style={styles.errorBanner}>
          <Ionicons name="wallet-outline" size={18} color={colors.extreme} />
          <Text style={styles.errorText}>{wallet.lastError}</Text>
          <Pressable onPress={wallet.clearError} hitSlop={8}>
            <Ionicons name="close" size={18} color={colors.textMuted} />
          </Pressable>
        </View>
      )}

      <Text style={styles.footerNote}>
        Market, liquidity & holder data by CoinGecko Onchain API. Heuristic risk checks are not financial advice.
      </Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  content: { padding: spacing.lg, paddingBottom: 32 },
  heroRow: { marginBottom: spacing.md },
  heading: { color: colors.text, fontSize: 22, fontWeight: '800', letterSpacing: -0.4 },
  subheading: { color: colors.textMuted, fontSize: 13, lineHeight: 19, marginTop: 4 },
  viewfinder: {
    height: 300,
    borderRadius: radius.lg,
    overflow: 'hidden',
    backgroundColor: '#03050A',
    borderWidth: 1,
    borderColor: colors.borderBright,
    justifyContent: 'center',
  },
  frameOverlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  cornerFrame: {
    width: 190,
    height: 190,
    borderRadius: 20,
    borderWidth: 2,
    borderColor: 'rgba(20,241,149,0.85)',
    backgroundColor: 'transparent',
  },
  scanningOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(7,11,20,0.82)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  scanningTitle: { color: colors.text, fontSize: 16, fontWeight: '800', marginTop: 12 },
  scanningSub: { color: colors.textMuted, fontSize: 12, marginTop: 4, textAlign: 'center' },
  cameraControls: { position: 'absolute', top: 10, right: 10, flexDirection: 'row', gap: 8 },
  iconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(7,11,20,0.75)',
    borderWidth: 1,
    borderColor: colors.borderBright,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconBtnActive: { backgroundColor: colors.moderate, borderColor: colors.moderate },
  permissionBox: { alignItems: 'center', paddingHorizontal: 28, paddingBottom: 20 },
  permissionTitle: { color: colors.text, fontSize: 16, fontWeight: '700', marginTop: 10 },
  permissionText: { color: colors.textMuted, fontSize: 12, textAlign: 'center', marginTop: 6, lineHeight: 18 },
  permissionBtn: {
    marginTop: 14,
    backgroundColor: colors.solanaGreen,
    paddingHorizontal: 18,
    paddingVertical: 9,
    borderRadius: radius.full,
  },
  permissionBtnText: { color: colors.bg, fontWeight: '800', fontSize: 13 },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: colors.extremeBg,
    borderWidth: 1,
    borderColor: 'rgba(255,59,92,0.35)',
    borderRadius: radius.md,
    padding: spacing.md,
    marginTop: spacing.md,
  },
  errorText: { color: '#FFC2CC', fontSize: 12, lineHeight: 18, flex: 1 },
  manualCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    marginTop: spacing.lg,
  },
  sectionLabel: { color: colors.textMuted, fontSize: 10, fontWeight: '800', letterSpacing: 1 },
  inputRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: spacing.sm },
  input: {
    flex: 1,
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: colors.text,
    fontSize: 13,
  },
  pasteBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.borderBright,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: radius.md,
  },
  pasteText: { color: colors.text, fontSize: 12, fontWeight: '700' },
  previewHint: { color: colors.solanaGreen, fontSize: 11, marginTop: 6 },
  analyzeBtn: {
    marginTop: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.solanaGreen,
    borderRadius: radius.md,
    paddingVertical: 12,
  },
  analyzeBtnText: { color: colors.bg, fontSize: 14, fontWeight: '800' },
  disabled: { opacity: 0.45 },
  sectionTitle: { color: colors.text, fontSize: 15, fontWeight: '800', marginTop: spacing.xl, marginBottom: spacing.sm },
  chipsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  demoChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: radius.full,
  },
  chipDot: { width: 7, height: 7, borderRadius: 4 },
  demoChipText: { color: colors.text, fontSize: 12, fontWeight: '600' },
  recentRow: { gap: 8, paddingRight: 16 },
  recentCard: {
    width: 138,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.md,
  },
  recentTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  recentSymbol: { color: colors.text, fontSize: 14, fontWeight: '800' },
  recentScore: { fontSize: 15, fontWeight: '800' },
  recentMint: { color: colors.textMuted, fontSize: 10, fontFamily: 'monospace', marginTop: 4 },
  recentTime: { color: colors.textDim, fontSize: 10, marginTop: 4 },
  footerNote: { color: colors.textDim, fontSize: 11, lineHeight: 16, textAlign: 'center', marginTop: spacing.xl },
});
