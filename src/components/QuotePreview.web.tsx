import React, { useState } from 'react';
import { View } from 'react-native';
import { colors, radii, shadow } from '../theme';

const PAGE_W = 794; // A4 at 96 dpi

/** Live, scaled-down view of the real quotation page. */
export function QuotePreview({ html }: { html: string }) {
  const [width, setWidth] = useState(0);
  const [height, setHeight] = useState(640);
  const scale = width / PAGE_W;
  return (
    <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      style={{ height: height * scale, marginBottom: 16, borderRadius: radii.md, overflow: 'hidden', backgroundColor: '#fff', ...shadow }}>
      {React.createElement('iframe', {
        srcDoc: html, title: 'Quotation preview', tabIndex: -1, sandbox: 'allow-same-origin', scrolling: 'no',
        onLoad: (e: { currentTarget: HTMLIFrameElement }) => {
          const body = e.currentTarget.contentDocument?.body;
          if (!body) return;
          body.style.margin = '0';
          setHeight(body.offsetHeight);
        },
        style: { width: PAGE_W, height, border: 0, flexShrink: 0, transformOrigin: '0 0', transform: `scale(${scale})`, pointerEvents: 'none' },
      })}
    </View>
  );
}
