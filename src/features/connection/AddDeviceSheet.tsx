import { BottomSheet, Host, RNHostView } from '@expo/ui';
import { interactiveDismissDisabled } from '@expo/ui/swift-ui/modifiers';
import { useEffect, useRef, useState, type ComponentProps } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { errorMessage } from '@/native/ScrcpyBridge';

export type DeviceFormValues = { name: string; host: string; connectionPort: string };

type Props = {
  visible: boolean;
  busy: boolean;
  error: string | null;
  onDismiss: () => void;
  onPair: (host: string, port: number, code: string) => Promise<void>;
  onSave: (values: DeviceFormValues) => string | null;
};

export function AddDeviceSheet({ visible, busy, error, onDismiss, onPair, onSave }: Props) {
  const [name, setName] = useState('');
  const [host, setHost] = useState('');
  const [port, setPort] = useState('');
  const [pairingPort, setPairingPort] = useState('');
  const [pairingCode, setPairingCode] = useState('');
  const [showPairing, setShowPairing] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const pending = useRef(false);
  const dismissedDuringSave = useRef(false);
  const disabled = busy || saving;

  useEffect(() => {
    if (visible) dismissedDuringSave.current = false;
  }, [visible]);

  const dismiss = () => {
    if (pending.current) dismissedDuringSave.current = true;
    setPairingCode('');
    setPairingPort('');
    setLocalError(null);
    onDismiss();
  };

  const save = async () => {
    if (disabled || pending.current) return;
    setLocalError(null);
    const cleanHost = host.trim();
    const cleanPort = port.trim();
    const shouldPair = Boolean(pairingPort.trim() || pairingCode.trim());
    if (!isIPv4(cleanHost)) return setLocalError('Digite o endereço IPv4 do aparelho na rede Wi-Fi.');
    if (cleanPort && (!/^\d+$/.test(cleanPort) || !isPort(Number(cleanPort)))) return setLocalError('A porta ADB deve estar entre 1 e 65535.');
    if (shouldPair && (!/^\d+$/.test(pairingPort.trim()) || !isPort(Number(pairingPort)))) {
      return setLocalError('Confira a porta exibida ao lado do código de pareamento (1 a 65535).');
    }
    if (shouldPair && !/^\d{6}$/.test(pairingCode.trim())) {
      return setLocalError('O código de pareamento tem seis dígitos.');
    }
    pending.current = true;
    setSaving(true);
    try {
      if (shouldPair) {
        try {
          await onPair(cleanHost, Number(pairingPort), pairingCode.trim());
        } finally {
          setPairingCode('');
        }
        // The platform sheet can still be swiped away on Android while pairing.
        // Do not create a profile after the user has cancelled the form.
        if (dismissedDuringSave.current) return;
      }
      const saveError = onSave({ name: name.trim(), host: cleanHost, connectionPort: cleanPort });
      if (saveError) {
        setLocalError(saveError);
        return;
      }
      setName('');
      setHost('');
      setPort('');
      setPairingPort('');
      setShowPairing(false);
      onDismiss();
    } catch (cause) {
      setLocalError(errorMessage(cause));
    } finally {
      pending.current = false;
      setSaving(false);
    }
  };

  return (
    <Host colorScheme="dark" seedColor={palette.accent} style={styles.host} pointerEvents="box-none">
      <BottomSheet isPresented={visible} onDismiss={dismiss} snapPoints={['full']} containerColor={palette.panel} contentPadding={0} modifiers={Platform.OS === 'ios' ? [interactiveDismissDisabled(disabled)] : undefined} shouldDismissOnBackPress={!disabled} shouldDismissOnClickOutside={!disabled}>
        <RNHostView>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
            <View style={styles.heading}>
              <Text style={styles.title}>Adicionar dispositivo</Text>
              <Pressable accessibilityRole="button" accessibilityLabel="Fechar" disabled={disabled} onPress={dismiss} style={styles.close}><Text style={styles.link}>Fechar</Text></Pressable>
            </View>
            <Text style={styles.hint}>Salve o aparelho para conectar com um toque. O IP e a porta ADB estão em Depuração sem fio.</Text>
            {localError || error ? <Text accessibilityRole="alert" selectable style={styles.error}>{localError ?? error}</Text> : null}
            <Field label="Nome (opcional)" value={name} onChangeText={setName} placeholder="Meu celular" editable={!disabled} maxLength={60} />
            <Field label="Endereço IPv4" value={host} onChangeText={setHost} placeholder="192.168.1.42" keyboardType="numbers-and-punctuation" editable={!disabled} autoCapitalize="none" autoCorrect={false} />
            <Field label="Porta ADB (em branco: 5555)" value={port} onChangeText={setPort} placeholder="5555" keyboardType="number-pad" maxLength={5} editable={!disabled} />
            <Pressable accessibilityRole="button" accessibilityState={{ expanded: showPairing, disabled }} disabled={disabled} onPress={() => {
              setShowPairing(!showPairing);
              setPairingCode('');
              setPairingPort('');
            }} style={styles.toggle}>
              <Text style={styles.link}>{showPairing ? '−' : '+'} Pareamento sem fio (opcional)</Text>
            </Pressable>
            {showPairing ? <View style={styles.group}>
              <Text style={styles.hint}>No aparelho, abra “Parear dispositivo com código”. A porta de pareamento é diferente da porta ADB.</Text>
              <Field label="Porta de pareamento" value={pairingPort} onChangeText={setPairingPort} placeholder="37123" keyboardType="number-pad" maxLength={5} editable={!disabled} />
              <Field label="Código de seis dígitos" value={pairingCode} onChangeText={(value) => setPairingCode(value.replace(/\D/g, '').slice(0, 6))} placeholder="000000" keyboardType="number-pad" maxLength={6} secureTextEntry editable={!disabled} />
              <Text style={styles.hint}>O código é apagado após cada tentativa e nunca fica salvo.</Text>
            </View> : null}
            <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} onPress={() => void save()} style={[styles.primary, disabled && styles.disabled]}>
              {saving || busy ? <ActivityIndicator color={palette.ink} /> : <Text style={styles.primaryText}>{pairingCode || pairingPort ? 'Parear e salvar dispositivo' : 'Salvar dispositivo'}</Text>}
            </Pressable>
          </ScrollView>
        </RNHostView>
      </BottomSheet>
    </Host>
  );
}

