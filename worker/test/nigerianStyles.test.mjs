import assert from 'node:assert/strict';
import test from 'node:test';

import { buildPrompt } from '../src/index.js';
import {
  detectNigerianTerms,
  nigerianPromptHardening,
} from '../src/nigerianStyles.js';

const keys = (brief, extra) => nigerianPromptHardening(brief, extra).keys;

test('senator outfit gets native construction + no-lapels negative', () => {
  const prompt = buildPrompt({
    outfitType: 'Senator',
    fabric: 'ankara cotton',
    colour: 'deep green and gold',
    notes: 'embroidery on chest panel',
  });
  assert.match(prompt, /Nigerian senator native two-piece/);
  assert.match(prompt, /band\/mandarin stand collar/);
  assert.match(prompt, /matching straight tapered trousers/);
  assert.match(prompt, /NOT a Western suit: no notch or peak lapels/);
  assert.match(prompt, /no flap pockets/);
  assert.match(prompt, /Ankara African wax-print/);
});

test('agbada outfit gets three-piece robe construction', () => {
  const prompt = buildPrompt({
    outfitType: 'Agbada',
    fabric: 'aso-oke',
    occasion: 'wedding',
    notes: 'complete with fila',
  });
  assert.match(prompt, /agbada three-piece ensemble/);
  assert.match(prompt, /wide-sleeved outer robe/);
  assert.match(prompt, /sokoto trousers/);
  assert.match(prompt, /aso-oke handwoven strip cloth/);
  assert.match(prompt, /fila traditional cap shown as a styled accessory/);
  assert.match(prompt, /no head, no person wearing the cap/);
});

test('kaftan outfit gets long tunic construction', () => {
  const prompt = buildPrompt({ outfitType: 'Kaftan', fabric: 'guinea brocade' });
  assert.match(prompt, /Nigerian kaftan: long loose flowing tunic/);
  assert.match(prompt, /guinea\/brocade/);
});

test('western exception: Suit/Shirt/Trouser keep Western language', () => {
  for (const outfitType of ['Suit', 'Shirt', 'Trouser']) {
    const h = nigerianPromptHardening({ outfitType, colour: 'navy' });
    assert.equal(h.western, true, outfitType);
    assert.match(h.fragments.join(' '), /modern tailored/);
    assert.doesNotMatch(h.fragments.join(' '), /Nigerian senator|agbada/);
  }
  const prompt = buildPrompt({ outfitType: 'Suit', colour: 'navy' });
  assert.match(prompt, /notch lapels/);
  assert.doesNotMatch(prompt, /NOT a Western suit/);
});

test('western outfit with explicit Nigerian brief is honoured as native', () => {
  const h = nigerianPromptHardening({
    outfitType: 'Suit',
    style: 'senator native style',
    fabric: 'ankara',
  });
  assert.equal(h.western, false);
  assert.match(h.fragments.join(' '), /Nigerian senator native/);
});

test('gown: Nigerian occasion styling only with occasion signals', () => {
  const plain = nigerianPromptHardening({ outfitType: 'Gown', colour: 'red' });
  assert.match(plain.fragments.join(' '), /elegant full-length gown/);
  assert.doesNotMatch(plain.fragments.join(' '), /Nigerian occasion gown/);

  const occasion = buildPrompt({
    outfitType: 'Gown',
    fabric: 'cord lace',
    notes: 'aso ebi, mermaid, gele, stone work',
  });
  assert.match(occasion, /Nigerian occasion gown/);
  assert.match(occasion, /mermaid\/trumpet gown/);
  assert.match(occasion, /gele headtie/);
  assert.match(occasion, /stone work and beading/);
});

test('skirt/blouse neutral primaries + term detection', () => {
  assert.match(
    nigerianPromptHardening({ outfitType: 'Skirt' }).fragments.join(' '),
    /tailored skirt/,
  );
  const blouse = buildPrompt({
    outfitType: 'Blouse',
    notes: 'peplum with puff sleeve, zip at back',
  });
  assert.match(blouse, /peplum blouse/);
  assert.match(blouse, /puff \/ leg-of-mutton sleeves/);
  assert.match(blouse, /concealed back zip/);
});

test('Other/unknown outfit uses glossary detection only', () => {
  const prompt = buildPrompt({
    outfitType: 'Other',
    style: 'isi agu top with gold buttons',
  });
  assert.match(prompt, /Igbo isiagu top/);
  assert.match(prompt, /lion-head motifs/);
});

