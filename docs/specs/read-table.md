# Feature: Read table

Speak all values of a bar chart or graph landmarks in left-to-right order, offline, with no AI call.

## Triggers
- **Button**: "Read table" (`data-testid="explore-read-table"`, >= 48x48 px) on Explore for `bar_chart` (with >= 1 bar) and `function_graph` (with >= 1 landmark). Hidden on geometry, empty scenes, Raw Mode, and `unknown`.
- **Voice / typed commands**: whole-phrase matches in English (`"read table"`, `"read the values"`, `"read all values"`), Hindi, and Gujarati (Hindi/Gujarati machine-translated, marked for native review).

## What is spoken
- **Bar chart**: sorted left-to-right by `x0`. Each bar speaks `"Bar {index} of {total}: {name}, {value}."` (or `"Bar {index} of {total}: {name}, no value."` when missing/non-finite), ending with `"Total {total} bars."` (or `"Total 1 bar."`). Machine ids (`b1`, `bar_1`, `raw_p1`) fall back to `"bar {index}"` (`bars.unnamed`).
- **Graph**: peaks, troughs, and x-axis crossings from `core/landmarks.ts` sorted left-to-right by `x`. Each speaks `"{index} of {total}: {kind}, {pos}."` using coarse position (`getCoarsePosition`)—no invented numeric coordinates—ending with `"Total {total} landmarks."` (and `landmark.noAxis` if `zeros === null`).
- **Long tables**: capped at first 20 items (`READ_TABLE_CAP = 20`), then speaks `"Total {total} bars/landmarks. {more} more not read."`
- **Help**: `help.readTable` included in Explore Help and `help` command on eligible bar charts and graphs (not geometry or Raw Mode).

## Edge cases
- Raw Mode, `unknown`, `geometry`, empty bar charts, or graphs with 0 landmarks: button hidden; command speaks `"Read table is not available for this diagram."`
- Stops active Sound Sketch if running; emits no network fetch, haptics, or tones; never swallows Ask questions.

## How to verify
1. `cd frontend && npx tsc --noEmit && npm test` (pure `readTable.core.test.ts`, `readTable.commands.test.ts`, `readTable.explore.test.tsx`).
2. Playwright e2e: `frontend/e2e/explore.readTable.spec.ts` (48x48 target, canvas stability, spoken output, Gujarati layout).
