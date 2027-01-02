import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const read = (f) => require('node:fs').readFileSync(f, 'utf8');
const { deriveFitLanguage } = require('../test-dist/src/services/studio/fitLanguage.js');
const {
  buildBriefFromJob, scrubBriefNotes, serializeBrief, parseBriefJson,
  FINE_TUNE_CHIPS, applyChipInstruction,
  canTransitionConceptStatus, nextConceptStatuses, applyConceptStatus,
  conceptStatusLabel, whatsappCaption, briefSummaryLine, colourRolesText, placementText, uniqueFabrics, COLOUR_SWATCHES,
} = require('../test-dist/src/services/studio/studioLogic.js');
const {
  StudioError, mapStudioHttpError, mapStudioFetchError,
} = require('../test-dist/src/services/studio/studioTypes.js');
const { normalizeWorkerUrl, isValidWorkerUrl } =
  require('../test-dist/src/services/studio/workerUrl.js');
const {
  BACKUP_FORMAT, BACKUP_VERSION, TABLE_COLUMNS,
  parseAndValidateBackup, collectPhotoUris, rewritePhotoUris,
} = require('../test-dist/src/services/backup/backupFormat.js');

const NOW = '2026-12-30T12:00:00.000Z';

function measurement(data, template = 'mens_senator') {
  return { id: 'm1', customerId: 'c1', template, data, createdAt: NOW, updatedAt: NOW };
}

function job(overrides = {}) {
  return {
    id: 'j1', customerId: 'c1', customerName: 'Adaeze Okafor',
    customerPhone: '08031234567', outfitType: 'Senator', style: 'Two-piece',
    fabric: 'Cashmere wool', deliveryDate: '2027-01-05', deliveryType: 'pickup',
    deliveryAddress: '14 Allen Avenue, Ikeja', price: 50000, deposit: 20000,
    balance: 30000, status: 'Sewing', notes: 'Call Adaeze on 08031234567 about buttons',
    createdAt: NOW, updatedAt: NOW, ...overrides,
  };
}

// ─── fitLanguage ──────────────────────────────────────────────────────────────

test('fit language describes proportions with no digits and no names', () => {
  const out = deriveFitLanguage([
    measurement({
      chest: '44', shoulder: '19.5', sleeveLength: '25', topLength: '34',
      trouserWaist: '36', hip: '42', trouserLength: '42',
    }),
  ], 'Senator');
  assert.match(out, /tapered waist/);
  assert.match(out, /broad shoulders/);
  assert.match(out, /long top/);
  assert.match(out, /full-length trousers/);
  assert.doesNotMatch(out, /\d/);
});

test('fit language handles gown keys, cm values and fractions', () => {
  const out = deriveFitLanguage([
    measurement(
      { bust: '91', waist: '71', hip: '97', shoulderWidth: '37', gownLength: '152' },
      'womens_gown'
    ),
  ], 'Gown');
  assert.match(out, /tapered waist/);
  assert.match(out, /narrow shoulders/);
  assert.match(out, /floor-length/);
  assert.doesNotMatch(out, /\d/);
  const fraction = deriveFitLanguage([
    measurement({ chest: '38', waist: '30', shoulder: '14 1/2' }, 'shirt'),
  ], 'Shirt');
  assert.match(fraction, /narrow shoulders/);
});

test('fit language is empty without usable measurements', () => {
  assert.equal(deriveFitLanguage(undefined, 'Suit'), '');
  assert.equal(deriveFitLanguage([], 'Suit'), '');
  assert.equal(deriveFitLanguage([measurement({ chest: 'big', waist: '' })], 'Suit'), '');
});

test('fit language covers straight/relaxed and cropped variants', () => {
  const out = deriveFitLanguage([
    measurement({ chest: '40', waist: '41', sleeveLength: '10', shirtLength: '25', trouserLength: '37' }, 'shirt'),
  ], 'Shirt');
  assert.match(out, /straight, relaxed/);
  assert.match(out, /short sleeves/);
  assert.match(out, /cropped/);
});

