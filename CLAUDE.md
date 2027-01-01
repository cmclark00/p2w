# Play2Win Games — Website

Static HTML/CSS/vanilla-JS site for Play2Win Games, a retro video game & TCG shop
in Knoxville, TN. No build step, no framework, no bundler — edit files directly.

> **Team guide:** Non-developer edit instructions for the shop team live in
> [`TEAM-GUIDE.md`](TEAM-GUIDE.md) (common edits, GitHub web-editor walkthrough,
> what to do when something breaks, external-services worksheet, emergency
> contact, "using Claude as a backup dev"). **Keep it in sync** when site
> structure changes meaningfully — e.g., new pricing groups, new pages,
> new external services, hours/pricing conventions changing. Devs work from
> this file (`CLAUDE.md`); the team works from `TEAM-GUIDE.md`.
>
> **Printable version** of the team guide lives at
> [`team-guide-print.html`](team-guide-print.html), built by
> `python3 scripts/build-team-guide-print.py` (needs `pip install markdown`).
> Re-run that script after any substantive `TEAM-GUIDE.md` edit so the
> printable handout stays current.
>
> A second build script, `scripts/build-website-agreement-print.py`,
> regenerates `website-agreement-print.html` from the private
> `WEBSITE-AGREEMENT.md`. **Both source and output are git-ignored —
> never commit either.** The script itself is safe to commit (no
> agreement content embedded). Use when it's time to print a clean
> copy to sign.

## Before editing: update first

- Inspect `git status --short --branch` and the current branch before editing,
  including uncommitted and untracked files. Fetch the latest GitHub state
  with `git fetch origin main`; verify that the working branch is based on
  the latest fetched `origin/main` before making changes.
- Preserve all uncommitted/untracked work and other agents' changes, including
  Dead Games register updates. Do not overwrite newer work with an older copy.
- Never blindly pull into a dirty or diverged checkout, discard changes, run
  `git reset --hard`, or force-push.
- If the existing checkout cannot be updated safely, use a clean isolated
  worktree based on the current `origin/main`, keeping existing work intact.
- If fetching fails, the latest state cannot be verified, or conflicts prevent
  safe integration, stop and report the branch, affected files and blocker
  before editing a stale copy. Do not guess that a local checkout is current.

## Pricing-tool fixes

- **Trade-in and floor-pricing fixes:** Treat each reported game as a regression
  example. Fix the shared cause for other games and systems, and test another
  affected title plus a similar listing that should still be excluded. Preserve
  the shop's explicit game-specific premiums and edition rules.

## Hosting & deploy

- After each completed site change, test it, commit the task's changes, and
  push to `main` to deploy. Verify the change on the live site before reporting
  completion, unless the user asks to hold deployment.
- **LIVE on GoDaddy at `https://play2wingames.com` (hosting cutover done
  2026-06-06).** `.github/workflows/deploy.yml` is an `lftp mirror` FTP
  deploy: push to `main` (or the nightly events-sync `workflow_run`, or
  manual dispatch) uploads the site to the GoDaddy docroot. Deploy creds
  are repo secrets `GODADDY_FTP_HOST` (the apex IP `107.180.117.156` —
  `ftp.play2wingames.com` has an A record now but the secret stays on the
  IP), `GODADDY_FTP_USER` (`deploy@play2wingames.com`, a dedicated cPanel
  FTP account chrooted to `public_html`), `GODADDY_FTP_PASSWORD`. The
  mirror target is `./` (login lands in the docroot); `--delete` prunes
  stale files but excludes the host-managed `.well-known/` and `cgi-bin/`.
  Deployment requires encrypted FTP control/data connections and verifies the
  provider certificate for `prod.phx3.secureserver.net`. The workflow maps that
  certificate name to the configured account address on its disposable runner;
  the certificate does not cover the account IP, and that provider name has no
  public A record. TLS 1.3 and certificate validation were checked on Oct. 17.
  See [[ftp-deploy-wrong-docroot]] for the war story (old creds hit a
  different non-serving account).
- **`.htaccess` is tracked in the repo** and deploys like any other file —
  it holds the canonical-host rules (www→apex + force-HTTPS, proxy-aware)
  **and a `Cache-Control: no-cache` header for all `.html`** (revalidate
  every load; ETag/304 keeps unchanged pages cheap). The no-cache rule is
  load-bearing: without it Apache sends no Cache-Control and browsers
  heuristic-cache HTML, which repeatedly served stale inline JS on
  `pairings-admin.html` mid-tournament even through hard refreshes. Edit it
  in the repo, not on the server, or a deploy will overwrite your
  server-side change. **A syntax error in it takes the whole site down
  (HTTP 500 on every page)** — it happened Oct 9 2026 for ~3 minutes when
  a `Permissions-Policy` value got bare `"…"` origins inside the
  double-quoted `Header` value. Never put unescaped double quotes inside a
  `Header … "…"` value, keep `.htaccess` changes in their own small
  commit, and check `curl -s -o /dev/null -w "%{http_code}"
  https://play2wingames.com/` the moment the deploy lands; revert first,
  investigate after. (`payment=()` stays: allowing PayPal there needs
  quoted origins, i.e. `\"` escaping, and PayPal's buttons don't need it.)
