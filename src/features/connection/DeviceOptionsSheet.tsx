import { BottomSheet, Host, Picker, RNHostView } from '@expo/ui';
import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { ScrcpySessionSettings } from '../../../modules/scrcpy-bridge/src/ScrcpyBridge.types';
import type { SavedDevice } from './connectionStore';
import { formatBitRate, getMatchingStreamPreset, STREAM_PRESETS, STREAM_SETTING_CHOICES } from './streamSettings';

type Props = {
  device: SavedDevice | null;
  busy: boolean;
  error: string | null;
  onSettingsChange: (settings: ScrcpySessionSettings) => void;
  onConnect: (device: SavedDevice) => void;
  onDismiss: () => void;
  onRemove: () => void;
};

export function DeviceOptionsSheet({ device, busy, error, onSettingsChange, onConnect, onDismiss, onRemove }: Props) {
  const [showAdvanced, setShowAdvanced] = useState(false);
  if (!device) return null;
  const settings = device.settings;
  const selectedPreset = getMatchingStreamPreset(settings);
  const update = <K extends keyof ScrcpySessionSettings>(key: K, value: ScrcpySessionSettings[K]) => onSettingsChange({ ...settings, [key]: value });

  return (
    <Host colorScheme="dark" seedColor={palette.accent} style={styles.host} pointerEvents="box-none">
      <BottomSheet isPresented onDismiss={onDismiss} snapPoints={['full']} containerColor={palette.panel} contentPadding={0} shouldDismissOnBackPress={!busy} shouldDismissOnClickOutside={!busy}>
        <RNHostView>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
            <View style={styles.heading}>
              <View style={styles.headingCopy}><Text style={styles.title}>{device.name}</Text><Text style={styles.hint}>{device.host}:{device.connectionPort || '5555'}</Text></View>
              <Pressable accessibilityRole="button" disabled={busy} onPress={onDismiss} style={styles.close}><Text style={styles.link}>Fechar</Text></Pressable>
            </View>
            <Text style={styles.hint}>Os ajustes são salvos automaticamente para este aparelho.</Text>
            {error ? <Text accessibilityRole="alert" selectable style={styles.error}>{error}</Text> : null}
            <Choice label="Fonte do vídeo" value={settings.videoSource} disabled={busy} options={[{ value: 'display', label: 'Tela' }, { value: 'camera-front', label: 'Câmera frontal' }, { value: 'camera-back', label: 'Câmera traseira' }]} onChange={(value) => update('videoSource', value as ScrcpySessionSettings['videoSource'])} />
            {settings.videoSource !== 'display' ? <>
              <Choice label="Zoom da câmera" value={String(settings.cameraZoom)} disabled={busy} options={[{ value: '1', label: '1× — padrão' }, { value: '0.7', label: '0.7× — se disponível' }]} onChange={(value) => update('cameraZoom', Number(value) as ScrcpySessionSettings['cameraZoom'])} />
              <Text style={styles.hint}>Câmera exige Android 12 ou superior no aparelho acessado. O zoom 0,7× depende da câmera; o scrcpy pode ajustá-lo a um valor suportado, como 1×.</Text>
            </> : null}
            <Choice label="Fonte do áudio" value={settings.audioSource} disabled={busy} options={[{ value: 'output', label: 'Áudio interno' }, { value: 'mic', label: 'Microfone' }]} onChange={(value) => update('audioSource', value as ScrcpySessionSettings['audioSource'])} />
            <Text style={styles.hint}>Áudio exige Android 11 ou superior no aparelho acessado. Alguns apps bloqueiam a captura do áudio interno.</Text>
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Qualidade do vídeo</Text>
              <View style={styles.presets}>
                {([{ id: 'quality', label: 'Qualidade', detail: '8 Mbps · 60 FPS' }, { id: 'balanced', label: 'Equilibrado', detail: '4 Mbps · 30 FPS' }, { id: 'unstable', label: 'Instável', detail: '2 Mbps · 15 FPS' }] as const).map((preset) => <Pressable key={preset.id} accessibilityRole="radio" accessibilityState={{ checked: selectedPreset === preset.id, disabled: busy }} disabled={busy} onPress={() => onSettingsChange({ ...settings, ...STREAM_PRESETS[preset.id] })} style={[styles.preset, selectedPreset === preset.id && styles.selected]}><Text style={styles.presetTitle}>{preset.label}</Text><Text style={styles.presetDetail}>{preset.detail}</Text></Pressable>)}
              </View>
              <Choice label="Resolução máxima" value={String(settings.maxSize)} disabled={busy} options={STREAM_SETTING_CHOICES.maxSize.map((value) => ({ value: String(value), label: `${value}px` }))} onChange={(value) => update('maxSize', Number(value) as ScrcpySessionSettings['maxSize'])} />
              <Choice label="Bitrate" value={String(settings.videoBitRate)} disabled={busy} options={STREAM_SETTING_CHOICES.videoBitRate.map((value) => ({ value: String(value), label: formatBitRate(value) }))} onChange={(value) => update('videoBitRate', Number(value) as ScrcpySessionSettings['videoBitRate'])} />
              <Pressable accessibilityRole="button" accessibilityState={{ expanded: showAdvanced, disabled: busy }} disabled={busy} onPress={() => setShowAdvanced(!showAdvanced)} style={styles.toggle}><Text style={styles.link}>{showAdvanced ? '−' : '+'} Ajustes detalhados</Text><Text style={styles.hint}>{settings.maxFps} FPS · {settings.videoCodec.toUpperCase()}</Text></Pressable>
              {showAdvanced ? <>
                <Choice label="Quadros por segundo" value={String(settings.maxFps)} disabled={busy} options={STREAM_SETTING_CHOICES.maxFps.map((value) => ({ value: String(value), label: `${value} FPS` }))} onChange={(value) => update('maxFps', Number(value) as ScrcpySessionSettings['maxFps'])} />
                <Choice label="Codec" value={settings.videoCodec} disabled={busy} options={[{ value: 'h264', label: 'H.264' }, { value: 'h265', label: 'H.265' }]} onChange={(value) => update('videoCodec', value as ScrcpySessionSettings['videoCodec'])} />
                <Choice label="Decodificação" value={settings.preferHardwareDecoder ? 'hardware' : 'auto'} disabled={busy} options={[{ value: 'auto', label: 'Automática' }, { value: 'hardware', label: 'Preferir hardware' }]} onChange={(value) => update('preferHardwareDecoder', value === 'hardware')} />
                <Text style={styles.hint}>H.265 exige suporte HEVC nos dois aparelhos. A preferência por hardware usa seleção automática se o decoder não estiver disponível.</Text>
              </> : null}
            </View>
            <Pressable accessibilityRole="button" accessibilityState={{ disabled: busy }} disabled={busy} onPress={() => onConnect(device)} style={[styles.primary, busy && styles.disabled]}>{busy ? <ActivityIndicator color={palette.ink} /> : <Text style={styles.primaryText}>Conectar dispositivo ↗</Text>}</Pressable>
            <Pressable accessibilityRole="button" disabled={busy} onPress={onRemove} style={styles.remove}><Text style={styles.removeText}>Remover dispositivo</Text></Pressable>
          </ScrollView>
        </RNHostView>
      </BottomSheet>
    </Host>
  );
}

