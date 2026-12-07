# i18n audit: strings added since b46a823 (en / hi / gu)

Read-only audit by Claude Code, 2026-12-06. Scope: 107 new keys in `frontend/src/i18n/index.ts`, hi/gu phrases in `flow/commands.ts`, `core/barQuery.ts`, `guide/semantic.ts` (landmarks), `flow/drawBack.ts`. Translation quality is not judged; all hi/gu text is machine translated.

Checked by script: no key is missing in any language, and every key has the same `{placeholders}` in en, hi and gu.

## Defects, worst first

1. **Not listed as machine-translated (42 keys)**: missing from `docs/user-test/translation-review.csv/.md`: all `drawBack.*` (22), `camera.*` (7), `ask.*.typed` and `ask.closeBox` (6), `capture.photoLost`, `compass.sideLength`, `explore.readAll*` (3), `ink.mismatch`, `overview.geometry.lengths`. Fix: add rows with empty "OK?" columns.
2. **`bars.unnamed`, `bars.total`, `bars.totalPartial`, `help.bars`, gu**: in Gujarati "બાર" also means "twelve", so "4 બારમાંથી" can be heard as "out of 4 twelves" and "બાર 3" as "twelve three". Fix: use "સ્તંભ" (it is already accepted in `BAR_HI_GU`).
3. **Same keys, hi**: "बार" also means "times", so "{n} बार से" can be heard as "{n} times". Fix: "{n} स्तंभों से".
4. **`drawBack.empty`, hi + gu**: the English word "Cancel" is left in, but the button is labelled रद्द करें / રદ કરો. Fix: use the button label.
5. **`drawBack.start`, hi + gu**: "TalkBack" and "Back" are in Latin script, while `help.touch` says "स्क्रीन रीडर" and `host.saved.emptyNext` says "बैक". Fix: use one form in both places.
6. **`drawBack.misplaced`, hi**: "कोना B और नीचे होना चाहिए" can be heard as "corner B and down". Fix: "थोड़ा और {dir}".
7. **Landmark zero commands, hi + gu**: the app says "कटान" / "છેદન", but the commands accept only "शून्य" / "શૂન્ય". Fix: add "अगला कटान", "આગલું છેદન" and the count forms.
8. **`drawBack.phrases`, hi + gu**: the phrase is the transliteration "ड्रॉ इट बैक" / "ડ્રો ઇટ બેક". A hi-IN recogniser more likely writes this in Latin script, which is covered only because English phrases are matched in every language. The phrase is also matched as a substring, so a question that contains "याद से बनाओ" opens Draw It Back. Fix: match the whole phrase only.
9. **`bars.max/min.one`, hi + gu**: "{value} पर" is a word-for-word "at" and sounds odd when spoken. Fix: "{name} सबसे बड़ा है: {value}।"
10. **`help.angle`, en**: "Ask angle at B to hear..." reads ambiguously. Fix: "Say 'angle at B' to hear...".
11. **Minor, gu**: the word for graph is "ગ્રાફ" (drawBack) in some strings and "આલેખ" (landmark) in others. Pick one.
