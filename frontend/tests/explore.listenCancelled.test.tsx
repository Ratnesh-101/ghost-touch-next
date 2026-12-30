// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import triangleJson from '../public/samples/triangle.json';
import type { DiagramScene } from '../src/core/scene';
import { ListenError } from '../src/drivers';
import { setLang, t } from '../src/i18n';
import { setupRigEnv, teardownRigEnv, withExplore } from './support/exploreRig';

const triangle = triangleJson as unknown as DiagramScene;

describe('Explore: listening cancelled because the page was hidden', () => {
  beforeEach(() => {
    setupRigEnv();
    setLang('en');
  });
  afterEach(teardownRigEnv);

  it('plays no error sound, says nothing and opens no text box', async () => {
    await withExplore({ scene: triangle }, async (rig) => {
      rig.openAsk();
      rig.clearCalls();
      await rig.rejectListen(new ListenError('cancelled'));
      await rig.flush();
      expect(rig.earcons()).not.toContain('error');
      expect(rig.spoken()).toEqual([]);
      expect(rig.container.querySelector('#gt-ask-input')).toBeNull();
      expect(rig.container.textContent).not.toContain(t('ask.listening'));
    });
  });
});
