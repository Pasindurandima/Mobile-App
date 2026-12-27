import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '../src/lib/supabase';
import { useBusiness } from '../src/context/BusinessContext';
import { showAlert } from '../src/lib/alert';
import { confirmAction } from '../src/lib/confirm';
import { findSerials, serialError } from '../src/lib/serialLookup';
import { barcodeNotSerial } from '../src/lib/scan';
import { canManage } from '../src/lib/types';
import { useProducts } from '../src/lib/useProducts';
import { PageHero, SearchBar } from '../src/components/heroes';
import { Scanner, useScanner } from '../src/components/Scanner';
import { SerialCard } from '../src/components/SerialCard';
import { useToast } from '../src/components/toast';
import { Button, Empty, Muted, QueryState, Screen } from '../src/components/ui';
import { radii } from '../src/theme';

/** Find a unit by its serial number: who bought it, when, and whether it is still in warranty. */
export default function Warranty() {
  const params = useLocalSearchParams<{ serial?: string }>();
  const qc = useQueryClient();
  const toast = useToast();
  const { business, role } = useBusiness();
  const bid = business?.id ?? '';
  const [search, setSearch] = useState(params.serial ?? '');
  const [term, setTerm] = useState(params.serial ?? '');
  const scanner = useScanner();
  const products = useProducts(bid).data ?? [];

  // Search a moment after typing stops.
  useEffect(() => { const t = setTimeout(() => setTerm(search.trim()), 350); return () => clearTimeout(t); }, [search]);
  const results = useQuery({
    queryKey: ['serial-search', bid, term], enabled: !!bid && term.length >= 2,
    queryFn: () => findSerials(bid, term, true),
  });
  const del = useMutation({
    mutationFn: async (id: string) => { const { error } = await supabase.rpc('delete_serial', { p_serial: id }); if (error) throw new Error(serialError(error.message)); },
    onSuccess: async () => { toast.show('Serial deleted'); await qc.invalidateQueries(); },
    onError: (e: Error) => showAlert('Could not delete', e.message),
  });

  async function onCode(code: string) {
    setSearch(code); setTerm(code);
    let found;
    try { found = await findSerials(bid, code); } catch (e) { return { tone: 'error' as const, message: 'Could not search', detail: (e as Error).message }; }
    if (found.length) return { tone: 'ok' as const, message: found[0].product_name, detail: found[0].customer_name ? `Sold to ${found[0].customer_name}` : 'Not sold yet' };
    const asBarcode = barcodeNotSerial(products, code);
    return asBarcode
      ? { tone: 'unknown' as const, ...asBarcode }
      : { tone: 'unknown' as const, message: `${code} was not found`, detail: 'It was never saved on a purchase, invoice or order.' };
  }

  const list = results.data ?? [];
  return (
    <Screen hero={<PageHero icon="shield-checkmark-outline" title="Warranty check" text="Scan or type a serial number" />}>
      <SearchBar value={search} onChange={setSearch} placeholder="Serial number" />
      <Button title="Scan serial number" icon="scan-outline" kind="accent" onPress={scanner.open} style={{ marginTop: -4, minHeight: 54, borderRadius: radii.lg }} />
      <Scanner visible={scanner.visible} onClose={scanner.close} title="Warranty check" hint="Scan the S/N label on the unit" manualLabel="Type a serial number" onCode={onCode} />
      {term.length < 2 ? (
        <Empty icon="shield-checkmark-outline" title="Find a unit" text="Scan the serial number on the box or the device. You will see the customer, the sale date and how long the warranty has left." />
      ) : (
        <QueryState isLoading={results.isLoading} error={results.error} skeleton onRetry={() => results.refetch()}>
          {list.length ? (
            <View>
              <Muted style={{ marginBottom: 8 }}>{list.length} found</Muted>
              {list.map((s) => (
                <SerialCard key={s.id} s={s} onDelete={canManage(role) ? () => confirmAction('Delete this serial?', `${s.serial} will be removed. Use this only for a serial typed by mistake.`, 'Delete', () => del.mutate(s.id)) : undefined} />
              ))}
            </View>
          ) : barcodeNotSerial(products, term) ? (
            <Empty icon="barcode-outline" title="This is a product barcode" text={`${barcodeNotSerial(products, term)!.message}. ${barcodeNotSerial(products, term)!.detail}`} />
          ) : <Empty icon="search-outline" title="Not found" text={`No serial number containing "${term}". It is saved when you scan serials on a purchase, invoice or order.`} />}
        </QueryState>
      )}
    </Screen>
  );
}
