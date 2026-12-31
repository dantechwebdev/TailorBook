// Operator seeding for the reference gallery via Cloudflare connector API.
// Usage: node scripts/seed-gallery.mjs [manifestDir] [derivativeDir]
// Images go to KV (gallery-img:gallery/<id>/reference), metadata to D1 as
// approved. Idempotent (INSERT OR REPLACE, deterministic ids). Derivative
// only: originals stay in the seed folder until R2 is enabled.
import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';

const root = process.argv[2]
  || `${process.env.HOME}/workspace/goals/github-portfolio-completion/files/gallery-seed`;
const derivDir = process.argv[3]
  || `${process.env.HOME}/workspace/goals/github-portfolio-completion/hidden_files/seed-deriv`;
const manifest = JSON.parse(readFileSync(`${root}/manifest.json`, 'utf8'));

const TAGMAP = {
  'ankara-gown': { style: ['gown'], fabric: ['ankara'] },
  'lace-gown': { style: ['gown'], fabric: ['lace'] },
  'peplum-mermaid': { style: ['peplum', 'mermaid'], fabric: [] },
  'igbo-traditional': { style: [], fabric: [] },
};
const STYLE = new Set(['agbada','senator','kaftan','danshiki','isiagu','babariga','iro-buba','gele','boubou','aso-ebi','peplum','mermaid','a-line','princess','corset','off-shoulder','puff-sleeve','gown','skirt','blouse','fila','jalabiya','buba-sokoto']);
const FABRIC = new Set(['ankara','aso-oke','lace','adire','george','guinea','brocade','senator-material','cashmere','crepe','chiffon','organza','tulle','satin','velvet','sequin','cotton']);

function norm(e) {
  const style = new Set();
  const fabric = new Set(e.fabricTags || []);
  for (const t of e.styleTags || []) {
    if (TAGMAP[t]) {
      TAGMAP[t].style.forEach((x) => style.add(x));
      TAGMAP[t].fabric.forEach((x) => fabric.add(x));
    } else if (STYLE.has(t)) style.add(t);
  }
  return {
    styleTags: [...style],
    fabricTags: [...fabric].filter((f) => FABRIC.has(f)),
    gender: e.gender === 'male' ? 'men' : e.gender === 'female' ? 'women' : 'unisex',
  };
}

// Western ankara-print suits are not Nigerian references; exclude.
const entries = manifest.filter((e) => !(e.styleTags || []).includes('ankara-suit'));
console.log('seeding', entries.length, 'of', manifest.length);

function cf(code) {
  const out = execFileSync('/opt/hatch/bin/cloudflare',
    ['execute', '--arguments-json', JSON.stringify({ code })],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const parsed = JSON.parse(out);
  if (parsed.isError) throw new Error(parsed.content[0].text);
  return parsed.content[0].text;
}

let done = 0;
for (let i = 0; i < entries.length; i += 1) {
  const e = entries[i];
  const file = e.file.split('/').pop();
  const deriv = `${derivDir}/${file}`;
  if (!existsSync(deriv)) { console.log('skip missing derivative', file); continue; }
  const entry = {
    id: `d_seed_${String(i + 1).padStart(3, '0')}`,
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
    referenceB64: readFileSync(deriv).toString('base64'),
  };
  const code = `async () => {
    const e = ${JSON.stringify(entry)};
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
