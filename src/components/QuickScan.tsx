import React from 'react';
import { useRouter } from 'expo-router';
import { useBusiness } from '../context/BusinessContext';
import { formatMoney } from '../lib/money';
import { productByBarcode } from '../lib/scan';
import { findSerials } from '../lib/serialLookup';
import { useProducts } from '../lib/useProducts';
import { Scanner, useScanner } from './Scanner';
import { IconButton } from './ui';

/** Scan anything from the dashboard: a product barcode opens its stock, a serial number opens its warranty. */
export function QuickScan({ color }: { color: string }) {
  const router = useRouter();
  const { business, currency } = useBusiness();
  const bid = business?.id ?? '';
  const products = useProducts(bid).data ?? [];
  const scanner = useScanner();
  const go = (to: Parameters<typeof router.push>[0]) => setTimeout(() => router.push(to), 400);

  async function onCode(code: string) {
    const p = productByBarcode(products, code);
    if (p) {
      go({ pathname: '/inventory/[id]', params: { id: p.id } });
      return { tone: 'ok' as const, message: p.product_name, detail: p.selling_price ? `Selling price ${formatMoney(p.selling_price, currency)}` : 'Opening its stock' };
    }
    const found = await findSerials(bid, code).catch(() => []);
    if (found.length) {
      go({ pathname: '/warranty', params: { serial: code } });
      return { tone: 'ok' as const, message: found[0].product_name, detail: `Serial ${code}` };
    }
    return { tone: 'unknown' as const, message: 'Not found', detail: `${code} is not a product barcode or a saved serial number.` };
  }

  return (
    <>
      <IconButton icon="scan-outline" label="Scan a barcode or serial number" color={color} onPress={scanner.open} />
      <Scanner visible={scanner.visible} onClose={scanner.close} title="Scan" hint="Product barcode or serial number" onCode={onCode} />
    </>
  );
}