// ─── brief building / PII ─────────────────────────────────────────────────────

test('brief from job excludes name, phone and address, scrubs notes', () => {
  const brief = buildBriefFromJob(job(), [measurement({ chest: '42', trouserWaist: '34' })], {
    colour: 'deep emerald green', occasion: 'wedding guest', styleMode: 'luxury',
  });
  assert.equal(brief.outfitType, 'Senator');
  assert.equal(brief.fabric, 'Cashmere wool');
  assert.equal(brief.colour, 'deep emerald green');
  assert.equal(brief.styleMode, 'luxury');
  assert.match(brief.fitLanguage, /tapered/);
  const serialized = JSON.stringify(brief);
  assert.doesNotMatch(serialized, /Adaeze|Okafor|08031234567|Allen Avenue/);
  assert.match(brief.notes, /buttons/);
});

test('scrubBriefNotes removes long digit runs', () => {
  assert.equal(scrubBriefNotes('pay to 0123456789 please'), 'pay to please');
});

test('brief JSON round-trips and rejects junk', () => {
  const brief = { outfitType: 'Agbada', colour: 'white', styleMode: 'traditional' };
  assert.deepEqual(parseBriefJson(serializeBrief(brief)), brief);
  assert.equal(parseBriefJson(undefined), null);
  assert.equal(parseBriefJson('not json'), null);
  assert.equal(parseBriefJson('{"styleMode":"sparkly","colour":7}').styleMode, undefined);
});

// ─── fine-tune chips ──────────────────────────────────────────────────────────

test('fine-tune chips cover every category with unique ids', () => {
  const categories = new Set(FINE_TUNE_CHIPS.map((c) => c.category));
  for (const expected of ['neckline', 'sleeves', 'embroidery', 'colour', 'fabric', 'length', 'fit']) {
    assert.ok(categories.has(expected), `missing ${expected} chip`);
  }
  assert.equal(new Set(FINE_TUNE_CHIPS.map((c) => c.id)).size, FINE_TUNE_CHIPS.length);
  for (const chip of FINE_TUNE_CHIPS) assert.ok(chip.instruction.length > 10);
});

test('chip instructions fill values and demand them when required', () => {
  const colour = FINE_TUNE_CHIPS.find((c) => c.id === 'colour-swap');
  assert.match(applyChipInstruction(colour, 'wine red'), /wine red/);
  assert.throws(() => applyChipInstruction(colour), /needs a value/);
  const neckline = FINE_TUNE_CHIPS.find((c) => c.id === 'neckline-v');
  assert.match(applyChipInstruction(neckline), /V-neck/);
});

// ─── concept status ───────────────────────────────────────────────────────────

test('concept status transitions follow the customer-review flow', () => {
  assert.ok(canTransitionConceptStatus('draft', 'sent'));
  assert.ok(canTransitionConceptStatus('sent', 'approved'));
  assert.ok(canTransitionConceptStatus('sent', 'changes_requested'));
  assert.ok(canTransitionConceptStatus('changes_requested', 'draft'));
  assert.ok(!canTransitionConceptStatus('draft', 'changes_requested'));
  assert.ok(!canTransitionConceptStatus('approved', 'sent'));
  assert.deepEqual(nextConceptStatuses('draft'), ['sent', 'approved']);
  const concept = { id: 'x', prompt: 'p', images: [], createdAt: NOW };
  assert.equal(applyConceptStatus(concept, 'sent').status, 'sent');
  assert.throws(() => applyConceptStatus(concept, 'changes_requested'));
  assert.equal(conceptStatusLabel('changes_requested'), 'Changes requested');
});

// ─── WhatsApp caption ─────────────────────────────────────────────────────────

test('whatsapp caption greets, names the outfit and disclaims the sample', () => {
  const caption = whatsappCaption({ customerName: 'Adaeze Okafor', outfitType: 'Gown', shopName: 'Ada Stitches' });
  assert.match(caption, /Hello Adaeze!/);
  assert.match(caption, /your Gown/);
  assert.match(caption, /AI-generated sample/);
  assert.match(caption, /Ada Stitches/);
  assert.match(whatsappCaption(), /AI-generated sample/);
});

