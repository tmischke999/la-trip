# LA Travel App — Priority 2 implementation

**Feature:** Adding optional and spontaneous activities  
**Baseline:** Accepted Priority 1 source archive, SHA-256 656519eabd4817bc3dea76ca57dd932b737fbeb668d453f699d6fe029d92db1d  
**Implementation status:** Implemented and automated checks passed. Real-browser/mobile acceptance and deployment pending.

## User workflows

### Add an optional place

1. Select the intended day and open **Places**.
2. Locate a visible optional place, fallback, or unscheduled alternative; select **Add to day**.
3. Review the prefilled activity name, map location, and existing hours/notes. Assign start/end times if desired, or leave both empty for a flexible stop.
4. Select **Add activity**. The itinerary shows the new card with its original place details and pending completion state.
5. Return to Places: the same option now shows **In itinerary**, which opens its existing itinerary card. Duplicate selection of the same source place on the same day is rejected. An obvious existing planned title match also shows **In itinerary** instead of adding another card. This is not a general place-matching or deduplication engine; grouped original stops or aliases may still represent a place separately.

Only optional/fallback and already-visible alternative records have add controls. Definite places remain browse-only, as do restaurant suggestions. Existing fallback visibility and geographic grouping are unchanged.

### Add a spontaneous activity

1. Select the intended day, open **Itinerary**, and select **+ Add activity**.
2. Enter a required name. Start/end time, map location/address, and notes are optional. An end time requires a start time and cannot precede it. Times refer to the displayed Pacific itinerary day.
3. Save the activity. If time is provided, it is inserted before the next later timed event; when start times are equal, existing items appear first. Flexible additions appear after the existing schedule.
4. Complete or skip the activity using the same controls as a planned event. Resolved additions collapse automatically. Expand to reopen the detail or change status.

Adding an event does not rearrange, reschedule, or delete any original event. There is no automatic overlap detection, route recalculation, or booking adjustment; the planner decides how to accommodate additional stops. A supplied map location is visible as text and is also used for a Google Maps search. If omitted, no map link is created. Map results are not geocoded or independently verified.

### Edit and remove

**Edit** allows changing the name, optional times, map location/address, and note of an added activity. The event's ID, selected day, source identity, and existing completion status are retained. Changing time may reposition the card. Removing an added activity requires confirmation and removes its corresponding status. Original itinerary events are immutable and do not expose Edit/Remove.

Cancel discards the editor. Navigating to another day or tab also discards any unsaved draft. Reset day progress is hidden while the editor is open; when available, it resets the status of both original and added events but does not delete additions.

## Persistence and data migration

The original `data.js` remains byte-identical to Priority 1. The runtime merges additions with the selected day's original events rather than mutating planned data.

The same localStorage key, `la-trip-execution-v1`, now holds schema version 2:

```json
{
  "schemaVersion": 2,
  "eventStatuses": {
    "a5": "completed",
    "added-example": "skipped"
  },
  "addedActivities": [
    {
      "id": "added-example",
      "date": "2026-12-29",
      "source": "spontaneous",
      "sourceKey": null,
      "title": "Extra sightseeing stop",
      "location": "Example place",
      "note": "Optional note",
      "start": "14:00",
      "end": "14:30"
    }
  ]
}
```

- IDs use an `added-` prefix and random unique suffix; they are retained through edits and status changes.
- Dates use the stable calendar-date string rather than the displayed day index. Start/end use local 24-hour hour/minute strings; empty means unspecified. Day progress contains all original and added events.
- For optional places, `source=place` and a normalized name/area key connects the record to its source card. Custom activities use `source=spontaneous` and no source key. Duplicate source keys are prevented within the same date. Custom titles are not forced to be unique because multiple visits can be intentional.
- Priority 1 schema-version-1 state is migrated to version 2 while preserving all statuses. Legacy checkmarks remain supported as before and are retained unchanged. The upgrade is one way: Priority 1 code cannot interpret version 2 data and should not be used for new activity mutations.
- Invalid current-format data is not overwritten. Failed writes retain in-memory state, warn the user, and retry on the next mutation. Previous backup/restore limitations still apply; do not clear app/site storage when progress is valuable.
- A single browser/device is assumed. There is no synchronization across tabs, devices, or origins, and no automatic backup. Photos, restaurant visits, recap and export/import are separate backlog items.

