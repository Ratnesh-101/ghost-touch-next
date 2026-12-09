/**
 * VoiceSelector — per-language speech synthesis voice picker and preview control.
 *
 * Lists installed `getVoices()` entries for the active app language with
 * "Automatic" first (`findVoiceForLang`), labels network voices (`localService === false`)
 * as needing internet, refreshes on `voiceschanged`, persists per language via
 * `drivers/storage.ts`, and hides when no voice list is available.
 * Browser APIs stay in `drivers/`.
 */

import {
  useEffect,
  useState,
  useSyncExternalStore,
  type ChangeEvent,
  type JSX,
} from 'react';
import { AccessibleButton } from './AccessibleButton';
import {
  findMatchingVoice,
  getVoiceId,
  getVoicesForLang,
  type Drivers,
} from '../drivers';
import { getLang, LANG_BCP47, subscribeLang, t, tf, type Lang } from '../i18n';

export interface VoiceSelectorProps {
  drivers: Drivers;
  className?: string;
}

export function VoiceSelector({ drivers, className = '' }: VoiceSelectorProps): JSX.Element | null {
  const currentLang = useSyncExternalStore(subscribeLang, getLang, () => 'en' as Lang);
  const [, setRevision] = useState(0);

  useEffect(() => {
    const unsubscribe = drivers.speech.subscribeVoices?.(() => {
      setRevision((n) => n + 1);
    });
    return () => {
      unsubscribe?.();
    };
  }, [drivers]);

  if (!drivers.speech.canSpeak || !drivers.speech.getVoices) {
    return null;
  }

  const allVoices = drivers.speech.getVoices();
  if (!allVoices || allVoices.length === 0) {
    return null;
  }

  const targetBcp47 = LANG_BCP47[currentLang];
  const langVoices = getVoicesForLang(allVoices, targetBcp47);
  const savedVoiceId = drivers.speech.getVoiceForLang?.(currentLang) ?? null;
  const matchedVoice = savedVoiceId ? findMatchingVoice(langVoices, savedVoiceId) : undefined;
  const selectedValue = matchedVoice ? getVoiceId(matchedVoice) : '';

  const handleChange = (e: ChangeEvent<HTMLSelectElement>): void => {
    const nextValue = e.target.value;
    if (nextValue === '') {
      drivers.speech.setVoiceForLang?.(currentLang, null);
      setRevision((n) => n + 1);
      drivers.speech.speak(t('voice.setAutomatic'), targetBcp47);
      return;
    }
    drivers.speech.setVoiceForLang?.(currentLang, nextValue);
    setRevision((n) => n + 1);
    const chosen = findMatchingVoice(langVoices, nextValue);
    const displayName = chosen?.name ?? nextValue;
    drivers.speech.speak(tf('voice.setVoice', { name: displayName }), targetBcp47);
  };

  const handlePreview = (): void => {
    drivers.speech.speak(t('voice.sample'), targetBcp47);
  };

  return (
    <section
      className={`gt-lab-settings__section ${className}`.trim()}
      aria-labelledby="lab-settings-section-voice"
    >
      <h3 id="lab-settings-section-voice" className="gt-lab-settings__section-title">
        {t('voice.label')}
      </h3>
      <div className="gt-voice-selector">
        <select
          id="gt-voice-select"
          className="gt-control gt-voice-selector__select"
          aria-label={t('voice.label')}
          aria-describedby="lab-settings-hint-voice"
          value={selectedValue}
          onChange={handleChange}
        >
          <option value="">{t('voice.automatic')}</option>
          {langVoices.map((voice, index) => {
            const id = getVoiceId(voice);
            const label =
              voice.localService === false
                ? tf('voice.networkOption', { name: voice.name })
                : voice.name;
            return (
              <option key={`${id}::${index}`} value={id}>
                {label}
              </option>
            );
          })}
        </select>
        <AccessibleButton
          type="button"
          className="gt-control gt-btn gt-btn--secondary gt-voice-selector__preview"
          aria-label={t('voice.preview')}
          onClick={handlePreview}
        >
          {t('voice.preview')}
        </AccessibleButton>
      </div>
      <p id="lab-settings-hint-voice" className="gt-lab-settings__hint gt-voice-selector__hint">
        {t('voice.ttsHint')}
      </p>
    </section>
  );
}
