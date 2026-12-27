import React, { useEffect, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import { colors, radii, touch } from '../theme';
import { Field, IconName, Muted, T, useReveal, ViewRef } from './ui';

export interface Suggestion { key: string; label: string; note?: string | null; right?: string }

/** Text input with suggestions under it. Any other text can still be typed. */
export function SuggestField({ label, icon, placeholder, value, error, suggestions, onChangeText, onSelect }: {
  label: string; icon: IconName; placeholder: string; value: string; error?: string | null;
  suggestions: Suggestion[]; onChangeText: (v: string) => void; onSelect: (key: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const block = useRef<ViewRef>(null);
  const reveal = useReveal();
  const shown = open ? suggestions : [];
  // Keep the list above the keyboard. Repeated on every key, because typing can interrupt the scrolling.
  useEffect(() => { if (shown.length) reveal(block); }, [value, shown.length, reveal]);
  return (
    // The list is part of the page (not floating), so nothing is covered and it scrolls normally on a small phone.
    <View ref={block}>
      <Field label={label} icon={icon} placeholder={placeholder} value={value} error={error} autoCorrect={false} autoComplete="off"
        onChangeText={(v) => { setOpen(true); onChangeText(v); }}
        // Wait a moment: touching a suggestion can close the keyboard before the tap is counted.
        onBlur={() => setTimeout(() => setOpen(false), 250)} />
      {shown.length ? (
        <View accessibilityLabel="Suggestions"
          style={{ marginTop: -6, marginBottom: 12, borderWidth: 1, borderColor: colors.border, borderRadius: radii.md, overflow: 'hidden', backgroundColor: colors.card }}>
          {shown.map((o, i) => (
            <Pressable key={o.key} onPress={() => { setOpen(false); onSelect(o.key); }} accessibilityRole="button" accessibilityLabel={`Use ${o.label}`}
              style={({ pressed }) => ({
                flexDirection: 'row', alignItems: 'center', minHeight: touch - 4, paddingHorizontal: 14,
                borderTopWidth: i ? 1 : 0, borderTopColor: colors.border, backgroundColor: pressed ? colors.surfaceAlt : 'transparent',
              })}>
              <T numberOfLines={1} style={{ flex: 1, marginRight: 8 }}>{o.label}{o.note ? <Muted>  {o.note}</Muted> : null}</T>
              {o.right ? <Muted>{o.right}</Muted> : null}
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}
