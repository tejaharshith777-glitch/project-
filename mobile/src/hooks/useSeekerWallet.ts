import { useEffect, useState } from 'react';
import * as Haptics from 'expo-haptics';
import {
  connectWalletInteractive,
  disconnectWalletSession,
  friendlyWalletError,
  isUserCancellation,
  loadStoredWalletAuth,
  signAndSendSwapTransaction,
} from '../lib/wallet';
import {
  loadSeekerSession,
  saveSeekerSession,
  verifySeekerGenesisToken,
  type SeekerProgressStep,
  type StoredSeekerSession,
} from '../lib/seeker';
import type { WalletAccountInfo } from '../types';

/**
 * Wallet + Seeker VIP session hook. Memoization is handled by Expo SDK 58's React Compiler rather than
 * manual useCallback wrappers around async state transitions.
 */
export function useSeekerWallet() {
  const [account, setAccount] = useState<WalletAccountInfo | null>(null);
  const [seekerSession, setSeekerSession] = useState<StoredSeekerSession | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [busy, setBusy] = useState<'idle' | 'connecting' | 'verifying' | 'disconnecting' | 'swapping'>('idle');
  const [verifyStep, setVerifyStep] = useState<SeekerProgressStep | null>(null);
  const [lastError, setLastError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all([loadStoredWalletAuth(), loadSeekerSession()]).then(([storedWallet, storedSession]) => {
      if (cancelled) return;
      setAccount(storedWallet);
      if (storedSession && storedWallet && storedSession.address === storedWallet.address) {
        setSeekerSession(storedSession);
      }
      setHydrated(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  async function connect(): Promise<WalletAccountInfo | null> {
    setBusy('connecting');
    setLastError(null);
    try {
      const { account: acct } = await connectWalletInteractive(account?.authToken);
      setAccount(acct);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      if (seekerSession && seekerSession.address !== acct.address) {
        setSeekerSession(null);
        await saveSeekerSession(null);
      }
      return acct;
    } catch (err) {
      if (!isUserCancellation(err)) {
        setLastError(friendlyWalletError(err));
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      }
      return null;
    } finally {
      setBusy('idle');
    }
  }

  async function disconnect(): Promise<void> {
    setBusy('disconnecting');
    setLastError(null);
    try {
      await disconnectWalletSession(account?.authToken ?? null);
      await saveSeekerSession(null);
      setAccount(null);
      setSeekerSession(null);
    } finally {
      setBusy('idle');
    }
  }

  async function verifySeeker(): Promise<StoredSeekerSession | null> {
    setBusy('verifying');
    setLastError(null);
    try {
      const { session, account: acct } = await verifySeekerGenesisToken({
        knownAccount: account,
        onProgress: setVerifyStep,
      });
      setAccount(acct);
      setSeekerSession(session);
      void Haptics.notificationAsync(
        session.isSeekerGenesisHolder
          ? Haptics.NotificationFeedbackType.Success
          : Haptics.NotificationFeedbackType.Warning,
      );
      return session;
    } catch (err) {
      if (!isUserCancellation(err)) {
        setLastError(friendlyWalletError(err));
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      }
      return null;
    } finally {
      setBusy('idle');
      setVerifyStep(null);
    }
  }

  async function signAndSendSwap(
    swapTransactionBase64: string,
    lastValidBlockHeight?: number,
    minContextSlot?: number,
  ) {
    setBusy('swapping');
    setLastError(null);
    try {
      const result = await signAndSendSwapTransaction({
        swapTransactionBase64,
        authToken: account?.authToken,
        lastValidBlockHeight,
        minContextSlot,
        onAuthorized: (acct) => setAccount(acct),
      });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      return result;
    } catch (err) {
      if (!isUserCancellation(err)) {
        setLastError(friendlyWalletError(err));
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      }
      throw err;
    } finally {
      setBusy('idle');
    }
  }

  function clearError() {
    setLastError(null);
  }

  return {
    account,
    connected: Boolean(account),
    seekerSession,
    perks: seekerSession?.perks ?? null,
    isSeekerVip: seekerSession?.tier === 'SEEKER_VIP',
    hydrated,
    busy,
    verifyStep,
    lastError,
    clearError,
    connect,
    disconnect,
    verifySeeker,
    signAndSendSwap,
  };
}
