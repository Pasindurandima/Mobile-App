import React, { useDeferredValue, useState } from 'react';
import { Pressable, Switch, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useBusiness } from '../src/context/BusinessContext';
import { saveBranding, useBranding, usePartnerLogos } from '../src/lib/branding';
import type { PartnerLogo } from '../src/lib/partners';
import { addDaysISO, todayISO } from '../src/lib/dates';
import { quotationHtml } from '../src/lib/quotationHtml';
import {
  DEFAULT_QUOTE_SETTINGS, isHexColor, LogoSize, parseQuoteSettings, QUOTE_COLORS, quotePalette, QuoteLayout, QuoteSettings, TextSize,
} from '../src/lib/quoteSettings';
import { Business, canManage, Quotation, QuotationItem } from '../src/lib/types';
import { showAlert } from '../src/lib/alert';
import { useToast } from '../src/components/toast';
import { LogoField } from '../src/components/LogoField';
import { PartnerLogosField } from '../src/components/PartnerLogosField';
import { QuotePreview } from '../src/components/QuotePreview';
import { Button, Card, Divider, ErrorText, Field, H, Muted, QueryState, Row, Screen, Segmented, T } from '../src/components/ui';

export default function QuotationSettings() {
  const { business, role } = useBusiness();
  const branding = useBranding(business?.id ?? '');
  if (!canManage(role)) return <Screen><Muted>Only an owner or admin can change the quotation design.</Muted></Screen>;
  return (
    <Screen>
      <QueryState isLoading={branding.isLoading} error={branding.error} onRetry={() => branding.refetch()}>
        {business && branding.data ? (
          <Editor key={business.id} business={business} logo={branding.data.logo} saved={branding.data.settings} available={branding.data.available} />
        ) : null}
      </QueryState>
    </Screen>
  );
}

const validDays = (v: string) => /^\d+$/.test(v) && Number(v) >= 1 && Number(v) <= 365;

type ShowKey = 'showLogo' | 'showName' | 'showContact' | 'showDiscount' | 'showSignature' | 'showPartners' | 'partnersGrey';

