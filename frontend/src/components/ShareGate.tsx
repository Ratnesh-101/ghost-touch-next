/**
 * ShareGate — user activation screen for shared diagram links opened cold.
 *
 * Requirements (GT-05):
 * - Shared links opened cold (new tab) are silent without a user activation.
 * - Shows a first screen/gate with a large, labelled button ("Open the shared diagram").
 * - Button is focused on load so TalkBack reads its visible text and aria-label immediately.
 * - Tapping unlocks audio and speech inside the user activation, then opens Explore.
 * - Localised across en, hi, and gu.
 * - Touch target >= 48x48 CSS px.
 */

import { useEffect, useId, useRef, type JSX } from 'react';
import { AccessibleButton } from './AccessibleButton';
import { t } from '../i18n';
import { honestSharedByLabel } from '../flow/share';

export interface ShareGateProps {
  onOpen: () => void;
  title?: string;
  sharedBy?: string;
  hasNote?: boolean;
}

export function ShareGate({ onOpen, title, sharedBy, hasNote }: ShareGateProps): JSX.Element {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const noteCueId = useId();

  useEffect(() => {
    buttonRef.current?.focus();
  }, []);

  const openLabel = t('share.gate.open');
  const headingText = t('share.gate.heading');

  return (
    <main className="gt-share-gate gt-lab-explore" role="main">
      <header className="gt-share-gate__header">
        <h1 className="gt-share-gate__title">{headingText}</h1>
      </header>

      {(title || sharedBy || hasNote) && (
        <section className="gt-share-gate__card">
          {title && (
            <p className="gt-share-gate__diagram-title">
              <bdi>{title}</bdi>
            </p>
          )}
          {sharedBy && (
            <p className="gt-share-gate__diagram-by">
              <bdi>{honestSharedByLabel(sharedBy)}</bdi>
            </p>
          )}
          {hasNote && (
            <p
              id={noteCueId}
              className="gt-share-gate__note-cue"
              data-testid="share-gate-note-cue"
            >
              {t('share.noteAttached')}
            </p>
          )}
        </section>
      )}

      <div className="gt-share-gate__actions">
        <AccessibleButton
          ref={buttonRef}
          className="gt-control gt-btn gt-btn--primary gt-share-gate__open-btn"
          onClick={onOpen}
          aria-label={openLabel}
          aria-describedby={hasNote ? noteCueId : undefined}
        >
          {openLabel}
        </AccessibleButton>
      </div>
    </main>
  );
}
