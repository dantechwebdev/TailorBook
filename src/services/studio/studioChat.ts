// Tailor Studio chat logic — pure, no RN imports (unit-tested).
//
// Reginald (2026-12-31): Studio is a conversation, not a procedure. The
// tailor types or taps an option; the option lands as their own chat
// message; the AI asks one thing at a time. Structured brief fields
// (colours, placements, fabric, style) are inferred here from the words
// and fed to the refiner behind the scenes — the tailor never sees a form.
//
// Option buttons are curated: only the important groups, only the current
// group's options, in one horizontal collage strip below the text area.
// The full tailor vocabulary lives in parseChatText understanding typed
// words, never dumped as buttons.

import type { StudioStyleMode } from '../../types';
import { COLOUR_SWATCHES, COMMON_FABRICS, scrubBriefNotes } from './studioLogic';
import type { StudioBrief, StudioPlacement } from './studioTypes';

// ─── Messages ─────────────────────────────────────────────────────────────────

export type ChatRole = 'tailor' | 'ai';
export type ChatKind = 'text' | 'understanding' | 'samples' | 'error' | 'photo';

export interface StudioChatMessage {
  id: string;
  threadKey: string;
  role: ChatRole;
  kind: ChatKind;
  text: string;
  conceptId?: string;
  imageUri?: string;
  /** JSON payload: { summary?, briefJson?, photoRole?, retry? } */
  payloadJson?: string;
  createdAt: string;
}

export function threadKeyFor(jobId?: string, customerId?: string): string {
  if (jobId) return `job:${jobId}`;
  if (customerId) return `customer:${customerId}`;
  return 'free';
}

// ─── Conversation stages ──────────────────────────────────────────────────────

export type ChatStage =
  | 'outfit'        // free mode, outfit not known yet
  | 'style'
  | 'colour'
  | 'detail'
  | 'understanding' // summary shown, waiting for Make 4 samples / changes
  | 'samples';      // samples exist; replies are fine-tune instructions

export interface ChatOption {
  id: string;
  label: string;
  /** Message text sent as the tailor when tapped (defaults to label). */
  sendText?: string;
  icon?: string;
  colourDot?: string;
  action?: 'add-fabric-photo' | 'add-style-photo' | 'use-design';
}

const STYLE_OPTIONS: ChatOption[] = [
  { id: 'traditional', label: 'Traditional', icon: 'sparkles' },
  { id: 'modern', label: 'Modern' },
  { id: 'luxury', label: 'Luxury' },
  { id: 'minimalist', label: 'Minimalist' },
  { id: 'streetwear', label: 'Streetwear' },
];

const dotFor = (name: string) => COLOUR_SWATCHES.find((c) => c.name === name)?.hex;

const COLOUR_OPTIONS: ChatOption[] = [
  { id: 'deep-green', label: 'Deep green', colourDot: dotFor('Deep green') },
  { id: 'royal-blue', label: 'Royal blue', colourDot: dotFor('Royal blue') },
  { id: 'wine', label: 'Wine', colourDot: dotFor('Wine') },
  { id: 'emerald', label: 'Emerald', colourDot: dotFor('Emerald') },
  { id: 'black', label: 'Black', colourDot: dotFor('Black') },
  { id: 'cream', label: 'Cream', colourDot: dotFor('Cream') },
  { id: 'gold-accent', label: 'Gold accent', sendText: 'with gold accent', colourDot: dotFor('Gold') },
  { id: 'champagne', label: 'Champagne gold', colourDot: dotFor('Champagne gold') },
  { id: 'burnt-orange', label: 'Burnt orange', colourDot: dotFor('Burnt orange') },
];

const DETAIL_OPTIONS: ChatOption[] = [
  { id: 'chest-embroidery', label: 'Chest embroidery', icon: 'sparkles' },
  { id: 'stone-work', label: 'Stone work' },
  { id: 'plain', label: 'Plain' },
  { id: 'cuff-design', label: 'Cuff design' },
  { id: 'long-sleeves', label: 'Long sleeves' },
  { id: 'slim-fit', label: 'Slim fit' },
  { id: 'add-fabric-photo', label: 'Add fabric photo', icon: 'camera', action: 'add-fabric-photo' },
];

const OUTFIT_OPTIONS: ChatOption[] = [
  { id: 'agbada', label: 'Agbada' },
  { id: 'senator', label: 'Senator' },
  { id: 'kaftan', label: 'Kaftan' },
  { id: 'suit', label: 'Suit' },
  { id: 'gown', label: 'Gown' },
  { id: 'shirt-trouser', label: 'Shirt and trouser' },
  { id: 'add-fabric-photo', label: 'Add fabric photo', icon: 'camera', action: 'add-fabric-photo' },
  { id: 'add-style-photo', label: 'Add style photo', icon: 'image-outline', action: 'add-style-photo' },
];

