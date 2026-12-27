// Create / edit form shared by quotations and invoices, so both always work the same way.
import React, { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase, unwrap } from '../lib/supabase';
import { useBusiness } from '../context/BusinessContext';
import { addDaysISO, isValidISODate, todayISO } from '../lib/dates';
import { matchCustomer } from '../lib/customers';
import { invoiceError, isCharge } from '../lib/invoices';
import { ItemDraft, newItem, parseItems, withUsualPrice } from '../lib/items';
import { calcQuotation, formatMoney, parseMoneyOrZero, toCents } from '../lib/money';
import { canWrite, Customer, Invoice, Quotation, QuotationItem } from '../lib/types';
import { useBranding } from '../lib/branding';
import { DEFAULT_QUOTE_SETTINGS, QuoteSettings } from '../lib/quoteSettings';
import { rememberProducts, useProducts } from '../lib/useProducts';
import { loadSerials, saveBarcodes, saveSerials, serialProblems, withLoadedSerials } from '../lib/serialSave';
import { showAlert } from '../lib/alert';
import { CustomerDraft, CustomerFields, draftOf } from './CustomerFields';
import { ItemsEditor } from './ItemsEditor';
import { BrandHero, onHero } from './BrandHero';
import { PageHero, SectionCard } from './heroes';
import { Button, DateField, Empty, ErrorText, Field, IconName, Money, QueryState, Row, Screen, SectionHeader, T } from './ui';
import { radii } from '../theme';

export type DocumentKind = 'quotation' | 'invoice';

const TEXT: Record<DocumentKind, {
  word: string; icon: IconName; about: string; until: string; untilMissing: string; untilEarly: string;
  days: (s: QuoteSettings) => number; terms: (s: QuoteSettings) => string;
}> = {
  quotation: {
    word: 'quotation', icon: 'document-text-outline', about: 'A price offer you can share as a PDF',
    until: 'Valid until', untilMissing: 'Pick the validity date', untilEarly: 'Validity date cannot be before the quotation date',
    days: (s) => s.validDays, terms: (s) => s.terms,
  },
  invoice: {
    word: 'invoice', icon: 'receipt-outline', about: 'A bill for something you sold',
    until: 'Due date', untilMissing: 'Pick the due date', untilEarly: 'Due date cannot be before the invoice date',
    days: (s) => s.invoiceDays, terms: (s) => s.invoiceTerms,
  },
};

/** What the form needs from a saved quotation or invoice. */
interface Source {
  customer: CustomerDraft; date: string; until: string; discount_amount: number; terms: string | null; notes: string | null; items: QuotationItem[];
}

async function loadQuotation(id: string): Promise<Source> {
  const q = unwrap(await supabase.from('quotations').select('*, customers(customer_name, phone, email, address)').eq('id', id).single()) as unknown as Quotation;
  const items = unwrap(await supabase.from('quotation_items').select('*').eq('quotation_id', id)) as unknown as QuotationItem[];
  return { customer: { id: q.customer_id, name: q.customers?.customer_name ?? '', phone: q.customers?.phone ?? '' }, date: q.quotation_date, until: q.valid_until, discount_amount: q.discount_amount, terms: q.terms_conditions, notes: q.notes, items };
}
async function loadInvoice(id: string): Promise<Source> {
  const i = unwrap(await supabase.from('invoices').select('*, customers(customer_name, phone, email, address)').eq('id', id).single()) as unknown as Invoice;
  const items = unwrap(await supabase.from('invoice_items').select('*').eq('invoice_id', id).order('line_no')) as unknown as QuotationItem[];
  return { customer: { id: i.customer_id, name: i.customers?.customer_name ?? '', phone: i.customers?.phone ?? '' }, date: i.invoice_date, until: i.due_date, discount_amount: i.discount_amount, terms: i.terms_conditions, notes: i.notes, items };
}

