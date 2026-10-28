import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import type { SessionPhase } from '@/features/session/useScrcpySession';
import type { ScrcpyVideoSettings } from '@/native/ScrcpyBridge';
import { formatBitRate, getMatchingStreamPreset, STREAM_PRESETS, STREAM_SETTING_CHOICES } from './streamSettings';
import { claimAutoReconnectAttempt, useConnectionStore } from './connectionStore';

const DEFAULT_ADB_PORT = 5555;

type ConnectionScreenProps = {
  phase: SessionPhase;
  paired: boolean;
  pairedHost: string | null;
  error: string | null;
  onResetPairing: () => void;
  onPair: (host: string, pairingPort: number, pairingCode: string) => Promise<void>;
  onConnect: (host: string, connectionPort: number, settings: ScrcpyVideoSettings) => Promise<void>;
};

export function ConnectionScreen({ phase, paired, pairedHost, error, onResetPairing, onPair, onConnect }: ConnectionScreenProps) {
  const host = useConnectionStore((state) => state.host);
  const setHost = useConnectionStore((state) => state.setHost);
  const pairingPort = useConnectionStore((state) => state.pairingPort);
  const setPairingPort = useConnectionStore((state) => state.setPairingPort);
  const connectionPort = useConnectionStore((state) => state.connectionPort);
  const setConnectionPort = useConnectionStore((state) => state.setConnectionPort);
  const streamSettings = useConnectionStore((state) => state.streamSettings);
  const setStreamSettings = useConnectionStore((state) => state.setStreamSettings);
  const setAutoConnectOnLaunch = useConnectionStore((state) => state.setAutoConnectOnLaunch);
  const [pairingCode, setPairingCode] = useState('');
  const [showPairingOptions, setShowPairingOptions] = useState(false);
  const [showAdvancedStreamSettings, setShowAdvancedStreamSettings] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const busy = phase === 'pairing' || phase === 'connecting';
  const pairedForHost = paired && pairedHost === host.trim();

  useEffect(() => {
    if (!claimAutoReconnectAttempt()) return;

    const profile = useConnectionStore.getState();
    const cleanHost = profile.host.trim();
    if (!profile.autoConnectOnLaunch || !cleanHost) return;
    if (!isIPv4(cleanHost)) return;

    const adbPort = profile.connectionPort.trim()
      ? Number(profile.connectionPort.trim())
      : DEFAULT_ADB_PORT;
    if (!isPort(adbPort)) return;

    void onConnect(cleanHost, adbPort, profile.streamSettings).catch(() => undefined);
  }, [onConnect]);

  const continueConnection = async () => {
    setLocalError(null);
    const cleanHost = host.trim();
    const cleanPairingPort = pairingPort.trim();
    const cleanPairingCode = pairingCode.trim();
    const shouldPair = !pairedForHost && Boolean(cleanPairingCode);
    const pairPort = Number(cleanPairingPort);
    const adbPort = connectionPort.trim() ? Number(connectionPort.trim()) : DEFAULT_ADB_PORT;

    if (!isIPv4(cleanHost)) {
      setLocalError('Digite o endereço IPv4 do aparelho na rede Wi-Fi.');
      return;
    }
    if (shouldPair && !cleanPairingPort) {
      setLocalError('Confira a porta ao lado do código em “Parear dispositivo com código”.');
      return;
    }
    if (shouldPair && !isPort(pairPort)) {
      setLocalError('A porta de pareamento deve estar entre 1 e 65535.');
      return;
    }
    if (!isPort(adbPort)) {
      setLocalError('A porta ADB deve estar entre 1 e 65535.');
      return;
    }
    if (shouldPair && !cleanPairingCode) {
      setLocalError('Digite o código de pareamento ou deixe os dois campos vazios para conectar direto.');
      return;
    }
    if (shouldPair && !/^\d{6}$/.test(cleanPairingCode)) {
      setLocalError('O código de pareamento tem seis dígitos.');
      return;
    }

    try {
      if (shouldPair) {
        await onPair(cleanHost, pairPort, cleanPairingCode);
        setPairingPort('');
        setPairingCode('');
      }
      await onConnect(cleanHost, adbPort, streamSettings);
      setAutoConnectOnLaunch(true);
    } catch {
      // The session hook exposes the native, actionable error above the form.
    }
  };

  return (
    <View style={styles.root}>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.content}
      >
        <View style={styles.brandRow}>
          <View style={styles.brandMark}><View style={styles.brandDot} /></View>
          <Text style={styles.brand}>SCRCPY <Text style={styles.brandLight}>ANDROID</Text></Text>
          <View style={styles.localBadge}><View style={styles.statusDot} /><Text style={styles.localBadgeText}>REDE LOCAL</Text></View>
        </View>

        <View style={styles.hero}>
          <Text style={styles.eyebrow}>CONTROLE REMOTO NATIVO</Text>
          <Text style={styles.title}>Seu Android,{ '\n' }em outra tela.</Text>
          <Text style={styles.subtitle}>
            Espelhe e toque no aparelho conectado pela mesma rede Wi-Fi.
          </Text>
        </View>

        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <View>
              <Text style={styles.cardTitle}>Conectar aparelho</Text>
              <Text style={styles.cardSubtitle}>Informe o IP; o pareamento é opcional</Text>
            </View>
          </View>

          {error || localError ? (
            <View style={styles.errorBox} accessibilityRole="alert">
              <Text style={styles.errorTitle}>Não foi possível continuar</Text>
              <Text style={styles.errorText} selectable>{localError ?? error}</Text>
            </View>
          ) : null}

          <Field
            label="Endereço IP do aparelho"
            value={host}
            onChangeText={setHost}
            placeholder="192.168.1.42"
            keyboardType="numbers-and-punctuation"
            autoCapitalize="none"
            autoCorrect={false}
            editable={!busy}
          />

          <View style={styles.portInputGroup}>
            <Field
              label="Porta ADB (opcional)"
              value={connectionPort}
              onChangeText={setConnectionPort}
              placeholder="5555"
              keyboardType="number-pad"
              maxLength={5}
              editable={!busy}
            />
            <Text style={styles.fieldHint}>Em branco, usa 5555. O ADB do aparelho precisa estar acessível pela rede.</Text>
          </View>

          <StreamSettingsPanel
            settings={streamSettings}
            disabled={busy}
            advanced={showAdvancedStreamSettings}
            onToggleAdvanced={() => setShowAdvancedStreamSettings((shown) => !shown)}
            onChange={setStreamSettings}
          />

          <View style={styles.divider} />
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: busy, expanded: showPairingOptions }}
            disabled={busy}
            onPress={() => setShowPairingOptions((shown) => !shown)}
            style={({ pressed }) => [styles.optionalToggle, pressed && !busy && styles.optionalTogglePressed]}
          >
            <View style={styles.optionalMarker}><Text style={styles.optionalMarkerText}>{showPairingOptions ? '−' : '+'}</Text></View>
            <View style={styles.optionalCopy}>
              <Text style={styles.optionalTitle}>Pareamento sem fio (opcional)</Text>
              <Text style={styles.optionalHint}>
                {pairedForHost ? 'Este aparelho já está pareado' : 'Use se o aparelho pedir código de pareamento'}
              </Text>
            </View>
            {pairedForHost ? <Text style={styles.pairedStatus}>PAREADO</Text> : null}
          </Pressable>

          {showPairingOptions ? (
            <View style={styles.pairingOptions}>
              {pairedForHost ? (
                <View style={styles.pairedNote}>
                  <Text style={styles.pairedCheck}>✓</Text>
                  <View style={styles.pairedNoteCopy}>
                    <Text style={styles.pairedNoteText}>Código apagado após parear</Text>
                    <Pressable
                      accessibilityRole="button"
                      disabled={busy}
                      onPress={() => {
                        onResetPairing();
                        setPairingPort('');
                        setPairingCode('');
                      }}
                    >
                      <Text style={styles.resetPairingText}>Parear novamente</Text>
                    </Pressable>
                  </View>
                </View>
              ) : (
                <View style={styles.row}>
                  <View style={styles.portField}>
                    <Field
                      label="Porta de pareamento"
                      value={pairingPort}
                      onChangeText={setPairingPort}
                      placeholder="Ex.: 37123"
                      keyboardType="number-pad"
                      maxLength={5}
                      editable={!busy}
                    />
                  </View>
                  <View style={styles.codeField}>
                    <Field
                      label="Código de 6 dígitos"
                      value={pairingCode}
                      onChangeText={(value) => setPairingCode(value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="000000"
                      keyboardType="number-pad"
                      maxLength={6}
                      secureTextEntry
                      editable={!busy}
                    />
                  </View>
                </View>
              )}
              <Text style={styles.privacyNote}>O código só é enviado ao escolher parear e não fica salvo no app.</Text>
            </View>
          ) : null}

          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: busy }}
            disabled={busy}
            onPress={continueConnection}
            style={({ pressed }) => [styles.primaryButton, pressed && !busy && styles.primaryButtonPressed, busy && styles.primaryButtonBusy]}
          >
            {busy ? <ActivityIndicator color={palette.ink} /> : <Text style={styles.primaryButtonText}>{!pairedForHost && pairingCode.trim() ? 'Parear e conectar' : 'Conectar por ADB'}</Text>}
            {!busy ? <Text style={styles.primaryArrow}>↗</Text> : null}
          </Pressable>
        </View>

        <View style={styles.guide}>
          <Text style={styles.guideTitle}>Onde encontrar os dados</Text>
          <Text style={styles.guideText}>
            Para conectar direto, informe o IP e deixe a porta vazia para usar 5555; o ADB do aparelho precisa estar ouvindo na rede. Se ele exigir pareamento, expanda “Pareamento sem fio” e informe a porta temporária e o código exibidos em “Parear dispositivo com código”.
          </Text>
        </View>
        <Text style={styles.footer}>VÍDEO E TOQUES FICAM NO CAMINHO NATIVO DO ANDROID</Text>
      </ScrollView>
    </View>
  );
}