const TWEAK_OPTIONS: ChatOption[] = [
  { id: 'more-embroidery', label: 'More embroidery', icon: 'sparkles' },
  { id: 'longer-sleeves', label: 'Longer sleeves' },
  { id: 'change-colour', label: 'Change colour' },
  { id: 'slimmer-fit', label: 'Slimmer fit' },
  { id: 'gold-buttons', label: 'Gold buttons' },
  { id: 'add-fabric-photo', label: 'Add fabric photo', icon: 'camera', action: 'add-fabric-photo' },
];

const CHANGE_OPTIONS: ChatOption[] = [
  { id: 'change-colour', label: 'Change colour' },
  { id: 'more-embroidery', label: 'More embroidery', icon: 'sparkles' },
  { id: 'long-sleeves', label: 'Long sleeves' },
  { id: 'add-fabric-photo', label: 'Add fabric photo', icon: 'camera', action: 'add-fabric-photo' },
];

/** The curated collage for the current stage — important options only. */
export function optionsForStage(stage: ChatStage, entryMode: 'job' | 'free'): ChatOption[] {
  switch (stage) {
    case 'outfit': return OUTFIT_OPTIONS;
    case 'style':
      return entryMode === 'free'
        ? [...STYLE_OPTIONS, { id: 'add-fabric-photo', label: 'Add fabric photo', icon: 'camera', action: 'add-fabric-photo' as const }]
        : STYLE_OPTIONS;
    case 'colour': return COLOUR_OPTIONS;
    case 'detail': return DETAIL_OPTIONS;
    case 'understanding': return CHANGE_OPTIONS;
    case 'samples': return TWEAK_OPTIONS;
  }
}

/** The one question the AI asks at each stage, in plain tailor language. */
export function questionForStage(stage: ChatStage, outfitType?: string): string {
  const outfit = outfitType ? outfitType.toLowerCase() : 'outfit';
  switch (stage) {
    case 'outfit': return 'What are we designing today? Tap one, type it, or add a photo.';
    case 'style': return `What feel should this ${outfit} have?`;
    case 'colour': return 'Good. Which colour should lead?';
    case 'detail': return 'And the detail — embroidery, stone work, or clean and plain?';
    case 'understanding': return '';
    case 'samples': return 'Tap a sample you like, or tell me what to change.';
  }
}

// ─── Parsing tailor words into brief fields ───────────────────────────────────

const OUTFIT_WORDS: Array<[RegExp, string]> = [
  [/\bagbada\b/i, 'Agbada'],
  [/\bsenator\b|\bnative\b/i, 'Senator'],
  [/\bkaftan\b/i, 'Kaftan'],
  [/\bdanshiki\b|\bdashiki\b/i, 'Danshiki'],
  [/\bisiagu\b|\bisi agu\b/i, 'Isiagu'],
  [/\bbabariga\b|\bbabban riga\b/i, 'Babariga'],
  [/\bjumpsuit\b/i, 'Jumpsuit'],
  [/\bblazer\b/i, 'Blazer'],
  [/\bsuit\b/i, 'Suit'],
  [/\bgown\b|\bdress\b/i, 'Gown'],
  [/\bblouse\b/i, 'Blouse'],
  [/\bskirt\b/i, 'Skirt'],
  [/\bshirt\b/i, 'Shirt'],
  [/\btrousers?\b/i, 'Trouser'],
  [/\bboubou\b|\bbubu\b/i, 'Boubou'],
];

const STYLE_WORDS: Array<[RegExp, StudioStyleMode]> = [
  [/\btraditional\b/i, 'traditional'],
  [/\bluxury\b|\bluxurious\b|\bpremium\b/i, 'luxury'],
  [/\bminimalist\b|\bminimal\b|\bsimple\b/i, 'minimalist'],
  [/\bstreetwear\b|\bstreet\b/i, 'streetwear'],
  [/\bmodern\b|\bcorporate\b|\boffice\b/i, 'modern'],
];

const OCCASION_WORDS: Array<[RegExp, string]> = [
  [/\bwedding\b/i, 'wedding'],
  [/\bowambe\b/i, 'owambe party'],
  [/\bchurch\b/i, 'church'],
  [/\bburial\b|\bfuneral\b/i, 'burial'],
  [/\bbirthday\b/i, 'birthday'],
  [/\bparty\b/i, 'party'],
  [/\boffice\b|\bwork\b/i, 'office'],
];

