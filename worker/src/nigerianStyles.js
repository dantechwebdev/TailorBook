// Nigerian style glossary + prompt hardening for Tailor Studio.
//
// Image models default to Western silhouettes when a brief says e.g.
// "senator suit" (notch lapels, flap pockets, tie). This module translates
// the outfit types the app offers (Agbada, Senator, Suit, Shirt, Trouser,
// Gown, Kaftan, Skirt, Blouse, Other) and the Nigerian tailor/customer
// language that appears in style/fabric/notes fields into precise visual
// prompt fragments + negative constraints.
//
// Western/modern wear is first-class alongside native (Reginald,
// 2026-12-31): Suit/Shirt/Trouser and modern designer styles (blazer,
// tuxedo, jumpsuit, co-ord, corporate, streetwear...) get modern
// construction language + modern gallery references. Nigerian fabric in a
// modern brief is honoured as a hybrid (ankara suit = modern suit cut in
// ankara fabric); explicit native garment language (senator/agbada/...)
// still leads when the brief asks for native wear.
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
  // --- Modern / Western designer wear -------------------------------------
  // First-class alongside native wear (Reginald, 2026-12-31): the gallery
  // and prompts feed modern designers as well as native tailors.
  {
    key: 'tuxedo',
    patterns: [/\btuxedo\b/i, /\btux\b/i, /\bblack\s*tie\b/i],
    fragment: 'modern tuxedo: structured dinner jacket with satin shawl or peak lapels, satin stripe down the trouser leg, bow tie styling, formal evening tailoring',
    negative: '',
  },
  {
    key: 'suit',
    patterns: [/\bsuits?\b/i, /\btwo[-\s]piece\s*suit\b/i, /\bthree[-\s]piece\b/i],
    fragment: 'modern tailored suit: structured jacket with defined shoulders and notch lapels worn over a dress shirt, matching tailored trousers with a clean crease, sharp designer fit',
    negative: '',
  },
  {
    key: 'double-breasted',
    patterns: [/\bdouble[-\s]breasted\b/i],
    fragment: 'double-breasted jacket front with two columns of buttons and wide peak lapels, overlapping closed front',
    negative: '',
  },
  {
    key: 'single-breasted',
    patterns: [/\bsingle[-\s]breasted\b/i],
    fragment: 'single-breasted jacket front with notch lapels and a clean button stance',
    negative: '',
  },
  {
    key: 'blazer',
    patterns: [/\bblazers?\b/i, /\bsports?\s*coat\b/i],
    fragment: 'modern blazer: tailored single jacket with lapels and patch or flap pockets, worn as a separate over shirt and trousers',
    negative: '',
  },
  {
    key: 'shirt',
    patterns: [/\bshirts?\b/i, /\bdress\s*shirt\b/i, /\boxford\s*shirt\b/i],
    fragment: 'modern tailored shirt with folded point collar, button front, buttoned cuffs and a clean tucked silhouette',
    negative: '',
  },
  {
    key: 'trousers',
    patterns: [/\btrousers?\b/i, /\bpants\b/i, /\bslacks\b/i],
    fragment: 'modern tailored trousers with waistband, front crease and tapered leg',
    negative: '',
  },
  {
    key: 'chino',
    patterns: [/\bchinos?\b/i, /\bkhakis?\b/i],
    fragment: 'chino trousers in cotton twill, flat front, tapered leg, smart-casual designer finish',
    negative: '',
  },
  {
    key: 'cargo',
    patterns: [/\bcargo\s*(pants|trousers)?\b/i],
    fragment: 'cargo trousers with large side patch pockets, relaxed tapered leg, streetwear utility styling',
    negative: '',
  },
  {
    key: 'palazzo',
    patterns: [/\bpalazzo\b/i],
    fragment: 'palazzo trousers: very wide flowing legs from a fitted high waist, elegant drape to the floor',
    negative: '',
  },
  {
    key: 'wide-leg',
    patterns: [/\bwide[-\s]leg\b/i, /\bflare[-\s]leg\b/i, /\bbell[-\s]bottom\b/i],
    fragment: 'wide-leg trousers with volume through the leg and a clean high waist',
    negative: '',
  },
  {
    key: 'evening-gown',
    patterns: [/\bevening\s*(gown|dress)\b/i, /\bred[-\s]carpet\b/i, /\bball\s*gown\b/i],
    fragment: 'modern evening gown: sculpted bodice, floor-length flowing or fitted skirt, red-carpet designer elegance',
    negative: '',
  },
  {
    key: 'cocktail-dress',
    patterns: [/\bcocktail\s*dress\b/i, /\bmini\s*dress\b/i, /\bmidi\s*dress\b/i],
    fragment: 'modern cocktail dress: fitted bodice, defined waist, knee to midi length skirt, party designer styling',
    negative: '',
  },
  {
    key: 'bodycon',
    patterns: [/\bbodycon\b/i, /\bbody[-\s]hugging\b/i],
    fragment: 'bodycon silhouette hugging the figure with stretch structured fabric and clean seams',
    negative: '',
  },
  {
    key: 'jumpsuit',
    patterns: [/\bjumpsuits?\b/i, /\bplaysuits?\b/i, /\brompers?\b/i],
    fragment: 'modern jumpsuit: one-piece with fitted bodice, defined waist and full-length tailored or wide legs',
    negative: '',
  },
  {
    key: 'co-ord',
    patterns: [/\bco[-\s]?ord\b/i, /\btwo[-\s]piece\s*set\b/i, /\bmatching\s*set\b/i],
    fragment: 'modern co-ord two-piece set: matching top and bottom in the same fabric styled as one designer outfit',
    negative: '',
  },
  {
    key: 'corporate',
    patterns: [/\bcorporate\b/i, /\boffice\s*wear\b/i, /\bwork\s*wear\b/i, /\bbusiness\s*(casual|formal)\b/i],
    fragment: 'corporate office wear: sharp tailored separates, structured blazer or shirt with tailored trousers or pencil skirt, professional designer finish',
    negative: '',
  },
  {
    key: 'streetwear',
    patterns: [/\bstreetwear\b/i, /\bstreet\s*style\b/i, /\bhoodie\b/i, /\boversized\b/i],
    fragment: 'modern streetwear styling: relaxed oversized proportions, layered casual designer pieces, clean sneakers-ready silhouette',
    negative: '',
  },
  {
    key: 'jacket',
    patterns: [/\bjackets?\b/i, /\bbomber\b/i, /\bdenim\s*jacket\b/i],
    fragment: 'modern jacket with structured shoulders, front closure and tailored designer finish',
    negative: '',
  },
  {
    key: 'coat',
    patterns: [/\bcoats?\b/i, /\bovercoat\b/i, /\btrench\b/i],
    fragment: 'modern long coat with lapels, belted or buttoned front, floor-skimming tailored drape',
    negative: '',
  },
  {
    key: 'modern-skirt',
    patterns: [/\bmini\s*skirt\b/i, /\bmidi\s*skirt\b/i, /\bpleated\s*skirt\b/i, /\bdenim\s*skirt\b/i],
    fragment: 'modern skirt with defined waistband, clean designer hemline and styled drape',
    negative: '',
  },
  {
    key: 'modern-blouse',
    patterns: [/\bsilk\s*blouse\b/i, /\bchiffon\s*blouse\b/i, /\bbow\s*blouse\b/i],
    fragment: 'modern blouse in soft flowing fabric with elegant neckline and finished sleeves',
    negative: '',
  },
  {
    key: 'slim-fit',
    patterns: [/\bslim[-\s]fit\b/i, /\btapered\b/i, /\bskinny\b/i],
    fragment: 'slim tapered fit following the body line with clean narrow legs/sleeves',
    negative: '',
  },
  {
    key: 'pleats',
    patterns: [/\bpleats?\b/i, /\bpleated\b/i],
    fragment: 'sharp pressed pleats adding structured volume and movement',
    negative: '',
  },
  {
    key: 'lapel-detail',
    patterns: [/\bpeak\s*lapels?\b/i, /\bnotch\s*lapels?\b/i, /\bshawl\s*lapels?\b/i, /\blapels?\b/i],
    fragment: 'defined lapels with crisp tailored roll and clean gorge line',
    negative: '',
  },
  // Modern fabrics
  {
    key: 'wool-blend',
    patterns: [/\bwool\s*blend\b/i, /\bsuiting\s*fabric\b/i, /\bworsted\b/i],
    fragment: 'wool-blend suiting fabric with matte finish holding a sharp tailored crease',
    negative: '',
  },
  {
    key: 'linen',
    patterns: [/\blinen\b/i],
    fragment: 'breathable linen fabric with natural texture and relaxed tailored drape',
    negative: '',
  },
  {
    key: 'denim',
    patterns: [/\bdenim\b/i, /\bjeans\b/i],
    fragment: 'denim fabric with visible twill weave and contrast stitching where styled',
    negative: '',
  },
  {
    key: 'polyester',
    patterns: [/\bpolyester\b/i, /\bscuba\b/i, /\bneoprene\b/i],
    fragment: 'smooth polyester/scuba fabric with structured body and clean modern finish',
    negative: '',
  },
  {
    key: 'cotton',
    patterns: [/\bcotton\b/i, /\bpoplin\b/i, /\btwill\b/i],
    fragment: 'crisp cotton fabric with clean matte surface',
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
  suit: 'suit',
  shirt: 'shirt',
  trouser: 'trousers',
  trousers: 'trousers',
};

