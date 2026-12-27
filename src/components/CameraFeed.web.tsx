// Web (iPhone web app, Android Chrome): camera + barcode reading with ZXing, loaded only when the scanner opens.
// Only the band around the aiming box is read, at the camera's full resolution, so thin and long barcodes
// (material codes) are read as well as short serial numbers, and each try is quick.
import React, { useEffect, useRef } from 'react';
import { View } from 'react-native';
import { cropRect } from '../lib/scanArea';
import type { CameraFeedProps } from './CameraFeed';

/** Wait between tries, and after a code was read. */
const TRY_EVERY_MS = 60;
const AFTER_READ_MS = 350;
/** A band wider than this is shrunk first: more pixels would only slow each try. */
const MAX_BAND_W = 1600;

export function CameraFeed({ active, torch, onCode, onError, onTorchAvailable }: CameraFeedProps) {
  const video = useRef<HTMLVideoElement | null>(null);
  const track = useRef<MediaStreamTrack | null>(null);
  const codeRef = useRef(onCode);
  codeRef.current = onCode;

  useEffect(() => {
    if (!active) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stream: MediaStream | null = null;
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error('no camera'), { name: 'NotSupportedError' });
        const Z = await import('./zxingReader');
        const hints = new Map();
        // Only the kinds found on product boxes and S/N labels. Fewer kinds = more tries each second.
        hints.set(Z.DecodeHintType.POSSIBLE_FORMATS, [
          Z.BarcodeFormat.EAN_13, Z.BarcodeFormat.EAN_8, Z.BarcodeFormat.UPC_A, Z.BarcodeFormat.UPC_E,
          Z.BarcodeFormat.CODE_128, Z.BarcodeFormat.CODE_39, Z.BarcodeFormat.QR_CODE,
        ]);
        // Look at every line of the band, and at turned barcodes too.
        hints.set(Z.DecodeHintType.TRY_HARDER, true);
        const reader = new Z.MultiFormatReader();
        reader.setHints(hints);

        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
        });
        const v = video.current;
        if (stopped || !v) { stream.getTracks().forEach((t) => t.stop()); return; }
        v.srcObject = stream;
        await v.play().catch(() => {});
        track.current = stream.getVideoTracks()[0] ?? null;
        // Torch works on most Android phones. iPhones do not offer it to web pages.
        const caps = track.current?.getCapabilities?.() as (MediaTrackCapabilities & { torch?: boolean }) | undefined;
        onTorchAvailable(!!caps?.torch);

        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) throw new Error('no canvas');
        let n = 0;
        const tick = () => {
          if (stopped) return;
          let wait = TRY_EVERY_MS;
          if (v.readyState >= 2 && v.videoWidth) {
            const r = cropRect(v.videoWidth, v.videoHeight, v.clientWidth, v.clientHeight);
            const k = Math.min(1, MAX_BAND_W / r.w);
            const w = Math.round(r.w * k), h = Math.round(r.h * k);
            if (canvas.width !== w) canvas.width = w;
            if (canvas.height !== h) canvas.height = h;
            ctx.drawImage(v, r.x, r.y, r.w, r.h, 0, 0, w, h);
            // Two ways of turning the picture black and white, one try each: shiny or faded labels suit one or the other.
            const source = new Z.HTMLCanvasElementLuminanceSource(canvas);
            const bin = n++ % 2 ? new Z.GlobalHistogramBinarizer(source) : new Z.HybridBinarizer(source);
            try {
              const result = reader.decodeWithState(new Z.BinaryBitmap(bin));
              codeRef.current(result.getText());
              wait = AFTER_READ_MS;
            } catch {
              // Nothing readable in this picture.
            }
          }
          timer = setTimeout(tick, wait);
        };
        tick();
      } catch (e) {
        const name = (e as Error).name;
        onError(name === 'NotAllowedError'
          ? 'Camera access was blocked. On iPhone: Settings > Safari > Camera > Allow, then open the scanner again. You can also type the code below.'
          : name === 'NotFoundError' || name === 'NotSupportedError' || name === 'OverconstrainedError'
            ? 'No camera was found on this device. Type the code below.'
            : 'The camera could not start. Close the scanner and try again, or type the code below.');
      }
    })();
    return () => {
      stopped = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
      track.current = null;
      if (video.current) video.current.srcObject = null;
    };
  }, [active, onError, onTorchAvailable]);

  useEffect(() => {
    const t = track.current;
    if (!t) return;
    t.applyConstraints({ advanced: [{ torch } as MediaTrackConstraintSet] }).catch(() => {});
  }, [torch]);

  return (
    <View style={{ flex: 1, backgroundColor: '#000' }}>
      {React.createElement('video', {
        ref: video, muted: true, playsInline: true, autoPlay: true, 'aria-label': 'Camera',
        style: { width: '100%', height: '100%', objectFit: 'cover', display: 'block' },
      })}
    </View>
  );
}
