// Scratch Pad rich text — pure logic, no React Native imports.
// Notes store sanitized HTML (content) plus a plain-text mirror (text) so
// search, reminders, previews and old backups keep working.

const ALLOWED_TAGS = new Set([
  'b', 'strong', 'i', 'em', 'u', 'a', 'p', 'div', 'br', 'ul', 'ol', 'li', 'span', 'font',
]);

const SAFE_COLOR = /^#[0-9a-fA-F]{3,8}$/;
const SAFE_SIZE = /^(1[0-9]|2[0-9]|3[0-2])px$/;

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function safeHref(raw: string): string | null {
  const href = raw.trim();
  if (/^https?:\/\//i.test(href)) return href;
  if (/^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(href)) return `https://${href}`;
  return null;
}

/** Keep only note formatting; drop scripts, handlers and unknown markup. */
export function sanitizeHtml(html: string): string {
  if (!html) return '';
  let out = html.replace(/<!--[\s\S]*?-->/g, '');
  out = out.replace(/<(script|style|iframe|object|embed)[\s\S]*?<\/\1\s*>/gi, '');
  out = out.replace(/<\/?([a-zA-Z][a-zA-Z0-9]*)((?:\s+[^<>]*?)?)\s*\/?>/g, (whole, tagRaw, attrsRaw) => {
    const tag = String(tagRaw).toLowerCase();
    if (!ALLOWED_TAGS.has(tag)) return '';
    const closing = whole.startsWith('</');
    if (tag === 'br') return '<br>';
    if (closing) return `</${tag}>`;
    const attrs = String(attrsRaw || '');
    if (tag === 'a') {
      const m = attrs.match(/href\s*=\s*"([^"]*)"|href\s*=\s*'([^']*)'/i);
      const href = m ? safeHref(m[1] ?? m[2] ?? '') : null;
      return href ? `<a href="${escapeHtml(href)}">` : '<a>';
    }
    if (tag === 'span' || tag === 'font' || tag === 'p' || tag === 'div' || tag === 'li') {
      const styles: string[] = [];
      const styleM = attrs.match(/style\s*=\s*"([^"]*)"|style\s*=\s*'([^']*)'/i);
      const style = styleM ? (styleM[1] ?? styleM[2] ?? '') : '';
      for (const decl of style.split(';')) {
        const [propRaw, valRaw] = decl.split(':').map((x) => (x || '').trim().toLowerCase());
        if (!propRaw || !valRaw) continue;
        if (propRaw === 'color' && SAFE_COLOR.test(valRaw)) styles.push(`color:${valRaw}`);
        if (propRaw === 'font-size' && SAFE_SIZE.test(valRaw)) styles.push(`font-size:${valRaw}`);
        if (propRaw === 'text-align' && ['left', 'center', 'right'].includes(valRaw)) {
          styles.push(`text-align:${valRaw}`);
        }
        if (propRaw === 'font-weight' && (valRaw === 'bold' || valRaw === '700')) styles.push('font-weight:bold');
        if (propRaw === 'font-style' && valRaw === 'italic') styles.push('font-style:italic');
        if (propRaw === 'text-decoration' && valRaw.includes('underline')) styles.push('text-decoration:underline');
      }
      // Legacy <font color=".." size=".."> from execCommand in some webviews.
      if (tag === 'font') {
        const colorM = attrs.match(/color\s*=\s*"([^"]*)"/i);
        if (colorM && SAFE_COLOR.test(colorM[1].trim())) styles.push(`color:${colorM[1].trim()}`);
      }
      return styles.length ? `<${tag} style="${styles.join(';')}">` : `<${tag}>`;
    }
    return `<${tag}>`;
  });
  return out.trim();
}

export function htmlToPlain(html: string): string {
  if (!html) return '';
  return sanitizeHtml(html)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function plainToHtml(text: string): string {
  if (!text.trim()) return '';
  return text
    .split(/\n{2,}/)
    .map((para) => `<p>${escapeHtml(para).replace(/\n/g, '<br>')}</p>`)
    .join('');
}

/** Note body HTML, falling back to legacy plain text for old notes. */
export function noteHtml(content: string | undefined, text: string): string {
  if (content && content.trim()) return sanitizeHtml(content);
  return plainToHtml(text || '');
}

export function wordCount(plain: string): number {
  const words = plain.trim().split(/\s+/).filter(Boolean);
  return plain.trim() ? words.length : 0;
}

export function noteTitle(title: string | undefined, plain: string): string {
  if (title && title.trim()) return title.trim();
  const first = plain.split('\n').map((l) => l.trim()).find(Boolean);
  return first ? first.slice(0, 80) : 'Untitled note';
}

export function pdfFileName(title: string): string {
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48);
  return `${slug || 'tailorbook-note'}.pdf`;
}

export function buildPdfHtml(title: string, dateLabel: string, bodyHtml: string): string {
  return `<!DOCTYPE html><html><head><meta charset="utf-8">
<style>
  body{font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#241d33;margin:48px;line-height:1.55;font-size:16px}
  h1{font-size:26px;margin:0 0 4px;color:#4B3FA0}
  .date{color:#8a8296;font-size:13px;margin-bottom:24px}
  a{color:#4B3FA0}
  ul,ol{padding-left:24px}
  .foot{margin-top:40px;color:#8a8296;font-size:12px;border-top:1px solid #e6e0f0;padding-top:12px}
</style></head><body>
<h1>${escapeHtml(title)}</h1>
<div class="date">${escapeHtml(dateLabel)}</div>
${sanitizeHtml(bodyHtml)}
<div class="foot">Made with TailorBook</div>
</body></html>`;
}

/** Reminder presets in plain words. */
export function reminderPresets(now = new Date()): { label: string; date: Date }[] {
  const inHour = new Date(now.getTime() + 3600000);
  const tonight = new Date(now); tonight.setHours(18, 0, 0, 0);
  if (tonight <= now) tonight.setDate(tonight.getDate() + 1);
  const tomorrow = new Date(now); tomorrow.setDate(tomorrow.getDate() + 1); tomorrow.setHours(8, 0, 0, 0);
  const inWeek = new Date(now); inWeek.setDate(inWeek.getDate() + 7); inWeek.setHours(8, 0, 0, 0);
  return [
    { label: 'In 1 hour', date: inHour },
    { label: 'Tonight', date: tonight },
    { label: 'Tomorrow morning', date: tomorrow },
    { label: 'In 1 week', date: inWeek },
  ];
}
