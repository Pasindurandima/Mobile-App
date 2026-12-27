import React, { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase, unwrap } from '../../src/lib/supabase';
import { useBusiness } from '../../src/context/BusinessContext';
import { showAlert } from '../../src/lib/alert';
import { claimError } from '../../src/lib/claims';
import { ensureCustomer } from '../../src/lib/customerSave';
import { matchCustomer } from '../../src/lib/customers';
import { formatDate, isValidISODate, todayISO } from '../../src/lib/dates';
import { barcodeNotSerial, productByBarcode, warrantyState, warrantyText } from '../../src/lib/scan';
import { findSerials } from '../../src/lib/serialLookup';
import { canWrite, Customer, SerialDetail } from '../../src/lib/types';
import { useProducts } from '../../src/lib/useProducts';
import { randomId } from '../../src/lib/uuid';
import { CustomerDraft, CustomerFields } from '../../src/components/CustomerFields';
import { PageHero, SectionCard } from '../../src/components/heroes';
import { ProductNameField } from '../../src/components/ProductNameField';
import { ScanField } from '../../src/components/ScanField';
import { Scanner, useScanner } from '../../src/components/Scanner';
import { useToast } from '../../src/components/toast';
import { Button, DateField, Empty, Field, KV, ListItem, Muted, QueryState, Screen, T } from '../../src/components/ui';
import { colors, radii } from '../../src/theme';

