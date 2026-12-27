// Web version of pdf.ts (Metro picks this file for the browser build).
// The browser draws the same page template, so Sinhala and Tamil text print correctly, then it is placed on A4 pages.
import type { ShareResult } from './pdf';

const PAGE_W = 794; // A4 at 96 dpi, in CSS pixels
const PAGE_H = 1123;
const MARGIN = 28; // top and bottom space on pages after a page break
const SCALE = 2;

/** Last PDF made, kept so a second tap can share it straight away. */
let ready: { key: string; file: File } | null = null;

export async function sharePdf(html: string, title: string): Promise<ShareResult> {
  if (ready?.key !== html) {
    const name = `${title}.pdf`.replace(/[\\/:*?"<>|\s]+/g, '-');
    ready = { key: html, file: new File([await renderPdf(html)], name, { type: 'application/pdf' }) };
  }
  const { file } = ready;

  // Phones and tablets: open the share sheet (WhatsApp, Mail, Save to Files...). Computers: download the file.
  const isTouch = window.matchMedia('(pointer: coarse)').matches;
  if (isTouch && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return 'shared';
    } catch (e) {
      const name = (e as Error).name;
      if (name === 'AbortError') return 'cancelled';
      // Making the PDF took longer than the browser allows between the tap and the share sheet.
      if (name === 'NotAllowedError') return 'retry';
      throw e;
    }
  }
  download(file);
  return 'shared';
}

function download(file: File) {
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

async function renderPdf(html: string): Promise<Blob> {
  // Loaded only when a PDF is made, to keep the first page load small.
  const [{ jsPDF }, { default: html2canvas }] = await Promise.all([import('jspdf'), import('html2canvas')]);

  // An off-screen frame keeps the template's styles away from the app.
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = `position:fixed;left:-10000px;top:0;width:${PAGE_W}px;height:${PAGE_H}px;border:0`;
  document.body.appendChild(frame);
  try {
    const doc = frame.contentDocument!;
    doc.open();
    doc.write(html);
    doc.close();
    const body = doc.body;
    body.style.margin = '0';
    body.style.boxSizing = 'border-box';
    body.style.width = `${PAGE_W}px`;
    body.style.backgroundColor = '#fff';
    // The logo must be ready before measuring the page.
    await Promise.all(Array.from(doc.images).map((img) => img.decode().catch(() => {})));
    // html2canvas ignores CSS filters, so grey partner logos are turned grey here.
    await Promise.all(Array.from(doc.querySelectorAll<HTMLImageElement>('.partners.grey img')).map(greyImage));
    let height = Math.ceil(body.scrollHeight);
    frame.style.height = `${height}px`;
    // Partner logos sit at the very bottom of the last page, like a footer.
    const partners = doc.querySelector<HTMLElement>('.partners');
    if (partners) {
      const pages = splitPages(height, measure(doc));
      const last = pages[pages.length - 1];
      const room = last.start + (pages.length === 1 ? PAGE_H - MARGIN : PAGE_H - 2 * MARGIN) - height;
      if (room > 0) {
        partners.style.marginTop = `${parseFloat(getComputedStyle(partners).marginTop) + room}px`;
        height = Math.ceil(body.scrollHeight);
        frame.style.height = `${height}px`;
      }
    }

    const blocks = measure(doc);
    const pdf = new jsPDF({ unit: 'px', format: [PAGE_W, PAGE_H], hotfixes: ['px_scaling'], compress: true });
    let first = true;
    for (const { start, end } of splitPages(height, blocks)) {
      const canvas = await html2canvas(body, {
        scale: SCALE, backgroundColor: '#ffffff', logging: false,
        x: 0, y: start, width: PAGE_W, height: end - start, windowWidth: PAGE_W, windowHeight: height,
      });
      if (!first) pdf.addPage([PAGE_W, PAGE_H]);
      pdf.addImage(canvas.toDataURL('image/jpeg', 0.92), 'JPEG', 0, first ? 0 : MARGIN, PAGE_W, end - start);
      first = false;
    }
    return pdf.output('blob');
  } finally {
    frame.remove();
  }
}

/** Parts of the page that must not be cut by a page break. */
function measure(doc: Document): { top: number; bottom: number }[] {
  return Array.from(doc.querySelectorAll('.top, .box, table.items tr, .tot, .sign, .msg, .foot, .partners')).map((el) => {
    const r = el.getBoundingClientRect();
    return { top: Math.floor(r.top), bottom: Math.ceil(r.bottom) };
  });
}

/** Replaces a picture with a grey copy (same size, same transparency). */
async function greyImage(img: HTMLImageElement): Promise<void> {
  try {
    const w = img.naturalWidth, h = img.naturalHeight;
    if (!w || !h) return;
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(img, 0, 0);
    const data = ctx.getImageData(0, 0, w, h);
    const px = data.data;
    for (let i = 0; i < px.length; i += 4) {
      const y = Math.round(0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]);
      // A little lighter, like the 75% opacity used in the print version.
      const v = Math.round(y + (255 - y) * 0.25);
      px[i] = px[i + 1] = px[i + 2] = v;
    }
    ctx.putImageData(data, 0, 0);
    img.style.filter = 'none'; img.style.opacity = '1';
    img.src = canvas.toDataURL('image/png');
    await img.decode().catch(() => {});
  } catch { /* keep the colour logo */ }
}

/** Chooses page breaks that do not cut through a product row or a box, unless one is taller than a page. */
function splitPages(height: number, blocks: { top: number; bottom: number }[]): { start: number; end: number }[] {
  const pages: { start: number; end: number }[] = [];
  let start = 0;
  while (start < height) {
    const limit = start + (pages.length === 0 ? PAGE_H - MARGIN : PAGE_H - 2 * MARGIN);
    let end = Math.min(limit, height);
    if (end < height) {
      const cut = blocks.filter((b) => b.top < limit && b.bottom > limit && b.top > start);
      if (cut.length) end = Math.min(...cut.map((b) => b.top));
    }
    pages.push({ start, end });
    start = end;
  }
  return pages;
}
