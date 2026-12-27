import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';

/** 'retry' is only used by the web version (pdf.web.ts): the PDF is ready but the browser wants a fresh tap to share it. */
export type ShareResult = 'shared' | 'cancelled' | 'retry';

/** Generates the PDF on the device and opens the Android share sheet (WhatsApp, Gmail, ...). */
export async function sharePdf(html: string, name: string): Promise<ShareResult> {
  const { uri } = await Print.printToFileAsync({ html });
  if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing is not available on this device');
  await Sharing.shareAsync(uri, { mimeType: 'application/pdf', dialogTitle: name, UTI: 'com.adobe.pdf' });
  return 'shared';
}