## Source changes

| File | Change |
|---|---|
| `app.js` | Version-2 state, migration, addition CRUD, event merge/sort, inline editor, place-card actions and expanded progress/reset behavior |
| `styles.css` | Activity editor, responsive fields, mobile-friendly add/edit/remove actions |
| `sw.js` | Cache identifier changed to la-trip-v9 |
| `tests/priority1.test.js` | Updated schema/cache expectations; shared test fixture |
| `tests/helpers.js` | Shared mock storage and simulated DOM |
| `tests/priority2.test.js` | 21 new automated tests |
| `README_PRIORITY2.md` | Implementation and acceptance record |

All other files, including plan data, icons, banner, manifest, HTML shell and the previous implementation record, are unchanged. No additional runtime dependencies, external services or build steps are required.

## Local acceptance testing

Run from the existing development branch:

```sh
node --test tests/*.test.js
python3 -m http.server 8000
```

Open [http://localhost:8000](http://localhost:8000) with your existing test browser profile. Do not clear previous Priority 1 storage if verifying migration.

| Check | Steps and expected results |
|---|---|
| Existing progress | Before upgrading, record a completed and skipped planned item. Load Priority 2. Both still show the correct statuses and remain collapsed; other original planned items and times are unchanged. |
| Optional place | Day 1 > Places > WACKO / Soap Plant > Add to day. The form is prefilled. Enter a time (or leave blank) and save. The selected day contains a new pending card with original note/hours, map location and link; total increases by one. |
| Duplicate control | Return to WACKO / Soap Plant. It shows In itinerary and opens the same card rather than creating a duplicate. Day 4 > Places > Urban Light should open its existing scheduled card. |
| Alternative place | Day 7 > Places > select a visible unscheduled alternative. Save and verify it appears only on Day 7. |
| Spontaneous activity | Select + Add activity in Itinerary; enter a name, time, location and note. Save. The card is inserted by time; the original event order and times are preserved. |
| Flexible activity | Add an activity without times. It appears after the original schedule with Flexible displayed. |
| Validation and cancel | Submit an empty/whitespace-only title or end before start; no addition is saved. Cancel and verify no change. |
| Progress/collapse | Complete one added activity and skip another. Both collapse, original card statuses remain unchanged, and counts include additions. |
| Edit | Expand a completed addition; edit name or time. Verify the existing status/ID remains and it appears in its new position. |
| Remove | Cancel a removal; the activity stays. Confirm removal; the addition and its status disappear and the total decreases by one. Return to Places to confirm a removed source place can be added again. Original scheduled cards cannot be removed. |
| Persistence and isolation | Reload and switch days; added activity details and statuses persist and remain assigned to the intended day. |
| Reset | Reset only the selected day's progress; additions remain, all of that day's statuses return to pending, other days remain unchanged. |
| Food | Food tab still shows existing restaurants and map/menu links without new activity controls. |
| Mobile/reflow | Use narrow/mobile viewport and the intended phone. Verify form labels, native time input, tap targets, wrapping, scroll/focus and lack of horizontal overflow. |
| Offline | After the new app has loaded and cached online, turn off network. Add, edit, complete and reload; verify added activities and statuses persist. External maps require connectivity. |

39 automated tests pass (18 Priority 1 regression and 21 Priority 2 tests). Tests exercise production state functions and the production renderer/click/submit handlers through a minimal DOM fixture. They do not prove native time input, visual rendering, keyboard/touch behavior, real browser storage or PWA caching. Chromium's actual executable was unavailable in the implementation environment. Real-device and offline checks remain pending.

The service worker's existing network-first caching behavior was not redesigned; only the version was advanced to v9. The deployed branch has not been modified by this package.

