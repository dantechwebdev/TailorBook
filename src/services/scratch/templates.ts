// Scratch Pad templates — pure logic, no RN imports (unit-tested).
// Invoice/receipt, price list, design note. Money is integer kobo.
import { escapeHtml } from './richText';

export type NoteTemplateType = 'note' | 'invoice' | 'price_list' | 'design_note';
export interface MoneyRow { description: string; amountKobo: number }
export interface InvoicePayload {
  kind: 'invoice' | 'receipt'; customerName: string; customerId?: string;
  businessName: string; date: string; items: MoneyRow[]; depositKobo: number; notes?: string;
}
export interface PriceListPayload { businessName: string; rows: MoneyRow[]; notes?: string }
export interface DesignNotePayload {
  customerName: string; customerId?: string; outfit: string; fabric: string;
  styleNotes: string; deliveryDate: string;
  checklist: { cut: boolean; sew: boolean; fit: boolean; finish: boolean };
  convertedJobId?: string;
}
export type TemplatePayload = InvoicePayload | PriceListPayload | DesignNotePayload;

export function parseMoneyToKobo(input: string): number {
  const clean = String(input || '').replace(/[₦,\s]/g, '');
  if (!clean) return 0;
  const m = clean.match(/^(\d+)(?:\.(\d{1,2}))?$/);
  if (!m) return 0;
  return Number(m[1]) * 100 + Number((m[2] || '').padEnd(2, '0'));
}
export function koboToInput(kobo: number): string {
  if (!kobo) return '';
  const naira = Math.trunc(kobo / 100); const rem = Math.abs(kobo % 100);
  return rem ? `${naira}.${String(rem).padStart(2, '0')}` : String(naira);
}
export function formatNaira(kobo: number): string {
  const sign = kobo < 0 ? '-' : '';
  const abs = Math.abs(Math.round(kobo));
  const naira = Math.trunc(abs / 100); const rem = abs % 100;
  const grouped = String(naira).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${sign}₦${grouped}${rem ? `.${String(rem).padStart(2, '0')}` : ''}`;
}
export function invoiceTotals(p: InvoicePayload) {
  const totalKobo = p.items.reduce((s, r) => s + Math.max(0, Math.round(r.amountKobo || 0)), 0);
  const depositKobo = Math.max(0, Math.round(p.depositKobo || 0));
  return { totalKobo, depositKobo, balanceKobo: totalKobo - depositKobo };
}
export function defaultInvoice(businessName = ''): InvoicePayload {
  return { kind: 'invoice', customerName: '', businessName, date: new Date().toISOString().slice(0, 10),
    items: [{ description: 'Sewing', amountKobo: 0 }], depositKobo: 0, notes: '' };
}
export function defaultPriceList(businessName = ''): PriceListPayload {
  return { businessName, notes: '', rows: ['Senator', 'Agbada', 'Gown', 'Suit', 'Shirt', 'Trouser', 'Kaftan', 'Blouse and skirt']
    .map((description) => ({ description, amountKobo: 0 })) };
}
export function defaultDesignNote(): DesignNotePayload {
  return { customerName: '', outfit: '', fabric: '', styleNotes: '', deliveryDate: '',
    checklist: { cut: false, sew: false, fit: false, finish: false } };
}
export function templateTitle(type: NoteTemplateType, p: TemplatePayload | null): string {
  if (type === 'invoice' && p) { const i = p as InvoicePayload; return `${i.kind === 'receipt' ? 'Receipt' : 'Invoice'}${i.customerName ? ` — ${i.customerName}` : ''}`; }
  if (type === 'price_list') return 'Price list';
  if (type === 'design_note' && p) { const d = p as DesignNotePayload; return `Design note${d.customerName ? ` — ${d.customerName}` : ''}${d.outfit ? ` · ${d.outfit}` : ''}`; }
  return 'Note';
}
export function templatePlain(type: NoteTemplateType, p: TemplatePayload): string {
  if (type === 'invoice') {
    const i = p as InvoicePayload; const t = invoiceTotals(i);
    return [templateTitle(type, p), i.businessName, i.date,
      ...i.items.filter(r => r.description || r.amountKobo).map(r => `${r.description}: ${formatNaira(r.amountKobo)}`),
      `Total: ${formatNaira(t.totalKobo)}`,
      i.kind === 'receipt' ? `Received: ${formatNaira(t.depositKobo)}` : `Deposit paid: ${formatNaira(t.depositKobo)}`,
      `Balance ${i.kind === 'receipt' ? 'remaining' : 'due'}: ${formatNaira(t.balanceKobo)}`, i.notes || ''].filter(Boolean).join('\n');
  }
  if (type === 'price_list') {
    const pl = p as PriceListPayload;
    return ['Price list', pl.businessName,
      ...pl.rows.filter(r => r.description).map(r => `${r.description}: ${r.amountKobo ? formatNaira(r.amountKobo) : 'Ask for price'}`),
      pl.notes || ''].filter(Boolean).join('\n');
  }
  const d = p as DesignNotePayload;
  const steps = (['cut', 'sew', 'fit', 'finish'] as const).map(k => `${d.checklist[k] ? 'Done' : 'To do'}: ${k}`).join('\n');
  return [templateTitle(type, p), d.outfit && `Outfit: ${d.outfit}`, d.fabric && `Fabric: ${d.fabric}`,
    d.styleNotes, d.deliveryDate && `Delivery: ${d.deliveryDate}`, steps].filter(Boolean).join('\n');
}
function rowsHtml(rows: MoneyRow[], emptyPrice = ''): string {
  return rows.filter(r => r.description || r.amountKobo).map(r =>
    `<tr><td>${escapeHtml(r.description)}</td><td style="text-align:right">${r.amountKobo ? formatNaira(r.amountKobo) : emptyPrice}</td></tr>`).join('');
}
export function templateBodyHtml(type: NoteTemplateType, p: TemplatePayload): string {
  if (type === 'invoice') {
    const i = p as InvoicePayload; const t = invoiceTotals(i);
    return `<p><b>${escapeHtml(i.businessName || 'TailorBook')}</b><br>${escapeHtml(i.date)}${i.customerName ? `<br>For: ${escapeHtml(i.customerName)}` : ''}</p>` +
      `<ul>${i.items.filter(r => r.description || r.amountKobo).map(r => `<li>${escapeHtml(r.description)} — ${formatNaira(r.amountKobo)}</li>`).join('')}</ul>` +
      `<p><b>Total: ${formatNaira(t.totalKobo)}</b><br>${i.kind === 'receipt' ? 'Received' : 'Deposit paid'}: ${formatNaira(t.depositKobo)}<br><b>Balance ${i.kind === 'receipt' ? 'remaining' : 'due'}: ${formatNaira(t.balanceKobo)}</b></p>` +
      (i.notes ? `<p>${escapeHtml(i.notes)}</p>` : '');
  }
  if (type === 'price_list') {
    const pl = p as PriceListPayload;
    return `<p><b>${escapeHtml(pl.businessName || 'TailorBook')}</b></p><ul>${pl.rows.filter(r => r.description).map(r => `<li>${escapeHtml(r.description)} — ${r.amountKobo ? formatNaira(r.amountKobo) : 'Ask for price'}</li>`).join('')}</ul>` +
      (pl.notes ? `<p>${escapeHtml(pl.notes)}</p>` : '');
  }
  const d = p as DesignNotePayload;
  return `<p>${[d.outfit && `Outfit: ${escapeHtml(d.outfit)}`, d.fabric && `Fabric: ${escapeHtml(d.fabric)}`, d.deliveryDate && `Delivery: ${escapeHtml(d.deliveryDate)}`].filter(Boolean).join('<br>')}</p>` +
    (d.styleNotes ? `<p>${escapeHtml(d.styleNotes)}</p>` : '') +
    `<ul>${(['cut', 'sew', 'fit', 'finish'] as const).map(k => `<li>${d.checklist[k] ? 'Done' : 'To do'}: ${k}</li>`).join('')}</ul>`;
}
export function buildTemplatePdfHtml(type: NoteTemplateType, p: TemplatePayload, dateLabel: string): string {
  const title = templateTitle(type, p);
  let table = '';
  if (type === 'invoice') {
    const i = p as InvoicePayload; const t = invoiceTotals(i);
    table = `<table>${rowsHtml(i.items)}<tr class="total"><td>Total</td><td style="text-align:right">${formatNaira(t.totalKobo)}</td></tr>` +
      `<tr><td>${i.kind === 'receipt' ? 'Received' : 'Deposit paid'}</td><td style="text-align:right">${formatNaira(t.depositKobo)}</td></tr>` +
      `<tr class="total"><td>Balance ${i.kind === 'receipt' ? 'remaining' : 'due'}</td><td style="text-align:right">${formatNaira(t.balanceKobo)}</td></tr></table>` +
      (i.notes ? `<p>${escapeHtml(i.notes)}</p>` : '');
  } else if (type === 'price_list') {
    const pl = p as PriceListPayload;
    table = `<table>${rowsHtml(pl.rows, 'Ask for price')}</table>` + (pl.notes ? `<p>${escapeHtml(pl.notes)}</p>` : '');
  } else {
    table = templateBodyHtml(type, p);
  }
  const business = (p as InvoicePayload).businessName || (p as PriceListPayload).businessName || '';
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
body{font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#241d33;margin:44px;line-height:1.55;font-size:16px}
.head{background:#4B3FA0;color:#fff;border-radius:14px;padding:22px 24px;margin-bottom:24px}
.head h1{margin:0;font-size:26px}.head .biz{opacity:.9;margin-top:4px}.date{color:#8a8296;font-size:13px;margin-bottom:18px}
table{width:100%;border-collapse:collapse}td{padding:11px 8px;border-bottom:1px solid #e6e0f0}
tr.total td{font-weight:700;color:#4B3FA0;border-top:2px solid #4B3FA0}
.foot{margin-top:40px;color:#8a8296;font-size:12px;border-top:1px solid #e6e0f0;padding-top:12px}
</style></head><body>
<div class="head"><h1>${escapeHtml(title)}</h1>${business ? `<div class="biz">${escapeHtml(business)}</div>` : ''}</div>
<div class="date">${escapeHtml(dateLabel)}</div>${table}
<div class="foot">Made with TailorBook</div></body></html>`;
}
export function parseTemplatePayload(type: string | undefined, raw: string | undefined): TemplatePayload | null {
  if (!raw || !['invoice', 'price_list', 'design_note'].includes(type || '')) return null;
  try { const p = JSON.parse(raw); return p && typeof p === 'object' ? p as TemplatePayload : null; } catch { return null; }
}
export const TEMPLATE_LABELS: Record<NoteTemplateType, string> = {
  note: 'Blank note', invoice: 'Invoice', price_list: 'Price list', design_note: 'Design note',
};
