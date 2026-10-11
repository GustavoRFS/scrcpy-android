import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import type { SessionPhase } from '@/features/session/useScrcpySession';
import ScrcpyStreamView from '@/native/ScrcpyStreamView';
import type { StreamError, StreamInfo, StreamState, TargetInfo } from '@/native/ScrcpyBridge';

type SessionScreenProps = {
  phase: SessionPhase;
  target: TargetInfo | null;
  sessionId: string | null;
  streamInfo: StreamInfo | null;
  error: string | null;
  onStart: () => void;
  onDisconnect: () => void;
  onStreamInfo: (info: StreamInfo) => void;
  onStreamError: (error: StreamError) => void;
  onStreamStateChange: (state: StreamState) => void;
};

export function SessionScreen({
  phase,
  target,
  sessionId,
  streamInfo,
  error,
  onStart,
  onDisconnect,
  onStreamInfo,
  onStreamError,
  onStreamStateChange,
}: SessionScreenProps) {
  const [controlsOpen, setControlsOpen] = useState(false);
  const streaming = phase === 'streaming';
  const busy = phase === 'starting' || phase === 'disconnecting';
  const deviceName = streamInfo?.deviceName || target?.model || 'Android';
  const statusLabel = error ? 'ERRO' : streaming ? 'AO VIVO' : busy ? 'INICIANDO' : 'CONECTADO';

  return (
    <View style={styles.root}>
      {sessionId ? (
        <ScrcpyStreamView
          key={sessionId}
          sessionId={sessionId}
          style={styles.stream}
          onStreamInfo={(event) => onStreamInfo(event.nativeEvent)}
          onStreamError={(event) => onStreamError(event.nativeEvent)}
          onStreamStateChange={(event) => onStreamStateChange(event.nativeEvent)}
        />
      ) : (
        <View style={styles.emptyStream}>
          {busy ? <ActivityIndicator size="large" color={palette.accent} /> : <Text style={styles.emptyGlyph}>▣</Text>}
          <Text style={styles.emptyTitle}>{busy ? 'Preparando a tela' : 'Vídeo ainda não iniciado'}</Text>
          <Text style={styles.emptyDetail}>
            {busy ? 'O aparelho está abrindo o fluxo scrcpy.' : 'O vídeo será exibido aqui assim que o scrcpy iniciar.'}
          </Text>
        </View>
      )}

      <View pointerEvents="box-none" style={styles.overlay}>
        {controlsOpen ? (
          <View pointerEvents="auto" style={styles.panel}>
            <View style={styles.panelHeader}>
              <View style={styles.deviceCopy}>
                <Text style={styles.panelEyebrow}>APARELHO CONECTADO</Text>
                <Text numberOfLines={1} style={styles.deviceName}>{deviceName}</Text>
              </View>
              <View style={[styles.liveBadge, streaming && styles.liveBadgeActive, error && styles.liveBadgeError]}>
                <View style={[styles.liveDot, streaming && styles.liveDotActive, error && styles.liveDotError]} />
                <Text style={styles.liveText}>{statusLabel}</Text>
              </View>
            </View>

            <View style={styles.divider} />
            <View style={styles.streamMeta}>
              <Text style={styles.metaLabel}>FLUXO SCRCPY</Text>
              <Text style={styles.metaValue}>
                {streamInfo ? `${streamInfo.width} × ${streamInfo.height} · H.264` : 'Aguardando vídeo'}
              </Text>
            </View>

            {error ? (
              <View style={styles.errorBox} accessibilityRole="alert">
                <Text style={styles.errorEyebrow}>SESSÃO INTERROMPIDA</Text>
                <Text style={styles.errorText} selectable>{error}</Text>
              </View>
            ) : null}

            <View style={styles.actions}>
              {error ? (
                <Pressable
                  accessibilityRole="button"
                  disabled={busy}
                  onPress={onStart}
                  style={({ pressed }) => [styles.retryButton, pressed && !busy && styles.buttonPressed]}
                >
                  <Text style={styles.retryText}>Tentar novamente</Text>
                </Pressable>
              ) : null}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Desconectar do aparelho"
                accessibilityState={{ disabled: busy }}
                disabled={busy}
                onPress={onDisconnect}
                style={({ pressed }) => [styles.disconnectButton, pressed && !busy && styles.buttonPressed]}
              >
                <Text style={styles.disconnectIcon}>×</Text>
                <Text style={styles.disconnectText}>{phase === 'disconnecting' ? 'Encerrando' : 'Desconectar'}</Text>
              </Pressable>
            </View>
          </View>
        ) : null}

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={controlsOpen ? 'Fechar controles' : error ? 'Abrir controles: erro na sessão' : 'Abrir controles'}
          accessibilityState={{ expanded: controlsOpen }}
          onPress={() => setControlsOpen((open) => !open)}
          style={({ pressed }) => [styles.fab, error && !controlsOpen && styles.fabError, pressed && styles.fabPressed]}
        >
          <Text style={styles.fabIcon}>{controlsOpen ? '×' : error ? '!' : '⋮'}</Text>
        </Pressable>
      </View>
    </View>
  );
}

