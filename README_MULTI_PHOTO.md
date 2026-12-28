# Multi-photo memories

- Select several photos at once when creating a memory.
- Use **+ Add photos** on an existing memory to add more at any time.
- Save or remove individual photos without deleting the remaining photos or note.
- Use **Share memory** on supported phones to share one memory with all its pictures. The daily recap share includes every photo for the selected day if the device accepts that batch.
- No app-imposed photo-count limit. Native device and receiving app restrictions still apply. Facebook may ignore share-sheet text/kind or reject a batch; use Copy recap and select the desired original photos in Facebook instead. If native sharing rejects the collection, the app explicitly reports this rather than sharing only text.
- Existing single-photo memories are read as one-photo collections; older v1 backups are still accepted. Newly exported backups are v2 and include every photo. Original photos are unchanged. Pictures are resized as before, and existing storage and total 150 MB backup size constraints still apply.
- Service worker cache version la-trip-v12; no itinerary data changes or new dependencies.

## Apply patch

From the current main branch of la-trip, with a clean working tree, run:
```sh
unzip -o ~/Downloads/LA_Travel_App_Multi_Photo_Update.zip
node --test tests/*.test.js
```

Expected: 72 passing automated tests, including simulated multi-photo selection, append, remove, legacy migration, backup/restore and share payload checks. Actual mobile image selection and Facebook handoff remain to be validated. Before collecting trip data, create a memory with 3 photos, add a fourth, remove one, reload and check the three remaining photos. Open the share sheet without publishing test content. Back up before making changes to saved trip data, and never clear site data to refresh the app.