// ─── error mapping ────────────────────────────────────────────────────────────

test('worker error bodies map to typed StudioErrors', () => {
  const limit = mapStudioHttpError(429, {
    error: 'daily_limit', message: 'Allowance used up.', resetsAt: '2027-01-01T00:00:00.000Z',
  });
  assert.ok(limit instanceof StudioError);
  assert.equal(limit.kind, 'daily_limit');
  assert.equal(limit.message, 'Allowance used up.');
  assert.equal(limit.resetsAt, '2027-01-01T00:00:00.000Z');
  assert.equal(mapStudioHttpError(401, { error: 'unauthorized' }).kind, 'unauthorized');
  assert.equal(mapStudioHttpError(400, { error: 'validation' }).kind, 'validation');
  assert.equal(mapStudioHttpError(502, { error: 'provider_failure' }).kind, 'provider_failure');
});

test('error mapping falls back to HTTP status without a usable body', () => {
  assert.equal(mapStudioHttpError(403, null).kind, 'unauthorized');
  assert.equal(mapStudioHttpError(429, '<html>nope</html>').kind, 'daily_limit');
  assert.equal(mapStudioHttpError(422, {}).kind, 'validation');
  assert.equal(mapStudioHttpError(503, {}).kind, 'provider_failure');
  assert.equal(mapStudioHttpError(500, {}).kind, 'unknown');
  assert.ok(mapStudioHttpError(500, {}).message.length > 0);
});

test('fetch failures map to offline, timeouts say so', () => {
  assert.equal(mapStudioFetchError(new TypeError('Network request failed')).kind, 'offline');
  const abort = new Error('aborted');
  abort.name = 'AbortError';
  assert.match(mapStudioFetchError(abort).message, /too long/);
  const typed = new StudioError('validation', 'bad brief');
  assert.equal(mapStudioFetchError(typed), typed);
});

// ─── worker URL normalization ─────────────────────────────────────────────────

test('worker URL normalization trims, assumes https, strips trailing slash', () => {
  assert.equal(
    normalizeWorkerUrl('  https://tailor-studio.example.workers.dev/  '),
    'https://tailor-studio.example.workers.dev'
  );
  assert.equal(
    normalizeWorkerUrl('tailor-studio.example.workers.dev'),
    'https://tailor-studio.example.workers.dev'
  );
  assert.equal(normalizeWorkerUrl('https://example.com/studio/'), 'https://example.com/studio');
  assert.equal(normalizeWorkerUrl('http://localhost:8787/'), 'http://localhost:8787');
  assert.equal(normalizeWorkerUrl('http://127.0.0.1:8787'), 'http://127.0.0.1:8787');
});

test('worker URL normalization rejects unsafe or malformed input', () => {
  assert.equal(normalizeWorkerUrl('http://example.com'), null); // https required
  assert.equal(normalizeWorkerUrl(''), null);
  assert.equal(normalizeWorkerUrl(null), null);
  assert.equal(normalizeWorkerUrl(undefined), null);
  assert.equal(normalizeWorkerUrl('https://user:pass@example.com'), null);
  assert.equal(normalizeWorkerUrl('https://example.com/?token=abc'), null);
  assert.equal(normalizeWorkerUrl('not a url'), null);
  assert.ok(isValidWorkerUrl('https://example.workers.dev'));
  assert.ok(!isValidWorkerUrl('ftp://example.com'));
});

// ─── backup: studio concept images ────────────────────────────────────────────

const CONCEPT_URI = 'file:///data/user/0/com.tailorbook.app/files/studio/abc123.jpg';
const CONCEPT_URI_2 = 'file:///data/user/0/com.tailorbook.app/files/studio/def456.png';

