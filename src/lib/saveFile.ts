import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

/** Phone app: writes the text to a file and opens the share sheet (Save to Files, Drive, WhatsApp...). */
export async function saveTextFile(name: string, text: string, mimeType: string): Promise<void> {
  const file = new File(Paths.cache, name);
  if (file.exists) file.delete();
  file.create();
  await file.write(text);
  if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing is not available on this device');
  await Sharing.shareAsync(file.uri, { mimeType, dialogTitle: name });
}
