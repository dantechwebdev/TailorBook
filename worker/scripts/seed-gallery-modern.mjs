// Operator seeding for modern/Western designer references via Cloudflare
// connector API. Usage: node scripts/seed-gallery-modern.mjs
// Seeds licensed modern designs from gallery-seed-modern/manifest.json plus
// the 2 own-generated ankara-suit samples excluded from the original
// Nigerian-only seed (Reginald, 2026-12-31: gallery must feed modern
// designers too). Idempotent (INSERT OR REPLACE, deterministic ids).
// Images -> KV gallery-img:gallery/<id>/reference, metadata -> D1 approved.
import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';

const HOME = process.env.HOME;
const modernRoot = `${HOME}/workspace/goals/github-portfolio-completion/files/gallery-seed-modern`;
const modernDeriv = `${HOME}/workspace/goals/github-portfolio-completion/hidden_files/seed-deriv-modern`;
const nativeRoot = `${HOME}/workspace/goals/github-portfolio-completion/files/gallery-seed`;
const nativeDeriv = `${HOME}/workspace/goals/github-portfolio-completion/hidden_files/seed-deriv`;

const STYLE = new Set([
  'agbada','senator','kaftan','danshiki','isiagu','babariga','iro-buba',
  'gele','boubou','aso-ebi','fila','jalabiya','buba-sokoto',
  'suit','tuxedo','blazer','shirt','trousers','chino','cargo','palazzo',
  'wide-leg','evening-gown','cocktail-dress','bodycon','jumpsuit','co-ord',
  'corporate','streetwear','jacket','coat','modern-skirt','modern-blouse',
  'double-breasted','single-breasted','slim-fit',
  'peplum','mermaid','a-line','princess','corset','off-shoulder',
  'puff-sleeve','gown','skirt','blouse',
]);
const FABRIC = new Set([
  'ankara','aso-oke','lace','adire','george','guinea','brocade',
  'senator-material','cashmere','crepe','chiffon','organza','tulle',
  'satin','velvet','sequin','cotton','wool-blend','linen','denim','polyester',
]);

function norm(e, styleOverride, fabricOverride) {
  return {
    styleTags: (styleOverride || e.styleTags || []).filter((t) => STYLE.has(t)),
    fabricTags: (fabricOverride || e.fabricTags || []).filter((f) => FABRIC.has(f)),
    gender: e.gender === 'male' || e.gender === 'men' ? 'men'
      : e.gender === 'female' || e.gender === 'women' ? 'women' : 'unisex',
  };
}

const entries = [];
const modern = JSON.parse(readFileSync(`${modernRoot}/manifest.json`, 'utf8'));
modern.forEach((e, i) => {
  const file = e.file.split('/').pop();
  entries.push({
    id: `d_modern_${String(i + 1).padStart(3, '0')}`,
    deriv: `${modernDeriv}/${file}`,
    title: e.title || file,
    constructionNotes: e.constructionNotes || '',
    ...norm(e),
    occasion: e.occasion || '',
    colourFamily: e.colourFamily || '',
    sourceType: e.sourceType,
    rightsStatus: e.rightsStatus || '',
    sourceUrl: e.sourceUrl || '',
    photographer: e.photographer || '',
    qualityRating: e.qualityRating || 3,
  });
});

// Re-include own ankara-suit samples (modern cut, Nigerian fabric hybrid).
const native = JSON.parse(readFileSync(`${nativeRoot}/manifest.json`, 'utf8'));
native
  .filter((e) => (e.styleTags || []).includes('ankara-suit'))
  .forEach((e, i) => {
    const file = e.file.split('/').pop();
    entries.push({
      id: `d_modern_own${i + 1}`,
      deriv: `${nativeDeriv}/${file}`,
      title: e.title || file,
      constructionNotes: e.constructionNotes || '',
      ...norm(e, ['suit', 'slim-fit'], ['ankara']),
      occasion: e.occasion || '',
      colourFamily: e.colourFamily || '',
      sourceType: e.sourceType,
      rightsStatus: e.rightsStatus || '',
      sourceUrl: e.sourceUrl || '',
      photographer: e.photographer || '',
      qualityRating: e.qualityRating || 3,
    });
  });

console.log('seeding', entries.length, 'modern designs');

function cf(code) {
  const out = execFileSync('/opt/hatch/bin/cloudflare',
    ['execute', '--arguments-json', JSON.stringify({ code })],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const parsed = JSON.parse(out);
  if (parsed.isError) throw new Error(parsed.content[0].text);
  return parsed.content[0].text;
}

let done = 0;
for (const entry of entries) {
  if (!existsSync(entry.deriv)) { console.log('skip missing derivative', entry.deriv); continue; }
  if (!entry.styleTags.length || !entry.rightsStatus
      || (entry.sourceType === 'licensed-stock' && !entry.sourceUrl)) {
    console.log('skip rights/tag gate', entry.id); continue;
  }
  const payload = { ...entry, referenceB64: readFileSync(entry.deriv).toString('base64') };
  delete payload.deriv;
  const code = `async () => {
    const e = ${JSON.stringify(payload)};
    const ns = 'dc26652f1a3e4db3b237e0a5b269730e';
    const db = '1eb9d99a-a6b3-4dc8-9b65-f29d9375870f';
    const bytes = Uint8Array.from(atob(e.referenceB64), (c) => c.charCodeAt(0));
    await cloudflare.request({ method: 'PUT',
      path: \`/accounts/\${accountId}/storage/kv/namespaces/\${ns}/values/\${encodeURIComponent('gallery-img:gallery/' + e.id + '/reference')}\`,
      body: bytes, contentType: 'application/octet-stream' });
    const ts = new Date().toISOString();
    await cloudflare.request({ method: 'POST',
      path: \`/accounts/\${accountId}/d1/database/\${db}/query\`,
      body: {
        sql: 'INSERT OR REPLACE INTO designs (id,title,construction_notes,style_tags,fabric_tags,occasion,gender,colour_family,source_type,rights_status,source_url,photographer,consent_ref,quality_rating,status,image_original_key,image_ref_key,image_mime,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
        params: [e.id, e.title, e.constructionNotes, JSON.stringify(e.styleTags),
          JSON.stringify(e.fabricTags), e.occasion, e.gender, e.colourFamily,
          e.sourceType, e.rightsStatus, e.sourceUrl, e.photographer, '',
          e.qualityRating, 'approved', '', 'gallery/' + e.id + '/reference',
          'image/jpeg', ts, ts],
      } });
    return e.id;
  }`;
  console.log(cf(code));
  done += 1;
}
console.log('seeded', done);
