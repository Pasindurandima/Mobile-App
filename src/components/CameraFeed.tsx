// Phone app: the camera with barcode reading built in (expo-camera). The web version is CameraFeed.web.tsx.
import React, { useEffect } from 'react';
import { View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { Button, T } from './ui';

export interface CameraFeedProps {
  active: boolean;
  torch: boolean;
  onCode: (code: string) => void;
  onError: (message: string) => void;
  onTorchAvailable: (available: boolean) => void;
}

export function CameraFeed({ active, torch, onCode, onError, onTorchAvailable }: CameraFeedProps) {
  const [permission, request] = useCameraPermissions();
  useEffect(() => { if (active && permission && !permission.granted && permission.canAskAgain) request(); }, [active, permission, request]);
  useEffect(() => { onTorchAvailable(true); }, [onTorchAvailable]);
  useEffect(() => {
    if (permission && !permission.granted && !permission.canAskAgain) onError('Camera access is off for CredTrack. Turn it on in the phone settings, or type the code below.');
  }, [permission, onError]);

  if (!permission?.granted) {
    return (
      <View style={{ flex: 1, backgroundColor: '#000', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
        <T color="#fff" style={{ textAlign: 'center', marginBottom: 12 }}>CredTrack needs the camera to read barcodes.</T>
        {permission?.canAskAgain !== false ? <Button title="Allow camera" onPress={() => request()} /> : null}
      </View>
    );
  }
  return (
    <CameraView style={{ flex: 1 }} facing="back" enableTorch={torch} active={active}
      barcodeScannerSettings={{ barcodeTypes: ['ean13', 'ean8', 'upc_a', 'upc_e', 'code128', 'code39', 'code93', 'itf14', 'codabar', 'qr', 'datamatrix'] }}
      onBarcodeScanned={active ? (r) => onCode(r.data) : undefined} />
  );
}