function tablesWithConcept() {
  return {
    customers: [], measurements: [], jobs: [], notifications: [], settings: [],
    job_reminders: [], scratch_notes: [], job_images: [],
    studio_concepts: [{
      id: 'sc1', jobId: 'j1', customerId: 'c1', parentConceptId: null,
      prompt: 'emerald senator', outfitType: 'Senator', colorNotes: null,
      embroideryNotes: null, fabricNotes: null, styleMode: 'luxury', createdAt: NOW,
      status: 'sent', favourite: 1, colour: 'emerald', occasion: 'wedding',
      briefJson: '{"outfitType":"Senator"}', selectedImageId: 'img1',
      images: JSON.stringify([
        { id: 'img1', uri: CONCEPT_URI, prompt: 'p', provider: 'cloudflare-flux', createdAt: NOW },
        { id: 'img2', uri: CONCEPT_URI_2, prompt: 'p', provider: 'cloudflare-flux', createdAt: NOW },
        { id: 'img3', uri: 'https://example.com/remote.jpg', prompt: 'p', provider: 'mock-image', createdAt: NOW },
      ]),
    }],
  };
}

test('backup collects studio concept image URIs from the images JSON', () => {
  const uris = collectPhotoUris(tablesWithConcept());
  assert.ok(uris.includes(CONCEPT_URI));
  assert.ok(uris.includes(CONCEPT_URI_2));
  assert.ok(!uris.some((u) => u.startsWith('https://')));
});

test('backup rewrites studio concept image URIs, preserving other fields', () => {
  const tables = tablesWithConcept();
  const rewritten = rewritePhotoUris(tables, new Map([[CONCEPT_URI, 'file:///new/phone/studio/abc123.jpg']]));
  const images = JSON.parse(rewritten.studio_concepts[0].images);
  assert.equal(images[0].uri, 'file:///new/phone/studio/abc123.jpg');
  assert.equal(images[0].provider, 'cloudflare-flux');
  assert.equal(images[1].uri, CONCEPT_URI_2); // unmapped stays as-is
  // Input not mutated.
  assert.equal(JSON.parse(tables.studio_concepts[0].images)[0].uri, CONCEPT_URI);
});

test('backup whitelist includes pilot columns; old backups still validate', () => {
  for (const col of ['status', 'favourite', 'colour', 'occasion', 'briefJson', 'selectedImageId']) {
    assert.ok(TABLE_COLUMNS.studio_concepts.includes(col), `missing column ${col}`);
  }
  const oldBackup = {
    format: BACKUP_FORMAT, version: BACKUP_VERSION, exportedAt: NOW, appVersion: '1.0.2',
    tables: {
      customers: [], measurements: [], jobs: [], notifications: [], settings: [],
      job_reminders: [], scratch_notes: [], job_images: [],
      // Pre-pilot concept row: no status/favourite/colour/… columns at all.
      studio_concepts: [{
        id: 'sc-old', jobId: null, customerId: null, parentConceptId: null,
        prompt: 'old concept', images: '[]', outfitType: 'Suit', colorNotes: null,
        embroideryNotes: null, fabricNotes: null, styleMode: null, createdAt: NOW,
      }],
    },
    photos: [], missingPhotos: [],
  };
  const parsed = parseAndValidateBackup(JSON.stringify(oldBackup));
  assert.equal(parsed.tables.studio_concepts[0].id, 'sc-old');
  assert.equal(parsed.tables.studio_concepts[0].status, undefined);
});

