import { useState } from 'react';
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

const DEFAULT_ADB_PORT = 5555;

type ConnectionScreenProps = {
  phase: SessionPhase;
  paired: boolean;
  pairedHost: string | null;
  error: string | null;
  onResetPairing: () => void;
  onPair: (host: string, pairingPort: number, pairingCode: string) => Promise<void>;
  onConnect: (host: string, connectionPort: number) => Promise<void>;
};

export function ConnectionScreen({ phase, paired, pairedHost, error, onResetPairing, onPair, onConnect }: ConnectionScreenProps) {
  const [host, setHost] = useState('');
  const [pairingPort, setPairingPort] = useState('');
  const [connectionPort, setConnectionPort] = useState('');
  const [pairingCode, setPairingCode] = useState('');
  const [showPairingOptions, setShowPairingOptions] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const busy = phase === 'pairing' || phase === 'connecting';
  const pairedForHost = paired && pairedHost === host.trim();

  const continueConnection = async () => {
    setLocalError(null);
    const cleanHost = host.trim();
    const cleanPairingPort = pairingPort.trim();
    const cleanPairingCode = pairingCode.trim();
    const shouldPair = !pairedForHost && Boolean(cleanPairingPort || cleanPairingCode);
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
      await onConnect(cleanHost, adbPort);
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
            {busy ? <ActivityIndicator color={palette.ink} /> : <Text style={styles.primaryButtonText}>{!pairedForHost && (pairingPort.trim() || pairingCode.trim()) ? 'Parear e conectar' : 'Conectar por ADB'}</Text>}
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
