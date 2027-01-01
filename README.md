# ASCEND — Habit System

ASCEND is an RPG-inspired habit tracker built as an installable Progressive Web App (PWA). The interface is in English.

## Features

- **Home:** player profile, total XP, rank, hourly daily schedule, habit checklists, and tomorrow’s to-do preview.
- **Habits:** create, edit, and delete habits; choose an icon, color, weekdays, reminder time, location, description, and XP reward. Every habit uses a simple completion checklist.
- **To-do:** create, edit, and delete reminders with a title, description, date, and optional time.
- **Progress:** current streak, time since started, completions, missed days, consistency, and 30/90/365-day heatmaps.
- **XP & ranks:** earn XP when a habit is checked as complete. The app includes 60 rank steps.
- **Local storage:** IndexedDB with a localStorage fallback. Data stays on the device unless browser/site data is cleared.
- **Backup & restore:** export and import a JSON backup from Settings.
- **Offline:** the service worker caches the app shell after the first visit over HTTPS or localhost.

## Run locally

From this folder, run:

```bash
python -m http.server 8000
```

Then open `http://localhost:8000`.

## Publish with GitHub Pages

1. Create a GitHub repository.
2. Upload **all files inside this folder** to the repository root (do not upload only the ZIP).
3. Open **Settings → Pages**.
4. Select **Deploy from a branch**, choose the `main` branch and `/ (root)`, then save.
5. Open the generated HTTPS URL on your phone.
6. Android: in Chrome, choose **Install app** or **Add to Home screen**. iPhone: in Safari, choose **Share → Add to Home Screen**.

## Important data notes

- Data is stored locally in each browser/device. It does not automatically sync between PC and phone. Use **Export Backup** and **Import Backup** to move data.
- Clearing browser/site storage, deleting the browser profile, or resetting the device can remove local data. Export backups regularly.
- Web reminders are checked only while the app is open. The browser/OS does not guarantee timely reminders after the app is fully closed.
- Keep `index.html`, `app.js`, `styles.css`, `sw.js`, the manifest, and icon files together in the repository root.


## Latest update — Checklist-only habits

Numeric Target has been removed from the habit system. Every habit is completed with a checkbox and awards its XP reward when checked. The habit form no longer asks for a goal type or numeric value. Legacy numeric habits are automatically migrated to checklist habits while existing completion logs and earned XP are retained. The service worker cache version is bumped so installed phones can fetch the updated app.
