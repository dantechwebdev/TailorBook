// Nigerian style glossary + prompt hardening for Tailor Studio.
//
// Image models default to Western silhouettes when a brief says e.g.
// "senator suit" (notch lapels, flap pockets, tie). This module translates
// the outfit types the app offers (Agbada, Senator, Suit, Shirt, Trouser,
// Gown, Kaftan, Skirt, Blouse, Other) and the Nigerian tailor/customer
// language that appears in style/fabric/notes fields into precise visual
// prompt fragments + negative constraints.
//
// Western exception (Reginald, 2026-12-31): Shirt, Trouser and Suit keep
// Western prompt language — Nigerian hardening is NOT forced on them. If the
// brief text explicitly says native/ankara/agbada/etc., that is honoured.
//
// Construction facts sourced 2026-12-31; see
// worker/docs/nigerian-styles-research.md for citations.

// ---------------------------------------------------------------------------
// Glossary entries: detected terms -> visual fragment (+ negatives)
// Patterns are word-boundary, case-insensitive, with spelling variants.
// ---------------------------------------------------------------------------

const GLOSSARY = [
  // --- Men's native styles -------------------------------------------------
  {
    key: 'agbada',
    patterns: [/\bagbada\b/i, /\bawosoke\b/i, /\bawotele\b/i],
    fragment:
      'Nigerian agbada three-piece ensemble: voluminous flowing wide-sleeved outer robe worn open over a long inner tunic top, with matching sokoto trousers below; rich embroidery concentrated around the neckline and chest panel; regal ceremonial drape with dramatic sleeve volume',
    negative: 'not a fitted jacket, no lapels, no tie, no Western suit',
  },
  {
    key: 'babariga',
    patterns: [/\bbabariga\b/i, /\bbabban\s*riga\b/i, /\bbabaringa\b/i],
    fragment:
      'Northern Nigerian babban riga: oversized flowing embroidered robe worn over a long kaftan tunic and trousers, dense hand-stitched embroidery at neck and chest',
    negative: 'no lapels, no tie, no Western suit',
  },
  {
    key: 'senator',
    patterns: [
      /\bsenator\b/i,
      /\bnative\s*(wear|style|outfit|dress)?\b/i,
      /\bup[-\s]and[-\s]down\b/i,
    ],
    fragment:
      'Nigerian senator native two-piece outfit: tailored elongated tunic top reaching mid-thigh to knee with a band/mandarin stand collar or clean round neck, concealed centre-front button placket, side slits at the hem, embroidery down the chest placket, worn over matching straight tapered trousers cut from the same fabric',
    negative:
      'NOT a Western suit: no notch or peak lapels, no open jacket front, no shirt-and-tie, no flap pockets, no blazer',
  },
  {
    key: 'kaftan',
    patterns: [/\bkaftan\b/i, /\bcaftan\b/i],
    fragment:
      'Nigerian kaftan: long loose flowing tunic robe, knee to ankle length, round or mandarin neck, side slits, embroidery at neckline and chest, worn over matching trousers',
    negative: 'no lapels, no tie, not a fitted Western jacket',
  },
  {
    key: 'danshiki',
    patterns: [/\bdanshiki\b/i, /\bdashiki\b/i, /\bdansiki\b/i, /\bdan\s*ciki\b/i],
    fragment:
      'danshiki/dashiki loose pullover tunic, hip to knee length, ornate embroidered V-shaped or round neckline with matching embroidery at the cuffs, bold printed cotton',
    negative: 'no lapels, no collar-and-tie',
  },
  {
    key: 'isiagu',
    patterns: [/\bisi\s*-?\s*agu\b/i, /\bisiagu\b/i, /\bchieftaincy\b/i],
    fragment:
      'Igbo isiagu top: pullover tunic in fabric printed with repeated lion-head motifs, gold buttons down the front, breast pocket, worn with plain trousers; prestigious ceremonial Igbo attire',
    negative: 'no lapels, no tie',
  },
  {
    key: 'buba-sokoto',
    patterns: [/\bsokoto\b/i, /\bbuba\s*(and|&|\+)\s*sokoto\b/i],
    fragment:
      'buba and sokoto: loose long-sleeved round-neck tunic top over drawstring sokoto trousers tapering to the ankle',
    negative: 'no lapels, no tie',
  },
  {
    key: 'jalabiya',
    patterns: [/\bjalabiya\b/i, /\bjallabiya\b/i, /\bjalabia\b/i],
    fragment:
      'jalabiya: long flowing ankle-length robe tunic with embroidered neckline, northern Nigerian style',
    negative: 'no lapels, no tie',
  },
  {
    key: 'fila',
    patterns: [/\bfila\b/i, /\bgobi\b/i, /\babeti\s*aja\b/i, /\bhula\b/i],
    fragment:
      'matching fila traditional cap shown as a styled accessory beside the garment, not worn by a person',
    negative: 'no head, no person wearing the cap',
  },
  {
    key: 'okpu-agu',
    patterns: [/\bokpu\s*agu\b/i, /\bred\s*cap\b/i, /\bcoral\s*beads?\b/i],
    fragment:
      'Igbo red cap (okpu agu) and coral beads shown as styled accessories beside the garment, not worn by a person',
    negative: 'no head, no person',
  },

  // --- Women's styles ------------------------------------------------------
  {
    key: 'iro-buba',
    patterns: [
      /\biro\s*(and|&|\+)?\s*buba\b/i,
      /\bbuba\s*(and|&|\+)\s*(iro|wrapper)\b/i,
      /\bwrapper\s*(and|&|\+)\s*blouse\b/i,
    ],
    fragment:
      'Yoruba iro and buba ensemble: shaped lined blouse with sculpted sleeves worn with a neatly wrapped ankle-length wrapper skirt (iro) in matching fabric, elegant ceremonial drape',
    negative: 'not a one-piece Western dress',
  },
  {
    key: 'gele',
    patterns: [/\bgele\b/i, /\bhead\s*tie\b/i, /\bheadtie\b/i, /\bauto\s*gele\b/i],
    fragment:
      'gele headtie in stiff matching fabric tied with height, pleats and symmetry, shown as a styled accessory beside the garment, not worn by a person',
    negative: 'no head, no face, no person wearing the gele',
  },
  {
    key: 'aso-ebi',
    patterns: [/\baso\s*-?\s*ebi\b/i, /\basoebi\b/i, /\bowambe\b/i],
    fragment:
      'Nigerian aso ebi celebration outfit in rich occasion fabric with elaborate tailoring, dramatic sleeves and hand-beaded embellishment, owambe party elegance',
    negative: '',
  },
  {
    key: 'boubou',
    patterns: [/\bboubou\b/i, /\bbubu\b/i, /\bfree\s*(size|gown|dress)\b/i],
    fragment:
      'boubou/bubu: free-flowing floor-length gown with wide flowing sleeves, embroidered neckline, relaxed elegant drape',
    negative: 'not bodycon, not a fitted Western evening dress',
  },
  {
    key: 'peplum',
    patterns: [/\bpeplum\b/i],
    fragment:
      'structured peplum blouse with a flared waist frill defining the waist, worn with a fitted pencil or trumpet skirt/wrapper',
    negative: '',
  },
  {
    key: 'mermaid',
    patterns: [/\bmermaid\b/i, /\bfishtail\b/i, /\btrumpet\s*(gown|dress|skirt)?\b/i],
    fragment:
      'mermaid/trumpet gown fitted through bodice and hips, flaring dramatically from the knee to the floor',
    negative: '',
  },
  {
    key: 'a-line',
    patterns: [/\ba[-\s]line\b/i],
    fragment: 'A-line silhouette, fitted bodice flowing into a wide flared skirt',
    negative: '',
  },
  {
    key: 'princess-cut',
    patterns: [/\bprincess\s*cut\b/i],
    fragment:
      'princess-cut bodice with shaped vertical seams sculpting the waist',
    negative: '',
  },
  {
    key: 'corset',
    patterns: [/\bcorset\b/i, /\bbustier\b/i],
    fragment:
      'structured corset/bustier bodice with boning and a sculpted snatched waist',
    negative: '',
  },
  {
    key: 'off-shoulder',
    patterns: [/\boff[-\s]shoulder\b/i, /\bone[-\s]shoulder\b/i],
    fragment: 'off-shoulder neckline baring the shoulders with structured bodice support',
    negative: '',
  },
  {
    key: 'puff-sleeve',
    patterns: [
      /\bpuff\s*sleeves?\b/i,
      /\bleg[-\s]of[-\s]mutton\b/i,
      /\bbishop\s*sleeves?\b/i,
    ],
    fragment: 'dramatic puff / leg-of-mutton sleeves with volume at the shoulder',
    negative: '',
  },

  // --- Fabrics -------------------------------------------------------------
  {
    key: 'aso-oke',
    patterns: [/\baso\s*-?\s*oke\b/i, /\basooke\b/i, /\baso\s*ofi\b/i],
    fragment:
      'aso-oke handwoven strip cloth with visible woven strip seams and rich ceremonial sheen',
    negative: '',
  },
  {
    key: 'ankara',
    patterns: [/\bankara\b/i, /\bwax\s*print\b/i, /\bafrican\s*print\b/i],
    fragment:
      'bold Ankara African wax-print cotton with large vibrant geometric motifs and crisp print edges',
    negative: '',
  },
  {
    key: 'lace',
    patterns: [
      /\b(cord|french|guipure|sequin|beaded|dry|wet|chantilly)?\s*lace\b/i,
    ],
    fragment:
      'rich Nigerian occasion lace with raised corded floral embroidery, sequin/bead embellishment and a lined bodice',
    negative: '',
  },
  {
    key: 'adire',
    patterns: [/\badire\b/i, /\bkampala\b/i],
    fragment: 'adire indigo resist-dyed cotton with hand-dyed tie-dye patterning',
    negative: '',
  },
  {
    key: 'george',
    patterns: [/\bgeorge\s*(fabric|wrapper|lace)?\b/i],
    fragment: 'George fabric with ornate woven/embroidered ceremonial patterning',
    negative: '',
  },
  {
    key: 'guinea-brocade',
    patterns: [/\bguinea\b/i, /\bbrocade\b/i, /\bdamask\b/i, /\bjacquard\b/i],
    fragment:
      'guinea/brocade fabric with subtle woven sheen pattern holding a crisp tailored fold',
    negative: '',
  },
  {
    key: 'senator-material',
    patterns: [
      /\bsenator\s*material\b/i,
      /\bcashmere\b/i,
      /\bitalian\s*(wool|material)\b/i,
    ],
    fragment:
      'plain matte suiting-weight senator material (cashmere-feel blend) in a solid colour holding a clean crease',
    negative: '',
  },
  {
    key: 'crepe-chiffon',
    patterns: [/\bcrepe\b/i, /\bchiffon\b/i, /\borganza\b/i, /\btulle\b/i],
    fragment: 'soft flowing crepe/chiffon/organza drape with light sheer layers where styled',
    negative: '',
  },
  {
    key: 'satin-velvet-sequin',
    patterns: [/\bsatin\b/i, /\bvelvet\b/i, /\bsequins?\b/i],
    fragment: 'luxurious satin/velvet/sequinned surface with rich light reflection',
    negative: '',
  },

  // --- Tailor language / construction details ------------------------------
  {
    key: 'complete-set',
    patterns: [/\bcomplete\b/i, /\bfull\s*set\b/i, /\btop\s*(and|&|\+)\s*trousers?\b/i],
    fragment: 'complete matching set: top and trousers/skirt cut from the same fabric, shown together as one outfit',
    negative: '',
  },
  {
    key: 'chinese-collar',
    patterns: [/\bchinese\s*collar\b/i, /\bmandarin\s*collar\b/i, /\bband\s*collar\b/i, /\bstand\s*collar\b/i],
    fragment: 'short upright mandarin/Chinese band collar that does not fold over',
    negative: 'no folded shirt collar, no lapels',
  },
  {
    key: 'round-neck',
    patterns: [/\bround\s*neck\b/i],
    fragment: 'clean round neckline with concealed placket',
    negative: '',
  },
  {
    key: 'v-neck',
    patterns: [/\bv[-\s]?neck\b/i],
    fragment: 'V-shaped neckline, embroidered where styled',
    negative: '',
  },
  {
    key: 'embroidery',
    patterns: [/\bembroidery\b/i, /\bembroidered\b/i, /\bmonogram\b/i],
    fragment: 'visible raised thread embroidery design at the chest/neckline and cuffs',
    negative: '',
  },
  {
    key: 'stone-beading',
    patterns: [/\bstone\s*work\b/i, /\bbeading\b/i, /\bbeaded\b/i, /\bcrystals?\b/i],
    fragment: 'hand-applied stone work and beading embellishment catching the light',
    negative: '',
  },
  {
    key: 'long-sleeve',
    patterns: [/\blong\s*sleeves?\b/i, /\bfull\s*sleeves?\b/i],
    fragment: 'full long sleeves to the wrist',
    negative: '',
  },
  {
    key: 'short-sleeve',
    patterns: [/\bshort\s*sleeves?\b/i, /\bhalf\s*sleeves?\b/i, /\bthree[-\s]quarter\s*sleeves?\b/i],
    fragment: 'short sleeves ending above the elbow',
    negative: '',
  },
  {
    key: 'slit-flare',
    patterns: [/\bslit\b/i, /\bflare\b/i, /\bflared\b/i],
    fragment: 'side slit / flared hem detail as styled, clean finished edges',
    negative: '',
  },
  {
    key: 'straight-pencil',
    patterns: [/\bstraight\s*cut\b/i, /\bpencil\b/i],
    fragment: 'straight pencil cut, clean narrow silhouette',
    negative: '',
  },
  {
    key: 'zip-back',
    patterns: [/\bzip\s*(at\s*)?(the\s*)?back\b/i, /\bback\s*zip\b/i],
    fragment: 'concealed back zip closure, clean uninterrupted front',
    negative: '',
  },
  {
    key: 'lining',
    patterns: [/\blining\b/i, /\blined\b/i],
    fragment: 'fully lined structured garment with clean finished interior edges',
    negative: '',
  },
];

