import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';

import type { SessionPhase } from '@/features/session/useScrcpySession';
import { errorMessage } from '@/native/ScrcpyBridge';
import type { ScrcpySessionSettings } from '../../../modules/scrcpy-bridge/src/ScrcpyBridge.types';
import { AddDeviceSheet, isIPv4, isPort, type DeviceFormValues } from './AddDeviceSheet';
import { DeviceOptionsSheet } from './DeviceOptionsSheet';
import { claimAutoReconnectAttempt, type SavedDevice, useConnectionStore } from './connectionStore';
import { DEFAULT_SESSION_SETTINGS, formatBitRate } from './streamSettings';

type ConnectionScreenProps = {
  phase: SessionPhase;
  paired: boolean;
  pairedHost: string | null;
  error: string | null;
  onResetPairing: () => void;
  onPair: (host: string, pairingPort: number, pairingCode: string) => Promise<void>;
  onConnect: (host: string, connectionPort: number, settings: ScrcpySessionSettings) => Promise<void>;
};

export function ConnectionScreen({ phase, error, onPair, onConnect }: ConnectionScreenProps) {
  const devices = useConnectionStore((state) => state.devices);
  const lastConnectedDeviceId = useConnectionStore((state) => state.lastConnectedDeviceId);
  const saveDevice = useConnectionStore((state) => state.saveDevice);
  const removeDevice = useConnectionStore((state) => state.removeDevice);
  const updateDeviceSettings = useConnectionStore((state) => state.updateDeviceSettings);
  const markDeviceConnected = useConnectionStore((state) => state.markDeviceConnected);
  const [showAdd, setShowAdd] = useState(false);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [pendingDeviceId, setPendingDeviceId] = useState<string | null>(null);
  const connectPending = useRef(false);
  const busy = pendingDeviceId !== null || phase === 'pairing' || phase === 'connecting' || phase === 'connected' || phase === 'starting' || phase === 'disconnecting';
  const selectedDevice = devices.find((device) => device.id === selectedDeviceId) ?? null;

  const connectDevice = useCallback(async (device: SavedDevice) => {
    if (busy || connectPending.current) return;
    setLocalError(null);
    const host = device.host.trim();
    const port = Number(device.connectionPort.trim() || '5555');
    if (!isIPv4(host) || !isPort(port)) {
      setLocalError('O endereço deste aparelho é inválido. Remova-o e adicione novamente com o IP e a porta ADB atuais.');
      return;
    }
    connectPending.current = true;
    setPendingDeviceId(device.id);
    try {
      await onConnect(host, port, device.settings);
      markDeviceConnected(device.id);
    } catch (cause) {
      setLocalError(errorMessage(cause));
    } finally {
      connectPending.current = false;
      setPendingDeviceId(null);
    }
  }, [busy, markDeviceConnected, onConnect]);

  useEffect(() => {
    if (!claimAutoReconnectAttempt()) return;
    const profile = useConnectionStore.getState();
    if (!profile.autoConnectOnLaunch) return;
    const device = profile.devices.find((item) => item.id === profile.lastConnectedDeviceId);
    if (!device) return;
    // Start the external connection after this effect completes; connecting
    // updates local loading/error state synchronously before awaiting ADB.
    const timeout = setTimeout(() => void connectDevice(device), 0);
    return () => clearTimeout(timeout);
  }, [connectDevice]);

  const addDevice = (values: DeviceFormValues) => {
    const result = saveDevice({ ...values, settings: { ...DEFAULT_SESSION_SETTINGS } });
    if (result.status === 'duplicate') return `Este IP e porta já estão salvos como “${result.device.name}”. Use esse dispositivo na lista.`;
    setLocalError(null);
    return null;
  };

  return (
    <View style={styles.root}>
      <FlatList
        data={devices}
        keyExtractor={(device) => device.id}
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={styles.content}
        ListHeaderComponent={<View style={styles.header}>
          <View style={styles.brandRow}>
            <View style={styles.brandMark}><View style={styles.brandDot} /></View>
            <Text style={styles.brand}>SCRCPY <Text style={styles.brandLight}>ANDROID</Text></Text>
            <View style={styles.localBadge}><View style={styles.statusDot} /><Text style={styles.localBadgeText}>REDE LOCAL</Text></View>
          </View>
          <View style={styles.hero}>
            <Text style={styles.eyebrow}>CONTROLE REMOTO NATIVO</Text>
            <Text style={styles.title}>Seu Android,{'\n'}em outra tela.</Text>
            <Text style={styles.subtitle}>Seus aparelhos, prontos para conectar pela mesma rede Wi-Fi.</Text>
          </View>
          {error || localError ? <View accessibilityRole="alert" style={styles.errorBox}><Text style={styles.errorTitle}>Não foi possível continuar</Text><Text selectable style={styles.errorText}>{localError ?? error}</Text><Text style={styles.errorHint}>Confira a rede Wi-Fi e a depuração sem fio. Se o IP ou a porta mudaram, remova e adicione o aparelho novamente.</Text></View> : null}
          <View style={styles.listHeading}>
            <View style={styles.listHeadingCopy}><Text style={styles.cardTitle}>Seus dispositivos</Text><Text style={styles.cardSubtitle}>Toque no nome para ajustar vídeo e áudio</Text></View>
            <Pressable accessibilityRole="button" accessibilityLabel="Adicionar dispositivo" disabled={busy} onPress={() => { setLocalError(null); setShowAdd(true); }} style={[styles.add, busy && styles.disabled]}><Text style={styles.addText}>+ Adicionar</Text></Pressable>
          </View>
          {busy ? <View style={styles.status}><ActivityIndicator color={palette.accent} /><Text style={styles.cardSubtitle}>{phase === 'pairing' ? 'Pareando aparelho…' : 'Conectando aparelho…'}</Text></View> : null}
        </View>}
        ListEmptyComponent={<View style={styles.empty}><View style={styles.emptyIcon}><Text style={styles.emptyIconText}>+</Text></View><Text style={styles.emptyTitle}>Nenhum dispositivo salvo</Text><Text style={styles.emptyText}>Adicione o IP e a porta ADB do aparelho. Depois, use o botão Conectar para entrar com um toque.</Text></View>}
        ItemSeparatorComponent={() => <View style={{ height: 10 }} />}
        renderItem={({ item }) => <View style={styles.deviceRow}>
          <Pressable accessibilityRole="button" accessibilityLabel={`Opções de ${item.name}`} disabled={busy} onPress={() => { setLocalError(null); setSelectedDeviceId(item.id); }} style={({ pressed }) => [styles.deviceInfo, pressed && styles.pressed]}>
            <View style={styles.deviceTitleRow}><Text numberOfLines={2} style={styles.deviceName}>{item.name}</Text>{item.id === lastConnectedDeviceId ? <Text style={styles.lastBadge}>ÚLTIMO</Text> : null}</View>
            <Text style={styles.deviceEndpoint}>{item.host}:{item.connectionPort || '5555'}</Text>
            <Text style={styles.deviceSettings}>{sourceLabel(item.settings.videoSource)} · {item.settings.maxSize}px · {formatBitRate(item.settings.videoBitRate)}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={`Conectar a ${item.name}`} accessibilityState={{ disabled: busy }} disabled={busy} onPress={() => void connectDevice(item)} style={({ pressed }) => [styles.quickConnect, busy && styles.disabled, pressed && styles.pressed]}>{pendingDeviceId === item.id ? <ActivityIndicator color={palette.ink} /> : <Text style={styles.quickConnectText}>Conectar ↗</Text>}</Pressable>
        </View>}
        ListFooterComponent={<View style={styles.guide}><Text style={styles.guideTitle}>Conexão pela rede local</Text><Text style={styles.guideText}>Ative a depuração sem fio no aparelho acessado. Se ele pedir um código, use o pareamento ao adicionar. O último dispositivo conectado continua sendo usado ao abrir o app.</Text><Text style={styles.footer}>VÍDEO, ÁUDIO E TOQUES NO CAMINHO NATIVO DO ANDROID</Text></View>}
      />
      <AddDeviceSheet visible={showAdd} busy={busy} error={error} onPair={onPair} onSave={addDevice} onDismiss={() => setShowAdd(false)} />
      <DeviceOptionsSheet device={selectedDevice} busy={busy} error={localError ?? error} onDismiss={() => setSelectedDeviceId(null)} onSettingsChange={(settings) => { if (selectedDevice) updateDeviceSettings(selectedDevice.id, settings); }} onConnect={(device) => { setSelectedDeviceId(null); void connectDevice(device); }} onRemove={() => { if (selectedDevice && !busy) { removeDevice(selectedDevice.id); setSelectedDeviceId(null); } }} />
    </View>
  );
}