type StreamSettingsPanelProps = {
  settings: ScrcpyVideoSettings;
  disabled: boolean;
  advanced: boolean;
  onToggleAdvanced: () => void;
  onChange: (settings: ScrcpyVideoSettings) => void;
};

function StreamSettingsPanel({ settings, disabled, advanced, onToggleAdvanced, onChange }: StreamSettingsPanelProps) {
  const selectedPreset = getMatchingStreamPreset(settings);
  const update = <K extends keyof ScrcpyVideoSettings>(key: K, value: ScrcpyVideoSettings[K]) => {
    onChange({ ...settings, [key]: value });
  };

  return (
    <View style={styles.streamSettings}>
      <View style={styles.streamHeader}>
        <View style={styles.streamHeadingCopy}>
          <Text style={styles.streamTitle}>Qualidade do vídeo</Text>
          <Text style={styles.streamHint}>Reduza a carga para redes instáveis</Text>
        </View>
        <Text style={styles.codecBadge}>{settings.videoCodec.toUpperCase()}</Text>
      </View>

      <View style={styles.presetRow}>
        <PresetButton
          title="Qualidade"
          detail="8 Mbps · 60 FPS"
          selected={selectedPreset === 'quality'}
          disabled={disabled}
          onPress={() => onChange(STREAM_PRESETS.quality)}
        />
        <PresetButton
          title="Equilibrado"
          detail="4 Mbps · 30 FPS"
          selected={selectedPreset === 'balanced'}
          disabled={disabled}
          onPress={() => onChange(STREAM_PRESETS.balanced)}
        />
        <PresetButton
          title="Instável"
          detail="2 Mbps · 15 FPS"
          selected={selectedPreset === 'unstable'}
          disabled={disabled}
          onPress={() => onChange(STREAM_PRESETS.unstable)}
        />
      </View>

      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled, expanded: advanced }}
        disabled={disabled}
        onPress={onToggleAdvanced}
        style={({ pressed }) => [styles.advancedToggle, pressed && !disabled && styles.optionPressed]}
      >
        <Text style={styles.advancedText}>{advanced ? '− Ajustes detalhados' : '+ Ajustes detalhados'}</Text>
        <Text style={styles.advancedSummary}>{settings.maxSize}px · {formatBitRate(settings.videoBitRate)} · {settings.maxFps} FPS</Text>
      </Pressable>

      {advanced ? (
        <View style={styles.advancedOptions}>
          <ChoiceRow
            label="Resolução máxima"
            value={String(settings.maxSize)}
            options={STREAM_SETTING_CHOICES.maxSize.map((value) => ({ value: String(value), label: `${value}px` }))}
            disabled={disabled}
            onChange={(value) => update('maxSize', Number(value) as ScrcpyVideoSettings['maxSize'])}
          />
          <ChoiceRow
            label="Taxa de bits"
            value={String(settings.videoBitRate)}
            options={STREAM_SETTING_CHOICES.videoBitRate.map((value) => ({ value: String(value), label: formatBitRate(value) }))}
            disabled={disabled}
            onChange={(value) => update('videoBitRate', Number(value) as ScrcpyVideoSettings['videoBitRate'])}
          />
          <ChoiceRow
            label="Quadros por segundo"
            value={String(settings.maxFps)}
            options={STREAM_SETTING_CHOICES.maxFps.map((value) => ({ value: String(value), label: String(value) }))}
            disabled={disabled}
            onChange={(value) => update('maxFps', Number(value) as ScrcpyVideoSettings['maxFps'])}
          />
          <ChoiceRow
            label="Codec"
            value={settings.videoCodec}
            options={[{ value: 'h264', label: 'H.264' }, { value: 'h265', label: 'H.265' }]}
            disabled={disabled}
            onChange={(value) => update('videoCodec', value as ScrcpyVideoSettings['videoCodec'])}
          />
          <ChoiceRow
            label="Decodificação"
            value={settings.preferHardwareDecoder ? 'hardware' : 'auto'}
            options={[{ value: 'auto', label: 'Automática' }, { value: 'hardware', label: 'Preferir hardware' }]}
            disabled={disabled}
            onChange={(value) => update('preferHardwareDecoder', value === 'hardware')}
          />
          <Text style={styles.codecHint}>
            No Android 10 ou superior, tenta usar o decoder de vídeo por hardware. Em versões anteriores, ou se ele falhar ao iniciar, usa a seleção automática.
          </Text>
          <Text style={styles.codecHint}>
            H.264 funciona na maioria dos aparelhos. H.265 pode reduzir o tráfego, mas exige suporte HEVC no aparelho acessado e no celular que executa o app.
          </Text>
        </View>
      ) : null}
    </View>
  );
}

