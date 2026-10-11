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
  const streaming = phase === 'streaming';
  const busy = phase === 'starting' || phase === 'disconnecting';

  return (
    <View style={styles.root}>
      <View style={styles.header}>
        <View style={styles.deviceIcon}><Text style={styles.deviceIconText}>▣</Text></View>
        <View style={styles.deviceCopy}>
          <Text style={styles.deviceLabel}>APARELHO CONECTADO</Text>
          <Text numberOfLines={1} style={styles.deviceName}>{streamInfo?.deviceName || target?.model || 'Android'}</Text>
        </View>
        <View style={[styles.liveBadge, streaming && styles.liveBadgeActive]}>
          <View style={[styles.liveDot, streaming && styles.liveDotActive]} />
          <Text style={styles.liveText}>{streaming ? 'AO VIVO' : busy ? 'INICIANDO' : 'CONECTADO'}</Text>
        </View>
      </View>

      <View style={styles.screenFrame}>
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
              {busy ? 'O aparelho está abrindo o fluxo scrcpy.' : 'Mantenha a Depuração sem fio ativa no aparelho alvo.'}
            </Text>
          </View>
        )}

        {error ? (
          <View style={styles.errorOverlay} accessibilityRole="alert">
            <Text style={styles.errorEyebrow}>SESSÃO INTERROMPIDA</Text>
            <Text style={styles.errorText} selectable>{error}</Text>
            <View style={styles.errorActions}>
              <Pressable accessibilityRole="button" onPress={onStart} style={styles.retryButton}>
                <Text style={styles.retryText}>Tentar novamente</Text>
              </Pressable>
              <Pressable accessibilityRole="button" onPress={onDisconnect} style={styles.dismissButton}>
                <Text style={styles.dismissText}>Desconectar</Text>
              </Pressable>
            </View>
          </View>
        ) : null}
      </View>

      <View style={styles.footer}>
        <View style={styles.streamMeta}>
          <Text style={styles.metaLabel}>FLUXO SCRCPY</Text>
          <Text style={styles.metaValue}>
            {streamInfo ? `${streamInfo.width} × ${streamInfo.height} · H.264` : 'Aguardando vídeo'}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Desconectar do aparelho"
          accessibilityState={{ disabled: busy }}
          disabled={busy}
          onPress={onDisconnect}
          style={({ pressed }) => [styles.disconnectButton, pressed && styles.disconnectPressed]}
        >
          <Text style={styles.disconnectIcon}>×</Text>
          <Text style={styles.disconnectText}>{phase === 'disconnecting' ? 'Encerrando' : 'Desconectar'}</Text>
        </Pressable>
      </View>
      <Text style={styles.touchHint}>TOQUE NA IMAGEM PARA CONTROLAR · PINÇA PARA MULTI-TOQUE</Text>
    </View>
  );
}

const palette = {
  ink: '#07121E',
  panel: '#0E1B28',
  panelRaised: '#142536',
  line: '#243746',
  text: '#EFF4F2',
  muted: '#8294A1',
  accent: '#B8F36A',
  accentDeep: '#23351A',
  danger: '#FFD0C8',
  dangerPanel: '#342421',
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: palette.ink, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 12 },
  header: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 11, paddingHorizontal: 3, marginBottom: 10 },
  deviceIcon: { width: 34, height: 34, borderRadius: 11, backgroundColor: palette.panelRaised, alignItems: 'center', justifyContent: 'center' },
  deviceIconText: { color: palette.accent, fontSize: 18 },
  deviceCopy: { flex: 1, gap: 3 },
  deviceLabel: { color: palette.muted, fontSize: 9, letterSpacing: 1.1, fontWeight: '700' },
  deviceName: { color: palette.text, fontSize: 14, fontWeight: '700' },
  liveBadge: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 9, paddingVertical: 7, borderRadius: 30, backgroundColor: palette.panelRaised },
  liveBadgeActive: { backgroundColor: palette.accentDeep },
  liveDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#7B8992' },
  liveDotActive: { backgroundColor: palette.accent },
  liveText: { color: '#BBC8CE', fontSize: 9, fontWeight: '800', letterSpacing: 0.5 },
  screenFrame: { flex: 1, minHeight: 180, borderRadius: 17, overflow: 'hidden', borderWidth: 1, borderColor: palette.line, backgroundColor: '#020609' },
  stream: { flex: 1 },
  emptyStream: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 28, gap: 12 },
  emptyGlyph: { color: '#607687', fontSize: 30 },
  emptyTitle: { color: palette.text, fontSize: 15, fontWeight: '700', textAlign: 'center' },
  emptyDetail: { color: palette.muted, fontSize: 12, textAlign: 'center', lineHeight: 18, maxWidth: 290 },
  errorOverlay: { position: 'absolute', left: 16, right: 16, bottom: 16, backgroundColor: palette.dangerPanel, borderColor: '#69443D', borderWidth: 1, borderRadius: 15, padding: 14, gap: 8 },
  errorEyebrow: { color: palette.danger, fontSize: 9, fontWeight: '800', letterSpacing: 1.1 },
  errorText: { color: '#E7C8C2', fontSize: 12, lineHeight: 17 },
  errorActions: { flexDirection: 'row', gap: 10, marginTop: 3 },
  retryButton: { backgroundColor: palette.accent, paddingHorizontal: 12, paddingVertical: 9, borderRadius: 9 },
  retryText: { color: palette.ink, fontSize: 11, fontWeight: '800' },
  dismissButton: { paddingHorizontal: 10, paddingVertical: 9 },
  dismissText: { color: '#E5BEB5', fontSize: 11, fontWeight: '700' },
  footer: { minHeight: 66, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingHorizontal: 3, paddingTop: 9 },
  streamMeta: { gap: 4 },
  metaLabel: { color: palette.muted, fontSize: 9, letterSpacing: 0.9, fontWeight: '700' },
  metaValue: { color: '#CCD6DB', fontSize: 12, fontWeight: '600', fontVariant: ['tabular-nums'] },
  disconnectButton: { minHeight: 41, borderRadius: 11, borderWidth: 1, borderColor: palette.line, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: palette.panel },
  disconnectPressed: { opacity: 0.72 },
  disconnectIcon: { color: '#E6A99F', fontSize: 20, lineHeight: 22 },
  disconnectText: { color: '#E6BDB5', fontSize: 11, fontWeight: '700' },
  touchHint: { color: '#5F7381', textAlign: 'center', fontSize: 8, letterSpacing: 1.1, fontWeight: '700', paddingTop: 6 },
});
