import React from 'react';
import { View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable } from 'react-native';
import { colors } from '../theme';
import { Scanner, useScanner } from './Scanner';
import { Field, IconName } from './ui';

/** Text field with a camera button that fills it from a barcode (tracking numbers, product barcodes). */
export function ScanField({ label, icon, value, onChangeText, placeholder, scanTitle, error, hint, onScanned }: {
  label: string; icon: IconName; value: string; onChangeText: (v: string) => void; placeholder?: string; scanTitle: string;
  error?: string | null; hint?: string;
  /** Optional check of a scanned code; return a message to refuse it. */
  onScanned?: (code: string) => string | null;
}) {
  const scanner = useScanner();
  return (
    <View>
      <View style={{ paddingRight: 56 }}>
        <Field label={label} icon={icon} value={value} onChangeText={onChangeText} placeholder={placeholder} autoCapitalize="characters" autoCorrect={false} error={error} hint={hint} />
      </View>
      <Pressable onPress={scanner.open} accessibilityRole="button" accessibilityLabel={scanTitle}
        style={({ pressed }) => ({ position: 'absolute', right: 0, top: 27, width: 48, height: 52, borderRadius: 14, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.8 : 1 })}>
        <Ionicons name="scan-outline" size={22} color="#fff" />
      </Pressable>
      <Scanner visible={scanner.visible} onClose={scanner.close} title={scanTitle} onCode={(code) => {
        const refused = onScanned?.(code);
        if (refused) return { tone: 'error', message: refused };
        onChangeText(code);
        return { tone: 'ok', message: code };
      }} />
    </View>
  );
}