test('synonyms and spelling variants detected', () => {
  const cases = [
    ['danshiki top', 'danshiki'],
    ['dashiki shirt', 'danshiki'],
    ['aso oke fabric', 'aso-oke'],
    ['asooke', 'aso-oke'],
    ['isi agu', 'isiagu'],
    ['isi-agu', 'isiagu'],
    ['iro and buba', 'iro-buba'],
    ['buba and wrapper', 'iro-buba'],
    ['auto gele', 'gele'],
    ['babban riga', 'babariga'],
    ['bubu gown', 'boubou'],
    ['chinese collar', 'chinese-collar'],
    ['top and trouser complete', 'complete-set'],
    ['senator material cashmere', 'senator-material'],
  ];
  for (const [text, key] of cases) {
    const found = detectNigerianTerms(text).map((e) => e.key);
    assert.ok(found.includes(key), `${text} -> ${key} (got ${found})`);
  }
});

test('no false positives inside other words', () => {
  const found = detectNigerianTerms(
    'suitable pursuit of a comfortable result, geless finish',
  ).map((e) => e.key);
  assert.ok(!found.includes('senator'));
  assert.ok(!found.includes('gele'));
  assert.deepEqual(detectNigerianTerms(''), []);
  assert.deepEqual(detectNigerianTerms('plain navy cotton').map((e) => e.key), ['cotton']);
});

test('tailor language in notes is translated', () => {
  const prompt = buildPrompt({
    outfitType: 'Senator',
    notes: 'long sleeve, round neck, straight cut, embroidery design',
  });
  assert.match(prompt, /full long sleeves/);
  assert.match(prompt, /clean round neckline/);
  assert.match(prompt, /straight pencil cut/);
  assert.match(prompt, /raised thread embroidery/);
});

test('iteration prompt inherits hardening (no Western drift)', () => {
  const prompt = buildPrompt(
    { outfitType: 'Senator', fabric: 'ankara' },
    { editInstruction: 'make sleeves longer', hasParentImage: true },
  );
  assert.match(prompt, /Edit the reference design sample/);
  assert.match(prompt, /Nigerian senator native two-piece/);
  assert.match(prompt, /NOT a Western suit/);
});

test('presentation: true ghost mannequin, no body parts', () => {
  const prompt = buildPrompt({ outfitType: 'Agbada' });
  assert.match(prompt, /invisible ghost mannequin/);
  assert.match(prompt, /no head, no face, no neck, no arms, no hands/);
  assert.match(prompt, /no visible mannequin parts/);
  assert.match(prompt, /complete garment fully visible/);
});

test('prompt length stays sane with a maximal brief', () => {
  const prompt = buildPrompt({
    outfitType: 'Gown',
    style: 'aso ebi peplum mermaid corset off-shoulder puff sleeve princess cut a-line',
    fabric: 'cord lace sequin organza tulle satin velvet',
    colour: 'wine and gold',
    occasion: 'owambe wedding',
    notes: 'gele stone work beading embroidery lining zip at back slit flare complete',
  });
  assert.ok(prompt.length < 2600, `prompt ${prompt.length} chars`);
});

test('modern designer wear is first-class; hybrids keep fabric + modern cut', () => {
  const suit = nigerianPromptHardening({
    outfitType: 'Suit', fabric: 'ankara',
    notes: 'double-breasted slim fit peak lapel wedding',
  });
  assert.equal(suit.western, true);
  assert.match(suit.fragments.join(' '), /modern tailored suit/);
  assert.match(suit.fragments.join(' '), /double-breasted/);
  assert.match(suit.fragments.join(' '), /Ankara African wax-print/);
  assert.doesNotMatch(suit.fragments.join(' '), /senator native/);
  const jumpsuit = nigerianPromptHardening({
    outfitType: 'Other', notes: 'women jumpsuit co-ord corporate palazzo',
  });
  assert.equal(jumpsuit.modern, true);
  assert.match(jumpsuit.fragments.join(' '), /modern jumpsuit/);
  const senatorSuit = nigerianPromptHardening({
    outfitType: 'Senator', notes: 'senator suit complete up and down',
  });
  assert.equal(senatorSuit.western, false);
  assert.doesNotMatch(senatorSuit.fragments.join(' '), /modern tailored suit/);
});

test('buildPrompt honours colour roles and placements', () => {
  const prompt = buildPrompt({ outfitType:'Senator', fabric:'ankara', colours:{main:'Deep green',accent:'Gold'}, placements:[{zone:'Front chest',motif:'Embroidery',intensity:'bold'},{zone:'Cuffs',motif:'Embroidery',intensity:'balanced'}] });
  assert.match(prompt, /Deep green as the main colour/);
  assert.match(prompt, /Gold as the accent colour/);
  assert.match(prompt, /bold embroidered design across the front chest/);
  assert.match(prompt, /both cuffs/);
});