test('brief summary line shows colour roles and placements', () => {
  assert.equal(briefSummaryLine({outfitType:'Senator',fabric:'ankara',colours:{main:'Deep green',accent:'Gold'},placements:[{zone:'Front chest',motif:'Embroidery',intensity:'bold'},{zone:'Cuffs',motif:'Embroidery',intensity:'balanced'}]}),
    'Senator · ankara · Deep green main, Gold accent · bold chest embroidery, balanced cuffs embroidery');
  assert.match(colourRolesText({main:'Wine',extra:'Cream'}), /Wine main/);
  assert.equal(placementText({zone:'Breast pocket',motif:'Stone work',intensity:'subtle'}),'subtle breast pocket stone work');
  assert.deepEqual(uniqueFabrics(['Lace','lace','Ankara',undefined,'']),['Lace','Ankara']);
  assert.ok(COLOUR_SWATCHES.some(c=>c.name==='Champagne gold'));
  const parsed=parseBriefJson(serializeBrief({outfitType:'Senator',colours:{main:'Deep green'},placements:[{zone:'Cuffs',motif:'Embroidery',intensity:'bold'}],entryMode:'free'}));
  assert.equal(parsed.entryMode,'free'); assert.equal(parsed.colours.main,'Deep green'); assert.equal(parsed.placements[0].zone,'Cuffs');
});

// ─── Studio chat (concept approved 2026-12-31) ───────────────────────────────
const {
  applyChatText, nextStage, optionsForStage, questionForStage,
  replayConversation, localSummary, threadKeyFor,
} = require('../test-dist/src/services/studio/studioChat.js');

test('chat: tapped options fold into brief, one question at a time', () => {
  let state = replayConversation(
    { outfitType: 'Senator', fabric: 'Ankara', entryMode: 'job' }, [], { fabricLocked: true }
  );
  assert.equal(nextStage(state, 'job'), 'style');
  state = applyChatText(state, 'Traditional', { fabricLocked: true });
  assert.equal(state.brief.styleMode, 'traditional');
  assert.equal(nextStage(state, 'job'), 'colour');
  state = applyChatText(state, 'Deep green with gold', { fabricLocked: true });
  assert.equal(state.brief.colours.main, 'Deep green');
  assert.equal(state.brief.colours.accent, 'Gold');
  assert.equal(nextStage(state, 'job'), 'detail');
  state = applyChatText(state, 'Chest embroidery', { fabricLocked: true });
  assert.equal(nextStage(state, 'job'), 'understanding');
  assert.equal(state.brief.placements[0].zone, 'Front chest');
  assert.equal(state.brief.fabric, 'Ankara', 'locked fabric survives conversation');
});

test('chat: full typed description skips answered questions', () => {
  const state = replayConversation({ entryMode: 'free' }, [
    'Modern agbada in aso-oke, royal blue with silver stone work for chest, long sleeves, for wedding',
  ]);
  assert.equal(state.brief.outfitType, 'Agbada');
  assert.equal(state.brief.fabric, 'Aso-oke');
  assert.equal(state.brief.colours.main, 'Royal blue');
  assert.equal(nextStage(state, 'free'), 'understanding');
  assert.match(localSummary(state.brief), /royal blue agbada/i);
});

test('chat: locked fabric cannot be overridden by words; PII scrubbed', () => {
  const state = replayConversation(
    { outfitType: 'Senator', fabric: 'Ankara', entryMode: 'job' },
    ['Use lace instead, call Tunde Bakare on 08031234567'],
    { fabricLocked: true, job: { customerName: 'Tunde Bakare', customerPhone: '08031234567' } }
  );
  assert.equal(state.brief.fabric, 'Ankara');
  assert.ok(!state.brief.notes.includes('Tunde'));
  assert.ok(!/\d{7,}/.test(state.brief.notes));
});

test('chat: collage is curated important options only', () => {
  for (const stage of ['outfit', 'style', 'colour', 'detail', 'understanding', 'samples']) {
    const options = optionsForStage(stage, 'free');
    assert.ok(options.length >= 3 && options.length <= 9, `${stage} collage stays small`);
  }
  assert.ok(optionsForStage('outfit', 'free').some((o) => o.action === 'add-fabric-photo'));
  assert.ok(optionsForStage('samples', 'job').some((o) => o.label === 'Longer sleeves'));
  assert.match(questionForStage('colour'), /Which colour/);
  assert.equal(threadKeyFor('j1'), 'job:j1');
  assert.equal(threadKeyFor(), 'free');
});

