# Arbeitszeit

Android app (React + TypeScript + Vite + Capacitor) to track daily working times and breaks,
sync start/end of day from Strava cycling activities, and export a monthly Excel timesheet.

## Setup
1. Put your Excel timesheet template at `public/template.xlsx` (not in the repo). It must use the
   layout of the original: day rows 8-38, columns A-N, month in `I3`, year in `I4`.
2. `npm install`, then `npm run dev` (browser) or `npm run sync` + build in `android/` (needs JDK 21).
3. Strava: create an API app, set the callback domain to `strava`, enter client ID/secret in the app's Settings.

Tests: `npm test`.