type PresetButtonProps = {
  title: string;
  detail: string;
  selected: boolean;
  disabled: boolean;
  onPress: () => void;
};

function PresetButton({ title, detail, selected, disabled, onPress }: PresetButtonProps) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: selected, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.presetButton, selected && styles.presetButtonSelected, pressed && !disabled && styles.optionPressed]}
    >
      <Text style={[styles.presetTitle, selected && styles.selectedOptionText]}>{title}</Text>
      <Text style={styles.presetDetail}>{detail}</Text>
    </Pressable>
  );
}

type ChoiceRowProps = {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  disabled: boolean;
  onChange: (value: string) => void;
};

function ChoiceRow({ label, value, options, disabled, onChange }: ChoiceRowProps) {
  return (
    <View style={styles.choiceGroup}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <View style={styles.choiceRow}>
        {options.map((option) => {
          const selected = option.value === value;
          return (
            <Pressable
              key={option.value}
              accessibilityRole="radio"
              accessibilityLabel={`${label}: ${option.label}`}
              accessibilityState={{ checked: selected, disabled }}
              disabled={disabled}
              onPress={() => onChange(option.value)}
              style={({ pressed }) => [styles.choiceButton, selected && styles.choiceButtonSelected, pressed && !disabled && styles.optionPressed]}
            >
              <Text style={[styles.choiceText, selected && styles.selectedOptionText]}>{option.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

type FieldProps = {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder: string;
  keyboardType?: 'default' | 'number-pad' | 'numbers-and-punctuation';
  maxLength?: number;
  secureTextEntry?: boolean;
  autoCapitalize?: 'none' | 'sentences' | 'words' | 'characters';
  autoCorrect?: boolean;
  editable?: boolean;
};

function Field({ label, ...inputProps }: FieldProps) {
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TextInput
        {...inputProps}
        accessibilityLabel={label}
        placeholderTextColor={palette.muted}
        selectionColor={palette.accent}
        style={styles.input}
      />
    </View>
  );
}

function isPort(value: number) {
  return Number.isInteger(value) && value >= 1 && value <= 65_535;
}

function isIPv4(value: string) {
  const parts = value.split('.');
  return parts.length === 4 && parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255);
}

const palette = {
  ink: '#07121E',
  panel: '#101F2E',
  panelRaised: '#152638',
  line: '#263849',
  text: '#F1F5F4',
  muted: '#8093A2',
  accent: '#B8F36A',
  accentDeep: '#26391C',
  danger: '#FFB4A8',
  dangerPanel: '#392522',
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: palette.ink },
  content: { width: '100%', maxWidth: 620, alignSelf: 'center', paddingHorizontal: 22, paddingTop: 20, paddingBottom: 36, gap: 24 },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  brandMark: { width: 25, height: 25, borderRadius: 8, backgroundColor: palette.accentDeep, alignItems: 'center', justifyContent: 'center' },
  brandDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: palette.accent },
  brand: { color: palette.text, fontSize: 11, fontWeight: '800', letterSpacing: 1.3 },
  brandLight: { color: palette.muted, fontWeight: '500' },
  localBadge: { marginLeft: 'auto', flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 10, paddingVertical: 7, borderRadius: 30, backgroundColor: palette.panel },
  statusDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: palette.accent },
  localBadgeText: { color: '#B4C3CD', fontSize: 9, fontWeight: '700', letterSpacing: 0.8 },
  hero: { gap: 9, paddingTop: 7, paddingBottom: 2 },
  eyebrow: { color: palette.accent, fontSize: 10, fontWeight: '800', letterSpacing: 1.8 },
  title: { color: palette.text, fontSize: 36, lineHeight: 42, fontWeight: '700', letterSpacing: -1.3 },
  subtitle: { color: '#A2B0BA', fontSize: 15, lineHeight: 22, maxWidth: 400 },
  card: { backgroundColor: palette.panel, borderColor: '#1B2D3E', borderWidth: 1, borderRadius: 22, padding: 19, gap: 18 },
  cardHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  cardTitle: { color: palette.text, fontSize: 18, fontWeight: '700' },
  cardSubtitle: { color: palette.muted, fontSize: 12, marginTop: 4 },
  pairedStatus: { color: palette.accent, fontSize: 9, fontWeight: '800', letterSpacing: 0.6 },
  errorBox: { backgroundColor: palette.dangerPanel, borderRadius: 12, paddingHorizontal: 13, paddingVertical: 11, gap: 4 },
  errorTitle: { color: palette.danger, fontSize: 12, fontWeight: '700' },
  errorText: { color: '#E8C7C1', fontSize: 13, lineHeight: 19 },
  field: { gap: 7, minWidth: 0 },
  fieldLabel: { color: '#AFC0CA', fontSize: 11, fontWeight: '600', letterSpacing: 0.2 },
  input: { height: 49, borderRadius: 11, paddingHorizontal: 13, borderWidth: 1, borderColor: palette.line, backgroundColor: '#0A1723', color: palette.text, fontSize: 15 },
  divider: { height: 1, backgroundColor: palette.line },
  streamSettings: { borderRadius: 14, borderWidth: 1, borderColor: '#203447', backgroundColor: '#0B1925', padding: 12, gap: 12 },
  streamHeader: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  streamHeadingCopy: { flex: 1, gap: 3 },
  streamTitle: { color: palette.text, fontSize: 13, fontWeight: '700' },
  streamHint: { color: palette.muted, fontSize: 10 },
  codecBadge: { color: palette.accent, fontSize: 9, fontWeight: '800', letterSpacing: 0.5, backgroundColor: '#20321D', overflow: 'hidden', borderRadius: 6, paddingHorizontal: 7, paddingVertical: 5 },
  presetRow: { flexDirection: 'row', gap: 6 },
  presetButton: { flex: 1, minHeight: 51, justifyContent: 'center', gap: 4, borderRadius: 9, borderWidth: 1, borderColor: palette.line, backgroundColor: palette.panel, paddingHorizontal: 5, paddingVertical: 7 },
  presetButtonSelected: { borderColor: palette.accent, backgroundColor: palette.accentDeep },
  presetTitle: { color: '#DCE5E8', textAlign: 'center', fontSize: 10, fontWeight: '700' },
  presetDetail: { color: palette.muted, textAlign: 'center', fontSize: 8 },
  selectedOptionText: { color: palette.accent },
  optionPressed: { opacity: 0.72 },
  advancedToggle: { minHeight: 32, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  advancedText: { color: '#C3D2D8', fontSize: 11, fontWeight: '700' },
  advancedSummary: { color: palette.muted, fontSize: 9 },
  advancedOptions: { gap: 12, paddingTop: 2 },
  choiceGroup: { gap: 7 },
  choiceRow: { flexDirection: 'row', gap: 5 },
  choiceButton: { flex: 1, minHeight: 36, alignItems: 'center', justifyContent: 'center', borderRadius: 8, borderWidth: 1, borderColor: palette.line, backgroundColor: palette.panel, paddingHorizontal: 3 },
  choiceButtonSelected: { borderColor: palette.accent, backgroundColor: palette.accentDeep },
  choiceText: { color: '#B9C7CE', fontSize: 10, fontWeight: '600' },
  codecHint: { color: palette.muted, fontSize: 10, lineHeight: 15 },
  portInputGroup: { gap: 8 },
  fieldHint: { color: palette.muted, fontSize: 11, lineHeight: 16 },
  optionalToggle: { flexDirection: 'row', alignItems: 'center', gap: 11, minHeight: 44 },
  optionalTogglePressed: { opacity: 0.78 },
  optionalMarker: { width: 27, height: 27, borderRadius: 9, backgroundColor: '#243442', alignItems: 'center', justifyContent: 'center' },
  optionalMarkerText: { color: palette.accent, fontSize: 17, fontWeight: '600', lineHeight: 20 },
  optionalCopy: { flex: 1, gap: 3 },
  optionalTitle: { color: palette.text, fontSize: 13, fontWeight: '700' },
  optionalHint: { color: palette.muted, fontSize: 11 },
  pairingOptions: { gap: 12 },
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: 12 },
  portField: { flex: 1.15 },
  codeField: { flex: 0.85 },
  pairedNote: { flex: 0.85, minHeight: 49, borderRadius: 11, backgroundColor: '#172A20', paddingHorizontal: 11, alignItems: 'center', flexDirection: 'row', gap: 8 },
  pairedCheck: { color: palette.accent, fontSize: 16, fontWeight: '800' },
  pairedNoteCopy: { flex: 1, gap: 4 },
  pairedNoteText: { color: '#C1D2BD', fontSize: 10, lineHeight: 14 },
  resetPairingText: { color: palette.accent, fontSize: 10, fontWeight: '700' },
  primaryButton: { minHeight: 52, backgroundColor: palette.accent, borderRadius: 13, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18, gap: 10, marginTop: 2 },
  primaryButtonPressed: { opacity: 0.86 },
  primaryButtonBusy: { opacity: 0.72 },
  primaryButtonText: { color: palette.ink, fontSize: 14, fontWeight: '800', letterSpacing: 0.2 },
  primaryArrow: { color: palette.ink, fontSize: 16, fontWeight: '800' },
  privacyNote: { color: palette.muted, fontSize: 11, textAlign: 'center' },
  guide: { paddingHorizontal: 3, gap: 7 },
  guideTitle: { color: '#C8D2D9', fontSize: 12, fontWeight: '700' },
  guideText: { color: palette.muted, fontSize: 12, lineHeight: 19 },
  footer: { color: '#5D7180', fontSize: 9, fontWeight: '700', letterSpacing: 1, textAlign: 'center' },
});