test('chat session rules: job persists, unsaved tinkering warns', () => {
  const { shouldWarnOnLeave, savedChatTitle, isTinkeringThread } =
    require('../test-dist/src/services/studio/studioChat.js');
  assert.equal(shouldWarnOnLeave({ entryMode: 'job', saved: false, tailorMessageCount: 5, sampleCount: 1 }), false);
  assert.equal(shouldWarnOnLeave({ entryMode: 'free', saved: true, tailorMessageCount: 5, sampleCount: 1 }), false);
  assert.equal(shouldWarnOnLeave({ entryMode: 'free', saved: false, tailorMessageCount: 0, sampleCount: 0 }), false);
  assert.equal(shouldWarnOnLeave({ entryMode: 'free', saved: false, tailorMessageCount: 1, sampleCount: 0 }), true);
  assert.equal(shouldWarnOnLeave({ entryMode: 'free', saved: false, tailorMessageCount: 0, sampleCount: 1 }), true);
  assert.equal(isTinkeringThread('free:abc'), true);
  assert.equal(isTinkeringThread('job:j1'), false);
  assert.equal(savedChatTitle([
    { role: 'tailor', kind: 'text', text: 'Traditional' },
    { role: 'ai', kind: 'understanding', text: 'Deep green senator, gold chest embroidery.' },
  ]), 'Deep green senator, gold chest embroidery');
  assert.equal(savedChatTitle([{ role: 'tailor', kind: 'text', text: 'Agbada for wedding' }]), 'Agbada for wedding');
});

test('studio chips ride above keyboard and join draft while typing', () => {
  const src = read('src/screens/tailorstudio/TailorStudioScreen.tsx');
  assert.match(src, /behavior=\{Platform\.OS === 'ios' \? 'padding' : 'height'\}/);
  assert.match(src, /keyboardShouldPersistTaps="handled"/);
  assert.match(src, /optionPill: \{[^}]*minHeight: 44/);
  assert.match(src, /hitSlop=\{\{ top: 6, bottom: 6/);
  assert.match(src, /if \(input\.trim\(\)\) \{[\s\S]*setInput/);
});

test('success secondary actions are compact fixed height', () => {
  const src = read('src/components/success/SuccessMoment.tsx');
  assert.match(src, /secondaryBtn: \{\s*height: 68/);
  assert.doesNotMatch(src, /secondaryBtn: \{[^}]*flexGrow/);
});

test('scratch pad opens blank, rest in options', () => {
  const src = read('src/screens/scratchpad/ScratchPadScreen.tsx');
  assert.match(src, /useState<ScratchNote \| null \| 'new'>\('new'\)/);
  assert.match(src, /label: 'All notes'/);
  assert.match(src, /label: 'Invoice'[\s\S]*openTemplate\('invoice'\)/);
});

test('studio option row swipes freely: no negative margin, nested scroll, paper-plane send', () => {
  const src = read('src/screens/tailorstudio/TailorStudioScreen.tsx');
  assert.doesNotMatch(src, /marginHorizontal: -ScreenLayout\.gutter/);
  assert.match(src, /nestedScrollEnabled/);
  assert.match(src, /directionalLockEnabled/);
  assert.match(src, /collage: \{[^}]*alignSelf: 'stretch'/);
  assert.match(src, /paddingRight: ScreenLayout\.gutter \+ Spacing\.sm/);
  assert.match(src, /optionPill: \{[^}]*flexShrink: 0/);
  assert.match(src, /name="paper-plane-outline" size=\{20\}/);
});

test('studio composer input has no inner border/outline rectangle', () => {
  const src = read('src/screens/tailorstudio/TailorStudioScreen.tsx');
  assert.match(src, /underlineColorAndroid="transparent"/);
  assert.match(src, /input: \{[^}]*borderWidth: 0/);
  assert.match(src, /outlineStyle: 'none'/);
  assert.match(src, /inputBar: \{[^}]*borderWidth: 1, borderColor: colors\.border/);
});
