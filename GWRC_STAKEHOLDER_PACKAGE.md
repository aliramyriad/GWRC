# GWRC Park Issue Reporter — stakeholder handover


Kia ora,

Thanks for the request. Below is a short pack covering the three areas you asked for.

### 1) Snapshots of layout and “tools” (features)

I’m attaching screenshots of the delivered interface, including:

- **Public (user) side:** landing choice → park selection → issue report steps (photo with library vs camera, location, category, notes) → success screen with reference number; plus “Share a park idea” (suggestion) flow with optional map pin.
- **Admin side:** login → **Map & records** (filterable map with issue pins and suggestion pins, searchable lists, status updates) → **Data** view (statistics, trends with selectable time ranges, park/theme breakdowns, suggestions heatmap, Supabase archive summary where configured).

If you’d like specific labels on each screenshot, I can resend a short PDF with captions.

### 2) Languages, data flow, and example “code block”

- **Languages:** HTML, CSS, vanilla **JavaScript** (single-page behaviour in `js/app.js`).
- **Libraries (loaded from CDN):** **Leaflet** (maps), **Chart.js** (charts on the Data page), **exifr** (optional GPS read from photo EXIF), **Supabase JS** (shared database when configured), **leaflet.heat** (suggestion density map).

**Data flow (plain language):**

1. User submits an **issue report** or **park idea** → record is stored locally for the session/device (**`localStorage`**, key `gwrc_reports`) so the app works offline as a prototype.
2. If **Supabase** is configured, each submission is also **upserted** to table **`gwrc_submissions`** (full JSON `payload` plus `report_id`, `type`, `park`, `status`, timestamps). Status changes from the admin panel update the same row.
3. **Suggestions** are auto-tagged with one or more **themes** (keyword rules, e.g. Amenities, Tracks & Access) for charts; this is rule-based, not machine learning.
4. When staff mark an item **Resolved**, it stays in the **Resolved** list for **48 hours**, then is **privacy-scrubbed** (image re-encoded to strip embedded EXIF; lat/lng removed from stored payload), **archived** to **`gwrc_archived_reports`** in Supabase, removed from **`gwrc_submissions`**, and removed from the active local list. A small **Archived records** panel can show recent archive rows when Supabase is connected.

**Small illustrative code block** (conceptual — real logic lives in `js/app.js`):

```javascript
// After building a report object { id, park, category, status, createdAt, ... }
reports.unshift(report);
saveReports(); // localStorage
void upsertSubmissionToSupabase(report); // Supabase gwrc_submissions, if configured
```

SQL for Supabase tables is documented in **`SUPABASE_SETUP.md`** in the project repo.

### 3) Linkages, display, and other considerations

- **Linkage to GWRC internal systems:** today the app is a **static front-end** with optional **Supabase** backing. There is **no** automated feed into your existing in-staff track-issue system yet; that would be a **phase 2** via API, scheduled import, or middleware with proper **authentication**, **RLS**, and **audit** requirements.
- **Display:** operational views (map + lists + status) and analytical views (Chart.js trends, bar charts, theme tables, heat layer) read the same underlying report list (and Supabase where used).
- **Security / privacy:** prototype admin login is **front-end only** (not production-grade). **Supabase keys** should not be embedded in public builds long-term; use **server-side** endpoints or **Supabase Auth** + tight **RLS** for production. **HTTPS** hosting is assumed for geolocation and camera access on mobile browsers.
- **Mobile:** photo step uses a modal to choose **photo library** (multi-select) vs **camera** (`capture`), sized for touch; maps use Leaflet.

Happy to walk through this on a short call or adjust the pack if you need a different format (e.g. Word/PDF with numbered figures).

Ngā mihi,  
Ali

---

## Technical summary (for attachment body)

| Area | Detail |
|------|--------|
| **Delivery form** | Static site: `index.html`, `css/style.css`, `js/app.js`, `images/` |
| **Runtime** | Modern browser; **HTTPS** or **localhost** for location/camera |
| **Persistence (local)** | `localStorage` key `gwrc_reports`; archive cache `gwrc_reports_archive` |
| **Persistence (shared)** | **Supabase** Postgres: `gwrc_submissions` (active), `gwrc_archived_reports` (resolved after 48h scrub) |
| **Maps** | Leaflet 1.9 + OSM tiles; optional `leaflet.heat` for suggestion density |
| **Charts** | Chart.js 4.4.1 (line, bar); configurable trend ranges (week → all time) |
| **Photos** | FileReader → data URLs in JSON; EXIF GPS via exifr when present; library vs camera inputs |
| **Auth (current)** | Simple admin gate in JS (prototype only) |

---

## Integration notes (future work)

1. **Identity:** Replace demo admin login with **Supabase Auth**, Microsoft SSO, or similar; never ship **service_role** keys in the browser.  
2. **RLS:** Enable row-level security on `gwrc_submissions` / `gwrc_archived_reports` with policies per role.  
3. **Internal GWRC system:** define an **API contract** (fields, idempotency, webhooks) for pushing new/updated reports into the staff system.  
4. **Notifications:** email/SMS/push requires a **backend** or Supabase Edge Functions + provider.  
5. **PII / retention:** document retention for photos and text; archive scrub already reduces location + EXIF after 48h on archived path.