- **Remaining 🔑 handoff items** (don't block the live site): turn off
  GitHub Pages, move Formspree/Calendar/Firebase to shop accounts, transfer
  the repo to `play2wingames/p2w`, set up Google Search Console. See the
  **Migration runbook** below (Phases 1, 2, 5) for the step-by-step.

## Migration runbook (Play2Win handoff — do at cutover)

Migration is three independent things people lump together: the **repo**, the
**connected services**, and the **hosting**. Do them in order. Items marked
🔑 can only be done by the account owner (Corey / shop), not from the codebase.

### Phase 1 — Transfer the repo

- 🔑 GitHub → repo **Settings → General → Danger Zone → Transfer ownership**,
  send `cmclark00/p2w` → **`play2wingames/p2w`** (the shop's GitHub at
  https://github.com/play2wingames). Preserves history; GitHub auto-redirects
  the old URL so nothing breaks mid-flight.
- Requires repo-owner role + push access to the destination.
- Actions secrets *do* carry over on transfer, but rotate them anyway under
  the shop's control (Phase 2) — don't rely on inherited secrets.
- `WEBSITE-AGREEMENT.md` is git-ignored, so it does **not** travel with the
  repo (intended — signed copy kept privately, never committed).

### Phase 2 — Move connected services to the shop's accounts

These are independent of GitHub and owned by Corey's accounts today:

| Service | Powers | Action |
|---|---|---|
| Google Calendar + service account | `sync-events.yml` → `events.json` | 🔑 Reissue a service account under the **shop's** Google account, share the shop calendar to it, reset repo secrets `GOOGLE_SERVICE_ACCOUNT_JSON` + `GOOGLE_CALENDAR_ID`. |
| Firebase (`p2w-leaderboard`) | Konami leaderboard **+ tournament pairings** | 🔑 Add shop's Google account as Owner on the Firebase project, remove Corey's. Config in `konami.js` (and inlined on `pairings.html`/`pairings-admin.html`) is public by design — no code change. Keep the locked `scores` Firestore rules **and** the `pairings` create-only rule (which holds the pairings passphrase — see **Tournament pairings**). |
| Formspree (`xaqvrbjn`, `xjglnaew`, `mvzyvwzb`) | Upgrade, event-inquiry, careers forms | Careers endpoint `mvzyvwzb` was confirmed under the shop's `admin@play2wingames.com` account on Aug. 28, 2026. Verify ownership/routing of the other two endpoints during handoff. Endpoint IDs live in each form's HTML `action` attribute. |
| Domain `play2wingames.com` | — | 🔑 Confirm it's in the shop's GoDaddy account. |

### Phase 3 — Hosting cutover (Pages → GoDaddy)

GoDaddy hosting is **not** GitHub Pages, so `deploy.yml` stops being the
deploy path.

- **Decision — how files reach GoDaddy:** no-build static site, so options are
  (a) manual cPanel/File-Manager upload, (b) SFTP, or (c) an FTP-deploy GitHub
  Action on push to `main`. **(c) recommended** — keeps the current
  "push = live" workflow. (Workflow file not yet written; can be staged with
  GoDaddy creds as repo secrets.)
- **URL sweep — one pass, all files.** Replace
  `https://cmclark00.github.io/p2w/` → `https://play2wingames.com/` in: all
  HTML files (canonical, `og:url`, `og:image`, JSON-LD `url`/`image`),
  `sitemap.xml`, `robots.txt`, and the privacy.html effective/updated date.
  As of this writing: **81 occurrences across 17 HTML files + sitemap.xml +
  robots.txt**. ⚠️ **Exclude `.claude/settings.json`** — local tooling
  config, not part of the site, never committed.
- 🔑 DNS/SSL at GoDaddy: point domain at hosting (usually auto-wired when
  domain + hosting are both GoDaddy), enable the free SSL cert, set a
  www↔non-www redirect so only one canonical host is live.
- After verified, turn GitHub Pages off (or keep as a private staging mirror).
- **Restore the Discord events post footer URL.** In
  `.github/scripts/post_events_to_discord.py`, change the embed footer
  text from `'Updated daily'` back to
  `'Updated daily · Full schedule: play2wingames.com/events'` — the URL
  was stripped pre-cutover because the domain wasn't live; see the
  `TODO @ cutover` comment right above that line.

### Phase 4 — Verify

`play2wingames.com` loads over HTTPS · submit **both** forms and confirm they
hit the shop inbox · leaderboard reads + writes · let the events cron run once
and confirm `events.json` updates · re-run Lighthouse + Google Rich Results on
the new URLs.

### Phase 5 — Google Search Console

Sets up the shop's SEO dashboard. **DNS verification can happen before
cutover** (doesn't need the site live); sitemap submission and structured-
data checks happen after.

**Verify ownership (any time DNS is editable):**

1. 🔑 Sign in to [search.google.com/search-console](https://search.google.com/search-console)
   with the **shop's** Google account (the one tied to
   `admin@play2wingames.com` — not Corey's personal account, so the shop
   keeps access).
2. **Add property → Domain** type → enter `play2wingames.com`. (Domain
   property covers all subdomains/protocols; URL-prefix is narrower.
   Domain is the right choice for a single-domain shop.)
3. Google gives a TXT record like `google-site-verification=abc123…`.
4. 🔑 In **GoDaddy → DNS Management for play2wingames.com**, add:
   - Type: `TXT`, Name/Host: `@`, Value: the verification string, TTL: 1h.
5. Wait 5–15 min for propagation, then click **Verify** in GSC. Leave the
   TXT record in place permanently — that's how Google rechecks.

**Submit the sitemap (after the site is live at the new domain):**

1. In GSC → **Sitemaps** in left sidebar → enter `sitemap.xml`.
2. Google reads `https://play2wingames.com/sitemap.xml` — the cutover
   branch's URL sweep already updated every entry there. Within 24–48h,
   GSC reports discovered/indexed URLs.

**Verify structured data is being picked up (~1–2 weeks after first
submission):**

- **Enhancements** in left sidebar → look for **FAQ**, **Breadcrumbs**,
  and (eventually) **Sitelinks searchbox** sections. These come from the
  JSON-LD already on the pages — they should populate automatically as
  Google crawls. If they're missing after 2 weeks, the markup may have an
  issue (or Google just hasn't picked it up yet — give it more time).
- **URL Inspection** (top search bar) → paste any URL → **Request
  indexing** to nudge Google to crawl sooner.

**Don'ts:**

- Don't verify a personal Google account — must be the shop's account so
  ownership stays with the shop if Corey is unavailable.
- Don't verify the old `cmclark00.github.io/p2w` URL in the shop's GSC.
  If it was ever verified under a personal account in the past, use the
  **Change of address** tool there to point the SEO signal forward.
- Don't confuse `google-site-verification` with `og:url` or
  `canonical` — different things.

### Cutover branch (done — merged & removed 2026-06-06)

The `cutover` branch was merged into `main` at hosting cutover and then
deleted (local + `origin`). Its payload now lives on `main`: the URL sweep
(`cmclark00.github.io/p2w` → `play2wingames.com`), the FTP-deploy workflow,
and the restored Discord footer URL. No parity rule anymore — `main` is the
single source of truth and every push deploys straight to GoDaddy. (The
`SamKirkland/FTP-Deploy-Action` mentioned in older notes was replaced by the
`lftp mirror` deploy described under **Hosting & deploy**.)

## Pages

| File | Purpose |
|---|---|
| `index.html` | Home. Has `GameStore` JSON-LD. |
| `about.html` | About the shop, with a link to the team page and a **"Meet the mascot"** section. |
| `bulky-coin-hunt.html` | **Bulky's Coin Hunt is paused.** Existing links show a `noindex` pause notice. To resume, recover the active page, the About page teaser, and the sitemap entry from `cc5e6f4`. |
| `sell-trade.html` | Buy/sell/trade info **+ merged showcase galleries** (Video Games / TCG / Toys-to-Life) with lightbox. |
| `bulk-rates.html` | Standalone buylist page — what we pay for English TCG bulk (Pokémon full breakdown, per-1k rates for MTG, YGO, Lorcana, One Piece, Riftbound, Digimon, Gundam, FAB, and **graded slab** bulk rates). Promoted to its own primary nav item. **The rate cards are rendered by an inline script from `assets/bulk-rates.json`**, the single source of truth shared with the trade-in calculator's TCG Bulk tab. Edit rates there, never in this page. Shape: `groups[] → { id, name, note?, items[] → { id, name, price (dollars), per (1000 or 1) } }`. Item `id`s must stay stable (the calculator snapshots them on trade lines). Groups with no items are hidden. On fetch failure it shows a call-us message. |
| `card-conditions.html` | Standalone card condition guide — Near Mint / LP / MP / HP / Damaged with photo reference and criteria for each grade. Reachable from the FAQ ("How do you grade card condition?"). Not in the primary nav. Images live in `assets/conditions/`. |
| `events.html` | Event calendar — JS-rendered from `events.json`, next **7 days** only, game filter tabs, injects `Event` JSON-LD. Host-an-event CTA. |
| `community-first.html` | Community First Release Program. Players who attend **around 70% of their game's locals between pre-releases** can buy **one of each new core set SKU at MSRP** while release allocation lasts. Covers the Pokémon example, in-person purchase, and seal cut at pickup. Linked from the standard header CTA and above the calendar on `events.html`. |
| `event-inquiry.html` | Event-hosting inquiry form → Formspree `xjglnaew` (inline form). |
| `repairs.html` | Repair services, ballpark pricing across multiple service groups (Controller Sticks, HDMI Port, Charging Port, Battery, Deep Clean, Thermal Service, PS2 Optical, Disc Resurfacing), 3-step process ($30 non-refundable diagnosis fee that applies to final cost), "Meet your repair techs" (Keith + Corey, bios in), Google review prompt at bottom. |
| `upgrades.html` | Handheld upgrade before/after showcase **+ Upgrade Pricing section** (GB family / GBA SP / DS Lite / add-ons) **+ interactive cost estimator** (`.upgrade-calc`, inline JS — ranges mirror the pricing table on the same page); CTA → upgrade-request. (Renamed from `mods.html` — old URL is a redirect file.) |
| `mods.html` | Redirect → `upgrades.html` (kept for old links). |
| `upgrade-request.html` | Handheld upgrade intake form. Uses `assets/files/intake-form.css` + `intake-form.js` (Formspree `xaqvrbjn`). |
| `team.html` | Owners + managers with staff photos and bios. |
| `faq.html` | 2-column accordion FAQ + `FAQPage` JSON-LD. |
| `contact.html` | Store info (phone, email, Facebook, Discord), hours, **click-to-load** Google Map. |
| `careers.html` | Application page for shop hires. Formspree form (endpoint `mvzyvwzb`, owned by the shop's `admin@play2wingames.com` account) + separate "Email your resume" mailto button (Formspree free tier doesn't accept attachments). Linked from every page's footer. Uses `assets/files/intake-form.css` styling. |
| `privacy.html` | Privacy policy (GDPR/CCPA-style). `.legal` styling. |
| `showcase.html` | Redirect → `sell-trade.html#showcase` (kept for old links). |
| `pairings.html` | **Player-facing tournament pairings view** — the fixed URL the table QR code points to. Full standard site chrome (header + CFP pill + nav + footer, `nav.js`/`konami.js`) since customers see it. Reads the newest `pairings` Firestore doc: extracted pairings render as a searchable gold-badged match-card list, else the screenshot big + tap-to-zoom; event name / Round N / "updated X min ago"; auto-refreshes every 25s. ⚠ Its inline Firebase uses a **named app** (`initializeApp(cfg, 'pairings')`) because `konami.js` on the same page lazily initializes the default app — a second default init throws `app/duplicate-app`. Still `noindex`, not in nav, not in sitemap. See **Tournament pairings** below. |
| `pairings-admin.html` | **Hidden staff page** to post pairings. Passphrase + event + round + required Masters/Open screenshot + optional Junior/Senior screenshots (compressed client-side), publishes one new `pairings` Firestore doc. `noindex`, not in nav, not in sitemap. Link kept to staff only. |
| `trade-in/` | **Hidden staff trade-in calculator** (`index.html` + `app.js` + `styles.css` + PHP back end `api.php`). Scan/search games (PriceCharting API) and consoles/controllers (Game Buying Guide prices) → cash + store credit per line, plus a **Floor Pricing** tab for shelf prices. Staff/manager logins. `noindex` (meta + `X-Robots-Tag` in `trade-in/.htaccess`), not in nav, not in sitemap. See **Trade-in calculator** below. |
| `shop/` | **Native storefront (PREVIEW)** for the CrystalCommerce inventory: `/shop`, `/shop/search`, `/shop/category/<type>`, `/shop/product/<id>-<slug>`, routed by the root `.htaccess` to `shop/index.php`. `noindex` and out of the nav until the owners approve (`SHOP_PREVIEW` in `index.php`). Also runs the **in-store kiosks** (`shop/kiosk.php`, `/shop/kiosk/...`). See **Shop (CrystalCommerce)** below. |
| `404.html` | Custom retro NES/Zelda easter-egg page. **Do not modify** (owner request). Uses Google's "Press Start 2P" font (the only remaining Google Fonts call). |

## Events (Google Calendar → events.json)

To add/edit an event, **create/edit it in the shop's Google Calendar** — do not
hand-edit `events.json`.

- `.github/workflows/sync-events.yml`: nightly cron (`0 6 * * *` UTC) + manual
  dispatch. Runs `.github/scripts/sync_events.py`, which reads Google Calendar
  (GitHub secrets `GOOGLE_SERVICE_ACCOUNT_JSON`, `GOOGLE_CALENDAR_ID`) and writes
  `events.json`, committing with `[skip ci]`. `deploy.yml` redeploys after it via
  `workflow_run` (the `[skip ci]` would otherwise skip a push-triggered deploy).
- See `sync_events.py` for the Calendar→JSON field mapping (don't assume it).
- `events.json` record shape consumed by `events.html`:

```js
{ id, title, game, gameLabel, date:"YYYY-MM-DD", time:"H:MM AM/PM",
  time24:"HH:MM", startISO, endISO, entry:"$X.XX"|"Free"|"TBA", format,
  capacity, registered, registerUrl, facebookUrl, recurring, prizing, description }
```

Calendar descriptions may be HTML (Google's web editor wraps lines in
`<br>`/`<div>`); `sync_events.py` flattens that to text before splitting the
`---` metadata block, so both plain-text and rich-text events parse.

`game` ∈ pokemon | magic | yugioh | lorcana | digimon | gundam | riftbound | other.

## Tournament pairings (staff post → player QR view)

Lets staff push the current round's Pokémon (or any TCG) pairings to players via a
QR code on the play tables — no backend, reusing the **same Firebase project** as
the Konami leaderboard (`p2w-leaderboard`).

- **Two pages:** `pairings-admin.html` (hidden staff uploader) and `pairings.html`
  (the QR target players scan). Both are `noindex`, out of the nav, and out of
  `sitemap.xml`. Both load Firebase with the **same dynamic-import pattern and
  public `FIREBASE_CONFIG`** as `konami.js` (config inlined on each page).
  `pairings.html` carries the full standard site chrome (customers see it) and
  therefore loads `konami.js` — its inline Firebase init uses a **named app**
  (`'pairings'`) to avoid `app/duplicate-app` if the easter egg's leaderboard
  loads on the same page. `pairings-admin.html` stays chrome-less (internal
  staff tool, default app name is fine there — no `konami.js`).
- **Storage:** a new Firestore collection **`pairings`**. Each publish is **one new
  doc** — nothing is ever updated or deleted, matching the existing "read all;
  create-only; no update/delete" rule philosophy. The player page reads the newest
  doc (`orderBy('ts','desc'), limit(1)`). Doc shape:

  ```js
  { event:"Friday Night Pokémon", round:3, img:"data:image/webp;base64,…",
    pairs:[{table:1, p1:"Alice Smith", p2:"Bob Jones"}, …],
    pubkey:"<passphrase>", ts: serverTimestamp() }
  ```

  `img` remains a string for Firestore-rule compatibility. A normal one-photo
  publish stores the legacy data URL directly. When Junior or Senior photos are
  included, `img` stores a compact JSON string shaped like
  `{v:1, main:"data:image/…", junior:"data:image/…", senior:"data:image/…"}`.
  The player page accepts both forms, so all older documents still render.

  The rule *as documented* below doesn't restrict the doc to specific fields,
  so `pairs` should need no rule change — but the **live console rule may be
  stricter than this doc** (e.g. a `hasOnly([...])` field allowlist someone
  added when first wiring this up), in which case the extra `pairs` field
  makes the whole `allow create` fail and Firestore returns a generic
  `permission-denied` — which reads to staff as "wrong passphrase" even
  though it isn't. `pairings-admin.html`'s publish handler defends against
  this: it tries the doc **with** `pairs` first, and if that's specifically
  denied, silently retries **without** `pairs` (photo-only) so staff are
  never blocked from publishing — the status message says "photo only...
  ask a dev" in that case. **The permanent fix is a 🔑 console change**: open
  Firebase Console → `p2w-leaderboard` → Firestore → Rules, find the
  `pairings` match block, and make sure `pairs` isn't excluded by any
  `hasOnly()`/field-count check (add it to the allowlist if one exists).

- **Auto-extracted pairings table (OCR).** `pairings-admin.html` runs
  **Tesseract.js** (loaded on demand from jsDelivr as an ESM module, same
  dynamic-`import()` pattern as Firebase — no bundler, no npm dependency) on
  the selected photo, on a **separate, higher-res canvas** from the
  Firestore-bound compressed copy (OCR accuracy degrades badly on the heavily
  compressed publish image). The worker is set to **PSM 11 (sparse text)** —
  Tesseract's default `AUTO` layout analysis was silently dropping ~2/3 of a
  real bordered-table export's rows (misclassifying them during its own
  page-segmentation before recognition even ran, not a bug in our merging
  logic — confirmed via the console diagnostics below). Sparse mode just
  finds every text blob without trying to be clever about columns/tables,
  which is fine since we do our own row reconstruction from bboxes.
  Recognition also requests bounding boxes (`worker.recognize(canvas, {}, {
  blocks: true })`); `reconstructRows`
  rebuilds each table row by **merging Tesseract's own per-cell Line objects
  across columns using vertical bbox overlap** (forgiving of cross-column
  baseline/padding jitter — an earlier version clustered on exact word
  centers, which fragmented rows across columns instead of helping), then
  joins them left-to-right by x-position. Gridlines in bordered "Table |
  Name | Opponent" style exports otherwise make Tesseract split/merge cells
  inconsistently row to row and silently drop most rows. Falls back to plain
  `data.text` line-splitting if no lines come back. `runOcr` also
  `console.log`s the reconstructed lines and parsed rows — check DevTools
  console first when tuning this further, rather than guessing blind
  (bbox-clustering heuristics are hard to get right without seeing the
  actual OCR geometry for the image at hand).
  `parsePairingLines` is a **heuristic parser, not a general one** — it splits
  on the "vs"/"v." separator first (the one reliable signal across formats
  seen so far) and keeps the row even with **no leading table number**,
  since real console output showed isolated single/double-digit table
  numbers get dropped by Tesseract on a large fraction of rows even when
  the rest of that same row OCRs fine (short, context-free glyphs are
  exactly what Tesseract struggles with — this isn't fixable by better
  row-reconstruction, since the number was never recognized as text at
  all). A leading table number is pulled off opportunistically if present.
  Lines with no "vs" fall back to the older "table# then two names,
  multi-space-split" heuristic, for formats without an explicit separator
  word (e.g. the Pokémon Play app). **Don't make table-number capture
  mandatory again** — that regressed recall badly (only ~7 of 24 real rows
  survived) versus keeping rows with a blank table number for staff to fill
  in. `cleanCell` only trims OCR junk off cell edges — the "(record) -
  division" parenthetical (e.g. "(1/1/0 (3) - MA)") is **deliberately kept**
  in displayed names (owner wants records + JR/SR/MA labels visible to
  players; an earlier version stripped it and that was reversed by request).
  Explicit bye labels in the screenshot produce a row with `table: "BYE"`,
  the assigned player in `p1`, and an empty `p2`. Those rows skip table
  recovery. Staff can add a missed bye by entering BYE in Player 2.
  Missing table numbers get **three recovery passes**, in order:
  (1) `recoverTableNumbers` — a second, targeted OCR pass per missing row:
  the row's table cell (everything left of the name column, located via the
  median x0 of the digit-dropped rows) is cropped from the pass-1 canvas,
  upscaled 2–6×, **contrast-stretched and binarized to pure black/white**
  (thin digit strokes survive much better without anti-aliasing gray;
  near-blank crops skip the threshold), has **gridlines erased**
  (near-full-height black columns / near-full-width black rows are borders,
  never digits — binarization otherwise turns the table's left border into
  a stroke that digits-only OCR reads as a phantom leading "1"; real
  failure: 5 → "15", 3 → "13" on both mirror copies at once, which also
  poisoned the sequence-fill deduction with fake absent values), and is
  re-recognized in digits-only single-line mode (`tessedit_char_whitelist:
  '0123456789'`, PSM 7) — isolated small digits that the page-scale pass
  drops are an easy problem at cell scale. Crop reads are **validated
  against a cap** (half the pair rows, or the page pass's highest table if
  larger): an over-cap read with a leading "1" is salvaged by dropping that
  digit if the remainder lands in range, and otherwise discarded — a wrong
  table number is worse than a blank one. The worker's whitelist/PSM are restored to full-page
  settings afterwards (same worker is reused across photos in a session).
  (2) `mirrorFillTables` — the export lists every pairing twice (sides
  swapped), so a still-blank table number is recovered from its mirror row,
  matched via `nameKey` (parentheticals stripped, case/whitespace
  normalized, since the record text can OCR differently between the two
  rows even when both names read fine). (3) `sequenceFillTables` — a
  no-OCR deterministic backstop: tables run 1..N with each number on
  exactly two mirrored rows, so when exactly one number is **fully absent**
  from every parsed row, the remaining blanks (≤2) can only be that value
  (the classic case: a lone "1" — a single thin stroke — dropped on *both*
  of table 1's rows, which OCR is worst at). Keyed off fully-absent values
  deliberately: a number seen only once (its other copy lost to a
  malformed/unparsed row) must not poison the deduction, because that
  missing copy isn't one of the blank rows and couldn't be filled anyway —
  an earlier version counted all under-represented values and bailed as
  "ambiguous" in exactly that situation. The expected N comes **only from
  the row count** (half the pair rows — each pairing is listed twice),
  never from the highest number seen: a single misread digit (a "7"
  crop-read as "77") would inflate a max-based range and flood `absent`
  with phantom values, vetoing an otherwise-certain fill (this happened
  in a real run). It fills nothing when two+ values are absent or blanks
  exceed one table's two rows (genuinely ambiguous — staff decide).
  `runOcr` logs a build tag (`OCR_BUILD` — bump it on every pipeline
  change; it's how a console paste proves whether the browser is running
  current or cached code), the blank-table count after each recovery stage
  (`table# blanks after …`), the sequence-fill decision with its `absent`
  list, and a compact per-row tables line — so a failing stage or stray
  misread digit can be read straight off a console paste. Parsed rows
  carry `y0/y1/x0` geometry from `reconstructRows` to make the crop pass
  possible; geometry never reaches Firestore (`collectRows` reads only the
  DOM inputs). Lines matching neither pattern are
  silently skipped rather than added as junk rows. Results populate an **editable
  review table** (`#pa-rows-card`) — staff must eyeball/fix names and table
  numbers, delete misreads, or add rows the OCR missed (`+ Add row`) before
  publishing; nothing auto-publishes from OCR alone. `pairs` is sent to
  Firestore as whatever's in that table at publish time (can be an empty
  array if OCR found nothing and staff added nothing — in which case the
  player page just falls back to the photo). **Don't try to make the regex
  parser "smarter" for every possible screenshot layout** — the editable
  table is the correctness backstop by design, so a good-enough heuristic +
  human review beats a fragile do-everything parser.
- **Player page rendering.** `pairings.html` shows a **searchable match-card
  list** (`#pr-table-section` → `div#pr-matches` containing one or more lists) when the newest doc has a
  non-empty `pairs` array, styled in the site's card language (surface card +
  hairline border + 4px gold left edge, like `.event-card`; eyebrow +
  Space Grotesk head; gold "TABLE n" badge per card, dashed placeholder chip
  when a table number is blank). Each player renders as a bold display-type
  name with the "(record - div)" suffix split onto a small muted line
  (display-only split at `' ('` — the stored `p1`/`p2` strings are
  unchanged). When any pairing name ends in a recognized `- JR` or `- SR`
  division marker, the player page automatically groups the full list into
  **Junior**, **Senior**, and **Masters / Open** sections. `- MA` rows go to
  Masters; unmarked rows are kept in Masters / Open so no pairing is lost.
  Events without JR/SR markers retain the original flat list. This is a
  display-only grouping and does not change the Firestore document shape.
  The pill "Find your name" input (`#pr-search`) filters cards
  client-side by substring on `p1`+`p2` **and gold-highlights the matched
  name** (`.pr-hit`) so your own row jumps out of the pair; an empty result
  shows `#pr-nomatch`. The list is only rebuilt when the doc id changes —
  the 25s auto-refresh must not clear a search someone is mid-typing.
  Explicit byes show a **Bye** badge and **No match this round** and remain
  searchable by the assigned player's name.
  Falls back to the **original image view** (unchanged tap-to-zoom
  `#pr-figure`) when `pairs` is empty/absent, so older docs and any round
  where OCR/staff didn't produce rows still display fine. The source photo
  is never discarded even in card mode — a "View original photo" link
  (`#pr-photo-toggle`) opens the same zoom overlay from `doc.img`.

- **Image handling:** pairings screenshots are stored **inline in the existing
  `img` string** (no Firebase Storage). `pairings-admin.html` downscales to
  ≤1400px and re-encodes WebP→JPEG, stepping quality/size down until all selected
  screenshots share a combined ~800 000-character budget and stay clear of
  Firestore's 1 MB/doc limit. A one-photo publish remains a plain data URL; a
  multi-photo publish uses the JSON-string envelope described above. If the
  screenshots cannot fit, crop them tighter — or, longer term, move to Firebase
  Storage. If a stricter live rule rejects the JSON-string envelope, the admin
  page retries with the legacy Masters/Open photo only and clearly reports that
  the optional division photos were not published, so a round is never blocked.
- **Passphrase / access:** publishing requires a passphrase that lives **only in
  the Firestore security rule** (server-side), never in the page source. The admin
  page sends whatever staff type as the `pubkey` field; a wrong/blank one is
  rejected by the rule (`permission-denied`). It's remembered per-device in
  `localStorage` (`p2w-pair-pass`). This is a soft gate (keeps casual/accidental
  posts out), not real auth — keep the admin URL staff-only.
- **🔑 Firestore rule (Firebase console — not in repo).** Add a `pairings` match
  block *alongside* the `scores` rules (don't touch `scores`). The `pubkey ==`
  check is the passphrase enforcement — set the string here:

  ```
  match /pairings/{id} {
    allow read: if true;
    allow create: if request.resource.data.pubkey == "CHOOSE_A_PASSPHRASE"
      && request.resource.data.img is string
      && request.resource.data.img.size() < 950000
      && request.resource.data.round is number
      && request.resource.data.event is string;
    allow update, delete: if false;
  }
  ```

- **🔑 QR code (one-time):** generate a QR for `https://play2wingames.com/pairings.html`
  with any free generator, print it, place it on the tables. The URL is fixed
  (content updates each round), so the QR never needs reprinting. Point any
  NFC/printed signage at the same URL. (If a shorter URL is wanted later, add a
  `/pairings/` redirect folder mirroring `discord/index.html`.)

## Trade-in calculator (staff tool, `trade-in/`)

**Floor Pricing evidence and label checks (December 22).** The price editor
keeps a draft through redraws. Validate on Enter and Add before committing.
Use the same selected Amazon offer for the grade, link, delivered amount and
history. A hidden Best Offer for the same ID, date, title, grade and price
also blocks the matching result in a supplemental or standard-edition search.
Do not apply the marker to a different transaction. If an unchecked runner-up
is all that supports an otherwise isolated high sale, flag it for review.

For loose cartridge games in full research, up to four otherwise eligible
direct sales with ambiguous packaging can reach original photo review if they
can raise the price. Require a confirmed individual sale, matching item price,
known shipping, matching release, positive loose photo evidence and no seller
conflict. An ordinary identity match alone cannot confirm loose condition.
The GBA series aliases preserve installment numbers and platform checks.
Market Helper 1.1.23 separates seller location from shipping destinations.
Rebuild the ZIP with `python scripts/build-gamestop-helper.py` after reader changes.
These are Floor Pricing checks. Trade payout and hardware-guide matching stay separate.

**Dead Games register:** both-role tab, platform-scoped buying/shelf checks,
JSON snapshot and safe local import route are documented in
[DEAD-GAMES.md](DEAD-GAMES.md). Settings v12 migrates only the entire untouched
legacy dead-game list; custom title-wide overrides remain independent.
Evolve's offline evidence corrects the legacy default. No PHP route or live
Page synchronization is added. Keep dead-games.json and its generated bundle
dead-games.js in sync with the importer, and install the revised shop-PC
updater so it fetches the new JavaScript dependency.

The site's **only server-side code**. Everything else is static.

- **New pricing and its CIB minimum** can use different paths. When only
  CIB qualifies for quick pricing, explicitly load the selected PriceCharting
  page once for the comparison, including on saved rechecks. Read the current
  snapshot from the scan so an old loading placeholder cannot block pricing.
  AI pricing has no local daily cutoff. Manager Settings reads an informational
  UTC-day count of API attempts across registers (GET floor/ai-usage).
  Cached decisions cost no requests. Never let the counter gate pricing.
  Treat actual provider credit or spend errors separately from transient
  rate limits. Retain confirmed evidence and keep unconfirmed increases out.
- **Interactive full research** has no total time cutoff. Each real marketplace
  request renews a 60-second inactivity watchdog. A stall gets one automatic
  retry with completed evidence preserved. If eBay stalls again, the guide
  alone cannot set the shelf price. Keep the short shared-cache lookup and
  per-request time limits separate from the $15 quick-pricing threshold.
- **Floor pricing → Price history** (website, manager read access).
  Authenticated floor scans save the first usable recommendation and subsequent
  basis/price changes automatically. A typed price is captured on Add. Estimates,
  saved-list bulk checks and history-audit simulations have no write path.
  Staff and managers POST a bounded summary to `floor/history`. Only managers
  can GET the newest 40 matching decisions. Staff names come from the optional
  session field, not individual accounts. The server timestamps and stamps the
  role. No keys, raw marketplace responses, photos or full descriptions.
  The private data folder holds up to 16 four-MiB floor-history segments.
  Each entry includes the displayed calculation, the determining sale if any,
  up to 16 higher exclusions, market references and check status at pricing.
  The site retries a failed write once without blocking pricing. This is a
  troubleshooting history, not a backup of saved sessions. Offline checks
  use `scripts/test-floor-history.cjs` and `scripts/test-floor-history.php`.
- **Why PHP:** the PriceCharting API token must never reach a browser.
  `api.php` proxies PriceCharting (keeps to its 1 call/sec limit with a
  file lock, caches successful lookups for 30 min) and stores settings and
  prices. GoDaddy cPanel runs it natively; the code avoids PHP 8-only
  syntax so it works on 7.4+.
- **Private data lives OUTSIDE the docroot** in
  `<home>/p2w-trade-in-data/`, next to `public_html`. It holds
  `config.json` (bcrypt password hashes, cookie-signing secret, token,
  Amazon SP-API keys and the manager-configured OpenAI project key),
  `settings.json`, `hardware.json` (each with a `.bak`), and `cache/`.
  Two reasons, both load-bearing:
  1. The repo is public.
  2. The deploy's `lftp mirror --delete` prunes anything in `public_html`
     that isn't in the repo; the FTP account is chrooted there and can't
     reach the data folder.

  **Never commit tokens or passwords, and never move this data into the
  repo.** Override the location with the `P2W_TRADEIN_DATA` env var (used
  for local testing).
- **Auth:** two roles, **staff** (run trade-ins) and **manager** (also edit
  Hardware Prices, Settings, token, and passwords).
  - The login cookie is HMAC-signed (`payload.sig`, 30 days, HttpOnly,
    Secure on HTTPS, `SameSite=Strict`, path `/trade-in/`). There are no
    PHP sessions, so shared-host session GC can't log staff out.
  - Changing a password bumps `sessionVersion`, which logs out every device.
  - Login and setup are limited to 20 failures per IP per 15 minutes
    (`MAX_LOGIN_FAILS`, `login-attempts.json`; was 8, raised Oct 2026
    because the whole shop shares one IP). A success clears that IP's
    count; the 429 message says how many minutes until another try.
  - Writes must be JSON (`415` otherwise), and `Sec-Fetch-Site: cross-site`
    is refused.
- **First-time setup** needs a one-time setup code. Only its SHA-256 is in
  `api.php` (`SETUP_CODE_SHA256`); the code was given to the owner. Setup
  locks itself once `config.json` exists. **To reset everything:** delete
  `p2w-trade-in-data/config.json` in cPanel File Manager, put a new code's
  hash in `SETUP_CODE_SHA256` (SHA-256 of the code, uppercase, no dashes),
  and deploy.
- **`trade-in/.htaccess` must not contain `RewriteEngine`.** A per-directory
  rewrite block stops the root `.htaccess` HTTPS/www rules from applying to
  these URLs. It only sets headers (`noindex` + `no-cache` on html/js/css).
- **Same front end runs offline on the shop PC.** The
  `TradeInCalculator` folder (outside this repo) runs a PowerShell server
  (`server.ps1`) with no logins (`status.auth: false`, role `manager`).
  - It answers the same `api.php?route=…` URLs.
  - The front end uses `../assets/…` paths, which resolve to the site's
    `/assets` online and to the local copy's `/assets` offline.
  - `index.html`, `app.js`, and `styles.css` are byte-identical in both
    places. **Keep them in sync** when editing; this repo is the source of
    truth. **`scripts/shop-pc/Update-TradeInCalculator.ps1`** does it:
    copied once into the `TradeInCalculator` folder, it downloads those
    three files plus `assets/bulk-rates.json` from the live site, checks
    each looks right, backs up the old copy (`backup-<date>/`), and only
    replaces changed files. Safe to run every time the calculator starts
    (e.g. from the start shortcut before `server.ps1`). It never touches
    `server.ps1` or data. (`scripts/` isn't deployed.)
  - Website-only features hide or degrade offline: Change history is
    hidden (`auth: false`), the trade log's date range is also applied
    client-side (the old server ignores `from`/`to` and caps at 100), and
    Floor Pricing lacks sales/Amazon/sessions (below). `server.ps1` isn't
    on the dev machine; to add routes, get a copy from the shop PC.
- **Floor Pricing tab** (`#view-floor`, both roles): shelf prices for
  games, per the sheet's **Game Pricing Guide** tab.
  - Research follows the currently selected game. The scan queue was removed:
    new scans/search selections start immediately, old responses cannot replace
    the current card, and saved queue identities are no longer replayed on reload.
    Named floor sessions still save items added to the list. Regression coverage:
    `node scripts/test-floor-direct.cjs`.
  - Interactive ordinary games with a positive selected-condition PriceCharting
    market value **below $15** use quick pricing from the **highest
    matching selected-condition PriceCharting sale**, with existing rounding/deductions.
    One selected-page `pc/sales` request supplies all conditions. Local title,
    edition, platform, region, packaging and bundle checks reject mismatches.
    Existing outlier limits apply: above 3× the condition average plus $2, or
    an isolated high sale among at least four comparables (1.5× the next sale
    or $5 above it, whichever is greater, plus $2). With AI enabled, the
    highest unresolved title that could raise the price gets an original
    photo check with one retry. Skip isolated high prices in automatic
    photo review. Even an exact sold amount and matching photos cannot
    clear the price gap. The 3× plus $2 ceiling always applies.
    For Loose, automatically
    check the original seller descriptions of higher ambiguous candidates, two
    at a time, for explicit packaging evidence. On a live scan, also check the
    original item with the connected helper and exclude ended or hidden-price listings. Inconclusive descriptions stay
    excluded. Transaction prices come from PriceCharting. No age checks run.
    The linked sales list shows eight rows initially, with a show-all toggle and
    the driving sale highlighted and excluded rows retained with reasons. It is
    labeled with the source of its evidence; selecting
    a row does not start helper research or override the highest-sale basis.
    No sibling-page discovery,
    Amazon, direct eBay search or GameStop floor runs in quick mode.
    Until sales load, Add is disabled. With no sale passing local checks (or a failed lookup),
    the condition average is an explicitly labeled fallback. `quickSales` is
    separate from full-research state so late responses cannot overwrite it.
    Exactly $15, missing values, hardware, toys-to-life, rhythm titles, standard
    edition floors and specific premium/MSRP rules retain full research.
    Budget reprints (Platinum Hits, PlayStation/Greatest Hits, Player's Choice,
    Nintendo Selects) use their own selected-condition average for this cutoff.
    They never borrow a standard-release floor or Amazon fallback, even during
    full research; specific premiums still require and apply normal research.
    **Research this item** in the pinned price bar starts the normal research
    once and keeps it enabled for that item across condition changes. Quick New
    pricing requires a quick CIB comparison and retains the CIB price floor.
    Saved quick results carry `quickPricing` and an explanatory review note;
    rechecks reload the selected page's sales and retain quick mode only while
    the updated PC average still qualifies. The sale can exceed the $15 cutoff;
    the cutoff uses the average, not the resulting shelf price.
    Historical audits and previously researched saved items remain full checks.
  - UPC scans price the matched entry automatically. `fetchFloorGameSales()`
    also searches the base title/platform and reads up to 16 sibling entries
    with three concurrent sales requests. Recovered sales must match title,
    edition, platform and condition; another region's page needs positive
    evidence of the selected region. Duplicate sales count once. Failures and
    caps flag incomplete checks. **Other editions** opens the optional chooser.
    For a bracketed/parenthetical variant, `floorBasis()` separately compares
    the standard game's same-condition baseline: a $20 variant with a $25
    standard baseline starts at $25. Other special editions' prices never
    become that floor. Specific premiums/deductions and rounding apply once
    afterward; typed overrides still work. Standard evidence appears in its
    own expandable section. Toys-to-life/hardware keep their existing rules.
    Budget reprints use their own edition's market evidence. The pricer skips
    separate standard-release lookups for these copies at every price.
    PS1 and PS2 editions (including PAL/import entries) also use only their
    own edition's evidence, with no standard-game floor or standard Amazon
    fallback. Sibling-page recovery still requires the selected edition.
    Named game releases labeled Collection (e.g. WWII Valor Collection) are
    variant evidence, not standard-game comps. The shared listing matcher
    rejects them in selected-page sales, sibling recovery and Amazon; selected
    bracketed Collection releases require their qualifier words in the title.
    Actual compilation names and seller personal-collection descriptions stay
    eligible. Figure-specific variant matching remains separate.
    `floorKnownGameTitle()` recognizes the GBA Link to the Past / Four Swords
    title (including `4 Swords`, slash/and/plus spellings) before shared listing
    matching. It is scoped to that game and platform, preserving other extras,
    editions, languages and condition checks; Four Swords Adventures is not an
    alias. GBA also confirms the Game Boy Advance platform in recovered/Amazon
    titles. Original listing text remains displayed unchanged.
    The original PS1 Tony Hawk catalog name also matches Tony Hawk's Pro Skater
    (including apostrophe-free Hawks and an explicit first-game 1). This alias is
    scoped to that release/platform; sequel numbers, multi-game pairs, editions,
    imports and packaging still pass the existing exclusions. PSA titles join the
    existing graded-copy exclusions so correcting the name cannot admit slabs.
    Regressions: `test-floor-variants.cjs`, `test-game-evidence.cjs`.
    Console identity matching recognizes Majora's/Majoras/curly-apostrophe
    Majora's Mask 3DS XL titles without requiring the redundant Nintendo,
    Zelda, New or Limited Edition labels. This is a model/edition alias, not
    a pricing exception. Model + edition evidence remains required; other
    editions, imports, accessories, modified consoles and extra games still
    fail their existing checks. Included carrying cases are distinguished
    from standalone cases. Truncated console `+...` contents require review.
    Direct-search hardware titles without packaging words retain a matching
    listing's known CIB category; explicit loose/console-only evidence wins.
    Regression: `test-console-edition-matching.cjs` audits recovered titles,
    mismatch controls and separate New/CIB/Loose classification.
    Xbox One-boxed Xbox 360 reissues use a release allowlist for Amazon discovery
    and catalog platform matching. Sold titles must explicitly identify the
    selected Xbox One/360 generation, including own-page PriceCharting sales;
    direct eBay queries keep the selected platform. See
    [XBOX-360-REISSUES.md](trade-in/XBOX-360-REISSUES.md) for the sourced 37-release
    catalog and four ambiguous native-port guards. Edition, region, condition,
    bundles and all pricing rules remain independent. Regressions are in
    `test-amazon-matching.cjs`; no browser-helper update is required.
  - **Hands-free by design** (owner request). PriceCharting's listed
    sales *are* eBay sold listings, so they stand in for the sheet's
    "eBay highest sold" reference at every price. The tool reads actual
    sold listings through PriceCharting and Amazon offers through the
    shop's configured Selling Partner API; staff can open the source links.
  - **Source priority (owner correction, Oct 17 2026): the maximum of
    the highest valid eBay sale, lowest matching Amazon offer including
    shipping, and GameStop.** This is the baseline on every system;
    specific premiums, discounts and condition rules take priority afterward.
    Operation Darkness Xbox 360: eBay $150, lowest Amazon $134, GameStop
    below $150 gives $150, regardless of expensive higher Amazon offers.
    This supersedes the p90/second-highest sale selection, older-system
    Amazon midpoint adjustment, scarcity markup, and modern Amazon
    comparison-only rule. Never use Amazon's median or higher offers.
    An unusually high lowest Amazon offer (>2x eBay/GameStop plus $2) is flagged
    for review but remains a minimum outside the high-value game exception. Wrong-product rhythm bundles are
    still excluded. PriceCharting's condition market price is a fallback
    only when all three references are missing; retail-sell is reference-only.
    Missing references and failed lookups remain visibly flagged.
  - **High-value games (owner correction, Oct 19 2026):** when a valid
    condition-specific sale exists and either that sale or the lowest verified
    Amazon offer is above $502 (`FLOOR_EXPENSIVE_GAME` plus the $2 buffer),
    `floorBasis()` uses `max(sale, GameStop)` and excludes both regular and
    Renewed Amazon from the baseline and `referenceMin`. Amazon stays visible
    as a reference. The threshold uses filtered sold evidence or the lowest verified Amazon offer
    before adjustments and rounding, not the catalog average. No valid sale
    retains the usual fallback; $450 sold with $700 Amazon uses $450. Staff-reviewed
    sale selections can qualify; typed overrides remain unchanged. Specific
    premiums, discounts, manual deductions and single final rounding still apply.
    Hardware and all toys-to-life families retain their existing source rules.
  - **Tiers** (`FLOOR_TIERS`, PriceCharting console names, PAL/JP prefixes
    ignored) label systems; they no longer change the source calculation.
    Hardware follows the same maximum rule. Full-product lookup, sold
    evidence and configured Amazon checks must finish before Add is enabled.
    A pending lookup must not produce a premature fallback or shelf price.
    PriceCharting's product lookup carries GameStop and UPC; its own price
    is separate from the three-reference comparison.
    **More odd sales** (in
    `floorSales()`): another edition sold under the plain game
    (`otherEdition()`, `EDITION_RES`: Steelbook, GOTY (not "Not GOTY"),
    Collector's, Deluxe, Limited/Special/Launch/Gold/Ultimate/… Edition,
    unless the product's own name has it; The Last Guardian's top CIB sales
    were $40 Steelbooks) and home-console bundles (`HOME_CONSOLE_RE`: a
    storage size like "1TB", "console bundle", "slim/pro console"; Fortnite
    PS4's top CIB "sale" was a $134.99 PS4 Slim bundle, tool said $195,
    shop $100). The winning reference sets the baseline before shelf rounding;
    specific adjustments may override that baseline.
    The **eBay sold
    link** is per condition (`EBAY_CONDITIONS`/`EBAY_WORDS`): Loose and CIB
    filter eBay's used grades (3000/2750/4000/5000/6000), New = 1000; Loose
    excludes sealed/complete/CIB words, CIB asks for "complete" or "cib",
    New adds "sealed".
  - **Which sale: the highest normal sale** for the selected condition
    (`floorAutoSale()`). Existing odd-listing, edition and instrument
    filters still apply. `floorListingMismatch()` checks the returned title
    for language/packaging variants, regions/imports, editions/reprints,
    bundled extras/bonus discs and explicit platform conflicts. Ordinary
    unmarked products use English/North American variant assumptions;
    explicitly selected variants must agree with the listing. Edition
    and language markers use contextual matching ("French Revolution"
    alone is not a French-language variant). Platform-following labels such as
    "PS4 ITALIAN - FIRST PRINT" and language codes such as `(ITA)`, `(FRA)`,
    `(ESP)`, `(GER)` and `(JPN)` also reject foreign variants for standard copies.
    The shared check runs before direct-search stopping and source selection;
    explicitly selected foreign editions still require matching evidence.
    Missing titles are excluded.
    Product identity words must also be present, with punctuation, common
    spelling aliases and Roman numerals normalized. Unconfirmed title
    extensions/sequels (Final Fight vs Final Fight Guy, Halo 3 vs ODST),
    preorders/presales, counted multi-game lots (including platform words
    between the count and "games", hyphenated counts such as "8-games", and
    cartridge counts such as "14 game carts"), unknown named/numbered editions, and
    gun/sensor/accessory extras are held for review on both eBay and Amazon.
    Console/handheld comparisons retain ordinary controllers, power supplies,
    cables and switch boxes; game-only hardware-bundle regexes do not reject the
    console itself. Standalone console accessories, stickers, diagnostic carts,
    explicitly faulty/untested consoles, and extra-game bundles remain excluded
    across sources. These identity checks precede history retention and outliers.
    Added game names at the end of console equipment lists (e.g. controllers,
    PSU, RF switch box, and Pac Man) are excluded as unconfirmed bundle contents;
    selected package names and ordinary equipment/condition descriptions remain.
    An unnamed added game ("& Game Tested Working") also counts as a bundle.
    Optional VCS adapters and trackballs are separate peripheral bundles unless
    explicitly part of the selected product; normal RF/power adapters remain.
    Stock consoles exclude capture-card/Loopy/Katsukity modifications and other
    explicit modded systems. 3DS matching rejects conflicting named console
    editions (including Happy Home Designer) and requires a selected color;
    RED-001 is a model code, not red-color evidence. Console replacement parts
    and accessory compatibility titles cannot pass Amazon discovery or cached
    pricing, PC/eBay sale matching, or GameStop comparison. Premiums are unchanged.
    Targeted sale checks recover once from a missed helper capability response
    when direct search returned rows, including partial searches. A second failure
    shows a separate verification-unavailable status and Retry sale checks action;
    it never loops or treats search-card evidence as item verification.
    The extension check applies to long names too (Dynasty Warriors: Gundam
    vs Reborn), while known aliases, normal condition/platform words, selected
    edition qualifiers and actual compilations retain their existing handling.
    Prefixes are checked too: Creatures cannot use Nightmare Creatures, even
    with platform words before/between the names. Whole platform phrases,
    normal condition details and recognized optional franchise/author credits
    remain allowed. This shared check runs before direct eBay pagination stops
    and applies to PriceCharting recovery, Amazon and checked GameStop titles.
    Standard/platform editions and selected extras remain eligible; named
    collections can advertise their included games. These filters run before
    source selection and do not modify premium settings or rounding rules.
    Cataloged two-game Dual, Double and Twin Packs search eBay using both
    games and skip the single-game fallback and shortened retry. Require
    both games and the selected pack label even after identity review.
    On PSP, UMD immediately before the label describes the media. The
    matching rules still check other content, platform, region, condition
    and edition evidence. A pair of loose games cannot establish the pack.
    A used eBay card rejected for a leading New claim is flagged under
    Condition / packaging. Keep genuine game names containing New intact.
    For Amazon covers, an optional trailing "The Game" requires matching
    catalog wording, platform and release evidence. Preserve the entire
    base title, numbers and edition. An Amazon grade alone cannot resolve
    contradictory cover evidence.
    Shortened series names such as "Crash 4: It's About Time" can reach
    identity review when a distinctive part of the series, the installment
    (if present in the selected title) and the full distinctive subtitle match.
    The shared matcher checks the reconstructed name and preserves the original
    listing for review. Amazon needs an independent matching cover and platform
    before an abbreviated title requiring review can supply pricing, publisher
    or MSRP evidence. An ASIN or barcode alone cannot establish that match.
    When Amazon lists the console separately, a single consistent catalog
    platform can qualify an existing game abbreviation or numbered GBA alias
    for that same cover review. A port can also omit its trailing platform
    word when the entire multiword base matches. Keep the original title and
    recheck the offer, including region, edition and condition. After a complete
    search with no usable regular price, try one additional title query for
    these ports or numbered Super Mario Advance releases before Renewed.
    Never remove a leading or internal word such as Advance in Advance Wars.
    Floor Pricing maps the US GBA guide title River City Ransom (#2490)
    to the printed River City Ransom EX for listing and cover checks and
    GameStop product 123264 when the stock link is missing. Amazon searches
    both names. The short name needs independent cover confirmation. Keep
    NES separate and preserve EX on other games. This mapping supplies no
    price or stock evidence.
    See `test-amazon-matching.cjs` and `test-floor-pricing.cjs`.
    Named content packs (e.g. Fighting Chance Pack) are different editions even
    after platform/year or "with" wording. They cannot price the standard copy
    in full research or Amazon comparisons. Quick mode deliberately trusts the
    selected PriceCharting condition list without these exclusions. Selected pack editions
    require their named qualifiers; ordinary pack-in inserts and packaging remain.
    Numbered sequel pairs anchored to the selected game series (such as
    "Kingdom Hearts 1 & 2" or "God of War I + II") are multi-game bundles
    for both eBay and Amazon. Platform compatibility, disc numbers and a
    selected compilation's own name do not trigger that bundle rule.
    Repeated series names with different sequel numbers also reject bundles
    when subtitles separate the numbers (e.g. Dark Souls II: Scholar of the
    First Sin & Dark Souls III). Roman/Arabic spellings of the same sequel,
    platform compatibility and original pack-ins remain eligible.
    Delimited abbreviated sequel names also count as bundles, including an
    unnumbered first game ("Dragon Ball Xenoverse and Xenoverse 2"). A repeated
    series suffix must be followed by a different sequel number; packaging
    quantities and the same sequel's Roman/Arabic spelling do not trigger it.
    `floorNamedGameBundle()` also holds separated title lists for review when
    the selected game's full name is followed by another title-like phrase
    (e.g. "Lost Song, Hollow Realization"), even without "bundle" wording.
    This includes numbered names ("Diablo 3"), joined names ("Fallout4"),
    and multiple distinct one-word titles after the selected game. Normal
    soundtrack/map/manual/packaging lists are not extra game names.
    It applies to direct eBay, PriceCharting and Amazon before selection, so
    a rejected title list cannot stop the paginated search. Ordinary packaging,
    known title aliases and named compilations retain their existing handling.
    Rows display the reason, and saved/re-check review notes retain the
    mismatch warning. Staff can deliberately include a marked eBay row;
    the warning records that override. Rhythm-game cap calculations also
    exclude title mismatches before taking their loose-sales median.
    `floorSalesHtml()` shows eligible rows first (eight, with a reversible
    show-all control). Excluded rows are grouped by reason under collapsed
    native details; tables are populated only when opened and cleared on
    collapse. `onFloorSalesToggle()` retains open groups across pricing renders,
    resets on condition changes, and keeps original row indices/links so review
    actions still work. A manually included price-driving row stays visible.
    Direct eBay titles missing the selected game identity are displayed separately
    under **Unrelated eBay results**, outside the excluded-list and mismatch-badge
    counts. They stay ineligible and available through a lazy-rendered disclosure;
    this works with existing helpers, without guessing an eBay section boundary.
    Ordinary `Videogame` / `Gently Used` descriptions are normalized for identity.
    Explicit PS4 listings may mention a PS5 upgrade; that phrase does not identify
    a PS5 physical copy or excuse any sequel, edition, bundle or condition mismatch.
    **Loose Switch in-stock GameStop rule:** Loose Switch / Switch 2 games use
    GameStop pre-owned pricing for confirmed Nintendo publishers, or
    $5 less for other confirmed publishers, only with matching `state: in` stock
    evidence and a usable GameStop price. `floorSwitchGsBasis()` takes priority
    over quick pricing, MSRP, premiums and sports deductions. Then apply normal
    shelf rounding once: nearest $5 through $80, existing higher tiers above $80,
    with a $5 minimum. Keep raw source/discount values in the explanation. Missing
    or conflicting publisher evidence needs review; zero/negative discounted
    prices need a typed price. Out-of-stock, unknown/mismatched stock or missing
    GameStop prices return to normal rules (including quick mode where eligible).
    Pending stock checks wait rather than publishing an interim market price.
    CIB/New, hardware and toys retain their existing rules. Dead Games holds and
    explicit staff overrides remain. Source price, publisher class and discount
    persist with saved prices; rechecks use the same policy.
    **Recent Nintendo-published Switch fixed price:** Outside the in-stock loose
    rule, Nintendo-published Switch /
    Switch 2 games released within the last 3 calendar years use MSRP minus $5, then normal shelf rounding, for
    Loose/CIB. `floorRecentSwitch()` uses the selected edition's full product
    `release-date`; the anniversary boundary is inclusive. `floorSwitchMsrpBasis()`
    requires matching Nintendo publisher evidence and takes USD manufacturer `Summary.ListPrice` from Amazon's existing item-offers
    responses, not seller prices, Buy Box, New market prices, or standard-edition
    fallback metadata. The proxy exposes it as integer-cent `msrp` with
    `msrpSource: amazon-list-price` and uses offers cache v4 / catalog cache v3.
    All verified regular ASINs retain this metadata even without eligible offers.
    `amazon_candidate()` exposes US `publisher` attributes, or (when absent) the
    game's `manufacturer` attributes/summary, as `publishers` / `publisherSource`.
    Brand/title/platform words are never publisher evidence. `floorSwitchPublisher()`
    rechecks title/platform/edition, excludes Renewed, and requires consistent
    Nintendo company metadata; unknown/conflicting publishers use normal automatic
    pricing with an owner-review note, not a staff prompt.
    A confirmed other publisher retains the normal engine (even when release
    metadata is missing). Manufacturer is a catalog proxy when publisher is absent,
    not independently verified Nintendo-store metadata. Luigi's Mansion 2 HD
    (2024-06-27) qualifies under the general three-year rule, with no title exception.
    Missing/invalid/future dates, missing/conflicting MSRP, incomplete Amazon or
    sandbox data fall back to normal automatic market pricing, never an invented MSRP.
    `floorSwitchMsrpStatus()` retains the diagnostic; `floorSwitchMsrpBasis()` only
    returns confirmed/pending fixed-price results so normal eBay research resumes
    on metadata failure. The nonblocking **Automatic price · MSRP review later**
    badge and saved review notes retain the reason for owner review. Staff need
    not confirm MSRP or type a price; normal premiums/checks apply to the fallback.
    Renewed and mismatched
    editions/platforms cannot supply MSRP. This basis bypasses market floors,
    premiums and manual deductions, then uses normal shelf rounding: nearest $5
    through $80, existing higher-price tiers above that; $59.99 minus $5 becomes $55.
    Dead Games shelf holds still apply. Explicit staff prices remain possible and
    use normal shelf rounding in this scope too. Other games keep existing rules. MSRP/source are saved
    with the price. Automatic eBay search waits for this rule’s eligibility check and is skipped for qualifying games;
    source links and manual review remain available. No extra API requests or
    helper update are needed.
    **Specific configured pricing rules take priority over price-only outlier
    filters.** `floorPricingRule()` returns the most specific matched rule,
    including 0% rules (e.g. DS/3DS Pokemon), using the same phrase/system
    precedence as percentage premiums. Matching positive, negative or 0% rules
    bypass the 3x-PC, isolated-sale and median-group exclusions below. Identity,
    edition, bundle, condition, origin, date and sale-verification filters remain.
    The actual percentage is still applied once after choosing the valid baseline;
    `floorPremium()` continues to return null for 0%, so no adjustment is added.
    For products without a specific rule, `floorSales()` first excludes non-figure sold evidence above **3x
    the selected product/condition's PriceCharting market value plus $2** (not retail
    sell, another condition or the standard edition). This guard applies even
    with one sale and includes known shipping in direct eBay totals. Missing,
    zero or invalid market values disable this guard; no fabricated threshold.
    Keep rows under possible outliers with the exact reference/threshold in
    review notes. Standard-game evidence checks its own condition/edition market.
    Automatic direct searches continue past these rows; staff may still select
    a reviewed row or type a price. This excludes evidence, not a final shelf
    price cap: eligible Amazon/GameStop and specific premiums still apply.
    Toys-to-life keep their specific pricing and looser outlier policies.
    Full research can lift this cutoff for recent matching sales on distinct
    eBay item IDs with confirmed original sold prices. Count repeated listing
    details only once for this exception, both when scheduling checks and
    when pricing. Group matches on any two of normalized title, price
    (item or delivered), and detailed city/state/country location. A shared
    country alone is insufficient. Prefer confirmed sales over quantity counts.
    The highest total must
    be at most 125% of the lowest in one group, including known shipping.
    A peer below the cutoff can count. A matching multi-sold listing with at
    least five units sold and a distinct verified sale in that same band can
    support or set the higher price with mandatory review. Quantity never
    counts toward the verified-sale count. No chaining, hidden offers,
    inferred status, text fallbacks or unknown direct shipping.
    Two sales require review when driving the price. Three or more follow
    normal pricing. Do not reject a corroborated high pair again as a median
    group. Check up to four additional originals for plausible groups using
    normal pacing and outage handling. Quick pricing keeps its unverified cap.
    PC-rejected rows do not support recent-sales counts or median/gap checks.
    General price-only exclusion thresholds allow a $2 grace above their
    calculated limit (`FLOOR_PRICE_CUTOFF_BUFFER`). The 3× PC guard, isolated
    gap and median-group tests exclude only above that buffered limit. Toy
    thresholds, specific premiums, minimums, condition/date/identity checks,
    sports cutoff, MSRP and rounding tiers keep their explicit policies.
    With one to three eligible sales in full research, flag an automatic
    used-game sale for review if it clears the same buffered gap against
    the highest of the condition guide, next eligible sale, GameStop and
    eligible Amazon offer. Require a guide and skip specific pricing rules.
    This warning alone never excludes a sale or changes the shelf price.
    Show the first unclear Amazon identity reason alongside the summary.
    With at least four comparable sales, the isolated high sale stays
    reference only when it exceeds max(1.5 × next price, next price + $5)
    plus $2. Photos, seller descriptions and sale confirmation cannot clear
    the gap. A separate eligible sale can close it. This applies to quick
    and full pricing, including standard-game comparisons. Only that
    single highest sale is excluded by the isolated-sale check. A separate
    small-group check catches two or three high sales when the group is a
    strict minority, at least three lower comparables remain, and its lowest
    price is at least 3x the median of all eligible selected-condition sales.
    The boundary to the next sale below that group must also meet the same
    relative/dollar gap. Use one fixed median, never recursive recalculation;
    inspect groups largest first and exclude at most three rows. Review notes
    give the median, group size and next lower price. No median price cap or
    title-specific exception: $34.95 beside $26 remains eligible, while
    $175/$149.95 above a $35–$45 cluster is flagged. Sparse data retains the
    ordinary behavior. This is a review heuristic,
    not verification that a listing did or did not sell.
    Sales older than six calendar months are excluded when at least three distinct
    eligible matching sales fall within that window. With fewer than three, old
    rows remain labeled slow-selling evidence; incomplete/paginated direct searches
    cannot establish this exception before enough recent matches or exhaustion.
    Sparse histories show a compact **Limited sales history** summary: usable
    recent count, latest matching date, incomplete-search status and the PC average
    fallback when it is the chosen basis. Pending old matching rows stay available
    under **Older matching sales · reference only**, with amber dates, separate
    from wrong listings. This presentation does not change automatic eligibility
    or the completed-search requirement for the slow-selling exception.
    Counting follows identity, condition, origin and verification checks; duplicates
    do not count twice. For sparse completed lookups, PriceCharting rows beyond
    eBay's 90-day completed-search window can remain eligible historical evidence
    if an unreadable check had excluded them. An observed Ended result stays excluded at any age. These
    are not verified Sold results: amber dates/text and Needs review persist.
    Untested rows within six months retain their existing eligibility, with the
    same historical label beyond 90 days; this does not add a 90-day exclusion.
    Known offer/price/identity/location exclusions, invalid dates and the 3x market
    guard still apply. Automatic original-item checks include historical drivers;
    the planner checks each once and continues past ended/unreadable results to
    the next eligible sales highest-first, including standard-game references.
    Historical evidence is never a verified stopping point. Manual checks remain
    available. Confirmed Sold rows keep their verified status.
    Old exclusions and overseas origin have their own collapsed
    review groups. Specific premiums and explicit manual choices remain downstream.
    The flagged row stays visible with a badge and a review explanation.
    Staff can click it to include it explicitly; the warning remains.
    Back to the automatic price clears both the selected sale and typed override.
    `floorBasisInfo()` keeps review notes on saved list items and re-check
    results, including unchanged prices; accepting suggestions preserves them.
    The filtered baseline still precedes specific premiums, discounts and
    manual rules, whose priority is unchanged.
    Clicking another listing can include it in the comparison, but cannot
    lower the automatic price below the highest valid sale. Typed prices
    remain explicit manual overrides. `floorBasis()` adds review notes for
    fewer than `FLOOR_FEW_SALES` sales or a newest sale older than
    six calendar months. Shelf prices at or above `FLOOR_REVIEW` ($100)
    also request review.
  - **Sales source.** The API has no
    sales data ("historic sales are not supported"), so **`GET
    api.php?route=pc/sales&id=…` reads the sold-listings tables off the
    public page `pricecharting.com/game/<id>`** (`pc_sales()`: parses
    `div.completed-auctions-{used,cib,new}` → date/price/title/eBay url,
    about 30 per condition, cached 6 h in `cache/sales-<id>.json`, shares
    the PriceCharting throttle lock). **Fragile by nature:** if
    PriceCharting changes that markup, the route returns empty lists and
    the tab flags the fallback for review; fix the regexes in
    `pc_sales()`. Sales whose title matches `ODD_SALE_RE` (lot, bundle,
    graded, repro, box/manual only…), `BUNDLE_RE` (sold with a console or
    handheld: a charger/AC adapter, "with console", hardware joined by
    "+", or a handheld model first then "with"/"w/"; deliberately narrow so
    compatibility lists like "DS Lite DSi XL 3DS" and "Entertainment
    System" stay normal; checked on 266 real titles; also "console …
    controllers/cables/cords"), or looks sealed on a non-New condition
    are shown dimmed and never auto-picked; staff can click any sale to
    use it. Original paper/packaging contents (registration/warranty cards,
    discs/cartridges, cases/boxes, manuals, inserts, posters, maps and foam) joined with "+", "with" or
    "plus" do not make a CIB listing a bundle. `floorBundleTitle()` removes
    just those phrases for bundle/title-extension matching; separate extras,
    variants, incomplete conditions and high-price outliers still get checked.
    In particular, "Complete Disc + Case + Manual" is normal CIB, in any order;
    adding a controller, bonus disc, another game or special edition still excludes it.
    Game-count wording such as "Game Set of 2"/"set of two games" is a bundle,
    as are separated base/sequel titles such as "Doom & Doom Eternal" in either
    order. Shared franchise words do not make those a single-game match.
    Compare named game sets before title review or pack-in normalization.
    A Works Set or premium box set cannot price its standalone game. In the
    original-photo review, conflicting outer packaging overrides an otherwise
    matching inner game. Unclear packaging follows the existing retry policy.
    For a selected special edition, `floorEditionContentsTitle()` also permits
    plausible original contents named after with/includes/+/and: bonus posters,
    art books/cards, soundtracks, steelbook cases, figures/statues, pins, patches,
    keychains and bonus discs. The listing must still confirm the selected edition.
    Explicit extra items, standalone parts, other games/accessories, wrong editions,
    region/language, condition and sold-status checks remain. Standard-game matches
    do not get this special-edition allowance; pricing premiums are unchanged.
    Bare Steelbook/Steel Book wording also describes packaging for a confirmed
    special edition, not an automatic edition mismatch. The listing must still
    name that selected edition; explicit extra/empty/only steelbooks stay excluded.
    Named-edition comparisons ignore the generic word "Edition" and normalize
    Steelbook / Steel Book / Steel-Book. The distinguishing qualifier still has
    to be present, so a standard listing cannot price [Steelbook Edition].
    `ODD_SALE_RE` also catches signed/autographed copies and "N
    more games" lots. **"Disc/cart/cartridge/game only" is only odd for
    CIB and New** (`NOT_COMPLETE_RE`): it's what a loose game is (it used
    to be odd everywhere, which threw out 26 of Pokemon Colosseum's 30
    loose sales). **Loose only:** sales with the accessory the game
    shipped with (`LOOSE_EXTRAS_RE`: VRU/mic, Pokewalker, N64 paks) are
    odd, since a loose shelf copy doesn't have it (Hey You Pikachu).
  - **Amazon throttling:** `amazon-rate-limit.php` shares the private throttle lock
    across devices, honors Retry-After and per-operation x-amzn-RateLimit-Limit,
    and tracks separate clocks for catalog search, catalog item reads and offers.
    Catalog operations use a conservative 0.6s gap (Amazon default 2 requests/s);
    offers retain 2.1s (0.5/s). Slower advertised limits override those defaults.
    Old throttle timestamps/limits migrate conservatively until refreshed headers
    arrive; 429 cooldowns still apply across every operation and device.
    It retries 429 up to twice (4s/8s default backoff). Long cooldowns return 429
    without another upstream request; cooldown survives across HTTP requests.
    Waiting is bounded; non-429 failures are not retried. `http_send()` includes
    response headers as its fourth return value. Failed checks are never cached
    as missing offers. UI retains incomplete-check warnings plus Retry Amazon.
  - **GameStop online stock:** `gamestop-stock.php` / staff-only `GET gamestop/stock`
    reads only HTTPS GameStop product pages; same-product redirects only, bounded
    time/body size, no cookies/cart writes. Product SKU + Pre-Owned condition in
    the cart button's `data-gtmdata` must agree with enabled/disabled cart and
    Ship to Home controls. Conflicting or missing fields, preorders, blocks and
    request failures return unknown. Client title/platform matching adds another
    guard. Known results cache 10 minutes, unknown 3 minutes. The pinned badge
    has a check-time tooltip and links to the product. Confirmed matching out-of-stock
    results remove GameStop from `floorGsFor()` and every reference clamp, while
    keeping its displayed amount. Pending checks with a GameStop price block an
    automatic recommendation; typed overrides still work. Unknown/in-stock retains
    the usual floor unless the returned title explicitly mismatches the product
    or variant; a known mismatch is preserved and excludes that minimum too.
    Rechecks and history audit fetch stock before calculation. Runs separately after the selected catalog page's
    sales resolve (never a sibling figure's link). Network access may be blocked
    by GameStop; never treat an HTTP error or a listed price as stock evidence.
    Optional `trade-in/browser-helper` is a Manifest V3 Chrome extension, packaged
    by `python scripts/build-gamestop-helper.py`. Scoped content scripts bridge
    the pricing page to the service worker, which validates sender/product URL,
    opens an inactive matching product tab, reads stable visible stock controls,
    and closes only its own tab. No broad tabs/history/cookie/storage permissions;
    no cart writes. Two concurrent checks maximum; 25-second watchdog; known
    results cache 10 minutes in worker memory, unknown 30 seconds. The site bridge
    uses per-request nonces and an ACK timeout; absent helpers use the PHP fallback.
    Confirmed results still pass title/platform matching in app.js. Failed checks
    display Check stock, never out-of-stock. Chrome installation is per profile;
    the Codex in-app browser cannot load this extension. Rebuild the ZIP after
    extension edits. Offline tests: test-gamestop-helper.cjs, test-gamestop-stock.cjs.
    Staff use the manual ZIP only. The Floor Pricing header has Download helper,
    a compact connection/version indicator, and one collapsed Install / update
    guide. No separate Recheck button, duplicate sales-row install prompt, Store
    promotion or managed-enrollment flow. Update needed expands the same guide.
    Connection checks run on entering Floor Pricing, window focus and
    individual eBay checks. Concurrent checks share an in-flight probe. Ready
    requires 1.1.28+ and protocol 2/targeted/search/pagination/location/searchRetry/
    recentSearch capabilities. A missed handshake gets a delayed recheck and
    a dropped ranked search can retry once. Only a responding helper can be
    marked outdated. Keep manual search retry available after missed replies. Staff extract to a permanent folder, Load unpacked once, then replace
    files and Reload the extension for later updates. Keep only one copy enabled.
    `helper-setup.html` is a short shareable manual guide; `helper.html` retains the
    connection checks. Rebuild the ZIP whenever runtime or installer notes change.
    The managed rollout was cancelled before enrollment on Oct. 26; its public feed,
    packages and build/test tooling were removed. Historical Store/managed notes remain
    in browser-helper Markdown; no account or Store listing was deleted. Private signing
    material stays outside the repo. Pricing rules and premiums are independent.
    Helper 1.1.10 and the PHP fallback accept GameStop's encoded Xbox Series X|S
    category redirects, retaining same-product ID, host, sender and stock-evidence
    checks. Game title matching removes whole Xbox model phrases before Roman
    numeral parsing; platform validation still uses the original title. Farming
    Simulator's 2022/22 year aliases match without admitting other years, and
    numbered bundles (including repeated franchise names) remain excluded.
    PAL/region matching is relative to the selected catalog release. Recorded
    PriceCharting rows carry sourcePcConsole; that region can fill omitted title
    wording, including after deduplication with the same eBay item ID. Explicit
    conflicts always override catalog context. Standalone eBay/Amazon/GameStop
    matches still require region evidence for imports.
    Amazon's marketplace-scoped UPC/EAN/GTIN identifiers can supply omitted region
    wording when they exactly match the selected PriceCharting barcode (leading
    GTIN zero padding normalized) and the platform is confirmed. They never
    override conflicting region, title or edition evidence. Catalog and offers
    caches include these identifiers. US copies remain separate from PAL copies.
    The existing public sales-page read retains all UPC/EAN/GTIN values in the
    selected product's details table, since the product API can return only one.
    Additional identifiers refresh Amazon matching once; sibling/ad barcodes
    cannot supply identity. Identifier searches use the appropriate UPC/EAN/GTIN type.
    Amazon also retains marketplace-scoped product descriptions, bullet points and
    video-game region attributes through catalog and offer responses. Explicit
    NTSC-J/Japanese-format and other release-region labels reject mismatched copies
    even when the title omits them; seller location, manufacturing country and
    supported-language lists do not establish region. Mario Party 9 ASIN B00554EV56
    is confirmed Japanese from its description and cover (2026-12-05), including
    revalidation of older saved responses. It remains eligible for JP Wii inventory.
    Catalog/offer cache namespaces advance to v5/v6 to refresh this evidence.
    Matching changes do not alter premiums or shelf-price calculations.
    Generic PAL accepts PAL, PEGI/USK and UK/European release labels and European packaging languages;
    explicitly named language variants still require their own language. Seller
    geography remains separate: PAL/import games may use matching copies from
    sellers worldwide; standard US inventory still excludes overseas sellers.
    `floorAllowsOverseasSellers` changes seller eligibility only, never the copy's
    region/language, platform, edition, condition or sold/offer validation. Saved
    location-only rejections are rechecked, not automatically marked sold. Missing game
    identity is classified before region; the UI says Region / language mismatch.
    Seller metadata is normalized before both game-identity and bundle checks:
    whole Smart Delivery, library-discard, dispatch and genre/rating phrases,
    Xbox compatibility punctuation, and recognized publisher/distributor credits
    cannot become phantom sequels.
    Brawl on Wii also recognizes explicit `T - Teen` ESRB metadata without
    relaxing other-game, bundle, platform, region or condition checks.
    Standard Mario Kart Wii rejects extra wheels and Wii Remote/controller
    bundles across catalog sales, direct search and original-item/Amazon matching.
    A single original wheel and explicit absent/required accessories are not
    extra-bundle evidence. Sold verification never overrides these exclusions;
    specific premiums and shelf rounding remain downstream.
    The Crusader of Centy audit also recognizes Atlus publisher credits and
    whole Ultra Rare / Official Authentic / Rated KA Kids to Adults phrases.
    Explicit Game Only is loose evidence on known cartridge systems, after
    box/manual exclusions; disc games and unknown platforms retain stricter
    evidence requirements. Generic/unbranded Amazon game manufacturers cannot
    establish an original-game match (catalog and offer revalidation); hardware
    and toys retain their separate manufacturer checks. Pricing/premiums and
    the existing historical-sale policy are unchanged.
    The sealed PAL Alien Isolation audit also covers Survival Horror / Shoot 'Em
    Up genre phrases, Save £s seller wording, and explicitly labelled language
    lists; language evidence is retained without treating slash separators as games.
    Original packaging is an ordinary box content; loose-condition packaging
    checks still apply to the untouched listing title.
    Source titles, explicit editions, regions, conditions and pricing rules remain
    unchanged. Regression fixtures include the Nov. 1 Farming Simulator 22 and
    Wanted: Dead exclusion audit.
    Xbox One X/S, One Series X/S and separate Series X/S compatibility labels
    are removed before matching Roman numerals, so Mortal Kombat 11 cannot borrow
    a hardware X to match Mortal Kombat X. The Nov. 1 MKX audit also covers Warner
    Bros./WHV credits, fighting-game/engine wording, repeated exact title hashtags
    and a repeated acronym after the full game name. Acronyms alone do not confirm
    identity; bundles, other editions and condition/region conflicts still fail.

  - **Lunar 2 Collector's Edition audit:** Collector/Collectors/Collector’s Ed.
    spellings normalize before edition checks. For this PS1 release only,
    Collector's Box or explicit included-pendant wording identifies the collector
    package; bare CIB wording does not. Its pendant, standees, soundtrack/OST and
    Omake are factory contents, not additional games. Search omits the restrictive
    Collector's term and still filters every result. Missing pack-ins/discs and
    standalone components cannot price CIB; guide bundles, other games, platforms,
    regions, verification, outliers and all pricing premiums remain checked.
    Regression coverage: `scripts/test-floor-pricing.cjs`.

    The explicit `(Pendant, Map, Book, Sndtk)` contents list also identifies this
    collector package. "All parts" is descriptive wording, not another game,
    but alone does not establish the collector edition. Hard/hardcover/softcover
    strategy-guide bundles stay excluded; the factory hardcover manual remains
    allowed. Original-sale checks still reject hidden accepted-offer prices.

    Original photos audited Dec. 5 confirm the collector contents for eBay items
    `960102474559` and `158302226948`. `floorLunarContentsReviewed()` binds this
    evidence to each exact item ID and normalized title; it supplies edition
    evidence only. Sold/accepted-offer, price, condition, region and age checks
    still run. Other bare titles say contents are unconfirmed, rather than
    claiming the listing is definitively a different edition.

  - **Vanguard Bandits PS1:** the Working Designs publisher credit is normalized
    before title matching. This does not bypass ended/hidden-offer checks, the
    six-month window, guide-bundle exclusions, or the existing price premiums.

  - **Deadpool Xbox 360:** Marvel/Activision credits, explicit M-rated metadata
    and the "Action & Adventure" genre phrase are normalized for title matching.
    The Dec. 5 audit found seven PC CIB rows incorrectly rejected on these words;
    an eighth, explicitly untested row remains excluded. Platform/region, bundles,
    packaging and sold-evidence checks and pricing premiums remain unchanged.

  - **Loose game packaging:** `floorLoosePackagingMismatch` excludes boxed/CIB
    sales and included cases/manuals from loose game evidence before outlier ranking,
    with the visible reason "Box/manual included — not loose". Explicit absence
    (no box/manual, box not included) remains eligible. Product names are removed
    before checking packaging words. Included posters, maps, inserts and registration
    cards likewise cannot price Loose ("Printed inserts included — not loose");
    CIB keeps those pack-ins. `floorLooseConditionMismatch` additionally requires
    positive Loose evidence (disc/cart/UMD only, loose, or missing case/box).
    "Game only" counts on known cartridge systems after packaging checks.
    On disc or unknown systems it stays under Condition / packaging for review.
    "Black label", "no poster", "no manual" and generic tested titles alone
    do not establish Loose, including on PC Loose rows.
    A shared PC category cannot promote an ambiguous direct eBay row. Original
    eBay verification uses the same checks, with the limited cartridge photo
    review described above for otherwise ambiguous original titles.
    Toys-to-life opened packaging and hardware are exempt; Amazon's shared Used
    catalog still does not imply a Loose/CIB split. Premiums remain downstream.
    The Nov. 7 PaRappa audit confirmed a $150 "Game Only ... Black Label" photo
    contained original case/artwork. Ambiguous rows cannot regain eligibility
    through the historical-sale exception. Black-label disc-only copies remain
    eligible. `floorGameFaultMismatch` also rejects explicit partially-working,
    unreadable, skipping/freezing, untested/not-tested and parts-only game titles in the shared matcher
    (including Amazon and original eBay item checks). Cosmetic wear, bare READ,
    negated faults and words belonging to the selected game name are not faults.

  - **Direct eBay discovery (helper 1.1.8):** staff sold links use the helper's
    search terms, sold+completed filters, highest price+shipping sort and page size.
    Staff links add Brand New for New inventory, or used, open-box and refurbished
    grades for Loose/CIB. The helper discovers across all grades and applies
    local eligibility checks.
    Live pricing automatically searches sold+completed results for the selected
    edition and, when applicable, the standard
    game. One inactive search-page tab at a time (120 requested results per page),
    sorted highest price+shipping. Continue while no eligible same-condition sold
    row exists; stop on the first page with a match after the normal identity,
    bundle, offer and outlier filters. Lower unread pages after that stop do not
    imply failure. Unreadable cards, unknown shipping, failed/repeated/wrong pages
    and the 50-page safety guard stay reviewable; never claim complete coverage.
    Website diagnostics retain structured reasons per page and show short labels
    for unreadable results, unknown matched-sale shipping/location, unavailable or
    unverified pages, duplicate pages, and the safety limit. Review notes give the
    corresponding staff action and distinguish standard-game searches. Older
    partial results without diagnostic metadata explicitly say the cause was not
    reported. These labels never alter eligibility, partial flags or pricing and
    work with existing helpers. Helper 1.1.9 adds a fresh-page retry capability.
    Searches stay broad across seller grades. Helper 1.1.19 arms a
    separate reader timer once for the expected tab and URL. The overall
    limits are 40s for a search and 32s for an item including queue time.
    Count skipped cards only for page load progress. Keep them unverified.
    Searches and original item checks recover independently. After an error
    page wait three seconds before the next read of that type, serialize
    probes and back off eight seconds after a repeated error. Keep cached
    evidence and resume the unchanged visible lookup once. The helper logs
    sanitized error references, navigation HTTP status when available on error
    pages, timeout stage and random same-page IDs locally.
    Keep the warning without reloading a partial page if
    at least ten valid rows per skipped card include an eligible direct match.
    Otherwise app.js retries a failed/unverified/partial page once,
    bypassing that query/page's cached result. Successful pages remain cached;
    concurrent fresh requests share the existing job and normal tab/time limits.
    Failed retries retain first-attempt usable sales; two partial reads merge by ID
    with the latest duplicate evidence winning, while remaining partial. A fully
    readable retry replaces that page's first attempt. Cancellation is checked
    before/after the retry; location/shipping-only warnings do not trigger it.
    Old helpers keep normal search but prompt update rather than pretend to retry.
    Validate page number and descending-sort URL, dedupe IDs across pages, and
    cancel publication on condition/item/typed-price changes. Helper cache keys
    include query and page. Original item checks also read visible condition.
    Positive dated Sold cards with non-struck USD item prices supply sold evidence;
    accepted offers are excluded. Direct-sale baselines and sorting include known
    shipping once; rows retain/display item price and shipping separately. Unknown
    shipping is explicitly labeled, not assumed free. Helper 1.1.8 also reads
    explicit "Located in" labels from cards and original-item shipping sections.
    `floorSaleLocation()` excludes sellers outside North America; Canada and
    other North American countries remain eligible with their full shipping.
    High postage is not an origin proxy. Missing location stays unknown/reviewable,
    and known overseas results cannot stop pagination. Original-item verification
    compares item price, not the delivered total. Search cards are labeled Sold shown
    in search; the original-item check takes precedence over search evidence,
    including ended, offer, price, identity and unreadable results. Conditions need
    title/grade evidence (New Other is not sealed; opened figures remain loose).
    eBay refurbished grades (Certified, Excellent, Very Good, Good, Seller and
    Manufacturer refurbished) are used evidence in both search merging and
    original-item verification. They never qualify as sealed/New or bypass
    packaging, identity, bundle, outlier or sold-price verification checks.
    Owner clarification Oct. 27: matching used games, including explicit loose/disc-only
    or unspecified packaging, may support a higher CIB price. The reverse remains
    disallowed; sealed, broken, empty-case, bundle and identity exclusions remain.
    Both search links and helper queries use short platform names (e.g. PS4),
    omit bracketed catalog edition labels and leading "The", and shorten a
    colon/dash-separated subtitle when the main title retains at least two
    meaningful words. Short franchise prefixes such as Halo: Reach stay intact.
    Original Xbox Scarface searches "Scarface Xbox" and recognizes that common
    shortened title. During full AI-enabled game research, fewer than three distinct
    eligible sales in six months can trigger one shorter, price-ranked eBay results
    page. The AI selects words from the original query. The platform and numbered
    release stay in the query, and the alternate page is separate from primary
    search checkpoints. No complete/CIB/loose adjectives are added. These are
    discovery changes only: every result still passes the full selected product's
    identity/platform/edition/condition/bundle checks and existing price rules.
    Merge by original eBay ID before existing matching/outlier/premium/rounding logic;
    direct cards that drive pricing receive original-item checks, highest first.
    If all candidates fail, resume the next search page without repeating earlier
    pages; stop once the highest eligible driver is confirmed. Search state is separate from PC sales
    so delayed PC loads cannot overwrite it. Conditions reuse cached pages but each condition searches until its own match. No work
    in bulk audits. Capabilities search:1/pagination:1/location:1 gate new messages; older helpers prompt update.
    Search cache: 40 queries, 5 minutes; unknown 20 seconds. Queue max 3, one active;
    18s active / 24s total watchdog, owner-close cleanup. Missing login/challenges/layout
    failures remain unknown, never zero sales. Helper 1.1.15 accepts uppercase
    sold dates, accessibility-only result headings and alternate title/caption
    markup. Search errors retain the reader's reason. Its stability and timeout
    checks use wall time because Chrome can throttle inactive-tab timers.
    The PS1 Warped title matcher recognizes the full “Crash Bandicoot 3: Warped”
    alias and retains normal edition, bundle and high-sale checks.
    For other games where a seller inserts an installment number between the
    series and subtitle, the shared AI title review prioritizes eligible
    price-changing candidates. Restoration requires a verbatim quote covering
    the series, number and subtitle. Reviewed rows do not consume the next
    pass's candidate slots.
    Scripts ebay-search-reader/background.js
    are included in the manual ZIP. Tests: test-ebay-search.cjs; parser fields verified
    against live s-card markup and The Order 1886 $40 sale on Oct. 26, 2026.
  - **Shared direct eBay sales cache (helper 1.1.12):** the staff-only
    GET/POST ebay/sales-cache route authenticates staff. Current clients send sales
    snapshots over HTTPS to the external cache service. Only older store=site
    clients use the site snapshot store. Checkpoints remain on GoDaddy. It reads the endpoint and token from
    the GoDaddy private file `ebay-cache-upstream.json` (`url` points to the tunnel's
    `/cache` endpoint, `token` is the service's private bearer token). Missing or
    unreachable configuration falls back to the existing ranked search.
    The cache service stores normalized cards under its own private data
    directory in ebay-sales-v1/, keyed by product ID, query and condition.
    Clean ranked searches with a matching sold card, shipping and seller
    country can be reused for up to 24 hours from the search start. Empty,
    unanchored and unreadable searches retain a five-minute recheck interval.
    The website enforces these intervals even on older Ubuntu releases.
    Foreground reads have a four-second budget including the 3.2-second
    GoDaddy upstream timeout. A failed match triggers a visible direct recheck.
    When Ubuntu advertises itemCache, the staff ebay/item-cache route shares
    confirmed single-sale evidence for up to 24 hours by listing ID, sale date
    and item price. All pricing filters still apply. Completed evidence
    goes to original-item verification while the shared snapshot is saving.
    Slow snapshot reads overlap the independent pagination-checkpoint lookup.
    When skipped cards
    are the only issue, the readable rows use a separate cache query prefixed
    with `[unreadable cards] ` (never sent to eBay). Repeat scans use the newest
    snapshot and retain Needs review. Older clients only read clean results.
    If a later ranked page fails, the staff API on GoDaddy keeps the readable
    prefix in its private ebay-search-progress-v1/ directory for five minutes
    from scan start. A repeat lookup or Retry search can continue at the failed
    page, with earlier unreadable-card warnings intact. A completed shared
    snapshot takes priority. Run full search bypasses the saved page offset.
    A newest-first refresh can retain this warning when it also skips cards.
    A warm scan still runs the pricing filters and targeted original-item checks.
    A stale scan can read up to five newest-first pages through a two-day
    overlap, then replace that date range by item ID. Wrong order, duplicate
    pages, partial reads of a previously clean search, or missing or weakened ranked
    coverage trigger a ranked search. Completed snapshots have no fixed expiry.
    Enable shared originals on Ubuntu by running scripts/ebay-cache-server/update-engine.sh
    as the cache owner with the full deployed commit ID. It backs up the previous
    engine, checks both local endpoints and rolls back on failed checks.
    Run full search bypasses the shared cache on demand. The PHP server stores
    only listing fields, caps entries and rows, and checks revisions under a
    lock so concurrent registers cannot overwrite newer results. The helper
    supplies the listing data from the staff browser. Older helpers can use
    fresh shared results and fall back to ranked search when they go stale.
    Offline mode does not use the shared cache. The Ubuntu service files are
    in scripts/ebay-cache-server/ and use the shared trade-in/ebay-sales-cache.php
    engine. FrankenPHP listens on 127.0.0.1:8787 under the server account. The
    service home is ~/.local/share/p2w-ebay-cache, where current points at the
    active release and private/token holds the service credential. Restored installations use
    systemd user units p2w-ebay-cache and p2w-ebay-tunnel with lingering enabled.
    Older installations use the user crontab. Do not enable both. Use an
    authenticated HTTPS tunnel to its loopback endpoint for GoDaddy.
    The ngrok scripts in the same folder run it as the server user. They
    use a dedicated private config file and disable local request inspection.
    On the server, authorize-ngrok prompts for the agent authtoken without echoing
    it. The GoDaddy connector uses the separate cache token, never the agent token.
    Tests: test-ebay-search.cjs and test-ebay-sales-cache.php.

  - **Targeted original eBay verification:** Market Helper 1.1.5 advertises
    protocol 2 plus targeted capability 1. Old helpers never receive automatic
    tab requests; old all-sales sweep modes remain rejected. Live lookups check
    the potential price-driving sale (including a standard-game baseline).
    The first eBay check starts alongside GameStop from the selected page's sales;
    after stock finishes, further candidates run in pairs. Amazon and catalog
    loading can continue concurrently, but the final price still waits for sources.
    Every source-completion render re-evaluates the driver, including higher sales
    recovered from related pages. No checks for typed prices or other driving sources.
    There is no per-lookup count cap: stop when the highest eligible driver is
    verified, another source sets the baseline, or eligible evidence is exhausted.
    Helper 1.1.13 also permits reviewable multi-quantity evidence: a Sold search
    card plus the same original item showing a visible positive units-sold count
    in its quantity panel and the exact matching USD item price. State multi-sold
    is eligible, stops targeted checks at that driver, and always flags review;
    it is never labeled a verified individual transaction price. Search-only,
    PC-only, hidden/ambiguous counts, accepted offers and mismatched prices do
    not qualify. Normal listing filters, outliers and specific premiums remain.
    Recent ended/offer/mismatch/price discrepancies exclude that sale. Unreadable
    checked listings retain state unknown, with skipped:true excluding them from
    the automatic baseline and a Needs review flag. Missing links behave the same.
    Historical candidates receive original-item checks too. An Ended result is
    excluded without the slow-seller exception. Unreadable PC archives can follow
    that exception but are not retried on renders or relabeled verified Sold.
    Helper 1.1.11 preserves confirmedUnsold on explicit "ended by the seller"
    banners in condensed and expanded originals. That evidence never receives
    the historical exception. It does not infer unsold from a generic archive badge.
    Without the helper, provisional evidence
    remains unchanged with Needs review. A market-average fallback after exhausting
    sales also needs review. Manual optional checks retain their original behavior.
    Hypothetical exclusions used to plan a backup never mutate real evidence.
    A verified highest driver unlocks pricing before a slower backup finishes.
    Each original item ID is checked once per condition; changing item/condition
    invalidates the run. No repeated attempts on unreadable pages or render loops.
    Add to list waits only while the targeted check runs; typed overrides remain.
    Standard-game details show original-item verification and shipping for each
    row, label unchecked/pending drivers as candidates, and retain rejected item
    checks in a disclosure. These reference rows cannot select main-edition sales.
    No browser work in bulk audits/rechecks. Specific premiums, minimums,
    deductions and rounding stay in the shared downstream pricing engine.
    The helper accepts only original HTTPS ebay.com/itm item IDs, keeps
    ?nordt=true&rt=nc against product-page redirects, expands See original listing,
    and reads visible title/status/USD price. It never treats recommendations,
    hidden accepted offers, strikethrough asking prices or blocked pages as sold.
    Temporary tabs close after each result or 12-second watchdog. Cache: known
    24h, unknown 60s. Protocol 2 manual checks still work on 1.1.2+.
    Archived original-item condensed ENDED cards are negative evidence without
    requiring a visible full title/price panel. Condensed SOLD alone remains
    insufficient. Reload helper 1.1.5 for this archive-layout fix. Build ZIP:
    python scripts/build-gamestop-helper.py. Tests: test-ebay-helper.cjs and
    test-ebay-verification.cjs (paired scheduling, drivers, cancellation and premiums),
    plus test-pricing-loading.cjs (actual GameStop/eBay overlap and source gating).

  - **GameStop in the baseline** (every system): GameStop's
    pre-owned price (`floorGs()`, PriceCharting `gamestop-price`; 0 = not
    carried) is one of the basis options for every tier, and
    `floorPrice()` applies the same shelf rounding to GameStop as other references.
    Specific premiums/discounts and missing-manual rules outrank this floor
    along with the other baseline references (owner clarification, Oct 17).
    Typed prices aren't forced up, but show a "Below GameStop's
    pre-owned price" warning.
  - **Specific premiums and discounts are active and take priority.**
    `floorResult()` applies `floorPremium()` from `settings.floorPremiums`
    to the three-reference basis. The longest phrase wins, with a system
    rule winning over the same phrase without a system. A 0% match exempts
    the game from broader premiums and leaves the ordinary baseline rule.
    Settings remains editable and saved configuration/migrations are preserved.
    Negative percentages can lower the result below all market references.
    Settings v11 removes the redundant `Killzone Shadow Fall @ Playstation 4 = -45`
    default and migrates it out of older saved settings. Other rules and
    customized percentages remain intact; Killzone now uses the filtered baseline.
  - **Toys-to-life pricing:** `floorToyFamily()` recognizes the Amiibo,
    Skylanders, Disney Infinity, Lego Dimensions and Starlink catalogs, not
    console games with those names. Figures start on Loose and do not use the
    game minimum or missing-manual deduction. `floorToyRound()` uses nearest
    $2 steps below $15 (including the $15 transition), then $5 steps; Amiibo
    always uses $5 steps, including above $80. Ties round up. Common
    Skylanders/Infinity use the condition's PriceCharting market value;
    uncommon figures and rare Skylanders use the highest eligible sale with
    existing variant checks. Skylanders/Infinity use a looser outlier rule:
    an isolated sale must be at least 3x the next valid sale AND $25 higher,
    with at least three lower valid comparables. Small high groups also need
    this looser 3x/$25 boundary, plus the ordinary median/minority safeguards. Amiibo, other toy
    lines and games use the ordinary 50% and $5 next-sale gap thresholds.
    When a verified, priced Amazon match exists for the selected condition,
    Skylanders/Infinity instead use the normal maximum of highest eligible
    sale, lowest matching Amazon offer and GameStop. Unpriced, mismatched or
    failed Amazon checks retain the figure-only rules; enabled checks must
    finish before publishing a recommendation. Toy minimums, premiums and
    rounding still take priority. Other toy lines retain the general baseline
    with toy rounding.
    Classification uses the unrounded selected-condition market value:
    below $15 is common; $15 or more is uncommon for ordinary figures.
    Recognized special Skylanders (including Spring Time/Easter, Lightcore,
    Dark, Nitro, Jade, Enchanted, Power Blue, holiday/promo and rare finishes)
    take priority and have a $20 minimum regardless of the market value.
    Unknown catalog variant suffixes require review. Ordinary series/reposes
    do not automatically receive the rare floor; Golden Queen is a character.
    `fetchFloorProductSales` searches the same character's catalog entries,
    checking up to sixteen related pages after the selected entry. Only exact
    variant/character titles are recovered;
    new recovered sales must explicitly confirm new/sealed. Titles are
    matched using canonical GITD/Glow in Dark and Crystal/Clear/Crystal Clear
    aliases. Generic rarity descriptions (rare, special, variant, exclusive,
    limited/collectible edition and chase) do not change a confirmed named
    rare figure's identity. Actual missing/conflicting variant labels have
    explicit review reasons. Error/misprinted packaging needs separate review.
    Regression matrices cover seller descriptions across multiple characters
    for both sold listings and Amazon. Character pairs
    stay excluded. All toys-to-life CIB/opened packaging counts as loose through
    `floorCondition` and `floorFigureSaleCondition`, including related-page
    recovery and Amazon title checks. BNIFSP is factory-sealed packaging;
    reglued/opened packaging counts as loose. Sealed inventory stays separate; source
    condition provenance is retained and duplicate sales count once. Figure UI
    offers Loose/New; averages use loose for CIB. Saved rechecks propose the
    condition change explicitly and apply it only when the suggestion is used.
    Listings are
    deduplicated by eBay item ID, URL, or title/date/price. Source provenance
    survives live display and audits. Failures/caps flag incomplete checks.
    Live pricing, saved rechecks and history audits share this helper.
    `toyGroup` persists on list items; `auto` recomputes classification during
    rechecks, while explicit staff choices persist. History inputs can carry
    it too. Existing percentage premiums
    still apply before toy rounding; the rare minimum applies afterward.

  - **Price math** (`floorPrice()`): through $80, `floorLowRound()` uses
    nearest $5 with cents included and halfway ties up, for every source.
    $14.95 -> $15, $17 -> $15, $22 -> $20, $22.50 -> $25, $27.99 -> $30,
    $52 -> $50. The $10 minimum ($5 for shitbox games) remains. This replaces
    both the old dollar-ending rule and the lone-sale rounding exception.
    **Sports below $20:** games classified as `sports game` by the existing
    guide use normal nearest-$5 rounding, then subtract $5 once:
    $16 -> $15 -> $10, $19.99 -> $20 -> $15, $10 -> $5. The $5 minimum remains.
    The under-$20 cutoff uses the unrounded price after percentage adjustments
    and applicable market floors; $20 and above remain unchanged. Amazon uses
    the same rounding before the subtraction. Named sports exceptions (Wii Sports, NFL/NBA
    Street, NFL Blitz) retain normal treatment. Typed prices and Nintendo MSRP
    rules are unchanged; premiums apply before rounding and missing-manual
    deductions keep their existing order. CIB/New floors still compare final recommendations.
    **Nearby Amazon preference:** automatic ordinary games with a highest eligible
    sale through $80 use the matching, usable Amazon offer when it is lower by
    at most $2 and GameStop is no higher than that offer. For example, a $17.05
    sale and $15.17 Amazon offer use $15.17 and round to $15. The sale remains
    visible evidence but cannot reimpose a higher reference minimum. Specific
    pricing rules (including 0%), manual deductions, sports, toys, hardware,
    picked sales and typed prices keep their existing treatment. Failed,
    incomplete, mismatched and reference-only Amazon offers cannot qualify.
    Standard-game baselines use the same preference with their own evidence.
    Amazon uses the same nearest-$5 rounding as other sources, including Renewed
    and standard-game fallbacks. GameStop and `referenceMin` use it too, so an
    unrounded reference cannot undo rounding. Toys retain their specific steps;
    Nintendo MSRP pricing uses normal shelf rounding after subtracting $5. Manual deduction ordering,
    game minimums and higher-price tiers remain unchanged.
    Above $80, amounts stay unrounded through the baseline and adjustments.
    When a nonzero premium/discount or CIB missing-manual rule applies,
    `floorResult()` omits both `referenceMin` and the GameStop clamp:
    apply the premium to the basis (round half cents up before shelf tiers),
    then deduct the manual amount (the low-price
    rounding still precedes manual deductions through $80). Specific rules
    therefore outrank the baseline. Finally, `floorShelfRound()` rounds results
    over $80 once to the nearest multiple of either $10 or $25, with ties going
    upward. $402.17 -> $400, $145 -> $150, $165 -> $170; $125/$175 stay unchanged.
    This runs after premiums,
    deductions and minimums, including for typed/fallback calculations.
    Results at or below $80 use the dollar-ending rule above. `floorMath()`
    shows the final rounding step when it changes the price.
    Without a specific rule, $150 stays $150 and $152 becomes $160.
    Typed overrides bypass market minimums. `floorResult()` serves the
    pricer, Add to list and re-check. Existing saved list prices remain
    unchanged until staff re-check and accept the suggestions.
    **New cannot finish below complete CIB for the same game/edition.**
    `floorResult()` compares the two independently calculated final prices,
    then raises New only when CIB is higher (New $30 / CIB $40 -> New $40).
    Each condition applies its own premiums, exclusions and rounding exactly
    once. CIB uses automatic selection with no missing-manual deduction or staff
    override; New retains its own sealed-only evidence list. Toys and hardware
    are outside this game rule, and typed overrides remain explicit.
    Live New loads a separate CIB comparison even if staff never selected CIB,
    reuses completed checks when available, and waits for pending comparison
    work before enabling Add to list. Failed comparisons show a review note.
    Amazon comparisons share catalog/offer requests and cached results, including
    standard-edition fallback and the one automatic recovery pass. The floor
    and its reason are retained in saved/rechecked pricing metadata; no helper
    update is needed.
  - **Hardware on the floor** (`floorIsHardware()`: `guessCategory()` of
    the name isn't a game, or PriceCharting's genre says systems/
    accessories): priced from sales the same way, but **no game rules**
    (no $5 shitbox floor, no Manual missing box), with a badge saying so.
  - **Duplicates:** adding a game already on the list in the same
    condition (and manual state) asks first.
  - **Rhythm games with instruments** (`rhythmKind()`; Guitar Hero, Rock
    Band, DJ Hero, Band Hero, Rocksmith, Power Gig, Donkey Konga, Taiko,
    DDR…): PriceCharting lists the disc and each instrument bundle as
    separate products ("Guitar Hero World Tour" vs "… [Band Kit]"), and
    `rhythmKind(name)` returns `'disc'`, `'bundle'` (bracketed
    `[…Bundle/Kit/Band/Guitar/Drum/Turntable/Cable/Grip…]`, Rock Band's
    `[Special Edition]`, or unbracketed "Bundle"/"Superbundle"/"w/
    Bongos"), or `null` (an instrument/accessory alone, or a console
    bundle). Checked against ~340 real PriceCharting names, Oct 2026. Search
    results in both tabs show a **Disc only** / **With instruments** tag
    (`rhythmTag()`). **Floor sales:** for a disc, sales that came with
    instruments are odd (`WITH_INSTRUMENTS_RE`); for a bundle, disc-only
    sales are odd (`NO_INSTRUMENTS_RE`), but "bundle"/"with controllers"
    in a title is normal (`ODD_SALE_FOR_BUNDLES_RE`; the plain filter
    used to throw out nearly every real bundle sale). **PriceCharting's
    Loose price for a bundle is unreliable**: it often holds disc-only
    sales (World Tour [Band Kit], PS3, Oct 2026: loose $5.45, CIB
    $361.35; 27 of 30 loose sales were "game only" and the other 3 sold
    for $7 / $0.99 / $0.07). So a **loose bundle gets no automatic floor
    price when its loose sales look like discs** (`looseBundleUnreliable()`:
    under 3 left after filtering, or their median < ¼ of the CIB median;
    `floorBasis()` then asks staff to click a sale with the instruments or
    type one); bundles with real loose sales price normally (Guitar Hero
    Live [Bundle], Wii U: $25–$59 game + guitar). The trade-in line warns.
    **The disc side is contaminated too:** sellers list bundles under the
    disc's product (Guitar Hero Live, Wii U, Oct 2026: loose $7.00, **CIB
    $38.90**, New $59.95; half its CIB sales were $31–$100 bundles, many
    titled just "Guitar Hero Live (Wii U, 2015)"). So for a disc:
    `rhythmDiscSaleCap()` treats any sale above **3× the disc's loose
    median** (5× for New) as odd, and ignores GameStop / Amazon prices
    above that cap (`floorGsFor()`, `rhythmCap` in `floorBasis()`);
    dongle / USB-receiver sales count as "with instruments". That took GH
    Live Wii U from ~$50 CIB to $10 (owner: should be $5–$10). In
    trade-ins, `rhythmDiscCap()` caps a disc's CIB value at **2× its loose
    value** and New at **3×** (`RHYTHM_DISC_CAP`, same price basis), with a
    "capped" badge; applied in `autoBase()` and the search buttons'
    `basisPrice()`.
  - **Fulcrum reference imports** (Oct 14 2026): the Floor Pricing tab's
    disclosure reads the original stock pricing, sales line items and
    transaction-header CSVs with `fulcrumImport()`. Data stays in memory
    only; never send it to an API, localStorage or session payload.
    Clear/refresh/login removes it. Customer/payment columns are discarded.
    `trade-in/history-audit.html` is a separate read-only batch review for
    prepared, de-identified history JSON (schema 1). It loads the real
    calculator in a same-origin iframe, waits for saved settings to load,
    and uses its `floorResult()` with live catalog, sold-listing and Amazon
    responses. Three workers respect the API's existing server throttles.
    Exact normalized title/system matches are required; ambiguous variants
    remain unmatched. No price/settings/session writes and no history upload.
    Download results/checkpoints before closing; history is memory-only.
    Gaps need both $10 and 30%. Incomplete checks/fallbacks stay identified.
    `node scripts/test-history-audit.cjs` verifies matching and batch behavior.
    `fulcrumEvidence()` matches full normalized title + system + condition
    + missing-manual flag, preserving edition and PAL/JP text. Only
    standard-condition `item_type=game` rows match; `cartWithBox` means
    CIB without manual, and unsupported conditions/subconditions don't
    get guessed. Stock lots stay distinct by `stock_code`; don't dedupe
    on `inventory_id` (a product). Sales require positive quantity and
    line subtotal, `line_mode=sale`, and Sale/Sale Return status; imported
    headers must agree on status and timestamp. No-header and other lines
    are counted/excluded; returns are separate. Median is quantity-weighted
    after line discounts. Modern game stock groups differing by >$5 from
    the historical retail-sell comparison are listed as secondary references; apply the
    existing rounding/manual/system-specific premium rules. This benchmark
    has no sold evidence/GameStop/Amazon and is not a pricing rule or shelf-change recommendation. Older/rhythm/hardware groups
    have no export benchmark. Search action requires staff to choose the
    correct PriceCharting product; never silently fuzzy-match editions.
    No rule retuning from imported stock prices. Regressions and optional
    private-export analysis: `node scripts/test-floor-pricing.cjs
    [stock.csv lines.csv transactions.csv]`.
  - **Saved sessions** (`GET/PUT/DELETE api.php?route=floor-sessions`):
    named lists stored in `p2w-trade-in-data/floor-sessions.json` (one
    file, flock'd; the oldest drop off past `MAX_FLOOR_SESSIONS` = 300).
    The open list is also kept in `localStorage` (`p2w-floor`) so a
    refresh doesn't lose it. Copy list (TSV) and Print list. **No silent
    overwrites:** a save sends `baseUpdated` (the session's `updated` when
    this browser opened/last saved it); if someone saved it since, the
    server answers **409** with who/when, and the page offers to save
    this list as "<name> (copy)" instead (`floorSaveConflict()`). `force`
    exists server-side but the UI never sends it.
  - **Re-check prices** (`recheckFloorPrices()`): re-runs every game on
    the list through today's sales, GameStop and Amazon (one at a time;
    the server throttles; ~5 s/game with Amazon; the button becomes Stop).
    Results go on `it.recheck` (`{ price, basis, from, saleDate, at }` or
    `{ error }`) as suggestions: **Use** / **Keep** per row, or "Use N new
    prices" which **skips prices edited by hand**. A different session
    opened mid-run stops it (`floorEpoch`).
  - **Print labels** (`printFloorLabels()`): name, system · condition,
    price on **Avery 5160/8160** sheets (letter, 3 × 10, 2⅝" × 1"), 30
    per `.label-page`, via the named `@page labels { margin: 0 }`. Print
    at 100% / Actual size or they drift.
  - **Amazon (SP-API).** The shop has a Professional seller account,
    so it uses its own **private SP-API app** (registered in Amazon's
    Solution Provider Portal with only the Pricing + Product Listing
    roles). Keys: LWA **client id, client secret, refresh token**
    (self-authorized), saved by a manager in **Settings → Amazon** via
    `PUT api.php?route=amazon` into `config.json` → `amazon` (blank
    fields keep the saved value; `{clear:true}` removes them; never sent
    back to the browser). No AWS/SigV4 needed (Amazon dropped it in
    2023). `amazon_access_token()` trades them for an hour-long access
    token cached in `amazon-token.json`; `amazon_get()` calls
    `sellingpartnerapi-na.amazon.com` (or the sandbox host when the
    "sandbox keys" box is ticked; sandbox only returns Amazon's canned
    sample data) one call at a time, ≥2.1 s apart (`getItemOffers` is
    0.5 req/s). `GET api.php?route=amazon/catalog&upc=…` returns up to
    20 Catalog Items `2022-04-01` candidates with US titles and structured
    platform attributes. `amazon/catalog&q=<title + platform>` searches
    by keywords if barcode candidates are mismatched, missing, or unpriced.
    Both routes require staff login. The client verifies every candidate
    before `amazon/offers&asin=…&cond=used|new` fetches Product Pricing
    `getItemOffers` for that condition → offers (price **including
    shipping**, sub-condition, Prime/FBA), sorted low→high, plus the
    total offer count. The server independently re-fetches catalog identity
    for the ASIN, and the client checks the offer response again. Catalog
    and offer responses are cached 6 h under `cache/amz-v2-*`, separated by
    query/ASIN, condition, marketplace, sandbox and credentials. The legacy
    UPC offers route remains compatible with older open pages.
    **Amazon only returns its ~20 lowest offers per condition** (no API
    lists more); the tab shows them all and "N lowest of M". The frontend
    validates the returned catalog title with the same variant checks as
    eBay before using any offers, including cached responses. Missing or
    mismatched titles and digital versions are excluded with a
    visible review reason. A UPC match alone is not sufficient. Matching
    rejects game-themed console skins/decals, protective cases, faceplates and
    screen protectors as accessories, even when the exact game/platform appears
    in their title. Shared identity validation covers catalog candidates, offer
    responses and cached references. Named-game bundles also treat "Super" as
    meaningful title text, excluding Luigi's Mansion 3 + Super Mario Maker 2
    without changing specific premiums or generic outlier thresholds.
    If no eligible PS1 offer is found, try the title plus PS1 before the
    packaging-specific search. New-only references do not stop the Used
    search. Keep region, identity, packaging and condition checks on every ASIN.
    PS1 Thunder Force V also accepts its full Perfect System subtitle
    and Working Designs publisher credit across Amazon and sold evidence. This
    alias keeps platform, region, bundle, condition and premium rules intact.
    Regression coverage: `test-amazon-matching.cjs`, `test-game-evidence.cjs`.
    Every lookup compares known UPCs plus exact-title/platform and base-title/platform
    searches, even when the barcode already has an offer. Search candidates
    require positive platform evidence in the title or attributes. Catalog
    platform aliases recognize PlayStation VR/PSVR/PS VR as PS4 and their VR2
    forms as PS5. Bare PlayStation's PS1 matcher excludes VR. The same aliases
    are stripped as platform text during title checks, without allowing extra
    sequel/edition/headset-bundle words. This fixes Astro Bot Rescue Mission's
    Amazon title being rejected as PS1 and as an extra title extension.
    Catalog searches automatically follow every pageToken with all valid deduplicated known UPCs;
    there is no five-barcode failure. Failed/partial comparison rows display
    the actual error reason (escaped), rather than generic "Check failed";
    no manual continuation is needed. Catalog pages overlap offer I/O. The browser
    prefetches independent first catalog pages with at most two concurrent reads
    per identity, but applies matches in the original barcode/title order. All
    queries/pages and failures remain accounted for; shared server rate limits
    still pace actual Amazon traffic. Sealed-item Used comparison reads enter
    the batch queue together, remaining display-only and nonblocking on failure.
    The browser
    coalesces matching ASIN/condition reads into groups of at most 20 through
    `POST amazon/offers-batch`; six or more uncached members use SP-API itemOffersBatch,
    smaller groups use individual offers. Unsupported batch access falls back to
    singles. Responses map by ASIN/condition/marketplace, never array position;
    failed/missing/duplicate members stay incomplete, while successful ones cache.
    Per-cache-key locks deduplicate work across staff. Search results seed the
    single-ASIN metadata cache using Amazon's own title/platform evidence.
    Server queues use separate operation locks (catalog search/item, offers,
    batches), with the shared state lock held only for clock updates. Batches
    use a conservative 10.1-second cadence; global 429 cooldowns, including
    member failures inside HTTP 200 batches, still protect all queues/devices.
    A success never clears another operation's cooldown. Successful responses
    are retained in memory for one hour while incomplete; Retry replays
    those locally and resumes remaining requests after a failure. Complete results use the normal
    result cache. Saving/removing credentials clears both caches. Missing/repeated
    tokens are retried, not cached permanently; each query has a 50-page safety cap.
    Failures/caps preserve verified offers as explicitly partial, reference-only
    results; `floorAmazonLowest()` excludes them from pricing until complete.
    Pins, offer tables, review notes and audits retain the incomplete status.
    An unpriced partial match says no priced offer has been found yet, never
    that Amazon has no offers. Completed empty searches say no matching offers
    were returned. Live lookups automatically retry failed/incomplete searches once,
    after a one-second pause, using a fresh request memo and the saved successful
    pages/offer members. Edition and standard-game failures both trigger recovery;
    completed empty searches do not. Server pacing/cooldowns remain authoritative.
    Cancellation/load IDs prevent stale lookup publication or starting a retry for
    another game/condition. Persistent failures retain partial offers as reference-only
    and explicitly say one automatic retry was attempted. Manual Retry remains
    available; bulk/audit calls do not gain automatic retry loops. Pricing, condition
    selection and premiums remain unchanged. No helper update is required.
    Partial Renewed offers cannot activate the fallback prematurely.
    The interactive pricer starts the selected PriceCharting sales page before
    related-entry discovery and begins GameStop stock checking as soon as its
    link arrives. Games and Skylanders read at most three sales pages concurrently,
    merging in catalog order. `pcReadRequest` shares in-flight catalog/sales reads
    and caches successful responses for five minutes (500 entries, cloned per
    caller; cleared on token changes). Superseded interactive lookups stop queuing
    further PC requests. Server-side rate limits remain unchanged. Early sales
    can show a display-only **Estimate** using the same premiums and rounding;
    `salesLoading` keeps the authoritative result and Add to list blocked until
    related evidence finishes, alongside existing Amazon/product/stock waits.
    Typed overrides remain explicit. Sale selections are remapped by listing key
    when merged evidence arrives. `scripts/test-pricing-loading.cjs` covers these
    waits, cache isolation/retries, stale lookups and ordered concurrent merging.
    Title/edition mismatch results use a bounded 2,000-entry cache keyed by title,
    product name, platform, genre and current hardware classification. It caches
    only identity checks, never prices, conditions or eBay verification results.
    Publisher/feature metadata such as "Konami M 4K UHD HDR Multiplayer Online"
    does not make Contra Rogue Corps a different game. Both online-multiplayer
    word orders are normalized; publisher words in a selected title remain
    required. Named editions, other games/platforms and pricing rules stay separate.
    Scattered title words separated by other game names do not establish a
    match (e.g. Pokemon followed by a list ending in X/Y). Model/condition
    words may still intervene. Reverse quantities such as "Games 17 x" are
    lots; language labels before carts/cartridges/discs also establish variants.
    Controller identity checks reject cables, charging accessories and replacement
    components whose compatibility text merely names the controller, including
    component kits, accessory packs, attachment sets and explicit controller-not-included listings. Included
    cables/cases after "with" remain valid; selected component products still match
    independently. Xbox Elite generations (Series 1/model 1698 versus Series 2/model
    1797) and Core packages are checked across Amazon, PriceCharting and direct
    eBay. The original Xbox One Elite catalog name implies Series 1. These checks
    filter evidence only; hardware pricing and specific premiums are unchanged.
    Single stock controllers also reject multi-controller quantities (including
    "Two Sony ... Controller") and TMR/Hall-effect stick upgrades across sources.
    Selected products explicitly naming those factory features remain distinct;
    ordinary included cables/cases and generation numbers are not bundle counts.
    WaveBird/GameCube quantity matching covers intervening model/color words,
    x2/2x, Two (2), and controller Lot 2/3 formats. Controller lots with unspecified
    contents are excluded for review; WaveBird listings with multiple receivers
    are extra-item bundles. A single controller with its normal receiver remains
    eligible; model numbers, 2.4GHz and two-piece controller/receiver sets are not
    controller quantities. These checks apply before PC/direct-eBay/Amazon pricing
    for both standard and platinum products, without changing specific premiums.
    Xbox 360 Wireless Network Adapter ABG & N uses model-aware aliases across
    all sources: A/B/G & N, Wireless N, model 1398 and dual-antenna wording.
    Network/networking and adapter/adaptor spellings are equivalent for this
    product. Generic titles without N/model evidence remain reviewable; white,
    1086/single-antenna adapters, controller receivers, internal boards, parts,
    untested units and conflicting Amazon manufacturers remain excluded.
    A short adapter query supplements Amazon catalog searches and drives eBay;
    hardware's manual eBay link no longer restricts results to the game category.
    Pricing, premiums, sold verification, location and condition rules still apply.
    Helper progress queues one background render per event-loop turn instead of
    rendering recursively. Automatic eBay batches yield to browser input/painting
    between pairs, including cached results; the uncapped search and stop rules
    remain unchanged. Loading/eBay regression checks cover these responsiveness
    protections, cancellation and fresh matching after identity changes.
    Variant and standard-game Amazon matches stay separate;
    their searches run concurrently with shared request promises, so identical
    catalog pages and offers are fetched once. Both must settle before the
    lookup completes; each identity still gets its own matching and pricing checks.
    The standard result participates in the variant's baseline comparison.
    When the edition has no usable Amazon price, completed standard-game Amazon
    prices appear as Standard Amazon in the pinned row and as a labeled fallback
    above the offers. Standard-game details show separate Used/New/Renewed prices.
    The standard match remains separate from the edition; partial checks cannot
    become a usable fallback, and premiums/deductions still apply afterward.
    These are searches in the configured US marketplace, not other countries'
    Amazon marketplaces. The
    selected condition minimum among verified ASINs supplies both the price
    and displayed product link. No verified match means no Amazon price, with an explicit
    review note; a failed offer request is not treated as a completed check.
    **Loose games use the lowest matching regular offer across all Used grades
    and New**, including shipping, across every verified ASIN. Good has no priority
    over Acceptable, Very Good, Like New/Mint, other or unspecified Used grades.
    Used-grade filtering scopes this to games; hardware/figures keep their grade policy.
    CIB Used offers prefer the cheapest Very Good/Like New (Mint), with either
    eligible alone. If neither exists across ALL verified matching ASINs, fall
    back to Good, then Acceptable. `usedGradeTier` records the global tier so a
    cheap lower-grade listing cannot displace preferred grades on another ASIN.
    The pinned reference/table label lower-condition fallbacks explicitly.
    Ungraded offers and summary-only minima cannot price CIB. Loose likewise needs
    actual offer rows, not an ungraded summary minimum. Seller-note/title mismatch
    filters still apply; broad grades do not permit bundles, imports or wrong games.
    Used offers on Renewed ASINs use the same condition policy. Pins show the
    selected Used grade, and a collapsed Amazon guide explains the staff policy.
    Loose/CIB result caches are separate; switching
    condition reloads selection and stale requests cannot replace the new condition.
    Loose/CIB checks both Used and New offers on every verified regular ASIN.
    All pre-owned inventory selects the cheaper eligible regular Used or New offer,
    including CIB. On equal prices, Used wins. If no eligible regular Used offer
    exists, a regular New-only result is reference-only for pre-owned inventory.
    `floorAmazonNewOnlyReference()` checks the completed result's Used reference;
    `floorAmazonLowest()` then excludes New from automatic pricing while keeping
    its price/link visible. Normal eligible sales, PC fallback, applicable GameStop
    and specific premiums remain in force. Sealed/New inventory is unchanged.
    New Amazon pricing prefers New on any verified regular ASIN. Only after a
    completed search finds none, `newLikeNewFallback` permits Like New/Mint
    rows from regular Used offers. No Very Good, Good, Acceptable, Open Box or
    Renewed fallback is allowed for New. New lookup failures remain incomplete;
    Used failures block this fallback but stay reference-only when New exists.
    Read Used even on verified catalog items with no New offer response. Pins
    label Used · Like new and fallback, never relabel this evidence as New.
    eBay/PriceCharting condition matching is unchanged. The final New shelf recommendation also respects the
    independently calculated complete-CIB floor described above. Both Used and
    New reads are required for pre-owned inventory: an error leaves the search incomplete and
    retryable, rather than selecting a potentially higher price from partial data.
    GameStop pre-owned stays visible but never sets a New inventory minimum.
    PriceCharting condition categories still apply, with explicit used/opened
    titles rejected from New and sealed titles rejected from used evidence.
    The result retains separate lowest `references.used`, `.new` and `.renewed`
    offers and links. Pinned prices show each condition and mark the selected
    Amazon reference; the comparison table distinguishes that selection from
    the source that actually sets the shelf baseline. Incomplete prices never
    show as selected. New inventory also reads Used offers from the verified
    ASINs for display; those do not enter its sealed source baseline. CIB is
    searched independently for the final floor, and a failed CIB check is
    labeled for review without claiming that used evidence is a sealed sale.
    CIB also checks Renewed when regular New is priced, and uses a lower eligible
    delivered Renewed price ahead of New. A cheaper eligible Used offer still
    wins. Loose checks Renewed only when both regular Used and New lack prices.
    Deferred renewed/refurbished candidates plus a title/platform/renewed
    search get the same identity checks with positive platform evidence.
    Each verified renewed ASIN is checked under both Used and New offer
    conditions as refurbished evidence.
    The lowest usable Renewed offer is tagged `renewedFallback` and
    visibly labeled. Renewed uses the normal three-source maximum:
    `max(highest eligible eBay sale, lowest Renewed, applicable GameStop)`, before
    specific premiums/deductions and rounding, except that Renewed strictly above
    2× the selected-condition PriceCharting value plus $2 is reference-only. Its price/link
    remain visible with an explanation; it cannot set a market floor or suppress
    verification of the winning sale. Missing/zero PC values do not invent a cutoff.
    A higher eBay sale remains eligible
    for targeted verification. The high-value game exception still makes Amazon
    reference-only. `renewedReference` labels the source, not a separate price rule.
    New offers on a renewed ASIN do not establish original
    sealed condition. A regular eligible match avoids running this stage. No packaging/inserts are claimed; premiums stay intact.
    Match notes survive saved-item rechecks and history comparisons, which
    use the same engine helper. In-memory cache keys include product identity
    and condition; failed promises are evicted so retries work.
    The API supplies a shared catalog title, not each seller's description;
    hidden or mislabeled variants still require staff review. Loose games compare
    **all Used grades and New**; CIB compares eligible **Used and New**,
    New inventory compares **New** only. **Loaded automatically for every game.** Only the lowest matching
    offer enters the three-reference maximum, for every system. Higher
    offers and missing offers add no markup. The game
    can now use the title/platform search without a UPC. `GET amazon/test` checks the
    keys (token exchange only). For local testing, `P2W_AMAZON_LWA` /
    `P2W_AMAZON_HOST` env vars point the server at a fake Amazon.
    Offline regressions: `node scripts/test-amazon-matching.cjs` and
    `php scripts/test-amazon-api.php`; both also run in Site checks.
  - **Shop PC offline copy:** `server.ps1` doesn't have the `pc/sales`,
    `amazon/*`, or
    `floor-sessions` routes, so offline the tab shows the PriceCharting
    link instead of sales and can't save sessions. Add the routes there
    if the shop wants them offline.
- **Sealed Pokémon tab** (`#view-sealed`, both roles). The Jan 1, 2027 sealed
  buy list is in `SEALED_SETS` and `SEALED_PRODUCTS` in `trade-in/app.js`.
  Only Preferred and Other sets can be added. Staff verify market per item.
  Other cash is five percentage points below Preferred. Credit is ten
  percentage points of **market** above cash for both tiers. This specific
  buy list takes precedence over the general TCG credit wording below.
  The `sealed` line snapshots market and both rates, uses ordinary trade
  rounding and overrides, and skips game deductions and serial checks.
  Keep product and tier tests in `scripts/test-trade-sealed.cjs` current.
  Website scanner reads staff-only GET `sealed/market`. During deploy
  (including nightly calendar sync), `scripts/sync-sealed-market.py`
  compares TCGCSV's timestamp to the Actions cache, joins category 3
  products to Normal marketPrice by ID, and stages `sealed-market.php`
  with a non-serving PHP prefix. The last complete export is retained on
  upstream failure. Never call TCGCSV per scan. No automatic quotes past
  72 hours. Update GROUPS with the buy list and bump the deploy cache key
  version when mappings change. Shared codes require selection. Optional
  missing-code links are register-local and never override catalog matches.
  Offline PowerShell remains manual. See `scripts/test-sealed-market.py`.
- **TCG Bulk tab** (`#view-bulk`, both roles): loads
  `../assets/bulk-rates.json` (same file as the public Bulk Rates page).
  Staff type card counts per rate item. Each row pays count × price ÷
  per, rounded to cents. **Add to trade** puts one `source: 'bulk'` line
  on the trade. It carries `bulkItems` (a snapshot of name/group/
  count/price/total, so logged trades keep that day's rates) and
  `bulkTotal`. It pays flat, cash = credit, with no deductions and no
  qty or type editing; custom store credit % and a typed price still
  work. The line's **Edit counts** reopens the tab with its counts, and
  saving replaces that line in place. Draft counts live in `trade.bulk`
  (`{ counts, lineId }`), which New trade and Complete trade reset. The
  breakdown ("2,350 × Pokémon – Commons …") shows on the line, the
  printout and the log (`item.detail`). **The shop PC's offline copy
  also needs `assets/bulk-rates.json`** in its local `assets` folder.
- **Trade log** (`POST`/`GET api.php?route=trades`): "Complete trade" saves
  a JSON record per trade to `p2w-trade-in-data/trades/YYYY-MM.jsonl`.
  - The completion dialog shows `tradePriceChartingTotal`: selected-condition
    market prices × quantities (box-only for cases), without payout rules,
    deductions or rounding. Pending/failed/Not buying lines are excluded.
    Buying-guide Complete/Console only/Working use matched PC Loose market
    values (Complete means cables/controller, not an original box); CIB/New
    use their own fields. Missing or nonpositive values, custom/bulk lines and
    Parts/third-party conditions are unavailable, never replaced by guide prices.
    Missing hardware references have a Match button opening the existing exact
    model picker in reference-only mode; it retains the buying condition and
    payout. Hardware lines with different PC IDs are not merged.
    Missing console/handheld references now auto-search their base model when
    added, restored or completed (`ensureTradeConsoleReferences`). Canonical
    guide aliases plus exact normalized catalog names retain model distinctions
    (Pro/OLED/Digital/backward-compatible) and reject extra edition/bundle words,
    accessories and PAL/JP imports. Ordinary colors/capacities are normalized;
    unspecified capacities prefer the smallest, then Black/Gray, never highest
    price. Generic Genesis uses Model 1; combined guide rows use their base model.
    Full product details are rechecked before use. A separate `consoleMarket`
    field holds only market references; payout prices/conditions are untouched.
    Requests run through a shared queue with 30-minute in-memory reuse; failures
    have a one-minute retry cooldown. Completion shows pending lookups and Save
    waits for them, without resetting form fields on background completion.
    Removed/renamed lines ignore stale responses, and manual matches win races.
    No usable match still shows partial coverage and the manual Match fallback.
    `priceCharting` on the saved trade is a completion snapshot with total,
    count, missing, capturedAt and per-item market values/IDs/quantities.
    Log details and CSV show it; older records say Not recorded. Manager edits
    preserve the original snapshot (item corrections display a note); it is
    not added to customer receipts. No new lookup occurs when reading the log.
  - Each file holds one object per line, one file per UTC month.
  - **No deletes. Managers can correct a trade** (owner request, Oct 2026;
    it used to be strictly append-only): **Edit trade** in a trade's
    details (`logEditorHtml()`, website only, `canEditLog()`) edits the
    customer, staff, notes, items (name/system/condition/qty/cash and
    credit each/serial, add/remove), totals and payout; "Total the items"
    sums them (`roundTotal`) and fills a cash/credit payout. **A reason is
    required.** `PUT api.php?route=trades` `{ id, month (UTC YYYY-MM from
    its time), reason, changes }` (manager only): `clean_trade_changes()`
    validates/whitelists the fields, then the record is rewritten **in
    place** in its month file under `flock` (the same lock `POST`'s
    append waits on; a `.bak` of the month is copied first), and only the
    fields that actually differ are applied, with their old values pushed
    to the record's **`edits`** list `{ time, role, reason, before }`.
    `id`/`time`/`role` can't change. The client sends only fields it saw
    change (untouched items stay byte-identical). Shown as an "edited"
    badge in the list, an **Edits** history under the details, "Corrected
    <date>" on a reprinted receipt, and an Edits column in the CSV. The
    shop PC's `server.ps1` has no edit route, so the button is hidden
    offline.
  - The server adds `id`, `time` (UTC ISO), and `role`. The client sends
    staff name and customer (**both required**; stored per trade as
    `trade.staff`/`trade.customer` and cleared by `resetTrade()` on New
    trade and after Complete, so they're never carried over from the last
    trade or remembered per device), payout (`cash` / `credit` / `split` with cents),
    totals, per-item snapshot (incl. serials), `idChecked`, and notes.
  - The trade list's Sort list control offers Recently added and Value ea.
    ascending/descending. It sorts a display copy using `priceLine().base`,
    preserves ties and puts missing/custom values last; saved item order and
    payouts are untouched. The display preference is remembered on this device.
  - Complete-trade serial policy uses `tradeSerialRequired`: Switch family,
    Xbox Series S/X, PS4/PS5 families, 3DS family including 2DS, PC handhelds
    and Logitech G Cloud, plus all New/sealed console and handheld lines.
    Special-edition 3DS/2DS catalog names without "system"/"console" are recognized
    as handhelds. Existing misclassified trade lines also receive the required
    serial/ID checks without rewriting their category or agreed payout.
    Other used hardware has no serial fields or photo-ID prompt. Save and
    Save & print require one comma-separated serial per unit only on required
    lines. The photo-ID check uses the same predicate at display and save,
    including mixed trades. The old default blanket ID footer is migrated to
    the neutral default; custom footers are preserved. Hardware pricing,
    existing serial snapshots and manager trade-log corrections are
    preserved. PC handheld names are recognized as handhelds during catalog
    imports; accessories are classified first so docks/controllers stay exempt.
    `scripts/test-trade-serials.cjs` checks model aliases, sealed conditions,
    exempt hardware and both completion actions without saving real trades.
  - Search is a case-insensitive substring match on the raw JSON line,
    newest first. It returns at most 100 results (`LOG_MAX`) from the last
    36 months, or up to 2000 (`LOG_MAX_RANGE`) with a date range: `from`/
    `to` are UTC ISO times in the log's own format (`2026-10-07T04:00:00+00:00`,
    from inclusive, to exclusive); the page turns local From/To days into
    those (`dayStartIso()`). With dates picked, a gold summary shows
    trades, items, **cash paid out and store credit issued** (from each
    trade's chosen payout, not the offers), and **Export CSV** downloads
    one row per trade (date, trade #, customer, staff, payout, offers, ID
    checked, items list, notes). **Today** fills both dates.
  - **Trade #** = the record's `id`: printed on receipts, shown under the
    date in the log and in the "saved" toast; searchable.
  - "Save trade" / "Save & print" are disabled while the save is in
    flight (`completing`), so a double-click can't log a trade twice.
  - Both roles can read and write it.
  - It holds customer names, so it lives with the other private data. Don't
    add ID numbers or DOBs to it; only an "ID checked" flag is stored.
  - The shop PC's `server.ps1` implements the same two routes with its own
    `data\trades` folder, so the offline log is separate from the website's.
- **Held trades** (`holdTrade()` / `resumeHeld()`): **Hold** in the totals
  bar parks the open trade (lines, customer, split, bulk counts, with the
  prices it had) in `localStorage` (`p2w-held-trades`, this computer
  only) and starts a fresh one; the "Held trades (N)…" menu brings one
  back, and if a trade is open it goes on hold in its place (a swap).
  Refused while lookups are pending.
- **Split payouts** are proportional (`splitPayout()`): taking $X of the
  cash total converts the rest at the trade's own credit/cash ratio. Subtract
  the typed amount in cents before applying the ratio to keep half-dollar
  ties exact. This way
  mixed categories (games +50%, hardware +20%) stay fair. Staff can type
  either part: `trade.split` is `{ by: 'cash'|'credit', amount }` and the
  other box is worked out from it (the same both ways in the Complete
  dialog). Old `{ cash }` splits saved in `localStorage` convert on load.
- **Editable cash total** (`#totalCash` input, `trade.cashTotal`): staff
  can type a different cash total in the totals bar. It rounds to whole
  dollars. Store credit then scales by the same ratio (items' credit ×
  typed ÷ items' cash). Item prices stay as they are; `tradeTotals()`
  returns the adjusted cash/credit plus `adjustedFrom`. Split payout, the
  Complete dialog, the printout (with a "Totals adjusted from…" note) and
  the trade log (`totals.adjustedFrom`) all use the adjusted totals.
  `trade.cashTotal` stores `base`, the items' cash when it was typed.
  Once the items no longer add up to that (added, removed, repriced),
  `renderTotals()` drops the adjustment with a toast so it can't go
  stale. "↺ auto" resets it, and so does typing the calculated total.
- **Editable final store credit** (`#totalCredit`, `#payCredit`, `trade.creditTotal`):
  staff can type the whole-dollar credit offer in the totals bar or Complete trade.
  Cash and item prices stay unchanged; explicit credit takes priority over cash's
  proportional scaling. Blank/calculated amount or the credit "auto" control
  restores automatic credit. The override is tied to both raw item totals and
  clears when those change. It persists with held/current trades and clears for
  new/completed trades. Split payouts, quotes, receipts and saved log totals use
  it; `totals.creditAdjustedFrom` explains the adjustment. Save reads/validates
  the final input directly, including when it has not blurred. Regression coverage:
  `scripts/test-trade-credit.cjs`.
- **Editable line cash** (per item, `line.cashOverride`, cents each):
  every line's Cash column is an input. A typed amount is the **final**
  cash offer for that item (deductions and guide flat prices are already
  behind it). Store credit keeps the line's normal ratio
  (`normalCreditBonusOf()`: exact from the category rule, 0 for flat
  guide prices, Parts and TCG bulk), unless a custom store credit % is
  set. Typing cash on a "don't buy" line buys it at that price, with a
  "Guide says don't buy" badge kept as a reminder. "↺ auto" (or typing
  the calculated number) clears it. It shows a "Cash edited" badge and
  goes in the trade log (`cashEdited`), but not on the customer printout
  (a typed Value isn't printed either). It is separate from the Value
  column's `line.override`, which is the item value *before* the
  percentages and deductions.
- **Custom store credit %** (per item, `line.creditBonus`): its own
  **Custom %** button under the line's store credit (not in the
  "+ Deduction…" menu). It becomes an editable "+N%" chip, starting at
  the line's normal bump (`normalCreditBonus()`: 50 for games, 20 for
  hardware, 0 for Parts). Credit becomes cash × (100 + %)/100, and cash is
  unchanged. `priceLine()` applies it last, after the typed cash and
  `priceBeforeCredit()` (normal pricing and scratch rule). It's skipped
  for not-buying items. It shows
  as a badge, on the printout and in the trade log (`creditBonus` on the
  item). Lines with it don't merge on re-add (`isPlain`). Both roles can
  use it; it's meant for when management approves more credit.
- **Totals round to whole dollars** (`roundTotal()`, `TOTAL_ROUND`).
  `tradeTotals()` returns cash/credit rounded to the nearest $1 (.50 rounds
  up), plus `itemsCash`/`itemsCredit` (the exact item sums). Rounding
  happens on the **trade total only**, by owner choice, so individual
  items keep their cents and cheap items aren't zeroed out. Split payouts
  round both parts too. The rounded totals are what's shown, printed, and
  logged. A "Totals are rounded…" note (`roundingNote()`) goes on the
  printout and in the totals' tooltip. The Settings "Round offers" option
  still rounds each item's offer separately.
- **PriceCharting extras** kept on each line:
  - `sales-volume` (units sold per year) drives the "Slow seller" badge
    (`settings.slowSalesPerYear`, default 50, only on items worth $10+).
  - `gamestop-trade-price` / `gamestop-price` (GameStop's cash trade and
    pre-owned sell price) show on the reference line. PriceCharting uses
    `0` when GameStop doesn't carry an item, so those are hidden.
  - Item names on trade lines link to `pricecharting.com/game/<id>`
    (PriceCharting redirects that to the product page). Hardware lines
    with a PriceCharting product keep the id as `matchedPcId` and link the
    PriceCharting name. Demo items (non-numeric ids) aren't linked.
- **Change history** (managers, website only): every `PUT settings` /
  `PUT hardware` also appends `{ time, role, data }` to
  `p2w-trade-in-data/<settings|hardware>-history.jsonl` (`add_history()`,
  last `HISTORY_KEEP` = 50; the first save also records the version it
  replaces as role "before history"). `GET api.php?route=history&of=…`
  returns them newest first. Each tab's **Change history** panel lists
  what changed between saves (`settingsChanges()` names settings and
  shows rule % changes; `hardwareChanges()` lists changed/added/removed
  items) and **Load this version** puts an old one in the form/list
  (settings go through `mergeSettings()`, so old versions migrate) for a
  manager to check and save. Nothing is restored without a save.
- **Unsaved Settings edits survive tab switches** (`settingsDirty`):
  `showView('settings')` only refills the form when it's clean, the
  status shows "Unsaved changes", **Discard changes** reloads it, and
  closing the page warns (like unsaved hardware prices).
- **Pricing rules live in `app.js`** as `DEFAULT_SETTINGS` and
  `SEED_HARDWARE` (transcribed from the shop's Game Buying Guide Google
  Sheet). Once a manager saves, the server copy wins. Code defaults only
  seed a fresh install.
  - Games (from the Game Buying Guide): credit = 105% of PriceCharting
    retail buy (`GAME_CREDIT_PCT`), cash = 70% of PriceCharting
    (`GAME_CASH_PCT`, owner's choice over the guide's "70% of store
    credit"). Credit is therefore exactly 50% more than cash, which is
    the public "50% more" copy. (Settings v3: credit 100%, cash ÷ 1.5;
    v4: cash 73.5%.)
  - Pokémon games: credit 75% of market, cash 50% (credit ÷ 1.5).
  - **PriceCharting → hardware matching:** `hardwareMatch()` sends a
    scanned/searched PriceCharting item to a Hardware Prices item with the
    same name (normalized; exact first, then ignoring [bracket]/(paren)
    tags; console name allowed before/after). Loose → Console only, CIB/New
    → Complete, accessories → Working. This is how managers override
    PriceCharting for specific products (e.g. every Joy-Con color).
  - **Hardware CIB / New** (`HW_PC_CONDITIONS`): hardware lines offer
    CIB and New next to the guide conditions, priced from a PriceCharting
    product attached to the line (`matchedPcId`/`matchedFrom`/`prices`)
    through the category rule. Standard Wii U, Switch/Switch 2 (including Lite
    and OLED), PS4/PS5/Portal and Xbox One/Series models use the Complete
    guide offer for CIB, or their own Loose buying value on catalog-only lines.
    `offerCondition()` maps the payout condition while preserving CIB on receipts
    and market references. Only recognized stock model names qualify. Special
    editions keep their own pricing, including bracketed variants in search.
    For consoles, handhelds, accessories and Other items priced from PriceCharting (all
    non-Parts PC conditions and guide lines switched to CIB/New), retail buy
    is the credit value and cash is that value divided by 1.2. `tradeOfferRule()`
    scopes this to those lines, including restored trades; fixed guide prices,
    Parts, custom items, TCG bulk and saved completed trades remain unchanged.
    Deductions reduce the value before conversion; typed cash and custom credit
    overrides still apply. Scan-matched lines already carry the product. A guide line
    without one opens a **picker** instead (`openPcPicker`), which fills
    the scan box via `pcQuery()` (e.g. "PS4 console") and runs a
    PriceCharting search. Staff pick the exact product. Nothing is
    remembered between lines. Scans still default to the guide condition
    (`hwConditionFor`), so the guide price wins unless staff pick CIB or New.
    **Controller minimums** (`boxedPrice()`, `settings.boxedStepPct`,
    default 10%): for guide **accessories**, CIB pays at least Working +
    10% and New at least that CIB + 10%. The Working cash minimum is converted
    to credit before comparison with PriceCharting's credit buying value.
    PriceCharting is used when higher,
    because PC's buy price for some colors was below the Working price. A
    "CIB/New minimum" badge shows when the minimum wins. Consoles are
    unaffected. Search/picker buttons show the same numbers.
  - **Special-edition Parts** (PriceCharting hardware with no guide row):
    PriceCharting lines typed console/handheld/accessory also offer
    **Parts**. The price is `settings.partsPctOfLoose` (default 15%,
    editable in Settings) of PriceCharting's loose price. It never goes
    below the **regular model's** guide Parts price (`pcPartsPrice()`).
    `regularModel()` finds that model among same-type guide items by word
    overlap, with `SYSTEM_ALIASES` mapping "Playstation 4" → "ps4" and so
    on. Numbers count only from the system name, so "Splatoon 2" can't
    match "Switch 2". A badge shows the % figure and which model set the
    minimum. Like guide Parts: no deductions, and credit = cash.
  - **Third-party controllers** (`THIRD_PARTY` condition): guide
    accessories that are controllers (`takesThirdParty()`, a name regex that
    excludes memory cards, adapters, and existing "3rd Party" rows) get a
    **3rd party** button/condition. It pays `settings.thirdPartyPct`
    (default 20%, editable in Settings) of that controller's guide
    **Working** price, then the normal accessory rule (+20% credit).
    Deductions apply. Premium brands (8BitDo, Hori, Scuf…) are meant to be
    searched on PriceCharting instead, and a badge on the line says so.
  - **Flat-price items** (`settings.flatItems`): steering wheels and the
    like pay a flat **$5** in cash and credit. It applies in any condition
    and ignores deductions. A name matches if it contains a listed phrase
    (`flatItemMatch()` → the first check in `guideCheck()`), for both
    PriceCharting and guide lines. Defaults are Racing/Steering/Speed
    Wheel, Driving Force, Speed Force, Pedals, Flight Stick, and HOTAS.
    Plain "wheel" is left out so "Wheel of Fortune" isn't caught. Matches
    are also typed Accessory by `guessCategory()`. It runs even with the
    game guide switched off, and an empty phrase list turns it off.
    Managers edit the phrases and amount under Settings → Flat-price items.
    A typed price still wins.
  - **New built-in items reach live sites via a button, not automatically.**
    Adding rows to `SEED_HARDWARE` only seeds fresh installs; the Hardware
    tab's "+ N built-in items" button (`missingBuiltIns()`) appends seed
    items whose name isn't on the saved list, for a manager to Save.
  - Hardware: guide cash price, credit +20%. **Parts** is a flat parts
    price: no deductions (`takesDeductions()`) and no credit bump
    (credit = cash, via `isPartsLine()`).
  - **Custom items** (`+ Custom item`): no Value box. Staff type the cash
    offer in the **Cash column** (`line.cashOverride`, same as any line's
    typed cash, but with no "Cash edited" badge or ↺ auto). Credit keeps
    the category's credit ÷ cash ratio (Other = same as cash, Video Game =
    +50%, consoles = +20%). No deductions (`takesDeductions()`), since the
    typed cash is final. `migrateCustomLines()` converts custom lines on a
    saved trade from the old Value-box format (override minus deductions ×
    cash %) so their offer doesn't change.
  - **Hardware matches keep agreed prices:** when `applyHardwareMatches()`
    turns a PriceCharting line into a guide line, it carries over
    `cashOverride` and `creditBonus`.
  - **Rhythm games in trade-ins** (see `rhythmKind()` under Floor
    Pricing): `guessCategory()` types bundles and discs as games and an
    instrument alone ("DJ Hero Turntable", "Rock Band Drum Kit") as an
    accessory (it used to be a game, so "DJ Hero Turntable" hit the
    DJ Hero shitbox rule at $0.10). Bundles are never shitbox games
    (`autoShitboxReason()`), and a **loose bundle isn't "disc only"** in
    `guideCheck()` (it used to get the $0.50/$0.10 disc tiers off the
    disc-only loose price). Line badges: disc → "add instruments as
    their own items, or pick the bundle"; loose bundle → PriceCharting's
    loose price is often just the disc; CIB/New bundle → check every
    instrument.
  - **Game + box, no manual** (Nov. 2): games offer this option in search and
    line conditions. This stores `condition: 'cib', manualMissing: true` on
    the trade line, distinct from complete copies. `tradeNoManualValue()` uses
    positive finite PriceCharting Loose + Box only market values, capped at CIB
    when available; otherwise positive CIB minus Manual only is the fallback.
    Missing/invalid components require a staff price, never a full CIB fallback.
    Cash offers compare the normal CIB cash offer minus the FULL manual
    replacement cost against an independent Loose + Box as-is offer, using the
    higher viable offer. `tradeNoManualOffer()` runs after ordinary category
    percentages/damage deductions; credit uses the adjusted cash and normal
    category ratio. Manual cost defaults to PC Manual only (an estimate, not a
    delivered quote); staff may type `line.manualCost` including delivery, or
    zero for an on-hand manual, and clear it to restore the estimate.
    The as-is offer uses the component market value for market-basis categories;
    retail-buy categories scale CIB buying basis by estimate / CIB market (max 1).
    CIB-minus-manual is NOT independent as-is evidence for this comparison.
    Unavailable manual cost can fall back to Loose + Box; no viable completion
    or as-is offer requires staff review, never a negative offer. Guide flat/
    don't-buy rules and typed value/cash overrides retain priority. Shelf
    pricing is unchanged. Quoted manual costs prevent merging with automatic
    lines, persist in drafts, and clear when switching out of this condition.
    Full component prices load once per line when needed, with explicit retry
    after failure and stale-response guards. Completion waits for pending loads.
    Trade log/receipts retain the condition label; PriceCharting completion/log
    totals use the component estimate and snapshot its method (not cash offer).
    Trade items also snapshot the offer method, cost source and calculation.
    Tests cover
    pricing/persistence plus `scripts/test-trade-no-manual.cjs` async recovery.

  - **Manual only** (`MANUAL_ONLY`, Nov. 29 2026): trade-in games offer a
    standalone manual condition in search and the line selector. Uses the
    PriceCharting `manual-only-price` market value at **30% cash / 45% credit**
    (credit 1.5× cash), subject to title-wide guide rules but without disc deductions. Missing
    values need a staff offer; never substitute the game value. Drafts, trade
    log labels and completion market totals retain the manual condition/value.
    Floor pricing and its specific premiums are unchanged.
  - **Case + manual, no disc** (`CASE_MANUAL`, Dec. 2 2026): trade-only option
    in game search and row conditions. Uses positive finite CIB minus Loose as
    the packaging market estimate, scaled through the CIB retail-buy basis for
    retail-buy categories (capped at market), then normal category payouts.
    Does not add the standalone manual payout or apply disc-only tiers/deductions.
    Title-wide guide rules still apply. Reuses the box-versus-gap review check regardless of
    first-party status. Missing/invalid gaps or buying basis, and automatic
    offers not exceeding case-only in cash and credit, require a reviewed offer.
    Typed Cash/Value and custom credit remain available. Packaging/first-party
    adjustments affect the case comparison; existing case-only rules are intact.
    Loads box, Loose, CIB and retail CIB once with the shared component loader.
    Drafts/logs preserve the condition; market totals use the gap, never full CIB.
    Covered by `scripts/test-trade-components.cjs`.
  - **Case only** (`CASE_ONLY` condition on PriceCharting game lines, owner
    Oct 13 2026): an empty case. First-party games (`caseFirstParty()`:
    name has a phrase from `settings.cases.firstParty`, ~95 Nintendo/Sony/
    Microsoft franchises, managers edit under Settings → Case only; staff
    override per line via `line.firstParty` 'yes'/'no' from the "+
    Deduction…" menu) are **valued like the game**: `autoBase()` takes
    PriceCharting's **box-only price** (`box-only-price`, `BOX_KEY`; kept
    by `slimProduct()`, fetched by `loadBoxPrice()` when a search result
    lacked it) × the game's retail CIB buy ÷ CIB market, then the game
    rule applies (credit = cash × 1.5).
    **Safety check (Dec. 2):** `caseValueReview()` withholds automatic offers
    when the box-only value and `max(0, CIB − Loose)` differ by **more than 3×
    AND at least $5**, in either direction. All three source prices must be
    positive and finite; missing/zero prices do not count as a zero gap. Case
    component lookups include Loose. Show all source amounts and the subtraction;
    negative differences are compared as zero and labeled. Being at/above CIB
    alone no longer triggers review. Require a reviewed Cash offer; never
    silently fall back to $0.25 for this anomaly. Normal first-party valuation
    and cardboard treatment remain. Explicit Cash/Value overrides work and keep
    the review explanation. Restored drafts recompute the check and completion
    is blocked until an offer is supplied. Other conditions are unaffected.
    Paying the box-only *market* price
    as credit (the first version) beat the whole game: The Last Guardian
    PS4 box $6.40 vs a CIB offer from a much lower retail buy. Everything
    else made of plastic, or a first-party plastic case missing its box or CIB
    price, pays `settings.cases.amount` ($0.25) flat. **Cardboard boxes** use the
    proportional box valuation regardless of first-party status; missing box/CIB
    data requires a staff offer, never the flat case payout. `cardboardGameBox()`
    recognizes the common cardboard platforms, not a blanket console-age cutoff
    (PS1/PS2/GameCube/most Genesis games used plastic). Staff can set
    `line.packaging` to `cardboard`/`plastic` in the adjustment menu for exceptions,
    or undo it to use the platform default. Manual/case/incomplete-game component
    lookups share a guarded one-attempt loader with explicit retry, stale product
    checks and completion guards; restored drafts also load missing components.
    Regression coverage: `scripts/test-trade-components.cjs`.
    No deductions on case lines. Handled in `priceWith()` after title-wide
    guide rules. The former v9 Killzone floor
    discount was retired in settings v11 after outlier detection was added.
  - **Loose PSP trade-ins:** PSP, PAL PSP and JP PSP games bypass the disc-only
    flat-price tiers and use the normal loose-game offer. Other disc systems,
    CIB/New rules, manager overrides and Dead Games restrictions are unchanged.
  - **Title rules across conditions (Dec. 5):** `priceWith()` runs the shared
    buying-guide policy before case-only, manual-only and case+manual pricing.
    Low-value/accessory-dependent/sports titles and staff low-value flags inherit
    the CIB game's $0.25 cash/credit rule; the existing over-$20 exception uses
    CIB market value, not the component price. Manager don't-buy titles, exact
    platform-scoped confirmed Dead Games and PC-game restrictions apply to all
    conditions too. Disc tiers/resurfacing only apply when a disc is present.
    Rhythm-disc components cannot exceed the capped CIB offer. Normal component
    valuation/review remains when no title rule applies; typed Value/Cash,
    custom credit, guide-disabled and normal-game exceptions remain supported.
    Manual component lookups include CIB, and rhythm components load the prices
    needed for the existing cap, once with the shared retry/stale-response guard.
    Restored drafts reprice through these same rules; saved completed trades and
    all shelf-pricing premiums remain unchanged. Covered by component regressions.
  - **Toys-to-life readers:** standalone Disney Infinity portals/bases, Skylanders
    portals and LEGO Dimensions toy pads are accessories, not disc games. Starter
    packs/game bundles keep game classification. Startup repairs old PriceCharting
    game-category portal lines in unfinished trades, removes game-only deductions,
    and preserves quantities, reference values and staff-entered prices.
  - Buying-guide flat rules: dead games, disc-only tiers, shitbox games, the
    ÷5 resurfacing rule, and the $0.25 stack. **Scratches are free at
    $0.50 or less** (`SCRATCH_FREE_MAX`): `priceLine()` prices the line
    without its resurface deductions first, and if that cash offer is
    ≤ $0.50 it uses that price (`scratchWaived`, badge, and the waived
    deduction is left off the receipt). **The guide's "outliers" are exempt
    from that waiver** (`guideCheck()` tags them `outlier: true`): disc-only
    sports $0.10, sports in box $0.25, disc-only under $10 $0.50, disc-only
    $10–$20 $1 always take the guide's ÷5 when resurfacing is ticked
    ($0.02 / $0.05 / $0.10 / $0.20). Without the exemption the waiver
    cancelled ÷5 on every tier but $1. Disc-only over $20 is priced
    normally with the $2/$3 deduction, as the guide says ("use price
    charting").
  - Saved settings carry a `version`. `mergeSettings` migrates older saves
    (v2 → v3 moved game cash from 50% to ÷ 1.5, v3 → v4 moved games to
    credit 105%, v4 → v5 moved game cash from 73.5% to 70%; each only when
    a manager hadn't set custom numbers; v5 → v6 added the $60 **Modded**
    hardware deduction to saved deduction lists; v6 → v7 replaced an
    untouched `Pokemon = 10` premium list with the per-system defaults;
    v7 → v8 added the per-game lines, replacing either untouched earlier
    default list). Bump `version` and add a
    migration line when a default policy changes or a new default deduction
    ships (saved deduction lists replace the defaults wholesale), or live
    saved settings keep the old numbers.

## Shop (CrystalCommerce) — `shop/`, PREVIEW

Native browsing on play2wingames.com for the CrystalCommerce inventory;
**CrystalCommerce stays the inventory authority. Native PayPal checkout is password-protected and remains in preview.**

- **Data source today: CrystalCommerce's Core2 API**
  (`https://core2-api.crystalcommerce.com`). Play2Win is marketplace
  **#1584 "Playtowingames", organization #2020**. `GET
  /api/listings?organization_id=2020&per_page=500&page=N` (listings come
  grouped by store location) and `GET /api/v2/products/{id}` answer
  **without a login**, although the published docs mark Core2 as JWT —
  **verified Oct 2026 against the live storefront** (Jellicent ex: Core2
  `ally_agreement_price` 313 / quantity 9 = storefront $3.13 / 9). If
  CrystalCommerce locks that down, switch the sync to the documented
  classic **Admin API** (`https://playtowingames-admin.crystalcommerce.com/api/v1`,
  headers `X-API-PROXY-SECRET` / `X-API-USERNAME` / `X-API-SCOPES:
  admin:read-inventory`; categories → variants/products per category,
  `activity_logs` for changes). Docs: crystal-service.readme.io
  (`/llms.txt` lists every page). **Neither API has search by name**, so
  the shop searches its own index.
- **Core2 only has part of the store** (Oct 9 2026: 4,901 Core2 listings
  vs 47,393 Admin API variants, **46,627 in stock**; e.g. 931 Pokémon
  singles products). So the variants pass (below) keeps every variant's
  stock and price, and the index adds every in-stock variant that no Core2
  listing (in stock **or sold out**) matches. **The store's catalog is
  the authority** (Oct 12 2026): a Core2 listing only shows when its
  matched store variant is in stock, with the **lower** of the two counts
  (`core2NotInStore` in the status counts the dropped ones). Core2 alone
  showed sold-out cards: 442 of 4,976 in-stock Core2 listings had no
  variant in the store at all (Lycanroc 138/128 showed "Last one") and 10
  were 0 in the store. Checkout re-checks stock live anyway.
  **Sets come from the store too** (Oct 12 2026): each variant's
  `category_name` (the storefront category, e.g. "ME 30th Celebration")
  is kept as `set_name` in the catalog, unless it's just a top-level
  category name, and wins over Core2's set (slug `<type slug>-<set>`).
  Core2 had filed the store's 30th Celebration promos under another
  store's "Downers Grove Store Inventory", so they had no set; it also
  has a separate "Mega Evolution - 30th Celebration" catalog of the same
  cards that the store doesn't use (dropped as not in the store).
  **Photos:** Core2's details (photo, description, Core2 set) are used only
  when they describe the same card: `sync_details_match()` wants the card
  number ("152/128", "DR3-EN059", "MEP094") or the name's first word in
  Core2's name slug (Oct 12 2026: ~123 cards pointed at unrelated Core2
  products, e.g. Mew ex 152/128 showed a Friends dice set; status
  `detailsMismatch` + examples). Cards left without a photo (mismatch or
  none in Core2) are queued in `store_photos` and get **the store's own
  photo** (`sync_store_photos()`: variant → `product_id` →
  `GET /products/{id}` → default `photos[].photo.urls.original`, on
  CrystalCommerce's CDN under the catalog id, so `shop_img()` sizes work),
  `PHOTOS_PER_RUN` (25) cards per run, 2 read-only calls each, once per
  card; `missing` includes the queue so the GitHub job keeps going.
  `?product=<store product id>` shows one store product's raw fields.
  `CATALOG_NOT_BEFORE` (Unix time) forces a fresh catalog read: raise it
  and deploy.
  `shop/admin-check.php?compare=1` (Core2 vs store counts, our data only)
  and `?pid=<Core2 product id>` (one product across our data + a live read
  of its variants) are the diagnostics. Those listings get id `ADMIN_LISTING_BASE`
  (1,000,000,000) + variant id and carry their variant id, so they're
  always orderable. Their product type is the Core2 type most seen in
  that Admin category, else the category name (`sync_category_type`:
  "Magic (Sealed)" → "Magic Sealed"). Variants with no
  `product_catalog_id` are skipped (counted as `noCatalogId`).
  `ADMIN_STOCK` in `sync.php` switches the extra stock off (Core2 only).
- **Storage is SQLite, not JSON** (Oct 9 2026). The whole store as a JSON
  index needed ~170 MB on every page and the host's PHP limit is
  **128 MB** (`memory_limit`; PHP 8.3 with pdo_sqlite): the first try ran
  `sync.php` out of memory (HTTP 500). Two files in `<home>/p2w-shop-data/`:
  - `shop.sqlite` (the sync's own, WAL): `core2` (Core2 listings incl.
    sold out, with the matched `vid`), `details` (Core2 photo/set/type per
    product; `ok`, `tries` — given up after 3 misses so `missing` reaches
    0), `variants` (the Admin catalog: vid, Core2 pid, name, category,
    condition, descriptor key, shown descriptors, qty, price; a pass
    fills `variants_new`, then swaps it in), `kv` (`catalogAt`, catalog
    counts, Admin category names).
  - `shop-index.sqlite` (what pages read, opened read-only): `products`
    (`hay` = " name set type " for word search), `listings` (`vid`,
    `crank` = `shop_condition_rank()` for sorting), `types`, `meta`.
    `sync_build_index()` builds it in a temp file with the store attached
    and renames it into place, only when something changed (listings
    refreshed, details fetched, a new catalog, or the index missing).
  - Pages use `shop_index()` (meta + types only), `shop_products(ids)`,
    `shop_product_get()`, `shop_listing_get()` (cart/kiosk),
    `shop_newest()`, `shop_set_more()`, `shop_type_sets()`, and
    `shop_query()`, which does the search, facets, sorting and paging in
    SQL with the old rules (word substring match on `hay`; facets ignore
    their own filter; best match = name starts with the search ×3, whole
    words ×2, +1 per word in the name).
  - `sync_migrate()` moved the old `products.json` /
    `variants-catalog.json` in once (renamed `*.migrated`; the old
    `index.json`/`listings*.json` became `*.old`), so no details were
    re-fetched and no extra pass ran.
  - `variants.json` is now just the stats for the kiosk status page.
- **`shop/sync.php`** (authenticated HTTP or CLI, one run at a
  time via `sync.lock`, listings re-read at most every 10 min) keeps the
  data above in `<home>/p2w-shop-data/` (outside the docroot, like the
  trade-in data; override with `P2W_SHOP_DATA`) plus `state.json`. Core2
  has **no batch product endpoint**, so details come `DETAILS_PER_RUN`
  (400) per run, `DETAILS_PARALLEL` (4) at a time; a new catalog with
  thousands of new products takes a few hours to fill in photos (they
  show a "Photo coming soon" tile meanwhile). The status JSON reports
  `index` (products, listings, fromAdmin, matched…), `missing`, `raw`
  (Core2 counts before the in-stock filter), `memoryMB`.
  `.github/workflows/shop-sync.yml` is scheduled every 15 min and repeats
  until `missing` is 0 — **but GitHub actually started it only every 4–6
  hours** (Oct 2026; frequent schedules get delayed/dropped), so the shop
  was hours stale. Fix: **the shop kicks the sync itself** —
  `shop_kick_sync()` (lib.php), registered as a shutdown function in
  `index.php` after `fastcgi_finish_request()` so nobody waits: when the
  listings are over `SYNC_STALE_MINUTES` (12) old, it fires a request at
  `SHOP_SYNC_URL` (default the live `sync.php`) at most every
  `SYNC_KICK_MINUTES` (5, `sync-kick.txt`) and hangs up after 1.5 s;
  `sync.php` has `ignore_user_abort(true)` so it finishes on its own. The
  workflow is the backup for quiet hours, and now treats a non-JSON answer
  as a retryable error (a jq parse failure, exit code 5, used to fail the
  whole run). **Most reliable option (🔑 owner, cPanel → Cron Jobs):**
  `*/10 * * * * php ~/public_html/shop/sync.php >/dev/null 2>&1`.
- **`shop/index.php`** renders every page server-side (Google can read
  it; works without JS) with the site's header/footer copied in and
  **`<base href="/">`** so the shared relative links (`assets/…`,
  `about.html`, konami.js) work on `/shop/...` paths — so shop links must
  be root-relative (`/shop/...`) and the skip link uses the full path.
  Search, filters (game & type, set, condition, price), sorting and
  pagination are `shop_query()` in `shop/lib.php`. **Look (Oct 13 2026
  redesign):** each game has an accent color (`shop_game_accent()`, set
  inline as `--accent`) used by the game tiles, card glows and the product
  page's "case"; home = hero with a pill search, popular-game chips and a
  stock/pickup ribbon → "Shop by game" tiles (biggest first, each fanning
  its 3 priciest photographed cards, `shop_showcase()`) → "Chase cards"
  rail (priciest singles) → newest grid. Cards split the name with
  `shop_name_parts()` ("Charizard ex" / "136/128 · Uncommon"), show a red
  "Last one" badge, and get a foil glint on hover. Results have a toolbar
  (count, removable filter chips `shop_active_filters()`, sort
  `shop_sort_form()`; sort left the sidebar). Product page: lit card case,
  "from $X", one row per condition (`.shop-cond`) with the cart button,
  and a perks line. Game/type comes from
  Core2's product type ("Pokemon Singles" → game Pokemon, kind Singles).
- **Fallback buying (native checkout disabled):** each product's **Buy on our online store** opens the
  CrystalCommerce storefront search for that exact product name
  (`shop_buy_url()`), where it's listed with its add-to-cart button.
  Core2 ids don't match the storefront's own product/variant ids (Core2
  product 8044547 = storefront product 627069 / variant 7931543), so a
  cart on our site with one-click handoff needs the **classic Admin API**
  (variant ids) **plus a custom CrystalCommerce storefront page** that
  adds items via the storefront's own `/api/v1/cart/line_items` (it needs
  the CC session + CSRF token, so only a page on the CC domain can call
  it). Core2's own carts/checkout need CrystalCommerce-issued app
  credentials and an online payment gateway on the Core2 org (it has
  none: `has_online_payment_gateway: false`).
- **Admin API (classic) — verified Oct 2026 with the shop's proxy
  secret** (`CC_API_PROXY_SECRET` in `<home>/p2w-shop-data/.env`;
  base `https://playtowingames-admin.crystalcommerce.com/api/v1`,
  `X-API-USERNAME: playtowingames`). `shop/admin-check.php` is a
  read-only diagnostic (statuses, counts, field names; no customer data;
  cached 10 min). Findings:
  - Variants give the **storefront variant id** (the cart's id) and
    `product_catalog_id`, which **equals the Core2 product id** — so
    Core2 products map to sellable storefront variants. Products carry
    `catalog_links.en.href` (the storefront product page).
  - Orders/customers readable (`admin:read-orders` /
    `admin:read-customers`); `admin:read-prefs` is refused; the
    `activity_logs` endpoint returned HTTP 500.
  - **Creating an order works** (`POST /orders`, scope
    `admin:read-orders` — `admin:write-orders` is refused). Test order
    **#277127** (Oct 3 2026, Grookey $0.15, owner's customer 202607,
    labelled TEST, to be cancelled) was accepted after learning the
    required shape: `origin` must be one of CC's values — this store's
    orders use **`Direct`** (own online sales), `TcgPlayer`, `Ebay`;
    `customer_attributes: {id}` of an **existing** customer (the API
    can't create customers); `ship_rate_attributes: {method_id}` — the
    store's ship methods are USPS static ids (133 Ground Advantage, 121
    Priority, 114 Priority Flat Rate Envelope, 144 Media Mail, …) and
    **custom method 1 = "In Store" pickup**; `shipping_address_attributes`
    and `billing_address_attributes` are both required and **`address2`
    can't be blank**; `line_items_attributes` must be a JSON **object**
    keyed "0", "1", … (not a list); `status: "Payment Received"` +
    `payment_attributes`. The one-time test script was removed after.
  - **No unpaid orders via the API** (test #2, Oct 3 2026, order
    **#277128**, Beedrill $0.23, TEST, to be cancelled). A create without
    `payment_attributes` is refused ("Payment Attributes is required").
    Any status other than `Payment Received` gets a detail-less 422
    `invalid_resource`: Awaiting Payment, Processing and In Checkout,
    with payment status Pending/pending/Failed/Received, $0 or the full
    amount, or no status. `PUT /orders/{id}` with `{status: "Awaiting
    Payment"}` returns 200 but **silently leaves the status unchanged**,
    and the owner couldn't move it back by hand in CC's admin either, so
    CC doesn't allow going from Payment Received back to Awaiting Payment.
    So kiosk (pay-at-register) orders must be created as `Payment
    Received` and marked unpaid some other way (comments, employee name,
    our own open-orders list).
  - **`Preorder` IS accepted on create** (test #3, Oct 3 2026, order
    **#277145**, 15¢ Yu-Gi-Oh common, TEST, to be cancelled) with the
    same `payment_attributes {status: Received}`, and it **holds the
    stock** (that variant's `available_qty` went 2 → 1). The owner then
    moved it Preorder → Payment Received → Shipped by hand without
    trouble, so **kiosk orders are created as `Preorder`**.
  - **Not `Processing`** (test #4, Oct 3 2026, order **#277146**, 15¢
    Yu-Gi-Oh card, TEST): creating as Processing is refused (422); a
    Preorder changed to Processing with `PUT /orders/{id}` does stick (so
    forward status changes via the API work), **but the card's
    `available_qty` read 2 before and 2 after, so Processing doesn't hold
    the stock** the way Preorder did (2 → 1).
  - **Not "on hold"** (test #5, Oct 3 2026, order **#277148**, 15¢
    Yu-Gi-Oh card, TEST): Preorder + `on_hold: true` was accepted (200),
    but the order read back `is_on_hold: false` with a **blank status**,
    `PUT {on_hold: true}` / `{is_on_hold: true}` answered 200 and changed
    nothing, and the card's `available_qty` stayed 10 → 10 (not held).
    Don't send `on_hold` on kiosk orders. (The owner found no order
    #277148 in the admin: CC answered 200 with an id for an order it
    never saved.)
  - **Not `On Hold` either** (test #6, Oct 4 2026, order **#277149**,
    15¢ Yu-Gi-Oh card, TEST): "On Hold" is a status in the admin's list,
    but it's refused on create (422). A Preorder changed to On Hold via
    `PUT` sticks, but the card's `available_qty` went 2 → 1 as Preorder
    and **back to 2 as On Hold**, so like Processing it releases the
    stock. **Only `Preorder` holds the cards.**
  - **Emails:** CC sends **nothing when an order is created through the
    API**. It **does** email the order's customer when staff change the
    status in CC's admin: the owner's manual status change on #277128
    sent a "payment received" email right away. So online checkout must
    send its own confirmation at order time, and CC's emails will follow
    staff status changes (e.g. shipped). Kiosk orders should sit under a
    shop-owned CC customer, so those status emails go to the shop.
  - Live orders use these statuses: Shipped, In Checkout, Payment
    Received, Abandoned, Void, Awaiting Payment.
  - `GET /orders/{id}/available_shipping` **works** (it was 503 once).
    It returns live prices for In Store (`method_id` 1, $0) and the USPS
    `service_id`s (142, 143, 144, 133, 121, 114, 119, 128, 132), so
    checkout can quote CC's real rates.
  - Payment: the CC store takes online payments through **PayPal**, so a
    native checkout would use PayPal (REST app keys
    `PAYPAL_{SANDBOX,LIVE}_{CLIENT_ID,SECRET}` in the same `.env`), then
    create the CC order as `Payment Received`. Tax: 9.25% on pickup/TN,
    0% out of state (owner's choice). Shipping: copy CC's options.
- **In-store kiosks — `shop/kiosk.php`, routes `/shop/kiosk/...`
  (built Oct 2026, in TEST mode until the owner switches it).** Two
  kiosks (headless Linux, locked-down Chrome kiosk mode) on the store's
  public IP **162.81.197.116** browse the normal shop pages with a cart;
  every order is **in-store pickup, paid at the register**. Staff ring
  kiosk orders up in **Fulcrum** as "TCG singles" (Fulcrum doesn't track
  TCG stock; that lives only in CrystalCommerce, so the CC order is what
  holds the cards), then move the CC order Preorder → Payment Received
  → Shipped.
  - **Off until `KIOSK_KEY` is set.** A browser becomes a kiosk by
    opening `/shop/kiosk/start?key=KIOSK_KEY` (HMAC-signed `p2w_kiosk`
    cookie, path `/shop`, 400 days; also empties the cart, so it's the
    kiosk's Chrome start page). Without the cookie every kiosk URL is a
    404 and the shop looks as usual. `/shop/kiosk/exit` turns it off.
  - **Kiosk pages:** own header (logo → `/shop`, "Pick up & pay at the
    register" pill, cart button), no site nav/footer links/konami, so
    there's no way off the shop. Product pages get **Add to cart** per
    condition (`kiosk_add_form()` in `index.php`; "Ask at the register"
    when the listing has no CC variant id). Cart = a signed cookie
    (`p2w_kcart`: listing id, qty, confirmed price), 40 lines, 10 per item.
  - **Checkout** (`kiosk_place_order()`): name only. Re-checks every line
    live with `GET /variants/{id}` (stock + price, in parallel); sold-out,
    short, or re-priced lines update the cart and ask the customer to
    review before resubmitting. A one-time form token makes a double tap
    show the same order. **`KIOSK_MODE=test` (default)** stops there and
    records the order on our side only (numbers `T1`, `T2`…; works from any
    IP). **`KIOSK_MODE=live`** only from `KIOSK_IPS`, then `POST /orders`
    with the proven shape: origin Direct, status **Preorder** (holds the
    stock; staff move it to Payment Received → Shipped at the register),
    employee name **"KIOSK - NOT PAID"**, NOT PAID comments and payment
    description, In Store method 1, customer **`KIOSK_CUSTOMER_ID`
    (222309, shop-owned)**, store address with the customer's name, tax 0
    (Fulcrum charges tax at the register). `kiosk_cc_order()` then
    **reads the order back** (`GET /orders/{id}`) and only accepts it if
    it exists as `KIOSK_CC_STATUS` (Preorder), because CC once answered
    "success" for an order it never saved. Otherwise the customer gets
    "ask a staff member" with the order number in the message, and
    nothing goes on our list. The order number shown is CC's.
  - **Order placed screen** (`/shop/kiosk/done/<num>`, 30 min): huge order
    number, items, auto-return after 60 s. **Idle reset** (`shop.js`):
    120 s without a touch → "Still shopping?" with a 20 s countdown (only
    when the cart has items) → `/shop/kiosk/reset` empties the cart.
  - **Staff list** `/shop/kiosk/orders` (opened once per device with
    `/shop/kiosk/staff?key=KIOSK_STAFF_KEY`, 30-day cookie): open orders
    oldest first, flagged red after 2 h, "Open in CrystalCommerce" link
    (`<admin host>/orders/<id>`, unverified URL pattern), **Paid & picked
    up** / **Cancelled** buttons (our list only: staff still complete or
    cancel in CC). Refreshes every 30 s. Stored in
    `p2w-shop-data/kiosk-orders.json` (flock'd; open orders always kept,
    last 300 closed). `/shop/kiosk/status` (kiosk or staff) shows the
    mode, the IP seen, whether this kiosk can order, and the variant-map
    match count.
  - **Variant ids:** `sync.php` maps every Core2 listing to CC's variant
    id (`sync_match()`, stored as `vid` in the index) by product
    (`product_catalog_id` = Core2 product id) + normalized condition +
    other descriptors, falling back to the only variant of a product;
    Admin-only listings carry theirs. Reading the catalog is the **last**
    sync step (after the index is saved), wrapped in try/catch, in two parts:
    - **Full pass, gently paced** (owner-approved Oct 2026): every
      variants page (~256 slow pages / ~47k variants, out-of-stock ones
      included) at most every `VARIANT_PASS_HOURS` (6), only
      `VARIANT_PAGES_PER_RUN` (20) pages per sync run, `VARIANT_PARALLEL`
      (2) at a time with `VARIANT_PAUSE_MS` (1 s) between batches.
      Rows go into `variants_new` in `shop.sqlite` as they're read (the
      queue in `variants-progress.json`); a page that fails 3 times drops
      the pass and keeps the old catalog; a finished pass replaces the
      `variants` table and the next run rebuilds the index.
    - **Matching** (`sync_match()` in `sync_build_index()`) runs against the saved catalog
      with **no API calls** whenever the listings refresh or a pass
      finishes, so a restocked card of a known product is orderable at
      once; only brand-new products wait for the next pass.
    - `shop-sync.yml` keeps calling while `variants.pending`, but waits
      **60 s** between those calls.
    - History: the first version read every page at once and made
      `sync.php` return HTTP 500 (likely memory); a later fast version
      (6 at a time, back-to-back passes) ran just before CC's admin and
      Core2 API went down for every network on Oct 3 2026 (a CC-side
      outage, but the step was paused until this slower pace). Don't go
      back to fast passes, and never test against the real CC from the
      shop PC (it shares the store's IP).
    - The status page's "matched N of M" is the health check, with
      `unmatchedExamples` (condition + descriptor spellings on each side)
      under it. First live pass (Oct 3 2026): 3,957 of 4,346 matched
      (322 via the only-variant fallback), 389 unmatched → "Ask at the
      register".
- **Online checkout — `shop/checkout.php` + `shop/orders.php` (preview, hardened Oct 17 2026).**
  Free in-store pickup, PayPal, CC Preorder. Keep `SHOP_PREVIEW = true`, the
  password gate, existing public CC navigation, and the shop out of the sitemap.
  Preview now fails closed without `SHOP_PASSWORD` (authorized kiosk/staff access
  remains available). Cart/checkout/order/manage pages stay noindex after any later launch.
  - **Safe modes:** sandbox + `SHOP_ORDERS=test` by default. Live PayPal with
    test inventory is refused. Deliberate sandbox + real CC requires a preview
    password, `SHOP_SANDBOX_CC_TEST=1`, and comma-separated `SHOP_TEST_VARIANTS`.
    Only those variants may be ordered. This really reserves stock; cancel tests in CC.
  - **Recovery:** signed browser owner cookie, per-checkout lock spanning external
    actions, and durable stages before capture/create/refund. Capture timeouts are
    unknown, recovered with PayPal GET using the original order (never a second
    automatic capture). Recovery uses saved items, not the browser's changed cart.
    CC create is never repeated after an uncertain result. Known CC IDs survive
    readback failures; those are rechecked without a refund. Only explicit CC
    validation rejection permits automatic refund. Refund IDs and pending/failed/
    unknown states persist; only verified completion is labelled refunded.
  - **Worker:** `shop/reconcile.php`, CLI or HTTP with `X-Shop-Sync-Key` equal to
    `SHOP_SYNC_KEY`. Traffic kicks it at most once a minute; GitHub sync also calls
    it. Set a reliable cPanel cron: `* * * * * php ~/public_html/shop/reconcile.php`.
    It checks up to five due orders per run and retries receipts (five attempts,
    five-minute spacing). JSON orders are no longer pruned at 2,000 records.
    Back up the private data directory and monitor its growth; do not delete
    unresolved records or signing keys. Keep hosting backups of `.env`, keys,
    order JSON, and SQLite; test a restore into a separate private test directory.
  - **Staff recovery:** sign in with the existing `KIOSK_STAFF_KEY` link, then open
    `/shop/manage` (staff cookie required, CSRF-protected POSTs). It shows payment,
    capture, CC, and email status; supports status checks, receipt retries, pickup
    completion, linking a verified CC order by reference/capture, and verifying
    manual PayPal refund + CC Void. No blind retry of unknown CC creates.
    Unknown creates with no ID require staff to locate the order in CC first.
    Kiosk attempts are tied to signed cart revisions as well as form tokens;
    refreshes cannot create another order. Staff can verify an interrupted
    kiosk order is Void/Shipped before clearing its exception and resetting
    that cart. Legacy records without version 2 need manual reconciliation.
  - **Inventory:** exact normalized condition + descriptors required; no only-variant
    fallback. Ambiguous matches fail closed; Admin-only catalog rows remain available.
    Index version 8 deduplicates Core2 rows by CC variant. Both checkout paths
    recheck live variant identity and reject duplicate variant cart entries.
  - **Emails:** accepted/failed delivery is recorded. Confirmation does not promise
    delivery if SMTP failed. Shoppers wait for staff to confirm pickup readiness.
    Staff still update CC manually; the local pickup button does not change CC.
  - **Regression tests:** `php scripts/test-shop-checkout.php` runs offline against
    fake adapters with real persistence/locks and extracted production functions.
    CI runs PHP lint, these cases, and `python scripts/test-shop-http.py`
    (full PHP routes with localhost fake APIs); deploy depends on checks. No real CC API
    tests from the shop PC (preserve gentle upstream pacing).
  - **Hosting follow-up:** configure the server and GitHub `SHOP_SYNC_KEY` to match,
    install both host cron jobs, verify SMTP, confirm FTPS certificate hostname in
    `GODADDY_FTP_HOST`, rotate FTP credentials after switching encrypted transport,
    and do owner-controlled PayPal/CC smoke tests before any eventual public launch.
- **Secrets:** `.env.example` lists the settings; real values go in
  `<home>/p2w-shop-data/.env` (never in the repo — `.env*` is
  git-ignored and excluded from the deploy): `CC_API_PROXY_SECRET`,
  `KIOSK_KEY`, `KIOSK_STAFF_KEY`, `KIOSK_MODE`, and the checkout's
  `SHOP_PASSWORD`, `PAYPAL_*`, `SHOP_ORDERS`, `SHOP_SMTP_*`.
- **Go-live checklist:** set `SHOP_PREVIEW = false`; point the nav's
  "TCG Inventory" button (`nav-cta`, every page) and the other
  CrystalCommerce links at `/shop`; add `/shop` to `sitemap.xml`; update
  TEAM-GUIDE.md (incl. a kiosk section: the staff key link, the register
  steps, and cancelling unclaimed orders in CC).

## Konami easter egg (BULKY-TRIS)

- `konami.js` loaded (deferred) on all standard pages. Code
  `↑ ↑ ↓ ↓ ← → ← → B A` opens a Tetris modal.
- **Level select** (`showLevelSelect`) shows before each game (on open and on
  replay): pick a start level 1–10 by click, digit key, or ← → + ENTER. The
  choice is remembered in `localStorage` (`p2w-bt-startlevel`) and sets both the
  initial drop speed and the level floor (`level = startLevel + lines/10`).
- **Scoring follows the modern Tetris Guideline** (don't "simplify" these):
  line clears `100/300/500/800 × level` (single/double/triple/tetris), soft drop
  `1 ×` cells, hard drop `2 ×` cells, **combo `50 × combo × level`** where
  `combo` starts at −1 and increments on every consecutive line-clearing
  placement (so the bonus starts on the 2nd clear in a row; any placement that
  clears nothing resets it). **10 lines per level.** The live **Combo** counter
  is the `#kn-combo` stat tile — dim "0" when idle, red glowing "×N" + pulse
  (`.kn-combo-live`/`.kn-combo-pulse`) while a streak is active.
- **T-spins & Back-to-Back.** `detectTSpin` uses the 3-corner rule (last action
  a rotation + T piece + ≥3 box corners blocked; "mini" when only one front
  corner is blocked). T-spin clears score `400` (spin only) / `800` / `1200` /
  `1600 × level` (mini: `100`/`200`/`400`). A Tetris **or** any T-spin line
  clear is "difficult" and feeds the **Back-to-Back** chain — chaining two
  difficult clears with no normal clear between is `×1.5`, shown by the `#kn-b2b`
  badge under the Combo tile. Notable clears flash the `.kn-callout` over the
  board (TETRIS / T-SPIN / B2B …).
- **Lock delay & input feel.** Grounded pieces wait `LOCK_DELAY` (500ms),
  refreshed by move/rotate up to `LOCK_RESET_MAX` (15) per row, so last-moment
  slides/tucks work (hard drop still locks instantly; soft drop doesn't
  force-lock). Keyboard movement is loop-driven `DAS`/`ARR` (250/40ms), not OS
  key-repeat. Don't reintroduce instant soft-drop lock or per-keydown movement.
- **Juice & options.** A `READY 3·2·1·GO!` countdown (`runCountdown`, gates
  gravity/input) precedes each game; Tetris/T-spin clears trigger a board
  flash + shake (`flashBigClear`); Bulky cheers on the NEW HIGH SCORE screen.
  Three toggles in the actions bar, each remembered in `localStorage`:
  **SOUND** (`p2w-bt-muted`), **MUSIC** (`p2w-bt-music`, off by default — a
  looping public-domain Korobeiniki melody synthesized on the shared
  AudioContext, independent of the SFX mute), and **LABELS** (`p2w-bt-cb`,
  colorblind mode stamping each block's letter). All juice animations honor
  `prefers-reduced-motion` (CSS media query + a JS guard in `flashBigClear`).
- Global leaderboard via **Firebase Firestore** (config in `konami.js`, project
  `p2w-leaderboard`). Firestore security rules are locked to a strict schema
  (read all; create-only with validated fields; no update/delete) — **keep them
  that way.** Profanity blocklist is the `BLOCKED` set in `konami.js`. The table
  shows rank/name/score **+ Lv + Lines** (all already stored per score).
- **Local personal best** kept in `localStorage` (`p2w-bt-best`) — shown in the
  `#kn-best` side tile (teal; pulses green on a new best) and as a "NEW BEST!"
  note on the game-over screen, so there's a target even offline.

## Forms

Three via **Formspree** (endpoints are public client-side by design):
- Upgrade request: form action in `upgrade-request.html` →
  `formspree.io/f/xaqvrbjn` (→ `repairs@`).
- Event inquiry: form action in `event-inquiry.html` →
  `formspree.io/f/xjglnaew` (→ `inquiries@`).
- Careers application: form action in `careers.html` →
  `formspree.io/f/mvzyvwzb` (confirmed in the shop's `admin@` account).
- The JavaScript submit handlers read `form.action`; do not duplicate endpoint
  constants in JavaScript.
- Form styling: `assets/files/intake-form.css` (dark theme, scoped to
  `.ptw-form-page` / `.ptw-form-card`).

## CSS / assets

- Single `styles.css`. Design tokens + `--page-x` (gutter that also centers
  content at ~1500px) in `:root`.
- **iOS safe-area:** every page except `404.html` has
  `viewport-fit=cover`. `--page-x` folds `env(safe-area-inset-left/right)`
  into its `max()`; header (base + mobile) and footer (base + mobile) carry
  `env(safe-area-inset-*)` top/side/bottom insets. All additive via
  `calc()`/`max()` so `env()` = `0px` off-iPhone → byte-identical layout
  elsewhere. **Don't strip the `env()`** — it's the notch/home-bar fix; the
  full-bleed `.showcase-band` re-pads with the same `--page-x` so it stays
  self-consistent.
- **Cross-browser (verified safe — don't "fix" these):** `events.html`
  builds dates with the ISO `T` separator (`dateStr + "T00:00:00"`), which
  is Safari/Firefox-safe — never change to space-separated. Scroll-reveal is
  progressive enhancement: `nav.js` *adds* the `.reveal` (opacity:0) class
  and early-returns if `IntersectionObserver`/reduced-motion — so JS-off or
  old browsers show content. Don't put `.reveal` in the HTML.
  Perplexity Comet / Arc / Dia are Chromium — nothing engine-specific.
- **Hero image:** `index.html` uses `<picture>` with
  `assets/store-collage.{avif,webp,jpg}` + a preload of the `.webp`. If you
  ever swap the hero, re-export all three formats (≤1600px long edge,
  AVIF q70, WebP q82) and keep filenames in lockstep.
- **Form spam:** both Formspree forms have a hidden `_gotcha` honeypot
  input (Formspree's documented anti-bot field). Don't remove it.
- **Self-hosted fonts** — variable woff2 in `assets/fonts/`
  (`inter-latin`, `inter-latin-ext`, `spacegrotesk-latin`, `spacegrotesk-latin-ext`);
  `@font-face` block at top of `styles.css`. No Google Fonts requests anywhere
  except `404.html`.
- **Header CTA pill (`.header-cta`).** The purple→black "Community First
  Program" pill links to `community-first.html` and lives in every standard
  page's `<header>` between `.brand` and `.header-phone`. It's deliberately
  **size/shape-matched to `.header-phone`** (same `padding: 8px 14px`,
  `font: 700 0.95rem`, `border-radius: 999px`, and a CSS-forced `16px` icon)
  so the two pills read as a matched set — keep them in lockstep if you
  restyle either. The desktop bar (header is `nowrap`, padding-inline =
  `clamp(18px, 4vw, 54px)` so the logo stays near the left edge — not capped
  to the body width, by owner preference) is **logo (left) · then a
  right-hand cluster of CFP pill · phone · nav**. The cluster is grouped to
  the right by `margin-left: auto` on `.header-cta` (so the logo sits alone
  on the left, conventional logo-left / nav-right). The pill is sized to its
  text (`flex: 0 0 auto`); `.header-phone` is `flex-shrink: 0` + `white-space:
  nowrap` so the number never wraps; and `.nav` has **no width cap** +
  `justify-content: center`, so its 9 links stay on **one row on large
  displays (~1580px+) and only wrap to two centered tiers on smaller
  screens** — that responsive collapse is the point, don't re-add a
  `max-width` cap (it would force two tiers at every width). Don't remove the
  phone's `flex-shrink:0`/`white-space:nowrap` either, or the number wraps.
  At `≤1100px` the hamburger replaces those navigation links. `.header-phone`'s
  `margin-left:auto` is restored in that block, where the pill shares a row
  with social icons under the logo/phone/hamburger bar. If you add the pill to a new page,
  copy the exact `.header-cta` markup from any standard page (15 share it
  identically).
- Public `.site-header` markup includes Facebook and Discord icon links in
  `.header-socials` on all standard pages. Use the existing footer destinations;
  links have accessible names and open in new tabs. At 1100px and below the
  header uses its hamburger layout, with socials kept visible beside the
  Community First pill beneath the logo/phone/menu row (outside the menu).
- `nav.js`: mobile nav toggle + IntersectionObserver scroll-reveal.
- Accessibility: skip links, `main#main`, visible `:focus-visible` rings.
- SEO: canonical tags, OG tags + `assets/og-image.jpg` share card, `sitemap.xml`,
  `robots.txt`, JSON-LD (GameStore/FAQPage/Event).

## Pending content (placeholders, marked with HTML comments)

- `team.html`: the displayed individuals plus the full-crew group shot
  (`assets/team/full-crew.jpg`) have real photos and written bios
  (Mark, Josiah, Nick, Corey, Travis, Keith). Keith's bio also appears on `repairs.html`
  (same text in both spots).
- **`showcase/` partially re-shot; `upgrades/` restored from the old shots.**
  All photos were originally deleted to be re-shot (saved ~50 MB); each card
  keeps the original `<img>` in an HTML comment below its placeholder.
  To restore: drop the new photo into `assets/upgrades/` or
  `assets/showcase/`, delete that card's `.upgrade-placeholder` /
  `.showcase-photo-placeholder` div, and uncomment the `<img>`.
  **Optimize first: resize ≤1600px long edge, ~q82.**
  - `sell-trade.html` showcase — **10 of 12 cards now have real photos**:
    `vg-handhelds`, `vg-nintendo`, `vg-playstation`, `vg-xbox`,
    `ttl-collection`, and all 5 TCG cards (`tcg-pokemon-holos`/`-vintage`,
    `tcg-magic`, `tcg-yugioh`, `tcg-sealed`). **Still pending:** `vg-retro`
    and `ttl-animal-crossing`. ⚠️ The TCG shots are **landscape** (3:2) card
    spreads, so the TCG showcase grid (`[data-cat="tcg"]` in `styles.css`) has
    its own **landscape layout** (3-up, `aspect-ratio: 7/5` cells, trailing
    pair centered; steps to 2-up then 1-up) — distinct from the VG grid's
    5-col portrait cells. Keep new TCG shots landscape, or revisit the grid.
  - `upgrades.html` — **all 8 cards restored** from the old pre-re-shoot
    photos (recovered from git history `d5af5b0^:assets/mods/`, re-optimized
    into `assets/upgrades/`). These are the *original* shots, not re-shoots —
    swap in better ones later if/when they're taken. Cards 1–6 are
    before/after hover pairs, 7–8 are static single shots.

## Notes

- `WEBSITE-AGREEMENT.md` is **git-ignored** (private handoff/portfolio agreement
  between Corey Clark and owners Mark Spears & Josiah Miller) — never commit it.
- **Pricing formula** (applies to both `repairs.html` and `upgrades.html` pricing
  rows): **labor is $60/hr, parts are billed at our cost + 20%**. Disclosed
  publicly in the `.pricing-disclaimer` block on `repairs.html`. New pricing
  rows must follow this formula so quotes and the page agree. (Deep-clean has
  a documented exception — liquid-metal service uses the *non-bundled* $60
  clean rate, not the $30 bundled rate, by owner choice.) **The `upgrades.html`
  cost estimator (`.upgrade-calc`) hard-codes the same ranges in its inline
  `HANDHELDS`/`ADDONS` JS object — when an upgrade price row changes, update
  both the `.pricing` table and the calculator's JS or they'll disagree.**
- **`/discord` redirect.** `discord/index.html` is a self-contained
  redirect page that bounces to the Discord invite
  (`discord.gg/m44gYFFSd8`) via JS + meta-refresh + manual fallback,
  with `noindex` so search engines don't index it. **Point NFC tags,
  QR codes, printed signage, and any external "join our Discord"
  reference at `play2wingames.com/discord`** rather than the
  `discord.gg/...` URL directly — that way if the Discord invite ever
  rotates, only this one file needs updating; no re-printing signage
  or re-programming tags.
- **Google review CTA** points to `https://g.page/r/CSxEUPh9daG2EAE/review`
  from 3 places: the home "What people say" section, the `.review-prompt`
  band on `repairs.html`, and the `.review-prompt` band on `sell-trade.html`.
  One URL to update if the GBP ever migrates.
- **Mascot (Bulky) lives in specific places, by design.** Source asset
  is `assets/shop-header.png` (large); a smaller `assets/bulky-mascot.webp`
  (~35 KB, 360×404) is used for the lighter placements. Current footprint:
  hero collage (center tile), home split-section (`shop-header.png` as
  `.mascot-img`), Konami modal, **footer mascot** on all 15 pages
  (`.footer-mascot`, 44px), **events-empty state** (`.events-empty-mascot`,
  140px), and the **"Meet the mascot" split-section on `about.html`**.
  **Don't add Bulky to every page-hero or service section** — mascots earn
  their keep in *empty states, brand stamps, and narrative intros*, not as
  gratuitous decoration. The current set is deliberate; expand only with a
  reason. (Separate asset: `assets/bulky-coin.webp` — a background-removed
  cut-out of the 3D-printed Play2Win Bulky coin for the paused Coin Hunt's
  About page teaser and floating hero.
  It was cut from a photo with a feathered circular PIL mask, not rembg.)
- **Trade-in store-credit bumps (tiered).** Store credit pays more than
  cash on trade-ins, by category: **video games 50% more**, **consoles &
  handhelds 20% more**, **TCG singles/sealed/graded 10% more**, **TCG
  bulk is flat** (cash = store credit). Visible in: `faq.html` "Cash or
  store credit" entry (visible + JSON-LD), `sell-trade.html` step 3 of
  the How-it-works flow, `bulk-rates.html` centered disclaimer (the
  "flat" half of the rule). All four must stay in sync if the numbers
  ever change. The `trade-in/` calculator uses the same games rule
  (credit = 105% of PriceCharting retail buy, cash = 70%), so
  update its Settings defaults too.
- **Board games are sell-only.** The shop carries a board game selection
  but does **not** buy or take them in trade. Board games appears in
  sell-framed copy (home "What we carry" 5th card, home split-section
  "carries...", home meta/og/JSON-LD descriptions) and must **not** be
  added to `sell-trade.html` (trade-in list) or any "buying, selling,
  trading" framing on other pages.
- **Hero sizing.** All `.page-hero` blocks share `min-height: clamp(460px,
  64vh, 600px)` — same curve as the home `.hero` — so every page reads
  at the same visual weight regardless of content length. Content
  centered via `display: flex; flex-direction: column; justify-content:
  center`. Bare `.button` children get `align-self: flex-start` so they
  don't stretch full-width (events.html bug). Don't lower the min-height
  thinking the shorter pages look "too tall" — they need the floor to
  match the longer pages.
- **Category grid variants.** `.category-grid` is `repeat(4, 1fr)` by
  default; `.category-grid--three` and `.category-grid--five` variants
  exist for pages that need different card counts (home uses `--five`
  for the 5-card "What we carry"; sell-trade uses `--three`). When adding
  cards to a grid, pick or add the variant rather than overriding the
  base.
- **Team photo frames (`team.html`).** All `.person-photo-frame` use a
  `4/5` portrait crop, `object-fit: cover` anchored `center top` so the
  crop comes off the bottom and tops of heads are never clipped. Owner
  cards (`.person-photo-frame--lg`) share that same `4/5` ratio (they used
  to be square `1/1`, which chopped top+bottom) but override
  `object-position: center 30%` — their shots have extra headroom and they
  hold prop "weapons", so nudging the crop down pulls the frame top toward
  their heads and shows more of the weapon. Don't reset owners to `center
  top` or back to `1/1`.
- **Team photo hover-swap (`team.html`).** A card can carry a second "fun"
  portrait that fades in on hover/focus. Opt in by adding
  `.person-photo-frame--swap` to the frame and giving it **two** imgs: the
  real `.photo-base` (normal `alt`) and a decorative `.photo-hover`
  (`alt=""` + `aria-hidden="true"` + `loading="lazy"`) that's absolutely
  positioned over it at `opacity:0`, → `opacity:1` on `:hover`/`:focus-within`
  (crossfade honors `prefers-reduced-motion`). Hover/focus-only by design —
  touch + screen readers just get the base. Currently on **Travis**
  (`tcg-manager-hover.jpg`) and **Keith** (`keith-hover.jpg`); the
  frontend-manager card is now Corey with no hover shot (so
  `frontend-manager-hover.jpg` is orphaned). The hover shots are framed with the same
  4/5 top-crop as the base. Keep it sparing — it's a playful touch, not a
  default for every card. (Owner **Mark** previously had a sword/gun swap;
  the gun shot was dropped by owner request, so his `--lg` card now shows
  only the single sword photo as `owner-1.jpg`.)
- Contact: 865-910-8357 · inquiries@play2wingames.com (general) ·
  careers@play2wingames.com (hiring) · facebook.com/P2WGames ·
  discord.gg/m44gYFFSd8 (Discord is a non-vanity but never-expire invite).
- TCG inventory is external: https://playtowingames.crystalcommerce.com/
- Parked feature ideas pending vendor answers: surfacing Fulcrum POS video-game
  inventory, and a custom CrystalCommerce TCG search/deckbuilder with bulk
  cart hand-off.
