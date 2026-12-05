import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { colors, radius, spacing } from '../theme';
import { shortenAddress } from '../lib/format';
import type { SeekerProgressStep, StoredSeekerSession } from '../lib/seeker';

interface Props {
  connected: boolean;
  session: StoredSeekerSession | null;
  verifying: boolean;
  verifyStep: SeekerProgressStep | null;
  onVerify: () => void;
  compact?: boolean;
}

const STEP_TEXT: Record<SeekerProgressStep, string> = {
  issuing_challenge: 'Requesting server challenge…',
  waiting_wallet_signature: 'Approve Sign-In in your wallet…',
  verifying_onchain_sgt: 'Checking SGT on Solana mainnet…',
};

export function SeekerVipCard({ connected, session, verifying, verifyStep, onVerify, compact = false }: Props) {
  const isVip = session?.tier === 'SEEKER_VIP';

  if (isVip && session) {
    return (
      <LinearGradient
        colors={['rgba(153,69,255,0.22)', 'rgba(20,241,149,0.10)']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[styles.card, styles.vipBorder, compact && styles.compact]}
      >
        <View style={styles.headerRow}>
          <Ionicons name="shield-checkmark" size={22} color={colors.solanaGreen} />
          <View style={{ flex: 1 }}>
            <Text style={styles.vipTitle}>Seeker VIP Active</Text>
            <Text style={styles.sub}>
              {session.verificationMethod === 'dev_allowlist'
                ? 'Verified via dev allowlist (SIWS signed)'
                : `SGT #${session.sgtMemberNumbers[0] ?? '—'} · ${shortenAddress(session.sgtMints[0], 6)}`}
            </Text>
          </View>
          <View style={styles.vipPill}>
            <Text style={styles.vipPillText}>VERIFIED</Text>
          </View>
        </View>
        {!compact && (
          <View style={styles.perks}>
            <Perk text="0.5% default slippage guard (2% hard cap)" />
            <Perk text="Strict Guard: creator mint/freeze authority requires override" />
            <Perk text="Boosted Jupiter priority-fee cap (veryHigh, 0.002 SOL max)" />
          </View>
        )}
      </LinearGradient>
    );
  }

  return (
    <View style={[styles.card, compact && styles.compact]}>
      <View style={styles.headerRow}>
        <Ionicons name="phone-portrait-outline" size={22} color="#C49BFF" />
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Seeker Genesis Token Check</Text>
          <Text style={styles.sub}>
            {session?.rpcNote
              ? 'SIWS verified · SGT RPC check unavailable'
              : session
                ? 'Wallet signed in · no SGT held by this wallet'
                : 'Unlock Seeker VIP execution guardrails'}
          </Text>
        </View>
      </View>
      {!compact && (
        <Text style={styles.description}>
          Signs a single-use Sign-In with Solana challenge via Mobile Wallet Adapter. Our proxy verifies your
          signature and inspects Token-2022 group membership on mainnet — never client-side.
        </Text>
      )}
      <Pressable
        onPress={onVerify}
        disabled={verifying}
        accessibilityRole="button"
        style={({ pressed }) => [styles.button, pressed && { opacity: 0.85 }, verifying && { opacity: 0.7 }]}
      >
        {verifying ? (
          <>
            <ActivityIndicator size="small" color={colors.text} />
            <Text style={styles.buttonText}>{verifyStep ? STEP_TEXT[verifyStep] : 'Verifying…'}</Text>
          </>
        ) : (
          <>
            <Ionicons name="finger-print" size={16} color={colors.text} />
            <Text style={styles.buttonText}>
              {connected ? 'Verify Seeker Genesis Token' : 'Connect & Verify Seeker'}
            </Text>
          </>
        )}
      </Pressable>
    </View>
  );
}

function Perk({ text }: { text: string }) {
  return (
    <View style={styles.perkRow}>
      <Ionicons name="checkmark" size={14} color={colors.solanaGreen} />
      <Text style={styles.perkText}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
  },
  compact: { padding: spacing.md },
  vipBorder: { borderColor: 'rgba(20,241,149,0.45)' },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  title: { color: colors.text, fontSize: 14, fontWeight: '800' },
  vipTitle: { color: colors.solanaGreen, fontSize: 14, fontWeight: '800' },
  sub: { color: colors.textMuted, fontSize: 12, marginTop: 2 },
  vipPill: { backgroundColor: colors.lowBg, paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.sm },
  vipPillText: { color: colors.solanaGreen, fontSize: 10, fontWeight: '800', letterSpacing: 0.6 },
  description: { color: colors.textMuted, fontSize: 12, lineHeight: 18, marginTop: spacing.md },
  perks: { marginTop: spacing.md, gap: 6 },
  perkRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  perkText: { color: colors.text, fontSize: 12, flex: 1 },
  button: {
    marginTop: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: 'rgba(153,69,255,0.55)',
    borderRadius: radius.md,
    paddingVertical: 11,
    paddingHorizontal: 12,
  },
  buttonText: { color: colors.text, fontSize: 13, fontWeight: '700', flexShrink: 1 },
});