function sourceLabel(source: ScrcpySessionSettings['videoSource']) {
  return source === 'camera-front' ? 'Câmera frontal' : source === 'camera-back' ? 'Câmera traseira' : 'Tela';
}

const palette = { ink: '#07121E', panel: '#101F2E', line: '#263849', text: '#F1F5F4', muted: '#8093A2', accent: '#B8F36A', accentDeep: '#26391C' };
const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: palette.ink },
  content: { width: '100%', maxWidth: 620, alignSelf: 'center', paddingHorizontal: 22, paddingTop: 20, paddingBottom: 36 },
  header: { gap: 24, paddingBottom: 16 },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  brandMark: { width: 25, height: 25, borderRadius: 8, backgroundColor: palette.accentDeep, alignItems: 'center', justifyContent: 'center' },
  brandDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: palette.accent },
  brand: { color: palette.text, fontSize: 11, fontWeight: '800', letterSpacing: 1.3 },
  brandLight: { color: palette.muted, fontWeight: '500' },
  localBadge: { marginLeft: 'auto', flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 10, paddingVertical: 7, borderRadius: 30, backgroundColor: palette.panel },
  statusDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: palette.accent },
  localBadgeText: { color: '#B4C3CD', fontSize: 9, fontWeight: '700', letterSpacing: 0.5 },
  hero: { paddingTop: 16, gap: 12 },
  eyebrow: { color: palette.accent, fontSize: 10, letterSpacing: 1.7, fontWeight: '700' },
  title: { color: palette.text, fontSize: 39, lineHeight: 45, letterSpacing: -1.4, fontWeight: '700' },
  subtitle: { color: palette.muted, fontSize: 14, lineHeight: 22, maxWidth: 330 },
  listHeading: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  listHeadingCopy: { flex: 1, gap: 5 },
  cardTitle: { color: palette.text, fontSize: 19, fontWeight: '700' },
  cardSubtitle: { color: palette.muted, fontSize: 11, lineHeight: 17 },
  add: { minHeight: 44, paddingHorizontal: 12, justifyContent: 'center', borderRadius: 10, backgroundColor: palette.accentDeep },
  addText: { color: palette.accent, fontSize: 12, fontWeight: '700' },
  errorBox: { backgroundColor: '#392522', borderRadius: 12, padding: 14, gap: 6 },
  errorTitle: { color: '#FFB4A8', fontSize: 13, fontWeight: '700' },
  errorText: { color: '#E8C7C1', fontSize: 13, lineHeight: 19 },
  errorHint: { color: '#D3AEA7', fontSize: 11, lineHeight: 17 },
  status: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  empty: { alignItems: 'center', borderRadius: 16, backgroundColor: palette.panel, borderWidth: 1, borderColor: palette.line, padding: 26, gap: 12 },
  emptyIcon: { width: 46, height: 46, borderRadius: 14, backgroundColor: palette.accentDeep, alignItems: 'center', justifyContent: 'center' },
  emptyIconText: { color: palette.accent, fontSize: 24 },
  emptyTitle: { color: palette.text, fontSize: 16, fontWeight: '700', textAlign: 'center' },
  emptyText: { color: palette.muted, fontSize: 12, lineHeight: 20, textAlign: 'center' },
  deviceRow: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: palette.line, borderRadius: 14, backgroundColor: palette.panel, paddingRight: 12 },
  deviceInfo: { flex: 1, padding: 16, gap: 6 },
  deviceTitleRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 7 },
  deviceName: { color: palette.text, fontSize: 15, fontWeight: '700', flexShrink: 1 },
  lastBadge: { color: palette.accent, fontSize: 8, fontWeight: '800', padding: 5, borderRadius: 5, backgroundColor: palette.accentDeep },
  deviceEndpoint: { color: '#AFBFCB', fontSize: 12 },
  deviceSettings: { color: palette.muted, fontSize: 10, lineHeight: 15 },
  quickConnect: { minHeight: 44, minWidth: 90, backgroundColor: palette.accent, paddingHorizontal: 10, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  quickConnectText: { color: palette.ink, fontSize: 11, fontWeight: '800' },
  guide: { paddingTop: 26, gap: 8 },
  guideTitle: { color: '#C8D2D9', fontSize: 12, fontWeight: '700' },
  guideText: { color: palette.muted, fontSize: 12, lineHeight: 19 },
  footer: { color: '#5D7180', fontSize: 9, fontWeight: '700', letterSpacing: 1, textAlign: 'center', paddingTop: 16 },
  pressed: { opacity: 0.75 },
  disabled: { opacity: 0.5 },
});
