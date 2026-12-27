import React from 'react';
import { Image, Pressable, View } from 'react-native';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { saveBranding, useBranding } from '../lib/branding';
import { confirmAction } from '../lib/confirm';
import { showAlert } from '../lib/alert';
import { pickLogo } from '../lib/pickLogo';
import { colors, radii, space } from '../theme';
import { useToast } from './toast';
import { Button, Card, IconBubble, Muted, T } from './ui';

/** Upload, change or remove the business logo. Saved straight away. */
export function LogoField({ businessId }: { businessId: string }) {
  const qc = useQueryClient();
  const toast = useToast();
  const branding = useBranding(businessId);
  const logo = branding.data?.logo ?? null;

  const save = useMutation({
    mutationFn: async (remove: boolean) => {
      const next = remove ? null : await pickLogo();
      if (!remove && !next) return null; // cancelled
      await saveBranding(businessId, { logo: next });
      await qc.invalidateQueries({ queryKey: ['branding', businessId] });
      await qc.invalidateQueries({ queryKey: ['logos'] });
      return remove ? 'Logo removed' : 'Logo saved. It will appear on your quotations.';
    },
    onSuccess: (msg) => { if (msg) toast.show(msg); },
    onError: (e: Error) => showAlert('Could not save the logo', e.message),
  });
  const upload = () => save.mutate(false);

  return (
    <Card style={{ flexDirection: 'row', alignItems: 'center' }}>
      <Pressable onPress={upload} disabled={save.isPending} accessibilityRole="button" accessibilityLabel={logo ? 'Change logo' : 'Upload logo'}
        style={{
          width: 92, height: 92, borderRadius: radii.lg, borderWidth: 1, borderStyle: logo ? 'solid' : 'dashed', borderColor: colors.borderStrong,
          backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
        }}>
        {logo
          ? <Image source={{ uri: logo }} style={{ width: 80, height: 80 }} resizeMode="contain" accessibilityLabel="Business logo" />
          : <IconBubble icon="image-outline" tone="accent" size={44} />}
      </Pressable>
      <View style={{ flex: 1, marginLeft: space.lg }}>
        <T v="bodyStrong">Business logo</T>
        <Muted style={{ marginBottom: 8 }}>Shown on your quotations. PNG or JPG.</Muted>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          <Button title={logo ? 'Change' : 'Upload logo'} icon="cloud-upload-outline" kind="secondary" compact onPress={upload} loading={save.isPending} style={{ marginBottom: 0 }} />
          {logo ? (
            <Button title="Remove" kind="danger" compact disabled={save.isPending} style={{ marginBottom: 0 }}
              onPress={() => confirmAction('Remove logo?', 'Quotations will show only your business name.', 'Remove', () => save.mutate(true))} />
          ) : null}
        </View>
      </View>
    </Card>
  );
}
