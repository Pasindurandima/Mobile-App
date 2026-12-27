import type { Business, Invoice, Quotation, QuotationItem } from './types';
import { formatMoney, fromCents, toCents } from './money';
import { DEFAULT_QUOTE_SETTINGS, LogoSize, quotePalette, QuoteSettings, TERMS_PX } from './quoteSettings';
import { fitLogo, PartnerLogo } from './partners';

/** Logo (data URL) and design chosen by the business, and the partner brand logos for the bottom of the page. */
export interface Branding { logo: string | null; settings: QuoteSettings; partners?: PartnerLogo[] }

/** Only real image data goes into the page (the database checks this too). */
const isImageData = (s: string) => /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/]+=*$/.test(s);

/** A row of partner logos, each fitted into the same box so they line up evenly. */
function partnersHtml(s: QuoteSettings, partners: PartnerLogo[] | undefined): string {
  const list = s.showPartners ? [...(partners ?? [])].filter((p) => isImageData(p.logo)).sort((a, b) => a.position - b.position) : [];
  if (!list.length) return '';
  const imgs = list.map((p) => {
    const { w, h } = fitLogo(p.width, p.height);
    return `<span class="pl"><img src="${p.logo}" alt="${esc(p.name)}" width="${w}" height="${h}" style="width:${w}px;height:${h}px"/></span>`;
  }).join('');
  return `<div class="partners${s.partnersGrey ? ' grey' : ''}">${s.partnersTitle ? `<div class="ptitle">${esc(s.partnersTitle)}</div>` : ''}<div class="plogos">${imgs}</div></div>`;
}