/** A customer brings a unit back under warranty: find the unit, write what is wrong, and open a claim. */
export default function NewClaim() {
  const params = useLocalSearchParams<{ serial?: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const { business, role, currency } = useBusiness();
  const bid = business?.id ?? '';
  const today = todayISO();
  const scanner = useScanner();
  const products = useProducts(bid).data ?? [];

  const [unit, setUnit] = useState<SerialDetail | null>(null);
  const [choices, setChoices] = useState<SerialDetail[]>([]);
  const [manual, setManual] = useState(false);
  const [product, setProduct] = useState('');
  const [serialText, setSerialText] = useState('');
  const [customer, setCustomer] = useState<CustomerDraft>({ id: null, name: '', phone: '' });
  const [problem, setProblem] = useState('');
  const [date, setDate] = useState(today);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const requestId = useRef(randomId());

  // Opened from a unit (warranty check): load it.
  const preset = useQuery({
    queryKey: ['serial', params.serial], enabled: !!params.serial,
    queryFn: async () => unwrap(await supabase.from('serial_details').select('*').eq('id', params.serial!).single()) as unknown as SerialDetail,
  });
  useEffect(() => { if (preset.data) setUnit(preset.data); }, [preset.data]);
  const customers = useQuery({
    queryKey: ['customers', bid],
    queryFn: async () => unwrap(await supabase.from('customers').select('*').eq('business_id', bid).order('customer_name')) as unknown as Customer[],
  });

  async function lookUp(code: string) {
    const found = await findSerials(bid, code).catch(() => [] as SerialDetail[]);
    if (found.length === 1) { setUnit(found[0]); setChoices([]); setManual(false); }
    else if (found.length > 1) { setUnit(null); setChoices(found); }
    else {
      setUnit(null); setChoices([]); setManual(true); setSerialText(code);
      // A product barcode at least tells which product it is.
      const p = productByBarcode(products, code);
      if (p) setProduct(p.product_name);
    }
    return found;
  }
  async function onScan(code: string) {
    const found = await lookUp(code);
    return found.length === 1
      ? { tone: 'ok' as const, message: found[0].product_name, detail: found[0].customer_name ? `Sold to ${found[0].customer_name}` : `S/N ${code}` }
      : found.length ? { tone: 'ok' as const, message: `${found.length} units found`, detail: 'Choose one below' }
      : barcodeNotSerial(products, code) ? { tone: 'unknown' as const, ...barcodeNotSerial(products, code)! }
      : { tone: 'unknown' as const, message: `${code} is not in the app`, detail: 'Type the product and customer below.' };
  }

  const needsCustomer = !unit?.customer_name;
  const save = useMutation({
    mutationFn: async () => {
      const e: Record<string, string> = {};
      if (!unit && !manual) e.unit = 'Scan the unit, or choose "Not in the app"';
      if (!unit && !product.trim()) e.product = 'Enter the product';
      if (needsCustomer && customer.name.trim().length < 2) e.customer = 'Enter the customer name';
      else if (needsCustomer && !customer.id && matchCustomer(customers.data ?? [], customer.name, customer.phone).kind === 'choose') e.customer = 'You have more than one customer with this name. Pick one from the list, or enter the phone number.';
      if (!problem.trim()) e.problem = 'Write what is wrong with it';
      if (!isValidISODate(date) || date > today) e.date = 'Pick a date that is not in the future';
      setErrors(e);
      if (Object.keys(e).length) throw new Error('validation');
      const customerId = needsCustomer ? await ensureCustomer(bid, customers.data ?? [], customer) : null;
      if (customerId) setCustomer((c) => ({ ...c, id: customerId }));
      return unwrap(await supabase.rpc('open_warranty_claim', {
        p_business: bid, p_serial: unit?.id ?? null, p_product_name: unit ? null : product.trim(), p_serial_text: unit ? null : serialText.trim() || null,
        p_customer: customerId, p_customer_name: null, p_customer_phone: null, p_problem: problem.trim(), p_date: date, p_client_ref: requestId.current,
      })) as unknown as string;
    },
    onSuccess: async (id) => { await qc.invalidateQueries(); toast.show('Claim opened'); router.replace({ pathname: '/claims/[id]', params: { id } }); },
    onError: (e: Error) => { if (e.message !== 'validation') showAlert('Could not open the claim', claimError(e.message)); },
  });

  if (!canWrite(role)) return <Screen><Empty icon="lock-closed-outline" title="View only" text="Your role cannot open claims." /></Screen>;
  const w = unit ? warrantyState(unit.warranty_until, date) : null;
  return (
    <Screen hero={<PageHero icon="construct-outline" title="New warranty claim" text="Scan the S/N of the unit the customer brought" />}>
      <QueryState isLoading={!!params.serial && preset.isLoading} error={preset.error}>
        <Button title={unit ? 'Scan another unit' : 'Scan the unit'} icon="scan-outline" kind={unit ? 'secondary' : 'accent'} onPress={scanner.open} style={{ marginTop: 0, minHeight: 54, borderRadius: radii.lg }} />
        <Scanner visible={scanner.visible} onClose={scanner.close} title="Unit for the claim" hint="Scan the S/N label on the unit" manualLabel="Type a serial number" onCode={onScan} />
        {errors.unit ? <T v="small" color={colors.danger} style={{ marginBottom: 8 }}>{errors.unit}</T> : null}

        {choices.length ? (
          <SectionCard icon="list-outline" tone="info" title="More than one unit has this S/N" text="Choose the right product">
            {choices.map((c) => <ListItem key={c.id} title={c.product_name} subtitle={`S/N ${c.serial}${c.customer_name ? ` · ${c.customer_name}` : ''}`} onPress={() => { setUnit(c); setChoices([]); }} />)}
          </SectionCard>
        ) : null}

        {unit ? (
          <SectionCard icon="cube-outline" tone={w?.state === 'active' || w?.state === 'ending' ? 'ok' : 'warn'} title={unit.product_name} text={`S/N ${unit.serial}`}>
            {unit.open_claim_number ? <T v="small" color={colors.danger}>This unit already has an open claim: {unit.open_claim_number}.</T> : null}
            <View style={{ padding: 12, borderRadius: radii.md, marginBottom: 8, backgroundColor: w?.state === 'expired' ? colors.dangerBg : w?.state === 'none' ? colors.surfaceAlt : colors.okBg }}>
              <T v="bodyStrong" color={w?.state === 'expired' ? colors.danger : w?.state === 'none' ? colors.muted : '#15803D'}>
                {w?.state === 'none' ? 'No warranty on record' : w?.state === 'expired' ? 'Out of warranty' : 'In warranty'}
              </T>
              {unit.warranty_until ? <T v="small">{warrantyText(unit.warranty_until, date)} · until {formatDate(unit.warranty_until)}</T> : null}
            </View>
            {unit.customer_name ? <KV label="Customer" value={`${unit.customer_name}${unit.customer_phone ? ` · ${unit.customer_phone}` : ''}`} /> : null}
            {unit.sold_on ? <KV label="Sold on" value={`${formatDate(unit.sold_on)} · ${unit.invoice_number ?? `${unit.channel ?? ''} ${unit.order_number ?? ''}`}`} /> : null}
            {unit.shop_name ? <KV label="Supplier" value={unit.shop_name} /> : null}
          </SectionCard>
        ) : !manual ? (
          <Button title="Not in the app? Type it in" icon="create-outline" kind="ghost" onPress={() => setManual(true)} />
        ) : (
          <SectionCard icon="cube-outline" tone="warn" title="Unit not in the app" text="Bought before you used CredTrack, or sold without a serial">
            <ProductNameField value={product} products={products} kind="quotation" currency={currency} onChangeText={setProduct} onSelect={(p) => setProduct(p.product_name)} />
            {errors.product ? <T v="small" color={colors.danger} style={{ marginTop: -8, marginBottom: 8 }}>{errors.product}</T> : null}
            <ScanField label="Serial number (optional)" icon="barcode-outline" value={serialText} onChangeText={setSerialText} scanTitle="Scan the serial number" placeholder="S/N on the unit" />
          </SectionCard>
        )}

        {(unit || manual) ? (
          <>
            {needsCustomer ? <CustomerFields value={customer} onChange={setCustomer} customers={customers.data ?? []} errors={errors} /> : null}
            <Field label="What is wrong?" icon="alert-circle-outline" value={problem} onChangeText={setProblem} multiline placeholder="For example no picture at night" error={errors.problem} style={{ minHeight: 90, textAlignVertical: 'top' }} />
            <DateField label="Received on" value={date} onChange={setDate} maximumDate={today} error={errors.date} />
            <Muted style={{ marginBottom: 10 }}>The claim gets a number like CLM-0001. Give it to the customer.</Muted>
            <Button title="Open claim" icon="checkmark" kind="accent" onPress={() => save.mutate()} loading={save.isPending} disabled={!!unit?.open_claim_number}
              style={{ minHeight: 54, borderRadius: radii.lg }} />
          </>
        ) : null}
      </QueryState>
    </Screen>
  );
}