function findColours(text: string): string[] {
  const lower = ` ${text.toLowerCase()} `;
  const found: Array<{ name: string; at: number }> = [];
  for (const swatch of COLOUR_SWATCHES) {
    const at = lower.indexOf(swatch.name.toLowerCase());
    if (at >= 0) found.push({ name: swatch.name, at });
  }
  // Simple colour words not in the swatch list.
  const simple: Array<[RegExp, string]> = [
    [/\bgreen\b/i, 'Green'], [/\bblue\b/i, 'Blue'], [/\bred\b/i, 'Red'],
    [/\bgold\b/i, 'Gold'], [/\bsilver\b/i, 'Silver'], [/\bpink\b/i, 'Pink'],
    [/\borange\b/i, 'Orange'], [/\byellow\b/i, 'Yellow'], [/\bgrey\b|\bgray\b/i, 'Grey'],
  ];
  for (const [re, name] of simple) {
    const m = lower.match(re);
    if (m && m.index !== undefined && !found.some((f) => f.name.toLowerCase().includes(name.toLowerCase()))) {
      found.push({ name, at: m.index });
    }
  }
  return found.sort((a, b) => a.at - b.at).map((f) => f.name);
}

function findPlacements(text: string): StudioPlacement[] {
  const lower = text.toLowerCase();
  const placements: StudioPlacement[] = [];
  const intensity: StudioPlacement['intensity'] =
    /\bbold\b|\bheavy\b|\bmore\b/.test(lower) ? 'bold'
    : /\bsubtle\b|\bsmall\b|\blight\b/.test(lower) ? 'subtle' : 'balanced';
  const add = (zone: string, motif: string) => {
    if (!placements.some((p) => p.zone === zone && p.motif === motif)) {
      placements.push({ zone, motif, intensity });
    }
  };
  if (/stone work|stonework|stones/.test(lower)) add('Front chest', 'Stone work');
  if (/chest|breast pocket|front/.test(lower) && /embroid|design|stone/.test(lower)) {
    add('Front chest', /stone/.test(lower) ? 'Stone work' : 'Embroidery');
  } else if (/embroid/.test(lower) && !/no embroid|plain|remove/.test(lower)) {
    add('Front chest', 'Embroidery');
  }
  if (/cuff/.test(lower)) add('Cuffs', 'Embroidery');
  if (/collar|neckline/.test(lower) && /embroid|design/.test(lower)) add('Collar', 'Embroidery');
  if (/hem/.test(lower) && /embroid|design/.test(lower)) add('Hem', 'Embroidery');
  if (/gold buttons|buttons/.test(lower)) add('Front chest', 'Buttons');
  return placements.slice(0, 3);
}

export interface ChatBriefState {
  brief: StudioBrief;
  /** Which guided questions the conversation has already answered. */
  answered: { outfit: boolean; style: boolean; colour: boolean; detail: boolean };
}

/**
 * Fold one tailor message into the brief. Context defaults (job outfit /
 * locked fabric / fit language) come in through `base`; conversation
 * words win except locked fabric, which words can never override.
 */