const esc = (s: string | null | undefined) =>
  (s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const lines = (s: string) => esc(s).replace(/\n/g, '<br/>');

const LOGO: Record<LogoSize, { h: number; w: number }> = { small: { h: 44, w: 130 }, medium: { h: 68, w: 190 }, large: { h: 100, w: 260 } };

function layoutCss({ layout, color }: QuoteSettings): string {
  const p = quotePalette(color);
  if (layout === 'modern') {
    return `
    .top{background:${p.fill};color:${p.onFill};border-radius:14px;padding:22px} .top h1{color:${p.onFill}}
    .logo{background:#fff;border-radius:10px;padding:8px}
    table.items th{background:${p.tint};color:${p.ink};border-bottom:2px solid ${p.fill}}
    .grand td{background:${p.fill};color:${p.onFill}} .box{border-left:4px solid ${p.fill};background:${p.tint}}`;
  }
  if (layout === 'minimal') {
    return `
    .top{border-bottom:1px solid #D1D5DB;padding-bottom:18px} .top h1{color:#111827;font-weight:600;font-size:22px}
    .top .doc h1{color:${p.ink};letter-spacing:2px;font-size:18px}
    table.items th{color:#6B7280;font-size:11px;font-weight:600;border-bottom:2px solid ${p.ink}}
    .grand td{border-top:1px solid ${p.ink};color:${p.ink}} .box{padding:0;background:none}`;
  }
  return `
    .top{border-bottom:3px solid ${p.fill};padding-bottom:12px} .top h1{color:${p.ink}} .top .doc h1{color:#111827}
    table.items th{background:${p.fill};color:${p.onFill}}
    .grand td{border-top:2px solid ${p.fill}} .box{background:#F4F6F8}`;
}

/** The parts of the page that differ between a quotation and an invoice. */
interface DocumentText {
  /** Extra line under a product, such as serial numbers and warranty (key: product name in lower case). */
  notes?: Map<string, string>;
  title: string; meta: [label: string, value: string][]; foot: string; totals?: [label: string, amount: number][] }

/** HTML for a printable quotation (contents listed in the project brief), in the design the business chose. */
export function quotationHtml(b: Business, q: Quotation, items: QuotationItem[], branding?: Branding): string {
  return documentHtml(b, q, items, branding, {
    title: (branding?.settings ?? DEFAULT_QUOTE_SETTINGS).title,
    meta: [['Quotation No.', q.quotation_number], ['Date', q.quotation_date], ['Valid until', q.valid_until]],
    foot: `This is a quotation, not a payment receipt or tax invoice. Valid until ${q.valid_until}.`,
  });
}

/** HTML for a printable customer invoice, in the same design. */
export function invoiceHtml(b: Business, i: Invoice, items: QuotationItem[], branding?: Branding, notes?: Map<string, string>): string {
  const balance = fromCents(toCents(i.total_amount) - toCents(i.paid_amount ?? 0));
  const part = i.status === 'sent' && Number(i.paid_amount) > 0;
  const paid = i.status === 'paid', cancelled = i.status === 'cancelled';
  return documentHtml(b, i, items, branding, {
    notes,
    title: 'INVOICE',
    meta: [['Invoice No.', i.invoice_number], ['Date', i.invoice_date], ['Due date', i.due_date], ...(paid || cancelled ? [['Status', paid ? 'PAID' : 'CANCELLED'] as [string, string]] : [])],
    totals: part ? [['Paid', Number(i.paid_amount)], ['Balance to pay', balance]] : [],
    foot: cancelled ? 'This invoice is cancelled. No payment is due.' : paid ? `Paid on ${i.paid_on}. Thank you.` : `Please pay ${part ? 'the balance ' : ''}by ${i.due_date}.`,
  });
}

/**
 * The unit price the customer pays. A line with a discount (for example usual price 200, sold for 150) shows 150
 * here and 50 in the Discount column, so the bill shows the price charged and how much was taken off.
 */
export function billedUnitPrice(i: Pick<QuotationItem, 'quantity' | 'unit_price' | 'discount_amount' | 'line_total'>): number {
  const qty = Number(i.quantity);
  return Number(i.discount_amount) > 0 && qty > 0 ? Number(i.line_total) / qty : Number(i.unit_price);
}

function documentHtml(
  b: Business, q: Pick<Quotation, 'subtotal' | 'discount_amount' | 'total_amount' | 'terms_conditions' | 'notes' | 'customers'>,
  items: QuotationItem[], branding: Branding | undefined, text: DocumentText,
): string {
  const s = branding?.settings ?? DEFAULT_QUOTE_SETTINGS;
  const logo = s.showLogo ? branding?.logo : null;
  const size = LOGO[s.logoSize];
  const c = b.currency_code;
  const withDiscount = s.showDiscount || items.some((i) => Number(i.discount_amount) > 0);
  const rows = items.map((i) => `
    <tr>
      <td>${esc(i.product_name)}${i.description ? `<div class="sub">${esc(i.description)}</div>` : ''}${text.notes?.get(i.product_name.trim().toLowerCase()) ? `<div class="sub">${esc(text.notes.get(i.product_name.trim().toLowerCase()))}</div>` : ''}</td>
      <td class="r">${Number(i.quantity)}</td>
      <td class="r">${formatMoney(billedUnitPrice(i), c)}</td>
      ${withDiscount ? `<td class="r">${Number(i.discount_amount) > 0 ? formatMoney(i.discount_amount, c) : '-'}</td>` : ''}
      <td class="r">${formatMoney(i.line_total, c)}</td>
    </tr>`).join('');
  const customer = [q.customers?.customer_name, q.customers?.phone, q.customers?.email, q.customers?.address]
    .filter(Boolean).map((v) => lines(v!)).join('<br/>');
  return `<!DOCTYPE html><html><head><meta charset="utf-8"/><style>
    *{-webkit-print-color-adjust:exact;print-color-adjust:exact}
    /* iPhones enlarge long paragraphs on their own (text autosizing): keep every size exactly as set here. */
    html,body{-webkit-text-size-adjust:100%;text-size-adjust:100%}
    body{font-family:Helvetica,Arial,sans-serif;color:#111827;padding:28px;font-size:13px;line-height:1.35}
    .terms{font-size:${TERMS_PX[s.termsSize]}px;line-height:1.45} .terms b{font-size:13px}
    h1{margin:0;font-size:26px;line-height:1.2} .top{display:flex;justify-content:space-between;align-items:flex-start}
    .brand{flex:1;padding-right:20px} .logo{display:block;max-height:${size.h}px;max-width:${size.w}px;margin-bottom:10px}
    .r{text-align:right} .sub{color:#6B7280;font-size:11px} .meta{margin-left:auto;margin-top:6px} .meta td{padding:2px 0 2px 12px}
    table.items{width:100%;border-collapse:collapse;margin-top:18px} table.items th{padding:8px;text-align:left} table.items th.r{text-align:right}
    table.items td{padding:8px;border-bottom:1px solid #E5E7EB} .tot{width:45%;margin-left:55%;margin-top:14px;border-collapse:collapse}
    .tot td{padding:5px 8px} .tot .grand td{font-weight:700;font-size:15px;padding:8px}
    .box{margin-top:20px;padding:10px 12px;border-radius:6px} .foot{margin-top:28px;color:#6B7280;font-size:11px}
    .msg{margin-top:24px;text-align:center} .sign{display:flex;justify-content:space-between;margin-top:64px}
    .sign div{width:38%;border-top:1px solid #6B7280;padding-top:6px;text-align:center;font-size:12px;color:#374151}
    .partners{margin-top:26px;padding-top:14px;border-top:1px solid #E5E7EB;text-align:center;page-break-inside:avoid;break-inside:avoid}
    .ptitle{font-size:9.5px;letter-spacing:1.6px;text-transform:uppercase;color:#6B7280;margin-bottom:10px;font-weight:700}
    .plogos{display:flex;flex-wrap:wrap;justify-content:center;align-items:center;gap:12px 26px}
    .pl{display:inline-flex;align-items:center;justify-content:center;height:36px} .pl img{display:block}
    .partners.grey img{filter:grayscale(1);opacity:.75}
    ${layoutCss(s)}
  </style></head><body>
    <div class="top">
      <div class="brand">${logo ? `<img class="logo" src="${esc(logo)}" alt=""/>` : ''}
        ${s.showName || !logo ? `<h1>${esc(b.business_name)}</h1>` : ''}
        ${s.showContact ? `<div>${lines(b.address ?? '')}</div><div>${esc(b.phone)}</div>` : ''}</div>
      <div class="doc r"><h1>${esc(text.title)}</h1>
        <table class="meta">${text.meta.map(([label, value], n) => `<tr><td>${esc(label)}</td><td class="r">${n === 0 || label === 'Status' ? `<b>${esc(value)}</b>` : esc(value)}</td></tr>`).join('')}</table></div>
    </div>
    <div class="box"><b>Customer</b><br/>${customer}</div>
    <table class="items"><tr><th>Product</th><th class="r">Qty</th><th class="r">Unit price</th>${withDiscount ? '<th class="r">Discount</th>' : ''}<th class="r">Amount</th></tr>${rows}</table>
    <table class="tot">
      <tr><td>Subtotal</td><td class="r">${formatMoney(q.subtotal, c)}</td></tr>
      ${s.showDiscount || Number(q.discount_amount) > 0 ? `<tr><td>Discount</td><td class="r">${formatMoney(q.discount_amount, c)}</td></tr>` : ''}
      <tr class="grand"><td>Grand total</td><td class="r">${formatMoney(q.total_amount, c)}</td></tr>
      ${(text.totals ?? []).map(([label, amount]) => `<tr><td><b>${esc(label)}</b></td><td class="r"><b>${formatMoney(amount, c)}</b></td></tr>`).join('')}
    </table>
    ${q.terms_conditions ? `<div class="box terms"><b>Terms &amp; conditions</b><br/>${lines(q.terms_conditions)}</div>` : ''}
    ${q.notes ? `<div class="box terms"><b>Notes</b><br/>${lines(q.notes)}</div>` : ''}
    ${s.showSignature ? `<div class="sign"><div>For ${esc(b.business_name)}</div><div>Customer signature</div></div>` : ''}
    ${s.footer ? `<div class="msg">${lines(s.footer)}</div>` : ''}
    <div class="foot">${esc(text.foot)}</div>
    ${partnersHtml(s, branding?.partners)}
  </body></html>`;
}