export const NATIVE_PRIMARY_KEYS = [
  'agbada', 'babariga', 'senator', 'kaftan', 'danshiki', 'isiagu',
  'iro-buba', 'boubou', 'jalabiya', 'buba-sokoto',
];
export const MODERN_PRIMARY_KEYS = [
  'tuxedo', 'suit', 'blazer', 'shirt', 'trousers', 'chino', 'cargo',
  'palazzo', 'wide-leg', 'evening-gown', 'cocktail-dress', 'jumpsuit',
  'co-ord', 'corporate', 'streetwear', 'jacket', 'coat', 'modern-skirt',
  'modern-blouse',
];
// Fabric/detail terms honoured in both native and modern briefs (hybrids).
const SHARED_KEYS = [
  'ankara', 'lace', 'aso-oke', 'adire', 'george', 'guinea-brocade',
  'crepe-chiffon', 'satin-velvet-sequin', 'wool-blend', 'linen', 'denim',
  'polyester', 'cotton', 'embroidery', 'stone-beading', 'long-sleeve',
  'short-sleeve', 'slit-flare', 'straight-pencil', 'zip-back', 'lining',
  'v-neck', 'round-neck', 'slim-fit', 'pleats', 'complete-set',
  'peplum', 'mermaid', 'a-line', 'princess-cut', 'corset', 'off-shoulder',
  'puff-sleeve', 'bodycon', 'double-breasted', 'single-breasted',
  'lapel-detail',
];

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
  // Brief-text detection (excluding outfitType) decides native vs modern
  // when they conflict: "senator suit" is native, "ankara suit" is modern.
  const briefDetected = detectNigerianTerms(briefText);
  const briefKeys = new Set(briefDetected.map((e) => e.key));
  const nativeInBrief = NATIVE_PRIMARY_KEYS.some((k) => briefKeys.has(k));
  const modernInBrief = MODERN_PRIMARY_KEYS.some((k) => briefKeys.has(k));
  const MAX_TERM_FRAGMENTS = 7;
  const addTerms = (allow) => {
    let count = 0;
    for (const entry of detected) {
      if (usedKeys.includes(entry.key) || !allow(entry.key)) continue;
      if (count >= MAX_TERM_FRAGMENTS) break;
      pushEntry(entry);
      count += 1;
    }
  };

  // Modern/Western outfit: modern construction leads. Native garment
  // language in the brief (senator/agbada/...) with no modern garment term
  // still leads native; Nigerian fabric alone is a hybrid, not native.
  if (isWesternOutfit && !(nativeInBrief && !modernInBrief)) {
    pushEntry(byKey(WESTERN_OUTFITS[outfit]));
    addTerms((k) =>
      MODERN_PRIMARY_KEYS.includes(k) || SHARED_KEYS.includes(k));
    return { fragments, negatives, keys: usedKeys, western: true, modern: true };
  }

  // Native outfit, or native language leading: modern garment fragments
  // (the "suit" in "senator suit") must not dilute the native cut.
  if (OUTFIT_PRIMARIES[outfit] || nativeInBrief) {
    if (OUTFIT_PRIMARIES[outfit]) pushEntry(byKey(OUTFIT_PRIMARIES[outfit]));
    addTerms((k) => !MODERN_PRIMARY_KEYS.includes(k));
    return { fragments, negatives, keys: usedKeys, western: false, modern: false };
  }

  // Gown/Skirt/Blouse/Other: modern designer terms lead when present;
  // Nigerian occasion signals lead native; otherwise neutral primary.
  const modernLead = MODERN_PRIMARY_KEYS.find((k) => briefKeys.has(k));
  if (modernLead) {
    pushEntry(byKey(modernLead));
    addTerms((k) =>
      MODERN_PRIMARY_KEYS.includes(k) || SHARED_KEYS.includes(k));
    return { fragments, negatives, keys: usedKeys, western: true, modern: true };
  }
  if (NEUTRAL_PRIMARIES[outfit]) {
    const occasionStyled = [...detectedKeys].some((k) =>
      OCCASION_SIGNAL_KEYS.has(k),
    );
    fragments.push(
      outfit === 'gown' && occasionStyled
        ? NIGERIAN_GOWN
        : NEUTRAL_PRIMARIES[outfit],
    );
    usedKeys.push(`outfit:${outfit}`);
  }
  addTerms(() => true);
  return { fragments, negatives, keys: usedKeys, western: false, modern: false };
}

export const __glossaryKeys = GLOSSARY.map((e) => e.key);
