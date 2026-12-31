import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  validateDesignInput, canApprove, briefTags, scoreDesign,
  applyReferencePriority, createDesign, setDesignStatus,
  matchReference, recordFeedback,
} from '../src/gallery.js';

// Minimal in-memory D1 fake: handles the exact statements gallery.js issues
// by pattern-matching SQL verbs against a rows array.
function fakeEnv() {
  const rows = [];
  const feedback = [];
  const kv = new Map();
  const db = {
    prepare(sql) {
      return {
        bind(...args) { this.args = args; return this; },
        async run() {
          const a = this.args || [];
          if (sql.startsWith('INSERT INTO designs')) {
            const cols = ['id','title','construction_notes','style_tags','fabric_tags','occasion','gender','colour_family','source_type','rights_status','source_url','photographer','consent_ref','quality_rating','status','image_original_key','image_ref_key','image_mime','created_at','updated_at'];
            const row = { usage_count: 0, approved_count: 0, rejected_count: 0 };
            cols.forEach((c, i) => { row[c] = a[i]; });
            rows.push(row);
          } else if (sql.startsWith('INSERT INTO feedback')) {
            feedback.push(a);
          } else if (sql.includes("status='retired'")) {
            const row = rows.find((r) => r.id === a[1]);
            Object.assign(row, { status: 'retired', image_original_key: '', image_ref_key: '', title: '', construction_notes: '' });
          } else if (sql.startsWith('UPDATE designs SET status=')) {
            rows.find((r) => r.id === a[2]).status = a[0];
          } else if (sql.includes('usage_count = usage_count + 1')) {
            rows.find((r) => r.id === a[0]).usage_count += 1;
          } else if (sql.includes('approved_count = approved_count + 1')) {
            rows.find((r) => r.id === a[0]).approved_count += 1;
          } else if (sql.includes('rejected_count = rejected_count + 1')) {
            rows.find((r) => r.id === a[0]).rejected_count += 1;
          } else if (sql.startsWith('UPDATE designs SET title=')) {
            const row = rows.find((r) => r.id === a[a.length - 1]);
            const cols = ['title','construction_notes','style_tags','fabric_tags','occasion','gender','colour_family','source_type','rights_status','source_url','photographer','consent_ref','quality_rating'];
            cols.forEach((c, i) => { row[c] = a[i]; });
          }
          return { success: true };
        },
        async first() {
          return rows.find((r) => r.id === (this.args || [])[0]) || null;
        },
        async all() {
          let out = rows;
          if (sql.includes('WHERE status = ?')) out = rows.filter((r) => r.status === this.args[0]);
          return { results: out };
        },
      };
    },
    async exec() { return { success: true }; },
  };
  return {
    DB: db,
    STUDIO_KV: {
      async get(k, type) { const v = kv.get(k); return v ? v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength) : null; },
      async put(k, v) { kv.set(k, v instanceof Uint8Array ? v : new Uint8Array(v)); },
      async delete(k) { kv.delete(k); },
    },
    _rows: rows, _kv: kv, _feedback: feedback,
  };
}

const img = new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3]);
const baseInput = {
  title: 'Green senator', styleTags: ['senator'], fabricTags: ['ankara'],
  occasion: 'wedding', gender: 'men', sourceType: 'own-generated',
  rightsStatus: 'own generated', qualityRating: 4,
};

test('validateDesignInput filters tags to taxonomy', () => {
  const { design, errors } = validateDesignInput({
    ...baseInput, styleTags: ['senator', 'bogus', 'SENATOR'],
  });
  assert.deepEqual(errors, []);
  assert.deepEqual(design.styleTags, ['senator']);
});

test('rights gate blocks approval without rights/source/consent', () => {
  assert.equal(canApprove({ rights_status: '', source_type: 'own-generated', image_ref_key: 'k' }).ok, false);
  assert.equal(canApprove({ rights_status: 'Pexels', source_type: 'licensed-stock', source_url: '', image_ref_key: 'k' }).ok, false);
  assert.equal(canApprove({ rights_status: 'consent', source_type: 'tailor-submitted', consent_ref: '', image_ref_key: 'k' }).ok, false);
  assert.equal(canApprove({ rights_status: 'own', source_type: 'own-generated', image_ref_key: 'k' }).ok, true);
});

