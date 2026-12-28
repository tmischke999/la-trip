# LA Travel App — priorities 4, 5 and 6

**Update:** See README_MULTI_PHOTO.md for the follow-up multi-photo release (72 tests, service worker v12). The following describes the original v11 release.

This cumulative package includes every update through Priority 6, starting from the accepted Priority 2 source. No changes to the original itinerary data, icons or manifest.

## Install

From the local la-trip repository:
```bash
unzip -o ~/Downloads/LA_Travel_App_Trip_Ready.zip -d /tmp/la-trip-ready
cp /tmp/la-trip-ready/la-trip-main/{app.js,memories.js,index.html,styles.css,sw.js} .
mkdir -p tests
cp /tmp/la-trip-ready/la-trip-main/tests/*.js tests/
cp /tmp/la-trip-ready/la-trip-main/README_PRIORITY*.md .
node --test tests/*.test.js
```

All 65 tests should pass. Start the local server (if not already running) with `python3 -m http.server 8000 --bind 127.0.0.1` and open http://localhost:8000. Use a normal refresh while online to update the service worker. Do not clear browser site data.

## What changed

- **Restaurant tracking:** choose a suggested or unlisted restaurant for an existing meal or extra stop. Complete or skip it and see its status in the Food tab.
- **Memories:** open the Memories tab for a day, or use Add memory inside an expanded completed itinerary card. Save a note, a photo, or both. Entries can be edited or deleted; each entry holds one image. Photos are resized to JPEG at up to 1600 pixels on the long side and stored on the device, separately from progress. Keep original photos in your Photos app.
- **Daily recap:** edit the generated text in Memories; it includes completed itinerary items (including selected restaurants) and memory notes. Copy, save as text, or use the phone’s system share sheet when supported. Compatible share targets can receive photo attachments too; otherwise save photos individually and attach them manually. No automatic Facebook posting or account linking.
- **Backup and restore:** Back up trip downloads one JSON file containing all dates, progress, restaurants, added activities, notes and compressed photos. Restore backup validates the selected file and asks for confirmation before replacing all existing trip data. Keep a backup in Files or another safe location; the JSON is not encrypted. Backup size limit 150 MB.

Storage remains device/browser-specific. There is no sync, account, server or new dependency. Browser storage may be cleared or evicted; back up regularly. Offline map and menu links still need connectivity. Unsupported image formats may need conversion to JPEG or PNG on the device.

## Acceptance smoke test (on the actual phone after deployment)

1. Select a day and confirm the original itinerary and existing progress are preserved. Add a Food suggestion to an existing meal, complete it and verify the Food tab shows Visited. Undo test progress afterward.
2. In Memories, save a test note with a picture. Reload and check the picture and note are present, then switch dates to verify isolation.
3. Complete a test activity; verify it and the saved note appear in the editable recap. Copy the recap or open the phone share sheet (do not publish test content).
4. Back up the trip and confirm the JSON file is visible in Files/Downloads. Change a test status, restore the saved file, and confirm the earlier status and photo return. This intentionally replaces all progress and memories; test before collecting actual trip data, or use a separate test browser.
5. Open the deployed app online, wait for the offline-ready message, then turn on airplane mode and reload normally. Confirm the itinerary, saved photo and note still load. Turn connectivity back on and remove test entries.
6. Install/add to Home Screen if desired; if your device treats it as a separate storage context, use the installed app for the entire trip and restore your backup there if necessary.

Tests validate state, migrations, rendering in a simulated DOM, and a simulated IndexedDB adapter. Actual photo decoding, native share sheet, downloads, service-worker behavior and physical-phone storage must be verified in a real browser. No live browser binary was available in the package-building environment.

## Architecture and release

- app.js: existing itinerary logic and version-3 localStorage schema, shared validation and verified restore.
- memories.js: independent IndexedDB database for memories; photo compression, recap, backup import/export and UI.
- index.html / styles.css: Memories tab and footer backup controls.
- sw.js: cache la-trip-v11, including memories.js. Existing assets unchanged.
- tests/priority456.test.js: 14 additional tests. Total: 65.
