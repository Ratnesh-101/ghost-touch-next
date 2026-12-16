/**
 * Which gesture sentences the Explore Help button speaks (Requirement 50).
 *
 * Pure, no imports. Returns i18n KEYS only: the wording lives in `i18n/` and the screen joins
 * `t(key)` into one utterance. The keys are in one declared order, so the result is stable.
 */

export const HELP_KEYS = [
  'help.touch',
  'help.back',
  'help.ask',
  'help.guide',
  'help.stop',
  'help.raw',
] as const;

export type HelpKey = (typeof HELP_KEYS)[number];

/** The Help button's own name. */
export const HELP_BUTTON_KEY = 'explore.help';

/**
 * Per-diagram sentences spoken after the gesture sentences (NIGHT2-help). Kept out of HELP_KEYS
 * so `helpSentences` and its properties (P155-P157) are unchanged.
 */
export const HELP_EXTRA_KEYS = ['help.drawBack', 'help.angle', 'help.bars'] as const;

export type HelpExtraKey = (typeof HELP_EXTRA_KEYS)[number];

/**
 * NIGHT3: the graph commands sentence (how many peaks / zeros, next peak), spoken after the extras on a
 * function graph. Kept out of HELP_EXTRA_KEYS so `helpExtras` and its NIGHT2 tests are unchanged.
 */
export const HELP_GRAPH_KEY = 'help.graph';

/**
 * Sound Sketch ("Hear the shape"): spoken last on graphs and bar charts that can play it. Geometry
 * Help is fixed by older oracles (E2/E4), so the screen does not add it there.
 */
export const HELP_SKETCH_KEY = 'help.sketch';

/**
 * Felt It All: spoken last on eligible non-geometry diagrams (geometry Help is fixed by E2/E4).
 */
export const HELP_FELT_KEY = 'help.felt';

/**
 * Range Check: spoken last on eligible bar_chart diagrams.
 */
export const HELP_RANGE_KEY = 'help.range';

/**
 * Read table: spoken on eligible bar_chart and function_graph diagrams.
 */
export const HELP_READ_TABLE_KEY = 'help.readTable';

/** Every i18n key the Help feature needs in en, hi and gu. */
export const HELP_I18N_KEYS: readonly string[] = [
  HELP_BUTTON_KEY,
  ...HELP_KEYS,
  ...HELP_EXTRA_KEYS,
  HELP_GRAPH_KEY,
  HELP_SKETCH_KEY,
  HELP_FELT_KEY,
  HELP_RANGE_KEY,
  HELP_READ_TABLE_KEY,
];

export interface HelpContext {
  /** The scene is a Raw Mode scene. */
  raw: boolean;
  /** The Guide feature is switched on. */
  guideOn: boolean;
  /** The Ask control is available. */
  askOn: boolean;
}

function on(ctx: unknown, field: keyof HelpContext | keyof HelpExtrasContext): boolean {
  return typeof ctx === 'object' && ctx !== null && (ctx as Record<string, unknown>)[field] === true;
}

/** The Help keys for this mode, in declared order. Anything not exactly `true` counts as off. */
export function helpSentences(ctx: HelpContext): HelpKey[] {
  const raw = on(ctx, 'raw');
  const guideOn = on(ctx, 'guideOn');
  const askOn = on(ctx, 'askOn');
  return HELP_KEYS.filter((key) => {
    switch (key) {
      case 'help.ask':
        return askOn;
      case 'help.guide':
      case 'help.stop':
        return guideOn;
      case 'help.raw':
        return raw;
      default:
        return true;
    }
  });
}

export interface HelpExtrasContext {
  /** The scene kind. */
  kind: string;
  /** The scene is a Raw Mode scene. */
  raw: boolean;
  /** Draw It Back can start on this scene (the screen asks `canDrawBack`). */
  drawBack: boolean;
  /** The scene has at least one bar. */
  hasBars: boolean;
}

/** The per-diagram Help keys, in declared order. Raw Mode and junk give none. */
export function helpExtras(ctx: HelpExtrasContext): HelpExtraKey[] {
  if (typeof ctx !== 'object' || ctx === null) return [];
  const raw = (ctx as { raw?: unknown }).raw;
  const kind = (ctx as { kind?: unknown }).kind;
  if (raw !== false || kind === 'unknown') return [];
  return HELP_EXTRA_KEYS.filter((key) => {
    switch (key) {
      case 'help.drawBack':
        return on(ctx, 'drawBack');
      case 'help.angle':
        return kind === 'geometry';
      case 'help.bars':
        return kind === 'bar_chart' && on(ctx, 'hasBars');
    }
  });
}

/** NIGHT3: the graph commands key on a function graph that is not Raw Mode; junk gives none. */
export function helpGraphKeys(ctx: { kind: string; raw: boolean }): Array<typeof HELP_GRAPH_KEY> {
  if (typeof ctx !== 'object' || ctx === null) return [];
  const { kind, raw } = ctx as { kind?: unknown; raw?: unknown };
  return kind === 'function_graph' && raw === false ? [HELP_GRAPH_KEY] : [];
}
