# LA Travel App — Priority 1 implementation

**Feature:** Completion, skipping and automatic collapsing  
**Source baseline:** la-trip-main.zip, SHA-256 fe8fb5801af7fdf31d8f0324bd28a91482c7f025d7e28ba99862b37ebeaf6216  
**Implementation status:** Implemented in the supplied source copy; automated state and simulated-DOM tests passed. Real browser/device verification and deployment are pending.

## User behavior

| Status | Display | Available actions |
|---|---|---|
| Pending | Expanded itinerary card with original schedule and details | Complete, Skip |
| Completed | Compact card showing time, title, and Completed | Tap the summary to expand; Undo to return to pending, or Skip instead |
| Skipped | Compact card showing time, title, and Skipped | Tap the summary to expand; Undo to return to pending, or Complete instead |

Both resolved statuses automatically collapse on selection and on reload or return to the day. Resolved cards remain in their original chronological position. Expanding a resolved card does not change its status; original notes, links, and transportation instructions remain accessible. Changing the status to pending expands the card again. Only the affected card is replaced when an individual status changes.

The day progress indicator displays the count completed out of the original total, plus separate skipped and pending counts. Skipped events are not counted as completed. All original scheduled events remain in the denominator.

The reset button prompts before returning all events on the current day to pending. Cancel does nothing; other days remain unchanged.

## Persistence and compatibility

The original planned itinerary (`data.js`) is unchanged. Source data and trip execution state are separate.

New progress storage: `la-trip-execution-v1`, a versioned JSON object.

```json
{
  "schemaVersion": 1,
  "eventStatuses": {
    "a5": "completed",
    "a6": "skipped"
  }
}
```

IDs absent from `eventStatuses` are pending. Ordinary changes and a day reset save the envelope to localStorage. This is the first portion of the actual-trip state model. It does not yet contain activity additions, restaurant visits, photos, memories, or backup/export data.

When the new key is absent, existing `la-trip-checkmarks-v1` true values migrate to completed; false values remain pending. The old key is retained unchanged. Once the new-format data exists it takes precedence, including when reset produces an empty map; old checkmarks are not imported a second time on normal reloads. Do not delete the new key as a routine reset, because the retained legacy key could then be migrated again.

Storage errors produce a visible warning instead of silently presenting progress as saved. A failed write leaves session state intact; a subsequent successful user action can retry saving it. Invalid or unsupported new-format saved data is preserved rather than overwritten; the app permits session-only use and warns the user. Malformed legacy data is retained and new changes can be saved.

This implementation is local-only and is designed for a single active user/page. Browser profile, device and origin determine storage availability. Parallel tabs, cross-device sync, export/import, and backup/restore are not implemented. Until backup/restore is delivered, do not clear browser or installed-app data if it contains important progress.

## Files

| File | Change |
|---|---|
| `app.js` | Versioned status store, migration, separate counters, event status actions, compact native disclosure cards, reset and warning handling |
| `index.html` | Live progress text region, visible storage-warning region and reset label |
| `styles.css` | Responsive state controls, compact completed/skipped cards and disclosure affordance |
| `sw.js` | Cache updated from la-trip-v7 to la-trip-v8 for the new assets |
| `tests/priority1.test.js` | Dependency-free state and simulated-DOM regression tests |
| `README_PRIORITY1.md` | This implementation and validation record |

No new runtime library, build system, server, database or external service is required. The four existing application files above are the only runtime files changed; the original data, imagery, icons and manifest are byte-identical to baseline.

## Run locally

From the extracted `la-trip-main` directory:

```sh
node --test tests/priority1.test.js
python3 -m http.server 8000
```

Open `http://localhost:8000/` in a browser. No npm install is required. Use a disposable browser profile for test progress if possible. Test data is scoped to this localhost origin and is not the same storage as the deployed site.

For an upgrade of the existing repository, copy the four changed runtime files into the repository root; optionally include the tests and this implementation record. Review the Git diff, run the tests, then commit/deploy through the existing GitHub Pages workflow. Do not replace data.js with an older copy if the trip plan has changed since the baseline. This package is based specifically on the identified ZIP; it has not been reconciled against any newer repository changes. Do not clear live browser data during upgrade because existing checkmarks are required for migration.

## Verification

18 automated tests passed under Node.js 24.24.0. They evaluate the actual state-store code (including simulated storage errors) and execute the actual app rendering and click handlers against a minimal DOM fixture. This is not a real browser or screen rendering test.

| Acceptance criterion | Result |
|---|---|
| All nine days and all 78 existing events remain in order; no planned-data mutation | Pass — automated |
| Complete and skip are distinct, mutually exclusive statuses | Pass — automated |
| Completed/skipped cards render as closed details; later state changes close them again | Pass — simulated DOM |
| Expanded resolved content retains original map and route elements; undo restores pending card | Pass — simulated DOM |
| Separate completed, skipped, pending counts | Pass — automated |
| Reload using the same simulated storage restores progress and collapse state; day/tab switching preserves status | Pass — simulated DOM |
| Reset cancellation and day-only reset | Pass — simulated DOM |
| Older true checkmarks migrate, legacy data unchanged, reset not resurrected | Pass — automated |
| Failed writes warn and remain available in memory; subsequent successful action persists | Pass — automated |
| Invalid/newer stored data is not overwritten | Pass — automated |
| Cache version advanced and precache file paths exist | Pass — static |
| Native details expansion/keyboard and pointer behavior, mobile layout, touch targets, real localStorage | Pending — actual browser/device |
| PWA update from prior cache, offline reopen, persistence with airplane mode | Pending — actual browser/device |

## Required mobile smoke test before travel

In a test browser/profile, or using disposable progress on the intended phone:

1. Open the app online. Check the schedule on a narrow viewport; confirm Complete and Skip are easy to tap and do not cause horizontal overflow. Verify the Today, Places, and Food controls.
2. On one day, complete one event and skip another. Confirm both collapse in place, status labels remain legible, and progress shows separate counts. Expand each summary by tapping it and verify original details, links, and route instructions. Undo one, change the other's status, and verify counts.
3. Mark an event on another day. Reload; navigate away and back. Confirm both days retain statuses and completed/skipped cards are collapsed.
4. Open/reset a day; cancel and verify no change. Confirm reset and verify the other day's status is unaffected.
5. Upgrade a test profile with legacy true/false checkmarks and the previous PWA cache. Confirm legacy true values become completed and that existing completed events are not lost. Do not clear site data to simulate the upgrade.
6. Once online resources are fully loaded and the service worker is active, launch the installed app or reload while offline. Verify the itinerary is available, change an event status, close/reopen while still offline, and verify the status persists. External map/menu URLs require connectivity.
7. Test keyboard focus on desktop and VoiceOver/TalkBack where available; confirm summary controls correctly announce their state and counts. Test 320px width or equivalent zoom/reflow with no unintended horizontal scroll.
8. Verify return to connectivity and app update behavior.

The environment used for implementation lacks a working Chromium executable, so real-browser smoke tests, visual layout, native disclosure, platform storage, and offline operation were not executed. The actual deployed site was not changed or inspected. Do not treat this package as production-validated until the above checks have passed.

## Scope and remaining backlog

This change does not implement activity additions, restaurant tracking, memories/photos, daily recap/sharing, or backup/restore. It also does not change the existing route grouping, map URL logic, restaurant data, itinerary dates, or service-worker network-first strategy beyond bumping the cache name. Broader cache/error concerns from the current-state baseline remain. A versioned local state envelope is introduced now to provide a migration point for subsequent features.