test('create → approve → match → feedback → retire purge', async () => {
  const env = fakeEnv();
  const created = await createDesign(env, baseInput, { referenceBytes: img, mimeType: 'image/jpeg', id: 'd_test1' });
  assert.equal(created.ok, true);
  // Draft must not match.
  assert.equal(await matchReference(env, { outfitType: 'Senator', fabric: 'ankara' }), null);
  assert.equal((await setDesignStatus(env, 'd_test1', 'approved')).ok, true);
  const match = await matchReference(env, { outfitType: 'Senator', fabric: 'ankara', occasion: 'wedding' });
  assert.equal(match.design.id, 'd_test1');
  assert.ok(match.image.bytes.length > 0);
  assert.equal(env._rows[0].usage_count, 1);
  assert.equal((await recordFeedback(env, { referenceId: 'd_test1', tailorId: 'reginald', outcome: 'approved' })).ok, true);
  assert.equal(env._rows[0].approved_count, 1);
  assert.equal((await recordFeedback(env, { referenceId: 'd_test1', outcome: 'bogus' })).ok, false);
  assert.equal((await setDesignStatus(env, 'd_test1', 'retired')).ok, true);
  assert.equal(env._kv.size, 0);
  assert.equal(await matchReference(env, { outfitType: 'Senator' }), null);
});

test('approval refused when rights missing', async () => {
  const env = fakeEnv();
  await createDesign(env, { ...baseInput, rightsStatus: '' }, { referenceBytes: img, id: 'd_test2' });
  const res = await setDesignStatus(env, 'd_test2', 'approved');
  assert.equal(res.ok, false);
  assert.match(res.reason, /rightsStatus/);
});

test('briefTags detects Nigerian and modern terms with mode', () => {
  const tags = briefTags({ outfitType: 'Agbada', fabric: 'aso-oke', occasion: 'wedding' });
  assert.ok(tags.styleTags.includes('agbada'));
  assert.ok(tags.fabricTags.includes('aso-oke'));
  assert.equal(tags.mode, 'native');
  const west = briefTags({ outfitType: 'Shirt', fabric: 'cotton' });
  assert.deepEqual(west.styleTags, ['shirt']);
  assert.equal(west.mode, 'modern');
  const hybrid = briefTags({ outfitType: 'Suit', fabric: 'ankara', notes: 'double-breasted slim fit' });
  assert.equal(hybrid.mode, 'modern');
  assert.equal(hybrid.primaryStyleTag, 'suit');
  assert.ok(hybrid.fabricTags.includes('ankara'));
  assert.ok(!hybrid.styleTags.includes('senator'));
});

test('scoreDesign ranks style+fabric match above quality alone', () => {
  const tags = { styleTags: ['senator'], fabricTags: ['ankara'], occasion: 'wedding' };
  const good = { styleTags: ['senator'], fabricTags: ['ankara'], occasion: 'wedding', quality_rating: 3, approved_count: 0, rejected_count: 0 };
  const poor = { styleTags: ['kaftan'], fabricTags: ['lace'], occasion: '', quality_rating: 5, approved_count: 0, rejected_count: 0 };
  assert.ok(scoreDesign(good, tags) > scoreDesign(poor, tags));
});

test('reference priority: parent > fabric > gallery > outfit, cap 4', () => {
  const mk = (role) => ({ bytes: img, mimeType: 'image/jpeg', role });
  const gallery = { bytes: img, mimeType: 'image/jpeg' };
  let r = applyReferencePriority([mk('parent'), mk('fabric'), mk('outfit')], gallery);
  assert.deepEqual(r.images.map((i) => i.role), ['parent', 'fabric', 'style-reference', 'outfit']);
  assert.equal(r.galleryUsed, true);
  r = applyReferencePriority([mk('parent'), mk('fabric'), mk('outfit'), mk('outfit')], gallery);
  // parent+fabric+gallery+1 outfit = 4; second outfit dropped, gallery kept.
  assert.deepEqual(r.images.map((i) => i.role), ['parent', 'fabric', 'style-reference', 'outfit']);
  r = applyReferencePriority([mk('outfit')], null);
  assert.equal(r.galleryUsed, false);
});

test('modern brief retrieves modern reference, not senator; native unchanged', async () => {
  const env = fakeEnv();
  const senator = await createDesign(env, baseInput, { referenceBytes: img, id: 'd_sen' });
  assert.equal(senator.ok, true);
  await setDesignStatus(env, 'd_sen', 'approved');
  const suit = await createDesign(env, {
    ...baseInput, title: 'Ankara suit', styleTags: ['suit', 'double-breasted'],
    fabricTags: ['ankara'],
  }, { referenceBytes: img, id: 'd_suit' });
  assert.equal(suit.ok, true);
  await setDesignStatus(env, 'd_suit', 'approved');
  const modern = await matchReference(env, {
    outfitType: 'Suit', fabric: 'ankara', notes: 'double-breasted slim fit',
  });
  assert.equal(modern.design.id, 'd_suit');
  const native = await matchReference(env, { outfitType: 'Senator', fabric: 'ankara' });
  assert.equal(native.design.id, 'd_sen');
});
