# Final trip polish (v14)
This incremental package applies to the v13 photo-sharing update.
- Memories are note-only for the trip. All photo selection, galleries, and native sharing buttons are paused through two constants at the top of memories.js. Existing attached photos, including photo-only memories, remain in IndexedDB and backup/restore. The storage schema is unchanged.
- Daily recap is editable. Copy recap copies text for pasting into a standard Facebook post with manually selected phone photos. Save recap remains available.
- Floating Top button appears after scrolling 300px on any tab, retains current day/tab, respects reduced motion, and returns to the page header. It accounts for the iPhone bottom safe area.
- Cache version v14. Do not clear browser site data.

Install by extracting this flat update ZIP directly into the existing la-trip repository. Run node --test tests/*.test.js (74 passing tests). Commit and push to the GitHub Pages deployment branch using your existing process.
On iPhone, refresh online, open Memories and verify note-only form, Copy recap and no Share buttons. Scroll down in Itinerary, Places, Food and Memories and tap Top. Confirm previously saved progress persists. Automated tests use a simulated DOM; actual mobile layout and clipboard permissions still require device verification.