// Outfit-type primaries (app OUTFIT_TYPES). Western types get Western
// language and no forced Nigerian hardening.
const OUTFIT_PRIMARIES = {
  agbada: 'agbada',
  senator: 'senator',
  kaftan: 'kaftan',
};

const WESTERN_OUTFITS = {
  suit: 'Western tailored two-piece suit: structured jacket with notch lapels worn over a dress shirt, matching tailored trousers',
  shirt: 'Western tailored shirt with folded collar, button front and cuffs',
  trouser: 'Western tailored trousers with waistband, crease and tapered leg',
  trousers: 'Western tailored trousers with waistband, crease and tapered leg',
};

// Gown/Skirt/Blouse: Nigerian occasion styling only when the brief text
// signals it (ankara/lace/aso-ebi/gele/iro/peplum/...); otherwise neutral.
const OCCASION_SIGNAL_KEYS = new Set([
  'ankara', 'lace', 'aso-oke', 'aso-ebi', 'gele', 'iro-buba', 'peplum',
  'boubou', 'adire', 'george', 'stone-beading',
]);

const NEUTRAL_PRIMARIES = {
  gown: 'elegant full-length gown with structured bodice and flowing skirt',
  skirt: 'tailored skirt with defined waistband and clean hem',
  blouse: 'tailored blouse with shaped bodice and finished sleeves',
};

