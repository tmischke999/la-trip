# Priority 3 — Restaurant visit tracking

From Food, select **Add to meal** on an existing restaurant, or **+ Add restaurant** for an unlisted restaurant. Choose an existing meal or an extra stop (snack, drinks, meal, etc.). Existing meal assignments retain their original time and completion status; extra stops have an optional time and are included in the day's progress.

Complete or skip the resulting itinerary card. The Food list reflects selected, visited or skipped restaurants. Expand a resolved card to undo, edit or remove the selection. Removing an assignment restores the original meal; removing an extra stop removes its status.

The existing local storage key is retained and the state schema upgrades to version 3. Previously saved completion statuses and added activities are preserved. The planned trip data is unchanged. Restaurant tracking is device-local; the Food list identifies matching restaurant names, not unique branches. No new external services or dependencies.

## Apply and test

Copy app.js, styles.css, sw.js, tests/*.js, and this README into the repository. Run `node --test tests/*.test.js` (51 expected passing tests). Start the existing local server and refresh the page. Verify:
- Choose a Food suggestion for an existing meal: name changes, count and time stay the same.
- Complete and undo a restaurant visit; verify Food reflects the status.
- Add an unlisted snack with a time; verify the extra itinerary card and progress.
- Edit/remove a restaurant and reload; verify prior activities and day progress remain.
- Test on your phone before travel. Do not clear site data to refresh the app.

Service worker cache version: la-trip-v10. Automated tests use a simulated DOM; physical-device testing is still needed.
