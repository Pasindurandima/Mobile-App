import React from 'react';
import * as Print from 'expo-print';
import { showAlert } from '../lib/alert';
import { Button } from './ui';

/** Phone app: opens the system print preview. The web version (QuotePreview.web.tsx) shows the page inside the screen. */
export function QuotePreview({ html }: { html: string }) {
  async function open() {
    try {
      await Print.printAsync({ html });
    } catch (e) {
      // iPhones report an error when the preview is simply closed.
      const message = (e as Error).message;
      if (!/did not complete|cancel/i.test(message)) showAlert('Could not open the preview', message);
    }
  }
  return <Button title="Preview quotation" icon="eye-outline" kind="secondary" onPress={open} />;
}