const NIGERIAN_GOWN =
  'Nigerian occasion gown: structured shaped bodice, rich celebration fabric, dramatic sleeves, floor-length skirt with elegant drape';

function normalizeOutfitType(outfitType) {
  return String(outfitType || '').trim().toLowerCase();
}

/**
 * Detect glossary entries in free text. Returns entries in glossary order,
 * de-duplicated by key.
 */
export function detectNigerianTerms(text) {
  const haystack = String(text || '');
  if (!haystack.trim()) return [];
  return GLOSSARY.filter((entry) =>
    entry.patterns.some((pattern) => pattern.test(haystack)),
  );
}

/**
 * Build Nigerian prompt hardening for a brief.
 * brief: { outfitType, style, fabric, colour, occasion, styleMode,
 *          fitLanguage, notes }
 * extraText: e.g. editInstruction, also scanned for terms.
 * Returns { fragments: string[], negatives: string[], keys: string[],
 *           western: boolean }
 */
export function nigerianPromptHardening(brief = {}, extraText = '') {
  const outfit = normalizeOutfitType(brief.outfitType);
  const briefText = [
    brief.style, brief.fabric, brief.colour, brief.occasion,
    brief.styleMode, brief.fitLanguage, brief.notes, extraText,
  ]
    .filter((v) => typeof v === 'string')
    .join(' ');
  // outfitType text itself can carry terms ("Senator", "Agbada complete").
  const detected = detectNigerianTerms(`${brief.outfitType || ''} ${briefText}`);
  const detectedKeys = new Set(detected.map((e) => e.key));

  const fragments = [];
  const negatives = [];
  const usedKeys = [];
  const pushEntry = (entry) => {
    if (!entry || usedKeys.includes(entry.key)) return;
    usedKeys.push(entry.key);
    fragments.push(entry.fragment);
    if (entry.negative) negatives.push(entry.negative);
  };
  const byKey = (key) => GLOSSARY.find((e) => e.key === key);

  const isWesternOutfit = Object.hasOwn(WESTERN_OUTFITS, outfit);
  // Explicit Nigerian signal in the brief text overrides the Western
  // exception (e.g. Suit + "ankara native" is honoured as native).
  const explicitNigerian = detected.some((e) =>
    ['agbada', 'senator', 'kaftan', 'danshiki', 'isiagu', 'babariga',
     'iro-buba', 'gele', 'aso-ebi', 'ankara', 'aso-oke', 'boubou'].includes(e.key),
  );

  if (isWesternOutfit && !explicitNigerian) {
    fragments.push(WESTERN_OUTFITS[outfit]);
    // Still honour neutral construction language (sleeves, slit, zip...).
    for (const entry of detected) {
      if (['long-sleeve', 'short-sleeve', 'slit-flare', 'straight-pencil',
           'zip-back', 'lining', 'v-neck', 'round-neck'].includes(entry.key)) {
        pushEntry(entry);
      }
    }
    return { fragments, negatives, keys: usedKeys, western: true };
  }

  // Primary garment fragment.
  if (OUTFIT_PRIMARIES[outfit]) {
    pushEntry(byKey(OUTFIT_PRIMARIES[outfit]));
  } else if (NEUTRAL_PRIMARIES[outfit]) {
    const occasionStyled = [...detectedKeys].some((k) =>
      OCCASION_SIGNAL_KEYS.has(k),
    );
    fragments.push(
      outfit === 'gown' && occasionStyled
        ? NIGERIAN_GOWN
        : NEUTRAL_PRIMARIES[outfit],
    );
    usedKeys.push(`outfit:${outfit}`);
  } else if (isWesternOutfit && explicitNigerian) {
    // Western outfit type but Nigerian brief: let detected terms lead.
  }

  // Detected terms, capped so the prompt stays sane for the model.
  const MAX_TERM_FRAGMENTS = 7;
  let termCount = 0;
  for (const entry of detected) {
    if (usedKeys.includes(entry.key)) continue;
    if (termCount >= MAX_TERM_FRAGMENTS) break;
    pushEntry(entry);
    termCount += 1;
  }

  return { fragments, negatives, keys: usedKeys, western: false };
}

export const __glossaryKeys = GLOSSARY.map((e) => e.key);