export function isPort(value: number) {
  return Number.isInteger(value) && value >= 1 && value <= 65_535;
}

export function isIPv4(value: string) {
  const parts = value.split('.');
  return parts.length === 4 && parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255);
}

type FieldProps = ComponentProps<typeof TextInput> & { label: string };
function Field({ label, ...props }: FieldProps) {
  return <View style={styles.group}><Text style={styles.label}>{label}</Text><TextInput {...props} accessibilityLabel={label} placeholderTextColor={palette.muted} selectionColor={palette.accent} style={styles.input} /></View>;
}

const palette = { ink: '#07121E', panel: '#101F2E', muted: '#8093A2', accent: '#B8F36A', text: '#F1F5F4' };
const styles = StyleSheet.create({
  host: { position: 'absolute' },
  content: { padding: 22, paddingBottom: 40, gap: 18 },
  heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  title: { color: palette.text, fontSize: 22, fontWeight: '700', flex: 1 },
  close: { minHeight: 44, justifyContent: 'center' },
  hint: { color: palette.muted, fontSize: 12, lineHeight: 19 },
  error: { color: '#FFB4A8', backgroundColor: '#392522', padding: 14, borderRadius: 10, lineHeight: 20 },
  group: { gap: 9 },
  label: { color: '#AFC0CA', fontSize: 12, fontWeight: '600' },
  input: { minHeight: 49, borderRadius: 11, paddingHorizontal: 13, borderWidth: 1, borderColor: '#263849', backgroundColor: '#0A1723', color: palette.text, fontSize: 15 },
  toggle: { minHeight: 44, justifyContent: 'center' },
  link: { color: palette.accent, fontWeight: '600', fontSize: 13 },
  primary: { minHeight: 52, borderRadius: 13, backgroundColor: palette.accent, alignItems: 'center', justifyContent: 'center', padding: 12 },
  primaryText: { color: palette.ink, fontWeight: '800', fontSize: 14 },
  disabled: { opacity: 0.6 },
});
