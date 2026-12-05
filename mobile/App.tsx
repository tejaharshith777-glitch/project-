import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import * as Linking from 'expo-linking';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors } from './src/theme';
import { fetchHealth, fetchTokenReport, scanInput } from './src/lib/api';
import { clearHistory, loadHistory, recordScan } from './src/lib/history';
import { useSeekerWallet } from './src/hooks/useSeekerWallet';
import { WalletBar } from './src/components/WalletBar';
import { ScannerScreen } from './src/screens/ScannerScreen';
import { ReportScreen } from './src/screens/ReportScreen';
import { HistoryScreen } from './src/screens/HistoryScreen';
import { SettingsScreen } from './src/screens/SettingsScreen';
import type { HealthInfo, ScanHistoryItem, TokenReport } from './src/types';

type MainTab = 'scan' | 'history' | 'settings';

function SeekerLensApp() {
  const insets = useSafeAreaInsets();
  const wallet = useSeekerWallet();
  const [tab, setTab] = useState<MainTab>('scan');
  const [report, setReport] = useState<TokenReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [health, setHealth] = useState<HealthInfo | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [history, setHistory] = useState<ScanHistoryItem[]>([]);
  const activeRequest = useRef(0);
  const handledInitialUrl = useRef(false);

  const refreshHealth = useCallback(async () => {
    setHealthError(null);
    try {
      const h = await fetchHealth();
      setHealth(h);
    } catch (err) {
      setHealth(null);
      setHealthError((err as Error)?.message || 'Proxy unreachable.');
    }
  }, []);

  useEffect(() => {
    void refreshHealth();
    loadHistory().then(setHistory);
  }, [refreshHealth]);

  const runScan = useCallback(
    async (input: string, refreshMint = false): Promise<boolean> => {
      if (!input?.trim()) return false;
      const seq = ++activeRequest.current;
      setLoading(true);
      setScanError(null);
      try {
        const nextReport = refreshMint ? await fetchTokenReport(input.trim()) : await scanInput(input.trim());
        if (seq !== activeRequest.current) return false;
        setReport(nextReport);
        const nextHistory = await recordScan(nextReport);
        setHistory(nextHistory);
        return true;
      } catch (err) {
        if (seq !== activeRequest.current) return false;
        setScanError((err as Error)?.message || 'Failed to analyze token.');
        return false;
      } finally {
        if (seq === activeRequest.current) setLoading(false);
      }
    },
    [],
  );

  // Handle deep links: seekerlens://scan?mint=..., https://jup.ag/swap/SOL-<mint>, raydium.io/swap?...
  useEffect(() => {
    const handleUrl = (url: string | null) => {
      if (!url) return;
      if (/^(seekerlens:|https?:\/\/(jup\.ag|www\.jup\.ag|raydium\.io)\/)/i.test(url)) {
        setReport(null);
        setTab('scan');
        void runScan(url);
      }
    };

    Linking.getInitialURL().then((url) => {
      if (!handledInitialUrl.current && url) {
        handledInitialUrl.current = true;
        handleUrl(url);
      }
    });
    const sub = Linking.addEventListener('url', ({ url }) => handleUrl(url));
    return () => sub.remove();
  }, [runScan]);

  const onWalletBarPress = useCallback(() => {
    if (!wallet.connected) {
      void wallet.connect();
    } else {
      setReport(null);
      setTab('settings');
    }
  }, [wallet]);

  const selectTab = (next: MainTab) => {
    if (next === 'scan') {
      // Leaving a report back to Scan tab returns to live scanner.
      setReport(null);
    }
    setTab(next);
  };

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <StatusBar style="light" />
      <WalletBar
        connected={wallet.connected}
        address={wallet.account?.address}
        isSeekerVip={wallet.isSeekerVip}
        busy={wallet.busy === 'connecting' || wallet.busy === 'verifying'}
        health={health}
        onWalletPress={onWalletBarPress}
      />

      <View style={styles.body}>
        {report ? (
          <ReportScreen
            report={report}
            health={health}
            wallet={wallet}
            onBack={() => setReport(null)}
            onRefresh={() => void runScan(report.token.address, true)}
            refreshing={loading}
          />
        ) : tab === 'scan' ? (
          <ScannerScreen
            onSubmitInput={(input) => runScan(input)}
            loading={loading}
            error={scanError}
            onClearError={() => setScanError(null)}
            health={health}
            history={history}
            wallet={wallet}
          />
        ) : tab === 'history' ? (
          <HistoryScreen
            history={history}
            onSelect={(mint) => void runScan(mint, true)}
            onClear={() => {
              void clearHistory();
              setHistory([]);
            }}
          />
        ) : (
          <SettingsScreen
            health={health}
            healthError={healthError}
            onRetryHealth={() => void refreshHealth()}
            wallet={wallet}
          />
        )}
      </View>

      {!report && (
        <View style={[styles.tabBar, { paddingBottom: Math.max(insets.bottom, 8) }]}>
          <TabButton
            label="Scan"
            icon="scan"
            active={tab === 'scan'}
            onPress={() => selectTab('scan')}
          />
          <TabButton
            label="History"
            icon="time"
            active={tab === 'history'}
            onPress={() => selectTab('history')}
          />
          <TabButton
            label="Wallet & API"
            icon="settings"
            active={tab === 'settings'}
            onPress={() => selectTab('settings')}
          />
        </View>
      )}
    </View>
  );
}

function TabButton({
  label,
  icon,
  active,
  onPress,
}: {
  label: string;
  icon: React.ComponentProps<typeof Ionicons>['name'];
  active: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable onPress={onPress} style={styles.tabItem} accessibilityRole="tab" accessibilityState={{ selected: active }}>
      <Ionicons name={active ? icon : (`${icon}-outline` as typeof icon)} size={21} color={active ? colors.solanaGreen : colors.textMuted} />
      <Text style={[styles.tabLabel, active && { color: colors.solanaGreen }]}>{label}</Text>
    </Pressable>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <SeekerLensApp />
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  body: { flex: 1 },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.borderBright,
    paddingTop: 8,
  },
  tabItem: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3, paddingVertical: 4 },
  tabLabel: { color: colors.textMuted, fontSize: 11, fontWeight: '700' },
});
