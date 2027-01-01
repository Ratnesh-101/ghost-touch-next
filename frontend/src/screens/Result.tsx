/**
 * Teacher Result screen (`#r=...` and `#r=demo`).
 *
 * Displays the original diagram and the student's Draw It Back strokes side by side
 * (stacked on narrow screens), recomputes the shape verdict on the teacher's device,
 * and lets the teacher either send the diagram back with an editable note (`#s=`)
 * or move on without saving anything.
 */
import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type JSX } from 'react';
import { AccessibleButton } from '../components/AccessibleButton';
import { isShareEnvOn } from '../config/features';
import { gradeDrawing } from '../core/drawBack';
import type { DiagramScene } from '../core/scene';
import { speakableName } from '../core/speakable';
import { canWebShare, copyToClipboard, getShareOrigin, shareViaWebShare } from '../drivers/clipboard';
import { parseResultHash } from '../drivers/hashRoute';
import {
  fitStrokesUniformly,
  formatTeacherVerdict,
  isTriangleMisplacedCorner,
  misplacedCornerLabels,
  originalSvgAlt,
  resultHeadingText,
  sceneSvgBox,
  studentSvgAlt,
} from '../flow/result';
import { getLang, subscribeLang, t } from '../i18n';
import { encodeShare, LIMITS, shareUrl, ShareError, type ShareErrorCode } from '../share';
import { DEMO_SCENE, DEMO_STROKES } from '../share/demoResult';
import { decodeResult } from '../share/result';
import { ShareError as ShareErrorScreen } from './ShareError';

export interface ResultProps {
  hash: string;
  onGoToStart: () => void;
}

type DecodedState =
  | { ok: true; isDemo: boolean; scene: DiagramScene; strokes: readonly (readonly { x: number; y: number }[])[] }
  | { ok: false; code: ShareErrorCode };

function resolvePayload(hash: string): DecodedState {
  const token = parseResultHash(hash);
  if (token === 'demo') {
    return { ok: true, isDemo: true, scene: DEMO_SCENE, strokes: DEMO_STROKES };
  }
  try {
    const payload = decodeResult(hash);
    return { ok: true, isDemo: false, scene: payload.scene, strokes: payload.strokes };
  } catch (err) {
    const code: ShareErrorCode = err instanceof ShareError ? err.code : 'bad-format';
    return { ok: false, code };
  }
}