const palette = {
  ink: '#020609',
  panel: '#0E1B28',
  panelRaised: '#142536',
  line: '#314453',
  text: '#EFF4F2',
  muted: '#9BAEB8',
  accent: '#B8F36A',
  accentDeep: '#23351A',
  danger: '#FFD0C8',
  dangerPanel: '#342421',
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: palette.ink },
  stream: { flex: 1 },
  emptyStream: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 28, gap: 12 },
  emptyGlyph: { color: '#607687', fontSize: 30 },
  emptyTitle: { color: palette.text, fontSize: 16, fontWeight: '700', textAlign: 'center' },
  emptyDetail: { color: palette.muted, fontSize: 13, textAlign: 'center', lineHeight: 19, maxWidth: 300 },
  overlay: { ...StyleSheet.absoluteFill },
  panel: {
    position: 'absolute',
    right: 16,
    bottom: 94,
    width: '84%',
    maxWidth: 340,
    borderRadius: 18,
    borderCurve: 'continuous',
    borderWidth: 1,
    borderColor: palette.line,
    backgroundColor: 'rgba(14, 27, 40, 0.97)',
    padding: 16,
    gap: 13,
    boxShadow: '0 4px 18px rgba(0, 0, 0, 0.42)',
  },
  panelHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  deviceCopy: { flex: 1, gap: 4 },
  panelEyebrow: { color: palette.muted, fontSize: 9, letterSpacing: 1, fontWeight: '800' },
  deviceName: { color: palette.text, fontSize: 15, fontWeight: '700' },
  liveBadge: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 9, paddingVertical: 7, borderRadius: 30, backgroundColor: palette.panelRaised },
  liveBadgeActive: { backgroundColor: palette.accentDeep },
  liveBadgeError: { backgroundColor: palette.dangerPanel },
  liveDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#7B8992' },
  liveDotActive: { backgroundColor: palette.accent },
  liveDotError: { backgroundColor: '#FF9487' },
  liveText: { color: '#D7E0E4', fontSize: 9, fontWeight: '800', letterSpacing: 0.5 },
  divider: { height: 1, backgroundColor: palette.line },
  streamMeta: { gap: 4 },
  metaLabel: { color: palette.muted, fontSize: 9, letterSpacing: 0.9, fontWeight: '700' },
  metaValue: { color: '#E0E8EB', fontSize: 13, fontWeight: '600', fontVariant: ['tabular-nums'] },
  errorBox: { backgroundColor: palette.dangerPanel, borderRadius: 11, padding: 11, gap: 5 },
  errorEyebrow: { color: palette.danger, fontSize: 9, fontWeight: '800', letterSpacing: 1 },
  errorText: { color: '#E8C7C1', fontSize: 12, lineHeight: 18 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: 9 },
  retryButton: { minHeight: 42, justifyContent: 'center', borderRadius: 11, backgroundColor: palette.accent, paddingHorizontal: 13 },
  retryText: { color: palette.ink, fontSize: 12, fontWeight: '800' },
  disconnectButton: { minHeight: 42, borderRadius: 11, borderWidth: 1, borderColor: palette.line, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#12212D' },
  disconnectIcon: { color: '#F0B1A7', fontSize: 20, lineHeight: 22 },
  disconnectText: { color: '#F0D0CB', fontSize: 11, fontWeight: '700' },
  buttonPressed: { opacity: 0.76 },
  fab: {
    position: 'absolute',
    right: 20,
    bottom: 20,
    width: 58,
    height: 58,
    borderRadius: 29,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: palette.accent,
    boxShadow: '0 3px 12px rgba(0, 0, 0, 0.45)',
  },
  fabError: { backgroundColor: palette.danger },
  fabPressed: { opacity: 0.83 },
  fabIcon: { color: palette.ink, fontSize: 28, lineHeight: 31, fontWeight: '700' },
});
