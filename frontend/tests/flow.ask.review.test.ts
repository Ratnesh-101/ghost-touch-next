import { describe, expect, it, vi } from 'vitest';
import type { DiagramScene } from '../src/core/scene';
import { ListenError, type AudioDriver, type SpeechDriver } from '../src/drivers';
import { AskRequestError } from '../src/api/ask';
import { AskManager, type AskDeps } from '../src/flow/ask';
import { t } from '../src/i18n';

const scene: DiagramScene = { kind: 'geometry', title: 'T', points: [], segments: [] };

function setup(listen: () => Promise<string>) {
  const audio: AudioDriver = {
    beep: vi.fn(), setTone: vi.fn(), unlock: vi.fn(), playEarcon: vi.fn(), state: 'running',
  };
  const speech: SpeechDriver = { speak: vi.fn(), listen, canSpeak: true, canListen: true };
  const say = vi.fn();
  const onFallbackNeeded = vi.fn();
  const deps: AskDeps = {
    audio, speech, scene, say, onFallbackNeeded,
  };
  return { audio, say, onFallbackNeeded, deps };
}

describe('Ask review fixes', () => {
  it('ends silently when the driver cancels listening (page hidden)', async () => {
    const { deps, say, audio, onFallbackNeeded } = setup(async () => {
      throw new ListenError('cancelled');
    });
    const manager = new AskManager();
    await expect(manager.startVoiceAsk(deps)).resolves.toEqual({ kind: 'cancelled' });
    expect(say).not.toHaveBeenCalled();
    expect(audio.playEarcon).not.toHaveBeenCalled();
    expect(onFallbackNeeded).not.toHaveBeenCalled();
    expect(manager.isBusy()).toBe(false);
  });

  it.each([
    [true, 'ask.errorServer.typed'],
    [false, 'ask.errorServer'],
  ])('typed=%s speaks %s when the server fails', async (typed, key) => {
    const { deps, say } = setup(async () => '');
    await new AskManager().submitTextAsk('What is this?', {
      ...deps,
      typed,
      request: async () => {
        throw new AskRequestError('http');
      },
    });
    expect(say.mock.calls.at(-1)![0]).toContain(t(key));
  });
});