export function Result({ hash, onGoToStart }: ResultProps): JSX.Element {
  const lang = useSyncExternalStore(subscribeLang, getLang, getLang);
  const noteId = useId();
  const originalTitleId = useId();
  const studentTitleId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const hashRef = useRef(hash);
  hashRef.current = hash;
  const isSendingRef = useRef(false);

  const decoded = useMemo(() => resolvePayload(hash), [hash]);

  const verdict = useMemo(() => {
    if (!decoded.ok) return null;
    return gradeDrawing(decoded.scene, decoded.strokes);
  }, [decoded]);

  const defaultNote = useMemo(() => {
    if (!verdict) return '';
    return formatTeacherVerdict(verdict).slice(0, LIMITS.maxNote);
  }, [verdict, lang]);

  const [renderedHash, setRenderedHash] = useState(hash);
  const [note, setNote] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);

  if (renderedHash !== hash) {
    setRenderedHash(hash);
    setNote(null);
    setStatusMsg(null);
    isSendingRef.current = false;
    setIsSending(false);
  }

  useEffect(() => {
    headingRef.current?.focus();
  }, [hash]);

  if (!decoded.ok || !verdict) {
    return (
      <ShareErrorScreen
        code={decoded.ok ? 'bad-format' : decoded.code}
        onGoToStart={onGoToStart}
        canSpeak={false}
      />
    );
  }

  const { scene, strokes, isDemo } = decoded;
  const shareEnabled = isShareEnvOn();
  const heading = resultHeadingText(verdict);
  const verdictText = formatTeacherVerdict(verdict);
  const showTriangleCaveat = isTriangleMisplacedCorner(scene, verdict);
  const flaggedLabels = misplacedCornerLabels(verdict);
  const flaggedSet = new Set(flaggedLabels.map((l) => l.toLowerCase()));

  const box = sceneSvgBox(scene);
  const ptById = new Map((scene.points ?? []).map((p) => [p.id, p]));
  const fittedStrokes = fitStrokesUniformly(strokes, box);

  const originalAlt = originalSvgAlt(scene, flaggedLabels);
  const studentAlt = studentSvgAlt(strokes, verdict);

  const handleSendBack = async (): Promise<void> => {
    if (!shareEnabled || isSendingRef.current) return;
    isSendingRef.current = true;
    setIsSending(true);
    setStatusMsg(null);
    const hashAtStart = hash;
    try {
      const encoded = encodeShare({
        v: 1,
        scene,
        verifiedBy: '',
        note: (note ?? defaultNote).trim(),
        verifiedAt: new Date().toISOString(),
      });
      const url = resultUrlSafeShare(getShareOrigin(), encoded);
      if (canWebShare()) {
        let shareErrored = false;
        const shared = await shareViaWebShare(
          {
            title: scene.title?.trim() || t('share.gate.heading'),
            url,
          },
          () => {
            shareErrored = true;
          },
        );
        if (hashRef.current !== hashAtStart) return;
        if (shared) {
          setStatusMsg(t('result.sentConfirm'));
        } else if (shareErrored) {
          const copied = await copyToClipboard(url);
          if (hashRef.current !== hashAtStart) return;
          setStatusMsg(copied ? t('result.copiedConfirm') : t('result.sendFailed'));
        } else {
          setStatusMsg(null);
        }
      } else {
        const copied = await copyToClipboard(url);
        if (hashRef.current !== hashAtStart) return;
        setStatusMsg(copied ? t('result.copiedConfirm') : t('result.sendFailed'));
      }
    } catch {
      if (hashRef.current !== hashAtStart) return;
      setStatusMsg(t('result.sendFailed'));
    } finally {
      isSendingRef.current = false;
      setIsSending(false);
    }
  };

  const handleMoveOn = (): void => {
    setStatusMsg(t('result.movedOnConfirm'));
  };

  return (
    <main className="gt-result" data-testid="result-screen">
      <header className="gt-result__header">
        {isDemo && (
          <span className="gt-result__demo-badge" data-testid="result-demo-badge">
            {t('result.demoBadge')}
          </span>
        )}
        <h1 ref={headingRef} tabIndex={-1} className="gt-result__title" data-testid="result-heading">
          {heading}
        </h1>
        <p className="gt-result__verdict" data-testid="result-verdict">
          {verdictText}
        </p>
        <p className="gt-result__disclaimer" data-testid="result-disclaimer">
          {t('result.disclaimer')}
        </p>
        {showTriangleCaveat && (
          <p className="gt-result__caveat" data-testid="result-triangle-caveat">
            {t('result.triangleCaveat')}
          </p>
        )}
      </header>

      <section className="gt-result__panels" aria-label={t('result.comparisonLabel')}>
        <div className="gt-result__panel">
          <h2 className="gt-result__panel-title">{t('result.original')}</h2>
          <div className="gt-result__svg-wrap">
            <svg
              className="gt-result__svg"
              data-testid="result-original-svg"
              viewBox={`0 0 ${box.width} ${box.height}`}
              role="img"
              aria-label={originalAlt}
              aria-labelledby={originalTitleId}
            >
              <title id={originalTitleId}>{originalAlt}</title>

              {scene.axes && typeof scene.axes.x_axis_y === 'number' && (
                <line
                  className="gt-result__svg-axis"
                  x1={0}
                  y1={scene.axes.x_axis_y * box.height}
                  x2={box.width}
                  y2={scene.axes.x_axis_y * box.height}
                />
              )}
              {scene.axes && typeof scene.axes.y_axis_x === 'number' && (
                <line
                  className="gt-result__svg-axis"
                  x1={scene.axes.y_axis_x * box.width}
                  y1={0}
                  x2={scene.axes.y_axis_x * box.width}
                  y2={box.height}
                />
              )}

              {(scene.segments ?? []).map((seg) => {
                const a = ptById.get(seg.a);
                const b = ptById.get(seg.b);
                if (!a || !b) return null;
                return (
                  <line
                    key={seg.id}
                    className="gt-result__svg-line"
                    x1={a.x * box.width}
                    y1={a.y * box.height}
                    x2={b.x * box.width}
                    y2={b.y * box.height}
                  />
                );
              })}

              {(scene.polylines ?? []).map((pl) => {
                if (!pl.points || pl.points.length < 2) return null;
                const pts = pl.points
                  .map(([x, y]) => `${(x * box.width).toFixed(2)},${(y * box.height).toFixed(2)}`)
                  .join(' ');
                return (
                  <polyline
                    key={pl.id}
                    className="gt-result__svg-line"
                    points={pts}
                  />
                );
              })}

              {(scene.bars ?? []).map((bar) => {
                const x = Math.min(bar.x0, bar.x1) * box.width;
                const y = Math.min(bar.y_base, bar.y_top) * box.height;
                const w = Math.abs(bar.x1 - bar.x0) * box.width;
                const h = Math.abs(bar.y_base - bar.y_top) * box.height;
                return (
                  <rect
                    key={bar.id}
                    className="gt-result__svg-line"
                    x={x}
                    y={y}
                    width={w}
                    height={h}
                  />
                );
              })}

              {(scene.points ?? []).map((pt) => {
                const cx = pt.x * box.width;
                const cy = pt.y * box.height;
                const name = speakableName(pt.label ?? undefined, pt.id);
                const isFlagged =
                  (name && flaggedSet.has(name.toLowerCase())) ||
                  (pt.label && flaggedSet.has(pt.label.toLowerCase())) ||
                  flaggedSet.has(pt.id.toLowerCase());
                return (
                  <g key={pt.id}>
                    {isFlagged && (
                      <circle
                        className="gt-result__svg-ring"
                        data-testid={`result-ring-${name || pt.id}`}
                        cx={cx}
                        cy={cy}
                        r={12}
                      />
                    )}
                    <circle className="gt-result__svg-point" cx={cx} cy={cy} r={4} />
                    {name && (
                      <text
                        className="gt-result__svg-label"
                        x={cx > box.width - 28 ? cx - 8 : Math.max(8, cx + 8)}
                        y={cy < 20 ? cy + 16 : Math.min(box.height - 6, cy - 8)}
                        textAnchor={cx > box.width - 28 ? 'end' : 'start'}
                      >
                        {name}
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>
          </div>
        </div>

        <div className="gt-result__panel">
          <h2 className="gt-result__panel-title">{t('result.studentDrawing')}</h2>
          <div className="gt-result__svg-wrap">
            <svg
              className="gt-result__svg"
              data-testid="result-student-svg"
              viewBox={`0 0 ${box.width} ${box.height}`}
              role="img"
              aria-label={studentAlt}
              aria-labelledby={studentTitleId}
            >
              <title id={studentTitleId}>{studentAlt}</title>
              {fittedStrokes.length === 0 ? (
                <text
                  className="gt-result__svg-label"
                  x={box.width / 2}
                  y={box.height / 2}
                  textAnchor="middle"
                  data-testid="result-student-empty"
                >
                  {t('result.verdict.empty')}
                </text>
              ) : (
                fittedStrokes.map((stroke, idx) => {
                  if (stroke.length === 0) return null;
                  if (stroke.length === 1) {
                    return (
                      <circle
                        key={idx}
                        className="gt-result__svg-point"
                        cx={stroke[0]!.x}
                        cy={stroke[0]!.y}
                        r={3}
                      />
                    );
                  }
                  const pts = stroke
                    .map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`)
                    .join(' ');
                  return (
                    <polyline
                      key={idx}
                      className="gt-result__svg-student"
                      points={pts}
                    />
                  );
                })
              )}
            </svg>
          </div>
        </div>
      </section>

      <section className="gt-result__actions-card">
        {shareEnabled && (
          <>
            <label htmlFor={noteId} className="gt-result__note-label">
              {t('result.noteLabel')}
            </label>
            <textarea
              id={noteId}
              data-testid="result-note-input"
              className="gt-result__note-input"
              maxLength={LIMITS.maxNote}
              value={note ?? defaultNote}
              onChange={(e) => setNote(e.target.value)}
            />
          </>
        )}

        <div className="gt-result__buttons">
          {shareEnabled && (
            <AccessibleButton
              data-testid="result-send-back"
              className="gt-control gt-btn gt-btn--primary"
              onClick={handleSendBack}
              disabled={isSending}
            >
              {t('result.sendBack')}
            </AccessibleButton>
          )}

          <AccessibleButton
            data-testid="result-move-on"
            className="gt-control gt-btn gt-btn--secondary"
            onClick={handleMoveOn}
          >
            {t('result.moveOn')}
          </AccessibleButton>

          <AccessibleButton
            data-testid="result-go-to-start"
            className="gt-control gt-btn gt-btn--secondary"
            onClick={onGoToStart}
          >
            {t('share.goToStart')}
          </AccessibleButton>
        </div>

        {!shareEnabled && (
          <p className="gt-result__disclaimer" data-testid="result-share-unavailable">
            {t('result.shareFlagNote')}
          </p>
        )}

        <p
          className="gt-result__status"
          role="status"
          aria-live="polite"
          data-testid="result-status"
        >
          {statusMsg ?? ''}
        </p>
      </section>
    </main>
  );
}

function resultUrlSafeShare(origin: string, encoded: string): string {
  return shareUrl(origin, encoded);
}
