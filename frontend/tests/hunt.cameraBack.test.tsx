// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { InAppCamera } from '../src/components/InAppCamera';
import { onCaptureBack } from '../src/drivers/navigation';

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

let container: HTMLDivElement;
let testRoot: Root;

async function flushPromises(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

describe('hunt: Android Back with the in-app camera open', () => {
  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement('div');
    document.body.appendChild(container);
    testRoot = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      testRoot.unmount();
    });
    container.remove();
    Object.defineProperty(navigator, 'mediaDevices', { value: undefined, configurable: true });
    globalThis.IS_REACT_ACT_ENVIRONMENT = undefined;
  });

  it('system Back closes the camera and does not fire the Capture back handler', async () => {
    const track = { stop: vi.fn() };
    const stream = { getTracks: () => [track] } as unknown as MediaStream;
    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getUserMedia: vi.fn().mockResolvedValue(stream) },
      configurable: true,
    });

    const captureBack = vi.fn();
    const unsubscribe = onCaptureBack(captureBack);
    const onCancel = vi.fn();

    act(() => {
      testRoot.render(
        createElement(InAppCamera, {
          onCapture: vi.fn(),
          onCancel,
          onError: vi.fn(),
          speak: vi.fn(),
        }),
      );
    });
    await flushPromises();

    act(() => {
      window.dispatchEvent(new PopStateEvent('popstate', { state: { screen: 'capture' } }));
    });

    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(track.stop).toHaveBeenCalledTimes(1);
    expect(captureBack).not.toHaveBeenCalled();
    unsubscribe();
  });
});