function Choice({ label, value, disabled, options, onChange }: { label: string; value: string; disabled: boolean; options: { value: string; label: string }[]; onChange: (value: string) => void }) {
  return <View style={styles.choice}><Text style={styles.label}>{label}</Text><Host matchContents colorScheme="dark" seedColor={palette.accent} style={{ width: '100%' }} accessibilityLabel={label}><Picker selectedValue={value} onValueChange={onChange} enabled={!disabled}>{options.map((option) => <Picker.Item key={option.value} label={option.label} value={option.value} />)}</Picker></Host></View>;
}

const palette = { ink: '#07121E', panel: '#101F2E', muted: '#8093A2', accent: '#B8F36A', text: '#F1F5F4' };
const styles = StyleSheet.create({
  host: { position: 'absolute' },
  content: { padding: 22, paddingBottom: 40, gap: 18 },
  heading: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  headingCopy: { flex: 1, gap: 5 },
  title: { color: palette.text, fontSize: 22, fontWeight: '700' },
  close: { minHeight: 44, justifyContent: 'center' },
  hint: { color: palette.muted, fontSize: 12, lineHeight: 19 },
  link: { color: palette.accent, fontSize: 13, fontWeight: '600' },
  error: { color: '#FFB4A8', backgroundColor: '#392522', padding: 14, borderRadius: 10, lineHeight: 20 },
  choice: { gap: 8 },
  label: { color: '#AFC0CA', fontSize: 12, fontWeight: '600' },
  section: { borderTopWidth: 1, borderTopColor: '#263849', paddingTop: 20, gap: 16 },
  sectionTitle: { color: palette.text, fontSize: 16, fontWeight: '700' },
  presets: { flexDirection: 'row', gap: 7 },
  preset: { flex: 1, minHeight: 64, justifyContent: 'center', alignItems: 'center', gap: 5, padding: 5, borderWidth: 1, borderColor: '#263849', borderRadius: 10 },
  selected: { borderColor: palette.accent, backgroundColor: '#26391C' },
  presetTitle: { color: palette.text, fontSize: 12, fontWeight: '700' },
  presetDetail: { color: palette.muted, fontSize: 9 },
  toggle: { minHeight: 44, justifyContent: 'center', gap: 3 },
  primary: { minHeight: 52, padding: 12, borderRadius: 13, backgroundColor: palette.accent, justifyContent: 'center', alignItems: 'center' },
  primaryText: { color: palette.ink, fontSize: 14, fontWeight: '800' },
  remove: { minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  removeText: { color: '#FFB4A8', fontSize: 13, fontWeight: '600' },
  disabled: { opacity: 0.6 },
});
