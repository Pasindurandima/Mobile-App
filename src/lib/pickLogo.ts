import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';

export interface PickedImage { dataUrl: string; width: number; height: number; fileName: string | null }

/**
 * Lets the user choose a picture and returns it as a small PNG data URL (transparent backgrounds are kept),
 * trying the sizes in `sides` until it fits in `maxChars`. Null when cancelled.
 */
export async function pickImage(sides: number[], maxChars: number): Promise<PickedImage | null> {
  const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
  const img = res.canceled ? null : res.assets[0];
  if (!img) return null;
  if (!img.width || !img.height) throw new Error('This picture could not be read. Try a PNG or JPG file.');

  // Photos make large PNG files, so try smaller sizes until it fits.
  for (const side of sides) {
    const ctx = ImageManipulator.manipulate(img.uri);
    if (Math.max(img.width, img.height) > side) ctx.resize(img.width >= img.height ? { width: side } : { height: side });
    const out = await (await ctx.renderAsync()).saveAsync({ format: SaveFormat.PNG, base64: true });
    const data = (out.base64 ?? '').replace(/^data:[^,]*,/, '').replace(/\s/g, '');
    if (data && data.length <= maxChars) return { dataUrl: `data:image/png;base64,${data}`, width: out.width, height: out.height, fileName: img.fileName ?? null };
  }
  throw new Error('This picture is too large. Try a simpler logo image.');
}

/** The business logo. The database accepts 400,000 characters. */
export async function pickLogo(): Promise<string | null> {
  return (await pickImage([600, 440, 320, 240], 380_000))?.dataUrl ?? null;
}
