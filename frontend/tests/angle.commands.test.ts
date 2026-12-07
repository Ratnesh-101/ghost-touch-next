/**
 * NIGHT-angle: the "angle at B" command in en / hi / gu, parsed by flow/commands and spoken
 * through executeExploreCommand (the runLocalCommand path for both voice and typed input).
 */
import { afterEach, describe, expect, it } from 'vitest';
import { makeViewport } from '../src/core/geometry';
import type { DiagramScene } from '../src/core/scene';
import {
  executeExploreCommand,
  parseExploreCommand,
  type ExploreCommandContext,
} from '../src/flow/commands';
import { setLang, t, tf } from '../src/i18n';
import triangleJson from '../public/samples/triangle.json';
import barJson from '../public/samples/barchart.json';
import sineJson from '../public/samples/sine.json';

const triangle = triangleJson as unknown as DiagramScene;

function ctx(scene: DiagramScene, extra: Partial<ExploreCommandContext> = {}): ExploreCommandContext {
  return {
    scene,
    view: makeViewport(300, 300),
    cursorNorm: null,
    lastSpoken: '',
    currentCornerIndex: 0,
    currentRate: 'normal',
    ...extra,
  };
}

function run(text: string, scene: DiagramScene, extra: Partial<ExploreCommandContext> = {}) {
  return executeExploreCommand(parseExploreCommand(text, { scene }), ctx(scene, extra));
}

afterEach(() => setLang('en'));

describe('parsing', () => {
  const cases: ReadonlyArray<[string, string]> = [
    ['what is the angle at B', 'b'],
    ["What's the angle at B?", 'b'],
    ['angle at B', 'b'],
    ['angle B', 'b'],
    ['angle at corner B', 'b'],
    ['how big is angle B', 'b'],
    ['angle ABC', 'abc'],
    ['angle a b c', 'abc'],
    // Hindi
    ['कोण B', 'b'],
    ['B पर कोण', 'b'],
    ['B पर कोण कितना है', 'b'],
    ['कोण B कितना है', 'b'],
    ['B का कोण', 'b'],
    ['कोण बी', 'b'],
    ['एंगल B', 'b'],
    // Gujarati
    ['ખૂણો B', 'b'],
    ['ખૂણો B કેટલો છે', 'b'],
    ['B પરનો ખૂણો', 'b'],
    ['B પરનો ખૂણો કેટલો છે', 'b'],
    ['B નો ખૂણો', 'b'],
    ['ખૂણો બી', 'b'],
  ];
  it.each(cases)('"%s" -> angle_at %s', (text, label) => {
    const p = parseExploreCommand(text);
    expect(p.type).toBe('angle_at');
    expect(p.targetLabel).toBe(label);
  });

  it('works with Guide or Walk on', () => {
    expect(parseExploreCommand('angle at B', { isGuideActive: true }).type).toBe('angle_at');
    expect(parseExploreCommand('angle at B', { isWalkActive: true }).type).toBe('angle_at');
  });

  it('questions that mention an angle still reach Ask', () => {
    for (const q of [
      'Describe angle B',
      'Describe the angle at vertex C',
      'Can someone help me find the right angle?',
      'is angle B bigger than angle C',
      'angle',
      'इस त्रिभुज के कोण B का वर्णन करें',
      'આ ત્રિકોણના ખૂણા B નું વિગતવાર વર્ણન કરો',
      'ખૂણો',
    ]) {
      expect(parseExploreCommand(q).type, q).not.toBe('angle_at');
    }
    expect(parseExploreCommand('ખૂણો').type).toBe('next_corner');
  });
});

describe('scene-aware: only a real corner of the current scene makes it the command', () => {
  const barchart = barJson as unknown as DiagramScene;
  const sine = sineJson as unknown as DiagramScene;
  const hijacks: ReadonlyArray<[string, string, DiagramScene]> = [
    ['what is the angle sum', 'triangle', triangle],
    ["what's the angle at the top", 'triangle', triangle],
    ['angle at see', 'triangle', triangle],
    ['angle of the bar', 'bar chart', barchart],
    ['angle of the bar', 'sine', sine],
    ['what is the angle sum', 'bar chart', barchart],
    ['angle at B', 'bar chart', barchart],
    ['कोण टॉप', 'triangle', triangle],
  ];
  it.each(hijacks)('"%s" on the %s falls through to Ask', (text, _label, scene) => {
    expect(parseExploreCommand(text, { scene }).type).not.toBe('angle_at');
  });

  it('a real corner is still the command, in en / hi / gu, with Guide or Walk on', () => {
    for (const text of ['angle at B', 'what is the angle at B', 'angle ABC', 'B पर कोण', 'ખૂણો C']) {
      expect(parseExploreCommand(text, { scene: triangle }).type, text).toBe('angle_at');
    }
    expect(parseExploreCommand('angle at B', { scene: triangle, isGuideActive: true }).type).toBe('angle_at');
    expect(parseExploreCommand('angle at B', { scene: triangle, isWalkActive: true }).type).toBe('angle_at');
  });

  it('a real corner name in Raw Mode is still refused (clearly the command)', () => {
    expect(run('angle at B', triangle, { isRaw: true })).toMatchObject({
      speech: t('angle.refuse.raw'),
      earcon: 'error',
    });
  });
});

describe('speech', () => {
  it('printed angle on the sample triangle says it is from the diagram', () => {
    const r = run('angle at C', triangle);
    expect(r.speech).toBe(
      `${tf('angle.printed', { name: 'C', deg: '90' })} ${t('angle.kind.right')}`,
    );
    expect(r.earcon).toBe('success');
  });

  it('measured angle says "about", rounded to 5', () => {
    const r = run('what is the angle at B', triangle);
    expect(r.speech).toBe(
      `${tf('angle.computed', { name: 'B', deg: '55' })} ${t('angle.kind.acute')}`,
    );
    expect(r.speech).toContain('about 55');
  });

  it('refuses in Raw Mode, for an unknown corner and for a bad edge count', () => {
    expect(run('angle B', triangle, { isRaw: true })).toMatchObject({
      speech: t('angle.refuse.raw'),
      earcon: 'error',
    });
    // "angle Z" with no corner Z is no longer the command: it goes to Ask (see the scene-aware tests).
    expect(parseExploreCommand('angle Z', { scene: triangle }).type).not.toBe('angle_at');
    const lonely: DiagramScene = { ...triangle, facts: [], segments: [{ id: 'AB', a: 'A', b: 'B' }] };
    expect(run('angle C', lonely).speech).toBe(tf('angle.refuse.edgesFew', { name: 'C' }));
  });

  it('speaks Hindi and Gujarati', () => {
    setLang('hi');
    expect(run('B पर कोण', triangle).speech).toBe(
      `${tf('angle.computed', { name: 'B', deg: '55' })} ${t('angle.kind.acute')}`,
    );
    setLang('gu');
    expect(run('ખૂણો C', triangle).speech).toBe(
      `${tf('angle.printed', { name: 'C', deg: '90' })} ${t('angle.kind.right')}`,
    );
  });

  it('every angle key exists in en, hi and gu with different text', async () => {
    const { tables } = await import('../src/i18n');
    const keys = Object.keys(tables.en).filter((k) => k.startsWith('angle.'));
    expect(keys.length).toBeGreaterThanOrEqual(11);
    for (const k of keys) {
      expect(tables.hi[k], k).toBeTruthy();
      expect(tables.gu[k], k).toBeTruthy();
      expect(tables.hi[k]).not.toBe(tables.en[k]);
      expect(tables.gu[k]).not.toBe(tables.en[k]);
    }
  });
});
