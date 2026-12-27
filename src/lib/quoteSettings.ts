// The user's choices for how quotations look. No React Native imports, so it is easy to test.

export type QuoteLayout = 'classic' | 'modern' | 'minimal';
export type LogoSize = 'small' | 'medium' | 'large';
export type TextSize = 'small' | 'medium' | 'large';
/** Font size (px) of the terms and notes on the paper. */
export const TERMS_PX: Record<TextSize, number> = { small: 10.5, medium: 12, large: 13.5 };

export interface QuoteSettings {
  layout: QuoteLayout;
  /** #RRGGBB */
  color: string;
  logoSize: LogoSize;
  /** Heading on the paper, e.g. QUOTATION or ESTIMATE. */
  title: string;
  showLogo: boolean;
  showName: boolean;
  showContact: boolean;
  /** When off, it still appears on quotations that have a discount, so the numbers add up. */
  showDiscount: boolean;
  showSignature: boolean;
  /** Partner brand logos in a row at the bottom (migration 014). */
  showPartners: boolean;
  /** Heading above the partner logos, e.g. AUTHORISED DEALER FOR. */
  partnersTitle: string;
  /** All partner logos in grey, for a calm, even look. */
  partnersGrey: boolean;
  /** Extra text at the bottom, e.g. a thank-you message or bank details. */
  footer: string;
  /** Size of the terms and notes text on the paper. */
  termsSize: TextSize;
  /** Filled in on new quotations. Can be changed on each quotation. */
  terms: string;
  validDays: number;
  /** The same two defaults for new invoices. */
  invoiceTerms: string;
  invoiceDays: number;
}

export const DEFAULT_QUOTE_SETTINGS: QuoteSettings = {
  layout: 'classic', color: '#0F766E', logoSize: 'medium', title: 'QUOTATION',
  showLogo: true, showName: true, showContact: true, showDiscount: true, showSignature: false, showPartners: true, partnersTitle: 'Authorised dealer for', partnersGrey: false,
  footer: '', termsSize: 'medium', terms: 'Prices are valid until the date shown. Goods remain the property of the seller until paid in full.', validDays: 7,
  invoiceTerms: '', invoiceDays: 14,
};

export const QUOTE_COLORS = [
  '#0F766E', '#172554', '#1D4ED8', '#0369A1', '#6D28D9', '#BE185D', '#B91C1C', '#C2410C', '#A16207', '#15803D', '#78350F', '#111827',
];

export const isHexColor = (s: string) => /^#[0-9a-f]{6}$/i.test(s);

/** Reads saved settings. Anything missing or invalid falls back to the default, so a quotation can always be made. */
export function parseQuoteSettings(raw: unknown): QuoteSettings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const d = DEFAULT_QUOTE_SETTINGS;
  const oneOf = <V extends string>(v: unknown, list: V[], def: V) => (list.includes(v as V) ? (v as V) : def);
  const bool = (v: unknown, def: boolean) => (typeof v === 'boolean' ? v : def);
  const text = (v: unknown, def: string, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : def);
  const days = (v: unknown, def: number) => { const n = Number(v); return Number.isInteger(n) && n >= 1 && n <= 365 ? n : def; };
  return {
    layout: oneOf(r.layout, ['classic', 'modern', 'minimal'], d.layout),
    color: typeof r.color === 'string' && isHexColor(r.color) ? r.color.toUpperCase() : d.color,
    logoSize: oneOf(r.logoSize, ['small', 'medium', 'large'], d.logoSize),
    title: text(r.title, d.title, 30) || d.title,
    showLogo: bool(r.showLogo, d.showLogo),
    showName: bool(r.showName, d.showName),
    showContact: bool(r.showContact, d.showContact),
    showDiscount: bool(r.showDiscount, d.showDiscount),
    showSignature: bool(r.showSignature, d.showSignature),
    showPartners: bool(r.showPartners, d.showPartners),
    partnersTitle: typeof r.partnersTitle === 'string' ? r.partnersTitle.trim().slice(0, 40) : d.partnersTitle,
    partnersGrey: bool(r.partnersGrey, d.partnersGrey),
    footer: text(r.footer, d.footer, 500),
    termsSize: oneOf(r.termsSize, ['small', 'medium', 'large'], d.termsSize),
    terms: text(r.terms, d.terms, 2000),
    validDays: days(r.validDays, d.validDays),
    invoiceTerms: text(r.invoiceTerms, d.invoiceTerms, 2000),
    invoiceDays: days(r.invoiceDays, d.invoiceDays),
  };
}

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** WCAG contrast of a colour against white (1 to 21). */
export function contrastWithWhite(hex: string): number {
  const [r, g, b] = rgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05);
}

/** Colours used by the template. Text stays readable even when the user picks a very light colour. */
export function quotePalette(color: string) {
  const dark = contrastWithWhite(color) >= 3;
  return {
    fill: color,
    onFill: dark ? '#FFFFFF' : '#111827',
    ink: dark ? color : '#111827',
    tint: `#${rgb(color).map((v) => Math.round(255 - (255 - v) * 0.1).toString(16).padStart(2, '0')).join('')}`,
  };
}