export function applyChatText(
  state: ChatBriefState,
  text: string,
  opts: { fabricLocked?: boolean; job?: { customerName?: string; customerPhone?: string } } = {}
): ChatBriefState {
  const brief: StudioBrief = { ...state.brief, colours: { ...(state.brief.colours ?? {}) } };
  const answered = { ...state.answered };
  const clean = scrubBriefNotes(text, opts.job?.customerName ? { customerName: opts.job.customerName, customerPhone: opts.job.customerPhone ?? '' } : undefined);

  for (const [re, outfit] of OUTFIT_WORDS) {
    if (re.test(text)) { brief.outfitType = outfit; answered.outfit = true; break; }
  }
  for (const [re, mode] of STYLE_WORDS) {
    if (re.test(text)) { brief.styleMode = mode; answered.style = true; break; }
  }
  const colours = findColours(text);
  if (colours.length > 0) {
    answered.colour = true;
    const accentWord = /\baccent\b|\bbuttons?\b|\bembroidery\b/i.test(text);
    if (!brief.colours?.main && !accentWord) {
      brief.colours = { ...brief.colours, main: colours[0] };
      if (colours[1]) brief.colours.accent = colours[1];
      if (colours[2]) brief.colours.extra = colours[2];
    } else if (accentWord && colours.length >= 1 && brief.colours?.main) {
      brief.colours = { ...brief.colours, accent: colours[colours.length - 1] };
    } else {
      // A later colour message changes the lead colour.
      brief.colours = { ...brief.colours, main: colours[0] };
      if (colours[1]) brief.colours.accent = colours[1];
    }
    brief.colour = brief.colours.main;
  }
  const placements = findPlacements(text);
  if (placements.length > 0) {
    answered.detail = true;
    const merged = [...(brief.placements ?? [])];
    for (const p of placements) {
      const i = merged.findIndex((m) => m.zone === p.zone);
      if (i >= 0) merged[i] = p; else merged.push(p);
    }
    brief.placements = merged.slice(0, 3);
  }
  if (/\bplain\b|\bno embroidery\b|\bclean\b/i.test(text)) {
    answered.detail = true;
    brief.placements = [];
  }
  if (!opts.fabricLocked) {
    for (const fabric of COMMON_FABRICS) {
      if (new RegExp(`\\b${fabric.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(text)) {
        brief.fabric = fabric;
        break;
      }
    }
  }
  for (const [re, occasion] of OCCASION_WORDS) {
    if (re.test(text)) { brief.occasion = occasion; break; }
  }
  if (clean) {
    const notes = [brief.notes, clean].filter(Boolean).join('. ');
    brief.notes = notes.slice(-600);
  }
  return { brief, answered };
}

/** Next guided stage from what the conversation has answered so far. */
export function nextStage(state: ChatBriefState, entryMode: 'job' | 'free'): ChatStage {
  if (entryMode === 'free' && !state.answered.outfit && !state.brief.outfitType) return 'outfit';
  if (!state.answered.style) return 'style';
  if (!state.answered.colour) return 'colour';
  if (!state.answered.detail) return 'detail';
  return 'understanding';
}

/** Replay tailor messages over context defaults to rebuild brief state. */
export function replayConversation(
  base: StudioBrief,
  tailorTexts: string[],
  opts: { fabricLocked?: boolean; job?: { customerName?: string; customerPhone?: string } } = {}
): ChatBriefState {
  let state: ChatBriefState = {
    brief: { ...base },
    answered: {
      outfit: !!base.outfitType,
      style: false,
      colour: false,
      detail: false,
    },
  };
  for (const text of tailorTexts) state = applyChatText(state, text, opts);
  return state;
}

/** Local plain summary when the refiner cannot be reached. */
export function localSummary(brief: StudioBrief): string {
  const parts: string[] = [];
  const colour = brief.colours?.main ?? brief.colour;
  const outfit = brief.outfitType ?? 'outfit';
  parts.push(colour ? `${colour.toLowerCase()} ${outfit.toLowerCase()}` : outfit.toLowerCase());
  if (brief.fabric) parts.push(`in ${brief.fabric.toLowerCase()}`);
  if (brief.colours?.accent) parts.push(`with ${brief.colours.accent.toLowerCase()} accent`);
  for (const p of brief.placements ?? []) {
    parts.push(`${p.motif.toLowerCase()} on the ${p.zone.toLowerCase()}`);
  }
  if (brief.styleMode) parts.push(`${brief.styleMode} feel`);
  const joined = parts.join(', ');
  return joined.charAt(0).toUpperCase() + joined.slice(1) + '.';
}


// ─── Session rules (Reginald, 2026-12-31) ─────────────────────────────────────
// Job entry: chat bound to that job alone, persisted, resumed from the job.
// Drawer entry: a NEW tinkering chat every time; unsaved = lost on leave
// (warn once, plainly); explicit Save chat keeps it in the saved list.

export function isTinkeringThread(threadKey: string): boolean {
  return threadKey.startsWith('free');
}

export function shouldWarnOnLeave(input: {
  entryMode: 'job' | 'free';
  saved: boolean;
  tailorMessageCount: number;
  sampleCount: number;
}): boolean {
  if (input.entryMode === 'job') return false; // job chats persist by rule
  if (input.saved) return false;
  return input.tailorMessageCount > 0 || input.sampleCount > 0;
}

/** Auto title for a saved chat: first design summary, else first words. */
export function savedChatTitle(
  messages: Array<Pick<StudioChatMessage, 'role' | 'kind' | 'text'>>
): string {
  const understanding = messages.find((m) => m.kind === 'understanding' && m.text.trim());
  if (understanding) return understanding.text.trim().replace(/\.$/, '').slice(0, 60);
  const firstTailor = messages.find((m) => m.role === 'tailor' && m.kind === 'text' && m.text.trim());
  if (firstTailor) return firstTailor.text.trim().slice(0, 60);
  return 'Design chat';
}