function Editor({ business, logo, saved, available }: { business: Business; logo: string | null; saved: QuoteSettings; available: boolean }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [s, setS] = useState(saved);
  // Kept as typed text, because a half-typed value is not valid yet.
  const [color, setColor] = useState(saved.color);
  const [days, setDays] = useState(String(saved.validDays));
  const [invoiceDays, setInvoiceDays] = useState(String(saved.invoiceDays));
  const shown = useDeferredValue(s);
  const partners = usePartnerLogos(business.id).data ?? [];

  const set = (change: Partial<QuoteSettings>) => setS((old) => ({ ...old, ...change }));
  const load = (v: QuoteSettings) => { setS(v); setColor(v.color); setDays(String(v.validDays)); setInvoiceDays(String(v.invoiceDays)); };
  function changeColor(typed: string) {
    const v = typed && !typed.startsWith('#') ? `#${typed}`.slice(0, 7) : typed;
    setColor(v);
    if (isHexColor(v)) set({ color: v.toUpperCase() });
  }
  function changeDays(typed: string) {
    setDays(typed);
    if (validDays(typed)) set({ validDays: Number(typed) });
  }
  const colorOk = isHexColor(color);
  function changeInvoiceDays(typed: string) {
    setInvoiceDays(typed);
    if (validDays(typed)) set({ invoiceDays: Number(typed) });
  }
  const daysOk = validDays(days);
  const invoiceDaysOk = validDays(invoiceDays);

  const save = useMutation({
    mutationFn: async () => {
      const next = parseQuoteSettings(s);
      await saveBranding(business.id, { quotation_settings: next });
      await qc.invalidateQueries({ queryKey: ['branding', business.id] });
      return next;
    },
    onSuccess: (next) => { load(next); toast.show('Quotation design saved'); },
    onError: (e: Error) => showAlert('Could not save', e.message),
  });

  const toggle = (label: string, key: ShowKey, hint?: string) => (
    <Row style={{ minHeight: 48, paddingVertical: 6 }}>
      <View style={{ flex: 1, marginRight: 12 }}><T>{label}</T>{hint ? <Muted>{hint}</Muted> : null}</View>
      <Switch value={s[key]} onValueChange={(v) => set({ [key]: v })} accessibilityLabel={label} />
    </Row>
  );
  const line = <Divider style={{ marginVertical: 0 }} />;

  return (
    <>
      {!available ? <ErrorText>The database needs an update before this can be saved. Run supabase/migrations/005_branding.sql in the Supabase SQL Editor.</ErrorText> : null}
      <QuotePreview html={sampleHtml(business, logo, shown, partners)} />

      <H>Layout</H>
      <Segmented<QuoteLayout> value={s.layout} onChange={(layout) => set({ layout })}
        options={[{ value: 'classic', label: 'Classic' }, { value: 'modern', label: 'Modern' }, { value: 'minimal', label: 'Minimal' }]} />

      <H>Colour</H>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
        {QUOTE_COLORS.map((c) => {
          const on = c === s.color;
          return (
            <Pressable key={c} onPress={() => changeColor(c)} accessibilityRole="button" accessibilityLabel={`Colour ${c}`} accessibilityState={{ selected: on }}
              style={{ width: 46, height: 46, borderRadius: 23, backgroundColor: c, alignItems: 'center', justifyContent: 'center' }}>
              {on ? <Ionicons name="checkmark" size={24} color={quotePalette(c).onFill} /> : null}
            </Pressable>
          );
        })}
      </View>
      <Field label="Your own colour code" icon="color-palette-outline" placeholder="#0F766E" value={color} onChangeText={changeColor} maxLength={7}
        autoCapitalize="characters" autoCorrect={false} error={colorOk ? null : 'Use # and 6 letters or numbers, e.g. #0F766E'} />

      <H>Logo</H>
      <LogoField businessId={business.id} />
      <Segmented<LogoSize> value={s.logoSize} onChange={(logoSize) => set({ logoSize })}
        options={[{ value: 'small', label: 'Small' }, { value: 'medium', label: 'Medium' }, { value: 'large', label: 'Large' }]} />

      <H>What to show</H>
      <Card>
        {toggle('Logo', 'showLogo')}{line}
        {toggle('Business name', 'showName', 'Always shown when there is no logo.')}{line}
        {toggle('Address and phone', 'showContact')}{line}
        {toggle('Discount', 'showDiscount', 'When off, it appears only if a discount is given.')}{line}
        {toggle('Signature lines', 'showSignature')}
      </Card>

      <H>Partner brands</H>
      <Muted style={{ marginBottom: 8 }}>The brands you sell, in a neat row at the bottom of each page you share.</Muted>
      <PartnerLogosField businessId={business.id} />
      <Card>
        {toggle('Show partner logos', 'showPartners')}{line}
        {toggle('Grey logos', 'partnersGrey', 'One calm colour. Looks tidy with many brands.')}
      </Card>
      <Field label="Heading above the logos (optional)" value={s.partnersTitle} onChangeText={(partnersTitle) => set({ partnersTitle })} maxLength={40}
        placeholder="Authorised dealer for" hint="For example AUTHORISED DEALER FOR, OUR BRANDS or OFFICIAL PARTNERS" />

      <H>Text</H>
      <Field label="Quotation heading" value={s.title} onChangeText={(title) => set({ title })} maxLength={30} placeholder="QUOTATION" hint="For example QUOTATION, ESTIMATE or PRICE QUOTE" />
      <Field label="Message at the bottom (optional)" value={s.footer} onChangeText={(footer) => set({ footer })} multiline maxLength={500} placeholder="Thank you for your business!" />
      <T v="smallStrong" style={{ marginBottom: 6 }}>Terms and notes text size</T>
      <Segmented<TextSize> value={s.termsSize} onChange={(termsSize) => set({ termsSize })}
        options={[{ value: 'small', label: 'Small' }, { value: 'medium', label: 'Medium' }, { value: 'large', label: 'Large' }]} />

      <H>New quotations</H>
      <Muted style={{ marginBottom: 8 }}>Filled in for you. You can still change them on each quotation.</Muted>
      <Field label="Valid for (days)" value={days} onChangeText={changeDays} keyboardType="number-pad" maxLength={3} error={daysOk ? null : 'Enter 1 to 365 days'} />
      <Field label="Terms and conditions" value={s.terms} onChangeText={(terms) => set({ terms })} multiline maxLength={2000} />

      <H>New invoices</H>
      <Field label="Pay within (days)" value={invoiceDays} onChangeText={changeInvoiceDays} keyboardType="number-pad" maxLength={3} error={invoiceDaysOk ? null : 'Enter 1 to 365 days'} />
      <Field label="Invoice terms" value={s.invoiceTerms} onChangeText={(invoiceTerms) => set({ invoiceTerms })} multiline maxLength={2000} placeholder="For example your bank account details" />

      <Button title="Save design" icon="checkmark" kind="accent" onPress={() => save.mutate()} loading={save.isPending} disabled={!available || !daysOk || !invoiceDaysOk || !colorOk} />
      <Button title="Use the standard design" kind="ghost" onPress={() => load(DEFAULT_QUOTE_SETTINGS)} />
      <Muted style={{ textAlign: 'center' }}>The design is used for every quotation and invoice you share from now on, including older ones.</Muted>
    </>
  );
}

function sampleHtml(b: Business, logo: string | null, s: QuoteSettings, partners: PartnerLogo[]): string {
  const item = (id: string, product_name: string, quantity: number, unit_price: number): QuotationItem =>
    ({ id, product_name, description: null, quantity, unit_price, discount_amount: 0, line_total: quantity * unit_price });
  const q: Quotation = {
    id: 'sample', business_id: b.id, customer_id: '', quotation_number: 'SAMPLE', status: 'draft',
    quotation_date: todayISO(), valid_until: addDaysISO(todayISO(), s.validDays),
    subtotal: 17500, discount_amount: 0, total_amount: 17500, terms_conditions: s.terms, notes: null,
    customers: { customer_name: 'Sample customer', phone: '077 000 0000', email: null, address: null },
  };
  return quotationHtml(b, q, [item('1', 'Sample product A', 2, 5000), item('2', 'Sample product B', 5, 1500)], { logo, settings: s, partners });
}
