import React from 'react';
import { Image, View } from 'react-native';
import { Avatar } from './ui';

/** The business logo on a white tile, or its initials when there is no logo. */
export function BusinessMark({ name, logo, size = 44 }: { name: string; logo: string | null; size?: number }) {
  if (!logo) return <Avatar name={name} size={size} />;
  return (
    <View style={{ width: size, height: size, borderRadius: size * 0.3, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', padding: size * 0.08 }}
      accessibilityLabel={`${name} logo`}>
      <Image source={{ uri: logo }} style={{ width: '100%', height: '100%' }} resizeMode="contain" />
    </View>
  );
}