/** Route params: `id` edits a draft, `customerId` starts with that customer, `quotationId` (invoices only) copies a quotation. */
export function DocumentForm({ kind }: { kind: DocumentKind }) {
  const text = TEXT[kind];
  const { id, quotationId, customerId } = useLocalSearchParams<{ id?: string; quotationId?: string; customerId?: string }>();
  const fromQuotation = kind === 'invoice' && !id ? quotationId : undefined;
  const router = useRouter();
  const qc = useQueryClient();
  const { business, role, currency } = useBusiness();
  const bid = business?.id ?? '';
  const standardUntil = addDaysISO(todayISO(), text.days(DEFAULT_QUOTE_SETTINGS));
  const standardTerms = text.terms(DEFAULT_QUOTE_SETTINGS);
  const [customer, setCustomer] = useState<CustomerDraft>({ id: null, name: '', phone: '' });
  const [date, setDate] = useState(todayISO());
  const [until, setUntil] = useState(standardUntil);
  const [items, setItems] = useState<ItemDraft[]>([newItem()]);
  const [discount, setDiscount] = useState('');
  const [terms, setTerms] = useState(standardTerms);
  const [notes, setNotes] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});

  const customers = useQuery({
    queryKey: ['customers', bid],
    queryFn: async () => unwrap(await supabase.from('customers').select('*').eq('business_id', bid).order('customer_name')) as unknown as Customer[],
  });
  const sourceId = id ?? fromQuotation;
  const source = useQuery({
    queryKey: ['document-edit', kind, id ?? null, fromQuotation ?? null], enabled: !!sourceId,
    queryFn: () => (kind === 'invoice' && id ? loadInvoice(id) : loadQuotation(sourceId!)),
  });
  useEffect(() => {
    const d = source.data;
    if (!d) return;
    setCustomer(d.customer);
    setDiscount(Number(d.discount_amount) > 0 ? String(d.discount_amount) : ''); setNotes(d.notes ?? '');
    setItems(d.items.map((i) => ({ ...newItem(), name: i.product_name, qty: String(Number(i.quantity)), price: String(Number(i.unit_price)), discount: Number(i.discount_amount) > 0 ? String(i.discount_amount) : '' })));
    // A new invoice made from a quotation has its own dates and terms.
    if (id) { setDate(d.date); setUntil(d.until); setTerms(d.terms ?? ''); }
    // Serials already on the draft invoice.
    if (kind === 'invoice' && id) loadSerials('invoice_id', id).then((map) => { if (map.size) setItems((now) => withLoadedSerials(now, map)); });
  }, [source.data, id, kind]);

  const preset = customerId && !sourceId ? customers.data?.find((c) => c.id === customerId) : undefined;
  useEffect(() => { if (preset) setCustomer((old) => (old.name ? old : draftOf(preset))); }, [preset]);

  // New documents start with the business's own terms and number of days, unless the user already changed them.
  const defaults = useBranding(bid).data?.settings;
  const prefilled = useRef(false);
  useEffect(() => {
    if (id || !defaults || prefilled.current) return;
    prefilled.current = true;
    setTerms((t) => (t === standardTerms ? text.terms(defaults) : t));
    setUntil((v) => (v === standardUntil ? addDaysISO(todayISO(), text.days(defaults)) : v));
  }, [id, defaults, standardTerms, standardUntil, text]);

  const catalog = useProducts(bid).data;
  const usual = React.useMemo(() => new Map((catalog ?? []).map((c) => [c.product_name.trim().toLowerCase(), c.selling_price])), [catalog]);
  const parsed = parseItems(items);
  const disc = parseMoneyOrZero(discount) ?? 0;
  const totals = calcQuotation(parsed.items.map((i) => ({ quantity: i.quantity, unitPrice: i.unit_price, discount: i.discount_amount })), disc);

  /** Returns the id of the typed customer, and adds the customer first when they are new. */
  async function resolveCustomer(): Promise<string> {
    if (customer.id) return customer.id;
    const match = matchCustomer(customers.data ?? [], customer.name, customer.phone);
    const phone = customer.phone.trim() || null;
    let found: Customer;
    if (match.kind === 'existing') {
      found = match.customer;
      if (phone && !found.phone) unwrap(await supabase.from('customers').update({ phone }).eq('id', found.id).select().single());
    } else {
      found = unwrap(await supabase.from('customers').insert({ business_id: bid, customer_name: customer.name.trim(), phone }).select().single()) as unknown as Customer;
    }
    // Remembered, so trying again after an error does not add the customer twice.
    setCustomer((old) => ({ ...old, id: found.id }));
    return found.id;
  }

  const save = useMutation({
    mutationFn: async () => {
      const e: Record<string, string> = {};
      if (customer.name.trim().length < 2) e.customer = 'Enter the customer name';
      else if (!customer.id && !customers.data) e.customer = 'Customers are still loading. Try again in a moment.';
      else if (!customer.id && matchCustomer(customers.data ?? [], customer.name, customer.phone).kind === 'choose') e.customer = 'You have more than one customer with this name. Pick one from the list, or enter the phone number.';
      if (!/^[0-9+\-\s]{0,20}$/.test(customer.phone.trim())) e.phone = 'Phone may contain digits, +, - and spaces only';
      if (!isValidISODate(date)) e.date = `Pick the ${text.word} date`;
      if (!isValidISODate(until)) e.until = text.untilMissing;
      else if (isValidISODate(date) && until < date) e.until = text.untilEarly;
      const p = parseItems(items);
      Object.assign(e, p.errors);
      const d = parseMoneyOrZero(discount);
      if (d === null) e.discount = 'Enter a valid discount amount';
      else if (p.items.length && toCents(d) > toCents(p.subtotal)) e.discount = 'Discount cannot exceed the subtotal';
      setErrors(e);
      if (Object.keys(e).length) throw new Error('validation');
      // Serials sold or received elsewhere stop the save before anything is written.
      const problem = kind === 'invoice' ? await serialProblems(bid, 'sale', id ?? null, items) : null;
      if (problem) { showAlert('Check the serial numbers', problem); throw new Error('validation'); }
      const common = {
        p_id: id ?? null, p_business: bid, p_customer: await resolveCustomer(), p_date: date, p_discount: d,
        p_terms: terms.trim() || null, p_notes: notes.trim() || null,
        // A price below the usual selling price is saved as a discount, so the customer sees it on the PDF.
        p_items: p.items.map((i) => withUsualPrice(i, usual.get(i.product_name.trim().toLowerCase()))),
      };
      const savedId = unwrap(kind === 'invoice'
        ? await supabase.rpc('save_invoice', { ...common, p_due: until, p_quotation: fromQuotation ?? null })
        : await supabase.rpc('save_quotation', { ...common, p_valid_until: until })) as string;
      await rememberProducts(bid, p.items.filter((i) => !isCharge(i.product_name)), 'quotation'); // both use the selling price
      await saveBarcodes(bid, items);
      if (kind === 'invoice') await saveSerials(bid, 'invoice', savedId, items, !!id);
      return savedId;
    },
    onSuccess: async (savedId) => {
      await qc.invalidateQueries();
      // Editing was opened from the detail screen, so go back to it instead of stacking a second copy.
      if (id) router.back();
      else router.replace({ pathname: kind === 'invoice' ? '/invoices/[id]' : '/quotations/[id]', params: { id: savedId } });
    },
    onError: (e: Error) => { if (e.message !== 'validation') showAlert(`Could not save ${text.word}`, invoiceError(e.message)); },
  });

  if (!canWrite(role)) return <Screen><Empty icon="lock-closed-outline" title="View only" text={`Your role cannot create ${text.word}s.`} /></Screen>;
  return (
    <Screen hero={<PageHero icon={text.icon} title={`${id ? 'Edit' : 'New'} ${text.word}`} text={fromQuotation ? 'Copied from the quotation. Check it before saving.' : text.about} />}>
      <QueryState isLoading={!!sourceId && source.isLoading} error={source.error}>
        <SectionCard icon="person-outline" tone="info" title="Customer and dates">
          <CustomerFields value={customer} onChange={setCustomer} customers={customers.data ?? []} errors={errors} />
          <DateField label={kind === 'invoice' ? 'Invoice date' : 'Quotation date'} value={date} onChange={setDate} error={errors.date} />
          <DateField label={text.until} value={until} onChange={setUntil} error={errors.until} minimumDate={isValidISODate(date) ? date : undefined} />
        </SectionCard>
        <SectionHeader title="Products and charges" />
        <ItemsEditor kind="quotation" usualPrice="discount" stockCheck={kind === 'invoice'} scan={kind === 'invoice' ? 'sale' : 'quote'} docId={id ?? null} items={items} onChange={setItems} errors={errors} withDiscount currency={currency} />
        <SectionCard icon="options-outline" tone="accent" title="Discount and terms">
          <Field label={`Discount on the whole ${text.word} (optional)`} icon="pricetag-outline" placeholder="0.00" value={discount} onChangeText={setDiscount} keyboardType="decimal-pad" error={errors.discount} />
          <Field label="Terms and conditions" icon="shield-checkmark-outline" value={terms} onChangeText={setTerms} multiline placeholder={kind === 'invoice' ? 'For example your bank account details' : undefined} />
          <Field label="Notes (optional)" icon="create-outline" placeholder={`Shown on the ${text.word}`} value={notes} onChangeText={setNotes} multiline />
        </SectionCard>
        <BrandHero style={{ borderRadius: 20, borderBottomLeftRadius: 20, borderBottomRightRadius: 20, padding: 18, marginBottom: 12 }}>
          <Row><T v="small" color={onHero.soft}>Subtotal</T><Money color={onHero.text}>{formatMoney(totals.subtotal, currency)}</Money></Row>
          <Row style={{ marginTop: 6 }}><T v="small" color={onHero.soft}>Discount</T><Money color={onHero.text}>{formatMoney(totals.discount, currency)}</Money></Row>
          <View style={{ height: 1, backgroundColor: onHero.glassBorder, marginVertical: 12 }} />
          <Row><T v="bodyStrong" color={onHero.text}>Grand total</T><Money big color={onHero.text}>{formatMoney(totals.total, currency)}</Money></Row>
        </BrandHero>
        <ErrorText>{errors._}</ErrorText>
        <Button title={id ? 'Save changes' : kind === 'invoice' ? 'Create invoice' : 'Save as draft'} icon="checkmark" kind="accent" onPress={() => save.mutate()} loading={save.isPending} style={{ minHeight: 54, borderRadius: radii.lg }} />
      </QueryState>
    </Screen>
  );
}
