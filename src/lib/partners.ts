// Partner brand logos (migration 014), shown at the bottom of quotations and invoices. No React Native imports.

export interface PartnerLogo { id: string; name: string; logo: string; width: number; height: number; position: number }

export const MAX_PARTNERS = 20;
/** Each logo is drawn inside this box on the PDF, keeping its shape. */
export const PARTNER_BOX = { h: 34, w: 120 };

/** Size of a logo inside the box. Wide word marks use the width, tall marks the height. */
export function fitLogo(width: number, height: number, box = PARTNER_BOX): { w: number; h: number } {
  if (!(width > 0) || !(height > 0)) return { w: box.h, h: box.h };
  const k = Math.min(box.h / height, box.w / width);
  return { w: Math.round(width * k), h: Math.round(height * k) };
}

/** A brand name from a file name: "hikvision-logo_2.png" -> "Hikvision". */
export function nameFromFile(file: string | null | undefined): string {
  const base = (file ?? '').replace(/\.[a-z0-9]+$/i, '').replace(/[-_]+/g, ' ')
    .replace(/\b(logo|logos|brand|png|jpg|jpeg|transparent|white|black|color|colour|vector|hd|final|copy)\b/gi, ' ')
    .replace(/\d+/g, ' ').replace(/\s+/g, ' ').trim();
  return base ? base.split(' ').map((w) => (w.length <= 6 && w === w.toUpperCase() ? w : w[0].toUpperCase() + w.slice(1).toLowerCase())).join(' ').slice(0, 40) : '';
}

export const partnerError = (message: string) =>
  /partner_logos/.test(message) && /could not find|does not exist|schema cache/i.test(message)
    ? 'Partner logos need a database update. Run supabase/migrations/014_partner_logos.sql in the Supabase SQL Editor.' : message;
