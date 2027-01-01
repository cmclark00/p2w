# Editing the Play2Win Games website — a guide for the team

This guide is for the **shop team** (Mark, Josiah, Nick, Corey, Travis,
Keith) to keep the website current. **You don't need to know HTML,
CSS, or anything about web development.** You do need a GitHub account and
about 10 minutes of practice the first time.

Every change you make goes live in about **90 seconds** automatically.
Every change can be **undone in two clicks** if something goes wrong. There
is nothing here you can permanently break.

---

## Table of contents

- [Before you start](#before-you-start)
- [GitHub basics — the editor you'll use](#github-basics)
- **Common tasks** (the meat of this guide)
  - [Change store hours](#change-store-hours)
  - [Update or add a repair price](#update-or-add-a-repair-price)
  - [Update or add a handheld upgrade price](#update-or-add-a-handheld-upgrade-price)
  - [Update TCG bulk rates](#update-tcg-bulk-rates)
  - [Update a team member or add a new one](#update-a-team-member)
  - [Update an FAQ answer](#update-an-faq-answer)
  - [Add or edit a calendar event](#add-or-edit-a-calendar-event)
  - [Post tournament pairings for players](#post-tournament-pairings)
  - [Use the trade-in calculator](#trade-in-calculator)
  - [Edit the careers page](#edit-the-careers-page)
  - [Swap out a featured Google review](#swap-out-a-featured-google-review)
  - [Update the Google review link](#update-the-google-review-link)
  - [Update contact info — phone, email, address](#update-contact-info)
  - [Update the TCG inventory link](#update-the-tcg-inventory-link)
- [When something is wrong](#when-something-is-wrong)
- [Shop preview and order recovery](#shop-preview-and-order-recovery)
- [External services — what depends on what](#external-services)
- [Things you should NOT touch](#things-you-should-not-touch)
- [Using Claude when this guide isn't enough](#using-claude)
- [Emergency contact](#emergency-contact)

---

## Before you start

1. **Get a GitHub account.** Free. Sign up at [github.com](https://github.com).
2. **Get added as a collaborator.** Ask Corey (or whoever owns the repo
   currently) to add your GitHub username to the `cmclark00/p2w` repo with
   "Write" access. You'll get an email invite. Accept it.
3. **Bookmark this guide.** It currently lives at
   `github.com/cmclark00/p2w/blob/main/TEAM-GUIDE.md`. After the repo
   migration it'll be at
   **`github.com/play2wingames/p2w/blob/main/TEAM-GUIDE.md`** — same
   file, new home. **Prefer paper?** Open
   [`team-guide-print.html`](team-guide-print.html) in any browser and
   press Ctrl + P (⌘ P on Mac) — it's the same content formatted for
   clean printing or PDF export.
4. **Practice on something small first.** The first time, try changing a
   tiny thing (a typo, a comma) so you've done the round-trip from edit
   → commit → live site once before you need to do it for real.

---

## GitHub basics

You will only ever use **the GitHub website**. You do **not** need to
install anything, learn the command line, or download the code.

### Logging in and finding the repo

1. Go to [github.com](https://github.com) and sign in.
2. Go to **github.com/cmclark00/p2w** (bookmark this).
3. You're looking at a list of files. The site lives here.

### Opening a file to edit

1. **Click the file name** in the list (e.g., `repairs.html`).
2. You'll see the file's contents on a colorful background.
3. In the **top-right corner of the file**, look for a small **pencil
   icon** (✏️). Click it. Hover-tip says "Edit this file."
4. The file opens in an editor. You can now click anywhere in the text
   and type.

### Searching within one file

While editing a file, press **Ctrl + F** (Windows) or **⌘ + F** (Mac).
A search box appears in the top right of the editor. Type what you're
looking for and press Enter to jump to it.

### Searching across all files

This is important for things that appear in multiple files (like store
hours).

1. At the top of the GitHub page, in the **search bar**, type what you're
   looking for inside quotes, e.g., `"11 AM – 9 PM"`.
2. Press Enter.
3. Click **Code** in the left sidebar of the search results.
4. You'll see every file that contains that text, with the matching
   line. Click each one to edit it.

### Saving your change (called "committing")

1. Scroll to the **very bottom of the editor**, or click the green
   **"Commit changes…"** button in the **top-right corner**.
2. A box appears asking for a description of what you changed. Type
   something honest and short, like:
   - *"Updated Switch battery price"*
   - *"Fixed typo on FAQ page"*
   - *"Closed Thursday for holiday"*
3. Leave **"Commit directly to the `main` branch"** selected.
4. Click the green **"Commit changes"** button.

### What happens after you commit

- Within **90 seconds**, the live website updates automatically. Open
  `play2wingames.com` (or `cmclark00.github.io/p2w` until cutover) in
  another tab to verify.
- If you don't see your change after 2 minutes, do a **hard refresh**:
  **Ctrl + Shift + R** (Windows) or **⌘ + Shift + R** (Mac).

### Undoing a mistake

Every change is recorded forever. If something looks wrong after you
commit:

1. Go back to the repo home: **github.com/cmclark00/p2w**
2. Click **"Commits"** (just under the green Code button, with a clock
   icon).
3. Find your bad commit (yours will say your username and the
   description you typed).
4. Click the **"<>"** button next to it — that opens "Browse the
   repository at this point in time."
5. **The easier path:** click the three-dot menu **"…"** on the commit
   row → **"Revert"** → this creates a new commit that undoes the bad
   one. Click through and commit the revert.

When in doubt: **ask before reverting**. Reverting is safe but if
multiple people have edited since then, the revert can collide.

---

## Common tasks

### Change store hours

**When to do this:** Permanent hours change, holiday closure for a
specific day, special hours for an event.

**The catch:** Hours appear in **5 places** that all have to be updated
together, or the website will contradict itself. Use GitHub's
**search-across-all-files** for this one.

Search for the exact current hours text, for example: `Sun 11&ndash;7`
(the `&ndash;` is the website's way of writing a dash — copy it
exactly).

Files that contain the hours, and where:

| File | What it is |
|---|---|
| `contact.html` | The big "Store Hours" list customers see on the Contact page |
| Every other HTML page's `<footer>` | The mini "Visit" block in the footer |
| `index.html` | The Google-readable hours block (search-engine data) |
| `faq.html` | The "What are your hours?" answer — **AND** the same answer inside the JSON-LD block at the top |

**Step-by-step:**

1. **Search the repo** for `Sun &middot;` (use the across-all-files
   search described above). This finds the footer line on every page.
2. **One file at a time**, change the times. Commit each file with a
   description like *"Updated Sunday hours in footer"*.
3. **Then visit `contact.html`** and update the **Store Hours** list
   there. (Look for `<dl class="hours-list">`.)
4. **Then visit `index.html`** and find the block that starts with
   `"openingHoursSpecification"` — update the times there. They look
   like `"opens": "11:00", "closes": "19:00"`. **Use 24-hour time**
   here (so 7 PM = 19:00, 9 PM = 21:00, 11 PM = 23:00).
5. **Then visit `faq.html`** and update both:
   - The visible answer (search for `"What are your hours?"`)
   - The same answer inside the JSON-LD block near the top of the file
     (also containing `"What are your hours?"`)

**Verify:** Visit the live site. Check the footer of any page, then
visit `contact.html`, then `faq.html`. Hours should agree everywhere.

---

### Update or add a repair price

**When to do this:** Parts cost or labor rate changed; you added a
new repair service.

**File to edit:** `repairs.html` (only).

#### Updating an existing price

1. Open `repairs.html` in the GitHub editor.
2. **Ctrl + F** and search for the current price (e.g., `$70`) or the
   service name (e.g., `Switch internal battery`).
3. Change the number. Leave everything else exactly as it is.
4. Commit.

**Example.** To change the Switch battery from $70 to $80:

```html
<div class="price-row"><dt>Nintendo Switch &middot; Lite &middot; OLED internal battery</dt><dd>from $70</dd></div>
```

becomes:

```html
<div class="price-row"><dt>Nintendo Switch &middot; Lite &middot; OLED internal battery</dt><dd>from $80</dd></div>
```

Only the `$70` changed. **Do not** change `&middot;` or any other
symbols — those are HTML codes, not typos.

#### Adding a new row to an existing pricing group

1. Find the group you want to add to (e.g., `<h3>Battery Service</h3>`).
2. Find any existing `<div class="price-row">…</div>` line inside that
   group.
3. **Copy that whole line** (one line, even if it's long).
4. **Paste it directly below the line you copied.** Now there are two
   identical rows.
5. In the **new** row, change the description (between `<dt>` and
   `</dt>`) and the price (between `<dd>` and `</dd>`).
6. Commit with a message like *"Added new battery service row"*.

#### Adding a whole new pricing group

This is bigger. Best to ask the technical contact unless you're
comfortable. If you do it yourself:

1. Find an existing `<div class="pricing-group">…</div>` block —
   typically takes about 6 lines.
2. Copy the entire block (from the opening `<div class="pricing-group">`
   to the closing `</div>` after the `</dl>`).
3. Paste below it.
4. In the new copy, change the `<h3>` heading and the rows.
5. Commit.

**Pricing rules to keep consistent (already on the page):** labor is
billed at **$60/hour**, parts at **our cost + 20%**. If you change the
labor rate or the markup, also update the disclaimer paragraph at the
top of the pricing section.

---

### Update or add a handheld upgrade price

**When to do this:** Parts cost shifted; you added a new upgrade.

**File to edit:** `upgrades.html` (only).

Same pattern as the repairs page. Look for the **`<section
class="pricing">`** block. Each console family has its own
`<div class="pricing-group">` with a list of rows.

Same rule applies: parts cost + 20%, labor at $60/hour, totals shown as
ranges (e.g., `$128&ndash;$184`).

**Math reminder.** If a part costs you $30 and the install takes 1
hour, the customer price is:

> ($30 × 1.20) + $60 = **$36 + $60 = $96**

For ranges (e.g., labor 30–60 min): low end = parts + (low labor), high
end = parts + (high labor).

---

### Update TCG bulk rates

**When to do this:** Market shifted on a TCG, you want to bump or drop
what we pay for a category, a new TCG launched, or slab rates change.

**File to edit:** `assets/bulk-rates.json` (only).

That one file feeds **both** the public Bulk Rates page and the **TCG
Bulk** tab in the staff trade-in calculator, so they always match. Don't
edit the rates in `bulk-rates.html`; that page just displays this file.

The file has three groups: **Pokémon**, **Other TCGs**, and **Graded
slabs**. Every rate is one line like this:

```json
{ "id": "lorcana", "name": "Lorcana", "price": 5, "per": 1000 },
```

- `name` is what people see.
- `price` is the **dollars** we pay, with no `$` sign (e.g. `5`, `1.10`).
- `per` is how many cards that price is for: `1000` for per-1k rates
  (shows as "$5 / 1k"), or `1` for per-card rates (shows as "$1.10 each").
- `id` is a short unique label the calculator uses. Never change an
  existing one.

#### Changing an existing rate

1. Open `assets/bulk-rates.json` in the GitHub editor.
2. **Ctrl + F** for the game or item name (e.g., `Lorcana`).
3. Change only the number after `"price":`.
4. Commit. The website and the calculator both pick it up after the
   deploy.

**Example.** To bump Lorcana from $5 to $7 per 1000, change
`"price": 5` to `"price": 7` on the Lorcana line.

#### Adding a new rate

1. Copy an existing line in the right group (e.g., the **Digimon** line
   for a per-1k TCG, or a slab line for a per-slab rate).
2. Paste it below and change the `id` (anything unique, lowercase with
   dashes, e.g. `star-wars`), the `name`, the `price`, and `per`.
3. **Every line except the last one in a group ends with a comma.** A
   missing or extra comma breaks the file. If the Bulk Rates page shows
   "Our rates didn't load" after your commit, check the commas first.
4. Keep each group sorted by price, highest first.
5. Commit with a message like *"Bulk rates: add Star Wars Unlimited at
   $5/1k"*.

#### Removing a rate

Delete that item's whole line, and make sure the line above it still
ends with a comma only if another line follows it. Commit.

---

### Update a team member

**When to do this:** Someone joined, left, changed roles, or you finally
have photos and bios to fill in.

**File to edit:** `team.html`.

The page is organized into sections: **Owners**, **Managers**. Each
person has a card.

#### To change a name or role:

1. Open `team.html`.
2. **Ctrl + F** the current name.
3. Edit the name and/or role text. Leave the surrounding `<h3>` and
   `<p>` tags alone.
4. Commit.

#### To add a real photo and bio (replacing the placeholder):

The HTML for each placeholder card looks roughly like this:

```html
<div class="person-photo-placeholder">
  <svg …>…</svg>
</div>
<!-- <img src="assets/team/owner-1.jpg" alt="Mark Spears, co-owner"> -->
```

To swap in a real photo:

1. **First, upload the photo file** to GitHub:
   - From the repo home, navigate into the `assets/team/` folder. If it
     doesn't exist, you can create it.
   - Click **"Add file" → "Upload files"**.
   - Drag the photo file in. **Name it the same as the commented `<img
     src=…>` line above.** For example, if the comment says
     `assets/team/owner-1.jpg`, the file should be named `owner-1.jpg`.
   - Click **"Commit changes"**.
   - **Photo size tip:** crop/resize the photo to roughly **600×800 pixels**
     before uploading. Anything bigger slows the site. Free tools:
     [squoosh.app](https://squoosh.app) (drag, drop, download).
2. **Then, edit `team.html`:**
   - Find the person's card.
   - **Delete** the entire `<div class="person-photo-placeholder">…</div>`
     block (the icon).
   - **Uncomment** the `<img>` line just below it — change `<!-- <img
     src=… -->` to just `<img src=…>` (remove the `<!--` at the start
     and the `-->` at the end).
3. **Update the bio:** find the placeholder paragraph (`<p
   class="person-bio-placeholder">…</p>` or similar) and replace its
   text with the real bio.
4. Commit.

#### To add a brand-new person card:

1. Find any existing card (e.g., one of the manager cards).
2. Copy the whole `<article class="person-card">…</article>` block.
3. Paste it below the last card in the same section (Owners or
   Managers).
4. Edit the name, role, photo path, and bio.
5. Commit.

---

### Update an FAQ answer

**When to do this:** A question's answer changed, you want to add a new
question, or a price/policy mentioned in the FAQ changed.

**File to edit:** `faq.html`.

**The critical gotcha:** every FAQ answer appears in the file **TWICE**
— once in the visible page, once in a hidden block at the top called
"JSON-LD" that tells Google what's on the page. **Both must match.** If
they don't, Google might show outdated info in search results.

#### To change an existing answer:

1. Open `faq.html`.
2. **Ctrl + F** the question text. You'll find it **twice**:
   - First, inside a `"name":` line near the top (JSON-LD block).
     The matching `"acceptedAnswer"` is the answer Google sees.
   - Second, inside a `<summary>` line in the body. The matching `<p>`
     tag below it is the answer customers see.
3. **Update both copies of the answer.** Keep them identical.
4. Commit.

#### To add a new FAQ:

Easier to copy an existing one in both places. Ask the technical
contact the first time if you're not sure — the JSON-LD format is
fussy about commas.

---

### Add or edit a calendar event

**When to do this:** New tournament, league night, release party,
or you want to change an existing one (price, time, description,
cancel it).

**Where to edit:** **Google Calendar.** Do **not** edit
`events.json` directly — a nightly automation pulls events from
the shop's Google Calendar and rewrites `events.json` to match.
Whatever's in Calendar wins.

**What appears on the site:** the next **7 days** of events.
Anything farther out exists in Calendar but doesn't render on
the events page yet.

#### The basics

1. Open the shop's Google Calendar.
2. Create a normal event — title, date, start time.
3. If it repeats (weekly locals, monthly tournament), use
   Google Calendar's built-in **"Repeat"** dropdown ("Weekly on
   Monday," "Monthly on the first Friday," etc.). Don't make
   ten separate events.
4. The event title controls which **game filter tab** the event
   shows up on. The script auto-detects from the title:
   - "Pokemon" / "Pokémon" → Pokémon tab
   - "Magic" / "MTG" / "FNM" / "Friday Night Magic" → Magic tab
   - "Yu-Gi-Oh" / "yugioh" → Yu-Gi-Oh! tab
   - "Lorcana", "Digimon", "Gundam", "Smash", "Riftbound" → matching tabs
   - Anything else → "Other" tab

   So a title like **"Monday Pokemon Locals"** lands on the
   Pokémon tab automatically — no extra steps.

#### The description box (this is where the structured info goes)

The description has **two parts** separated by a single line
containing only `---`:

- **Above the `---`:** free-form description that shows up on the
  card (what the event is, who it's for, what to bring).
- **Below the `---`:** structured fields the website reads to
  render the entry fee, format, capacity, register button, and
  "recurring" badge.

**Paste-ready template:**

```
Casual + competitive Pokémon TCG locals every Monday night.
All skill levels welcome — bring sleeves, dice, and a deck
list (we'll print one for you if needed).

---
entry: $5
format: Casual & Competitive
recurring: Every Monday
```

That description, paired with the title `Monday Pokemon Locals`,
produces a card that says:

- Game: **Pokémon** (auto-detected from title)
- Entry: **$5 entry fee**
- Format: **Casual & Competitive**
- Badge: **🔁 Every Monday**
- Description body: the paragraph above the `---`

#### All the structured fields you can use

| Field | What it shows | Example | Notes |
|---|---|---|---|
| `entry` | Entry-fee line on the card | `entry: $5` | Use a literal `$`, or write `Free` or `TBA`. Defaults to **TBA** if missing. |
| `format` | Format line under the time | `format: Swiss, 3 rounds` | Free text. Defaults to **"See description"**. |
| `prizing` | 🏆 prize line on the card | `prizing: Packs to top 4 + promos` | Free text — describe the prize support. Omit it and the line just doesn't show. |
| `capacity` | Used with `registered` to show "X of Y spots open" progress bar | `capacity: 24` | Must be a number. Does nothing alone — needs `registered` too. |
| `registered` | Current sign-ups (drives the progress bar) | `registered: 8` | Must be a number. |
| `registerUrl` | Link the **"Register Now"** button points at | `registerUrl: https://www.facebook.com/events/12345` | If missing, the card shows a **"More Info"** button instead (see `facebookUrl`). |
| `facebookUrl` | Link the **"More Info"** button points at — use the event's Facebook event page | `facebookUrl: https://www.facebook.com/events/12345` | Only shows when there's **no** `registerUrl`. If both are missing, "More Info" links to the main Facebook page. Worth adding for bigger events that have their own Facebook event. |
| `recurring` | "🔁 Every Monday" badge on the card | `recurring: Every Monday` | **This is just a label.** The actual repetition still has to be set in Google Calendar's Repeat dropdown. |
| `game` | Force the game-filter tab | `game: pokemon` | **Usually skip this** — the title auto-detects. Only set if the title doesn't include a recognized game name. Valid: `pokemon`, `magic`, `yugioh`, `lorcana`, `digimon`, `gundam`, `smash`, `riftbound`, `other`. |
| `gameLabel` | Custom game-tag display text | `gameLabel: Magic: The Gathering` | Usually skip — auto-set from `game`. |

#### Gotchas

- **The `---` must be alone on its own line** — no spaces before
  or after. If it's wrong, the metadata won't parse and you'll
  get default values everywhere.
- **Space after the colon matters.** Write `entry: $5`, not
  `entry:$5`. The latter silently fails.
- **Skip a field if you don't have a value.** Leaving
  `registerUrl:` blank with nothing after it is the same as not
  including it. Don't write `registerUrl: TBA` — that becomes a
  broken link.
- **No `---` at all = the whole description shows verbatim.**
  Entry fee, format, etc. all fall back to defaults ("TBA",
  "See description"). Fine if you don't have the details yet.

#### How long until it shows up on the site?

The events automation runs **once a night** (early morning UTC).
After you add/edit/cancel an event in Calendar, it typically
shows up on the site by next morning. To push it live sooner,
ask the dev to manually trigger the **"Sync events from Google
Calendar"** workflow in GitHub Actions — it takes about a minute.

---

### Post tournament pairings for players <a id="post-tournament-pairings"></a>

**When to do this:** You're running a Pokémon (or any TCG) tournament and
want players to see each round's pairings by scanning the QR code on the
tables — instead of everyone crowding the counter.

**This is NOT the GitHub editor.** It's a simple web page on the site. You
don't need a GitHub account for this one.

**One-time setup (ask the dev / manager):**
- A **passphrase** is set up in the Firebase settings. You type it to post;
  it stops random people from posting fake pairings. Get it from a manager.
- A **QR code** pointing at `play2wingames.com/pairings.html` is printed and
  placed on the tables. That QR never changes — only what it shows changes.

**Each round, from your phone or the shop tablet:**

1. In the Pokémon Play app, get the pairings on screen and take a
   **screenshot** (or a clear photo).
2. Go to **`play2wingames.com/pairings-admin.html`** (bookmark it — it's not
   linked anywhere on the site on purpose).
3. Type the **passphrase** (it's remembered on that device after the first
   time), the **event name** (e.g. "Friday Night Pokémon"), and the
   **round number**.
4. Tap **"Pairings screenshot"** and pick the screenshot (or snap a photo).
   Wait a second for the preview to appear — the page then automatically
   tries to **read the pairings out of the photo** (takes ~10-20 seconds).
5. Check the **"Extracted pairings"** table that appears. This is the
   important step — the auto-read makes mistakes (misspelled names, a wrong
   table number, a missed row). **Fix any typos, delete junk rows, and add
   any pairings it missed** (tap **"+ Add row"**) before publishing. If it
   couldn't read anything at all, that's OK — just publish the photo as-is
   and players will see the picture instead of a table.
6. Tap **"Publish to players."** You'll see "Published! Players can see
   Round N now."

That's it. Players who scan the table QR now see the pairings — as a clean,
searchable table when the auto-read worked, or as the photo if it didn't —
and it updates within about 25 seconds (or they can tap Refresh). For the
next round, just repeat — you never delete anything, the newest post always
wins.

**Tips & gotchas:**
- **Keep the screenshot readable.** A tight crop of just the pairings reads
  better — both for players zooming an image and for the auto-read step.
- **Always check the extracted table before publishing.** It's a best-effort
  reader, not perfect — a quick glance to fix a misread name takes seconds
  and saves confusion at the tables.
- **"Rejected — check the passphrase"** means the passphrase was wrong, or
  the image was too big. Re-type the passphrase, or crop the screenshot
  tighter and try again.
- When the table view shows, players get a **"Find your name"** search box
  right on the page — no more pinch-zooming a photo to find their table.

---

### Use the trade-in calculator <a id="trade-in-calculator"></a>

**Console inspections.** On the store tablet, open
[Trade-in inspection](https://play2wingames.com/trade-in/console-intake.php)
and enter the usual trade-in staff or manager password. Record the console,
inspect it before applying power, and work through the tests and sign-off.
In **Review**, tap **Save completed inspection** and wait for the saved time.
Enter at least one lookup number. On any signed-in store tablet, tap **Find an
inspection**, enter the full serial or intake number, and tap the matching
record to read or print it. Multiple visits for the same console appear
separately. Tap **Start new intake** for the next console. Earlier PDF-only
inspections remain in the files where employees saved them.

**Sealed Pokémon** is available to staff and managers.

1. Inspect seals and loose packs for tampering. On the website, scan the
   barcode in **Sealed Pokémon**. Verify the exact package, set and variant.
   Pick the matching item if the barcode covers several products. The price
   comes from TCGplayer Market via TCGCSV and refreshes daily.
2. If a code is missing, type a product name such as **151 ETB** in the scan
   box. Choose the exact match. Use **Remember** only for a unique barcode.
   The link stays on this register. Scan again and choose **Forget barcode**
   to remove it. For missing prices or the offline copy, use manual entry.
   Select the set and product, then enter the verified market price for one
   item. Upcoming sets are for planning only. Check quantity before adding.
3. Check the cash and credit offers. For example, a $100 Pokémon 151 Elite
   Trainer Box pays $70 cash or $80 credit. Choose **Add & price another**
   to keep going or **Add to trade** to review and finish the trade.
   The final trade totals round to whole dollars as usual.

**Dead Games tab:** available to staff and managers. Search a game and filter
by console and classification. **Both Trade-In and Pricing** prominently flag
confirmed unplayable and unofficial/special-setup editions: **do not buy or
sell as ordinarily playable**. The warnings also appear with manual offers;
they do not silently change cash/credit calculations. Evolve is not flagged.
Twisted Metal: Black Online is still LAN-playable, but its separate LAN-setup
warning holds ordinary solo-play shelf output until setup/disclosure review.
Destruction AllStars remains an uncertain new-owner/setup caution, not a
confirmed completely dead game.

Match the exact disc edition and read the
source links, review/effective dates and setup limitations. Unplayable editions
stay off playable shelves; conditional revivals need setup verification.
Offline-playable exclusions such as Evolve remain separate, and future dates
never automatically turn a game into a dead game. An absent title has not been
verified.

**Toys To Life** lets you choose Skylanders, Disney Infinity, amiibo or
LEGO Dimensions. Enter a figure name and choose **Search Trade-In** or
**Search Floor Pricing**. Check the variant in the results. Only Skylanders
has a reader. A name search does not test a figure.

For Skylanders, plug in the portal and choose the matching connection in
desktop Chrome or Edge. Select the portal (sometimes listed as **Spyro
Portal**). No running helper is needed.

- **Xbox 360** is the hardware-tested option. **Xbox One** is experimental.
  Both need WinUSB assigned to the portal on Windows for browser access.
- **Wii / Wii U / PS3 / PS4 / 3DS USB** uses the standard USB connection.
  Older 3DS portals with a mini-USB data port are experimental. The
  infrared-only 3DS SWAP Force model has no USB connection.

The tester shows the model when the portal reports a known ID.
Open **Which figures can I test?** for the compatibility guide. Place
one figure on the portal or one trap in a supported slot.
A successful read means the tag returned the same ID twice. Check the physical
variant, then use **Search Trade-In** or **Search Floor Pricing** to review the
matching catalog entries. Leaving the tab disconnects the portal. No download
or save edits are needed. If only presence is detected, try a known working
figure before rejecting a trade. Some portals cannot report IDs to Windows
browsers.

Floor Pricing holds exact unplayable/conditional editions from shelf lists
and labels, while preserving existing saved prices. Independent manager
**don't-buy overrides (all platforms)** stay in Settings and show conflicts
in the tab. Only an entirely untouched old default list is replaced.
See [Dead Games staff and maintenance guide](DEAD-GAMES.md) for the reviewed
JSON import process and deployment steps. The website uses a dated snapshot:
editing the source ChatGPT register alone does not update it. The shop PC
needs the revised updater that also downloads dead-games.js.

**What it is:** a staff-only page at **`play2wingames.com/trade-in/`**
(bookmark it; it isn't linked anywhere and search engines are told to
ignore it). It works out cash and store credit offers for every item.

- **Games:** scan the barcode or type the name. Prices come from
  PriceCharting and follow the Game Buying Guide rules.
- **Consoles, handhelds, and controllers:** type the name. Prices come
  from the buying guide.

**This is NOT the GitHub editor.** Nothing here needs a GitHub account,
and prices are changed on the page itself, not in the code.

**Logging in:** there are two passwords (get them from a manager):
- **Staff password:** run trade-ins.
- **Manager password:** also change prices (Hardware Prices tab), the
  cash/credit percentages and buying guide lists (Settings tab), and the
  PriceCharting token.

A device stays logged in for 30 days. After 20 wrong passwords within 15
minutes from the shop, logging in pauses for everyone there until the
oldest wrong try is 15 minutes old (the message says how many minutes).
Everyone in the store shares one internet address, so typos add up.

**At the counter:**

1. Scan each game's barcode into the big box. It's selected
   automatically, and the scanner types into it like a keyboard. Scanning
   the same game again adds 1 to its quantity.
2. For consoles, handhelds, and controllers, type part of the name (for
   example `ps2`, `wavebird`, or `3ds xl`), then click **Complete**,
   **Console only**, **Working**, or **Parts**. For boxed or sealed
   hardware, select **CIB** or **New**. Standard Wii U, Switch (including Lite,
   OLED and Switch 2), PS4, PS5, PS Portal, Xbox One and Xbox Series X/S
   systems pay the **same cash and store credit for Complete and CIB**.
   Select CIB when the box is present so it appears on the receipt. Special
   editions and themed bundles use their own boxed price. When a PriceCharting
   search opens, choose the exact model and edition the customer brought in.
   **Consoles, handhelds, accessories and Other items priced from PriceCharting:** its retail-buy value is the store
   credit offer; cash is that value divided by 1.2. For example, $366.60 credit
   means $305.50 cash before whole-dollar trade-total rounding. This includes
   hardware catalog entries and guide hardware that uses PriceCharting for CIB or New.
   A standard console found only in the catalog uses its own Loose buying value for CIB.
   Fixed buying-guide prices, Parts, custom items, TCG bulk and flat-price exceptions keep their rules.
   Guide controllers always pay more boxed: CIB cash is at least the Working cash price
   + 10%, and New at least CIB + 10% (or the cash equivalent of PriceCharting's buying value, if higher).
   **Special editions** (a Spider-Man PS4, a Halo controller) come from
   PriceCharting and can also be set to **Parts**. That pays 15% of the
   PriceCharting loose price, but never less than the regular model's
   Parts price. The badge on the line shows which regular model it used.
   **Third-party controllers:** search the controller it copies (for
   example `ps4 controller`) and click **3rd party**. That pays 20% of the
   first-party controller's Working price. Premium brands (8BitDo, Hori,
   Scuf, Nacon) are worth more, so search their name instead to get the
   PriceCharting price.
   **Steering wheels, pedals, and flight sticks** always pay **$5** cash
   or credit, in any condition. The calculator does this automatically.
   A manager can add more items (or change the $5) under Settings →
   Flat-price items.
   **Guitar Hero, Rock Band, DJ Hero and other instrument games:** the
   search shows **Disc only** or **With instruments** next to each
   result. Pick the bundle (for example "[Band Kit]" or "[Guitar Bundle]")
   when the customer brings the game *with* its box and instruments. For a
   loose game with loose instruments, add the **disc** and each
   **instrument** (search "rock band drum kit", "guitar hero guitar", etc.)
   as their own items, because PriceCharting's loose price for a bundle is
   often just the disc. The line's note reminds you.
   **Rock Band and Guitar Hero instruments** and bundles with instruments
   automatically pay **one third of the usual cash and store credit** after
   deductions. A $30 cash or $36 credit offer becomes $10 or $12. The
   calculator applies this once. Disc-only games keep their usual rates,
   and any cash offer you type is final.
   **Something the calculator can't find?** Click **+ Custom item**,
   describe it, pick its type, and type the cash offer in the **Cash**
   column. Store credit fills in from the type.
3. Set each game's condition (**Loose / CIB / Game + box, no manual / New / Manual only**).
   **Manual only** buys just the original manual at **30% of PriceCharting's
   manual-only market value in cash**, with **1.5× cash in store credit**
   (45% of market value). A $10 manual pays $3 cash or $4.50 credit. Missing
   manual prices require a staff offer. Disc-only tiers and resurfacing deductions
   do not apply to standalone manuals. Game-specific buying rules still apply.
   **Game + box, no manual** is for the game with its original case/box and
   cover art, missing the manual. The offer starts with **normal CIB cash minus
   the full manual replacement cost**: a $30 CIB offer minus an $8 manual pays
   $22 cash. Credit follows the adjusted cash at the usual category rate.
   The tool compares that with an estimated **sell-as-is** offer from
   PriceCharting Loose + Box only (capped at CIB) and uses the higher offer.
   The line tells you which approach it chose. Guide rules still take priority.
   **Manual delivered cost** defaults to PriceCharting's Manual only estimate;
   check availability and enter the full delivered cost when you have a quote.
   Enter 0 for a manual you already have at no extra cost; clear the field to
   use the estimate again. Missing manual data uses the as-is estimate if
   available; if neither approach can be priced, enter an agreed Cash offer.
   The trade log saves the calculation. The completion PriceCharting total
   remains a separate component market estimate (Loose + Box, or CIB minus
   Manual only when those components are missing), not the cash offer.
   Use **CIB** for a complete release that never came with a manual.
   For **Game + box, no manual**, the row shows the recommended approach in one
   short line. Open **Manual cost & calculation** to edit the delivered manual
   cost or inspect the supporting math. It stays open while you edit that item.
   **Cash**, **Credit**, and **× Remove** stay at the visible right edge of each
   trade row, even when the table is wider than the screen; no sideways scrolling
   is needed to see the offer or remove an item.
   Choose **Case + manual, no disc** when both packaging pieces are present but
   the game is missing. It uses **PriceCharting CIB minus Loose**, scaled through
   the game's usual buying basis and payout rates, like a valued case. It does
   not add the standalone manual payout. Missing/invalid values, large box-value
   discrepancies, or an offer that does not exceed case-only require review and
   a typed Cash offer. First-party and cardboard case-only rules stay intact.
   **Game-specific rules apply to every condition**, including cases, manuals,
   and case + manual. For example, a low-value Wii Fit CIB copy and its packaging
   each pay **$0.25 cash or credit**, instead of the case bypassing the game's rule.
   The existing **over-$20 exception uses the game's CIB market value** for
   components. Don't-buy title/platform rules also apply; rhythm-game components
   cannot exceed the game's capped CIB offer. Ordinary component rates and review
   checks still apply when no title rule takes priority. Staff can still enter an
   agreed price or use the existing normal-game exception.
   Choose **Case only**
   for just an empty case: a first-party game's case, like Mario, Zelda,
   Pokémon, God of War or Halo, is valued like the game itself (its box's
   share of the CIB price), so store credit is cash × 1.5 and a case never
   pays more than the game. **Cardboard boxes also use this valuation**, even
   for third-party games: they never receive the flat $0.25 case offer.
   Compare PriceCharting's box-only value with **CIB minus Loose**. If the values
   are **more than 3× apart and at least $5 apart**, in either direction, the tool
   shows **Review box value** and leaves the automatic offer blank. The warning
   shows the source prices and subtraction. Missing values do not count as zero;
   a negative CIB-minus-Loose difference is compared as zero. The box being close
   to the complete game's price alone does not trigger review.
   Check the case/box and enter an agreed **Cash** offer; normal store credit
   follows. This keeps the first-party exception without automatically paying
   the full-game amount for suspicious component data. The warning remains
   visible, and an unpriced line cannot be completed.
   The tool recognizes common cardboard platforms such as NES, SNES, N64,
   Game Boy/Color/Advance and Game Gear. Older plastic cases such as PlayStation,
   PS2 and most Genesis releases still use the plastic-case rules.
   Use **+ Deduction → Cardboard box** or **Plastic case** for packaging
   exceptions; the choice is saved with the trade. Missing cardboard box/CIB
   prices require a staff offer. Other plastic cases pay $0.25. If the
   calculator gets first-party wrong, fix it from the line's
   **+ Deduction** menu; managers edit the list under Settings → Case
   only. Use a line's
   **+ Deduction** menu for scratches, a broken case, or missing cords and
   controllers. (Parts is a flat price: hardware on **Parts** has no
   deductions, and store credit is the same as cash. Items worth $0.50 or
   less aren't docked for scratches; the calculator skips it for you.
   The exception is the buying guide's disc-only and sports-game prices:
   a scratch there divides the price by 5, just like the guide says, so a
   50-cent disc that needs resurfacing pays 10 cents.)
   **Agreed on a different price for one item?** Click that line's
   **Cash** amount and type the new cash offer (for one of them, if the
   qty is more than 1). Store credit adjusts to match. **↺ auto** puts it
   back. This works on any line, even one marked "don't buy".
   **Management giving extra store credit on something?** Click
   **Custom %** under that line's store credit and type how much more
   than cash it pays in credit (e.g. 35 for +35%). Click the × on it to
   go back to normal.
   **Loose PSP games use normal loose-game trade pricing**, including imports.
   They do not get the disc-only flat offers used for other disc systems.
   **Infinity bases, Skylanders portals and LEGO Dimensions toy pads are accessories.**
   They do not get disc-only offers either. Refreshing repairs these items in an
   unfinished trade while preserving prices staff have typed in.
4. Read the badges. They explain guide rules (disc-only, shitbox game,
   don't buy), Pokémon authenticity checks, and "over $100, ask Keith or
   Mark".
5. The bottom bar shows the **cash** and **store credit** totals. Both
   round to the nearest whole dollar ($8.50 → $9, $8.49 → $8), so the
   total can differ a little from the items added up. **Agreed on a
   different cash amount?** Click the cash total, type the new amount,
   and press Enter. Store credit adjusts to match. **↺ auto** puts it
   back, and changing the items clears it. **Different store credit offer?**
   Type the credit total in the bottom bar or in **Complete trade**. Credit
   rounds to whole dollars; cash and item prices stay unchanged. Its **↺ auto**
   resets it. The adjusted credit is used for split payouts, receipts and the
   trade log, and changing item totals clears it. **Print quote**
   prints a copy for the customer, and **New trade** clears the list.
   **Customer still shopping, or went to get more games?** Click **Hold**.
   Their trade is set aside and the screen clears for the next person.
   Pick them from **Held trades** to finish it. (Held trades are kept on
   that computer only, with the prices from when they were held.)
6. **Part cash, part credit?** Click **Split payout** and type how much
   they want in cash, **or** how much they want in store credit. The other
   box fills in at the same rates.
7. When the customer agrees, click **Complete trade**:
   - **Total PriceCharting value** shows the selected-condition market values
     multiplied by quantities, separately from your payout. Missing values are
     noted as a partial total; items marked Not buying are excluded. Matched
     consoles count even when you pay buying-guide prices: Complete/Console
     only use the loose market value, while CIB/New use those market values.
     Consoles and handhelds automatically find their **base-model** market
     reference in the background, keeping Pro/OLED/Digital models separate.
     Repeat consoles reuse the lookup. If still checking, wait before saving.
     If no usable match is found, **Match … on PriceCharting** remains available
     as a fallback. Your buying-guide payout stays unchanged.
     The total is saved in **trade-log details and CSV exports** as a snapshot
     at completion, not on customer receipts. Older trades say **Not recorded**;
     later manager item corrections do not rewrite the original snapshot.
   - Pick what they're taking: cash, store credit, or the split.
   - Type **your name** and the **customer's name**. Both are required,
     and both start blank on every new trade, so whoever is at the
     counter types their own name each time. (The Customer box at the
     top of the screen fills in the same name.)
   - Serial numbers are required for every Switch model (including OLED,
     Lite and Switch 2), Xbox Series S/X, PS4/PS4 Slim/PS4 Pro, every PS5
     model, PC handhelds (Steam Deck, ROG Ally, Legion Go, MSI Claw and
     similar models), Logitech G Cloud, and the entire 3DS family (including
     2DS and New 2DS XL). **All sealed consoles and handhelds** require
     serials too: select **New** for sealed hardware. Enter one serial per
     unit, separated by commas when there are multiple units on a line.
   - **Photo ID checked** is required only for those same listed models and
     sealed consoles/handhelds. Other used hardware, such as a Sega Genesis,
     completes like games: no ID prompt and no serial-number fields. In a mixed
     trade, only the listed/sealed hardware gets serial fields and triggers
     the ID check. Hardware pricing and previously saved serials stay intact.
   - **Save trade**, or **Save & print receipt** for a copy with a
     signature line. Click once; the buttons grey out while it saves.
   The trade is saved to the **Trade Log** with a **trade number** (on the
   receipt and in the log; handy for matching it up in the register), and
   the screen clears for the next customer.

**Trade Log tab:** every completed trade, newest first. Search by customer,
staff name, item, serial number, or trade number, and click a trade to see
its items or reprint the receipt. **End of the day:** click **Today** (or
pick From/To dates and click **Search**) to see how many trades there were
and the **cash paid out** and **store credit issued**. **Export CSV**
downloads what's shown for a spreadsheet or the bookkeeper.

**Saved a trade wrong?** Tell a manager. Managers see **Edit trade** under
a trade's details: change the customer, staff name, items (name, system,
condition, quantity, cash and credit each, serial; add or remove items),
totals, what the customer took, or notes. **Total the items** adds up the
items for you. A reason is required, and the trade keeps a record of every
edit (when, why, and what it said before), shown under **Edits**, with an
"edited" tag in the list. Trades can't be deleted; to cancel one, edit it
and explain why in the reason.

**Floor Pricing tab:** prices games for the shelf using the Game Pricing
Guide (the Google Sheet tab).

When the yellow **Stash separately for Mark** banner appears, set the item
aside for Mark to check. It appears when the selected condition's PriceCharting
market value is over $100, even if the shelf price is lower.

**Saved listings · All registers** in Floor Pricing searches prior listing
checks by game, platform or condition without starting market research.
Open a game and select a listing, or choose **View listing** on a sale
during research. Review item price, shipping, photos, seller text and any
exclusion notes. Opening the viewer costs no CompSniper credits. Photos
use saved links and can expire. Missing evidence stays marked unavailable. Use Recover saved sales to run or resume the one-time import from price history. Records marked Reference only cannot set prices.

Full research also saves ranked search pages and helper responses for offline testing. Managers can select Download research archive under Saved listings. This uses no additional marketplace credits. The private archive rotates at 128 MiB or about 90 days, whichever comes first. Photo links may expire.

If PriceCharting blocks sales pages, quick pricing can use a saved page up to seven days old with sales from the last 90 days, or previously verified eBay sales for the same game and condition. Review these prices before labeling. Retry sales costs no CompSniper credits. Full research may use credits.

Full game research saves up to 120 recent checks per catalog game and
condition across registers. A matching verified single sale can be reused
for 90 days from the sale date. The current pricing rules still apply.
A changed price, shipping conflict or hidden offer requires review.
Grouped listings and older records are for reference. A new search or
manual check can still use credits.

**CompSniper** supplies eBay sales first for full game research when a manager
connects a live key in **Settings → CompSniper**. The calculator checks saved
originals before opening eBay and checks one price candidate at a time.
If the helper is disconnected or eBay returns an error page, the calculator
skips further automatic Chrome item checks for this game. Eligible listings
with known seller location can use CompSniper details instead. Automatic
checks can request up to two uncached originals per game, shared across
condition and edition comparisons. Search pages count separately.
Review unresolved prices before labeling. Manual listing checks can use
additional credits. The detail must independently confirm
sold status, amount, date and identity. Explicit rejections stand.
For domestic games the original or matched sold listing must establish a
North American location. Use **Search with browser helper**
for another comparison. Quick pricing, hardware and figures keep their existing
rules. The item page supplies condition, seller, description and up to ten photos.
Full research starts with up to 240 sold listings ranked by price plus shipping.
The search requests accepted offer amounts. An unresolved offer cannot set
a price. The calculator checks Sold History for sparse results or uncertain
high listings. A matching individual sale takes priority over the displayed
price. Ranked candidates need original verification before they can set a
price. Review any higher unconfirmed listings. The calculator keeps the top
ten candidates plus additional complete copies and history matches as needed.
When Sold History omits shipping, the same seller's matching sold listing can
confirm free delivery or a USD charge at the same price. Review conflicting
or unknown postage. Grouped averages and manual JSON imports
under **Sold listings** are for review only.

Managers can open **Saved listings → Manage overnight archive access** to
pair one audit computer or revoke its access. Only use a code generated on
that computer. Pairing allows downloads of saved research at zero credits.
Changing either calculator password also disconnects the computer.

The **CompSniper** badge beside the pricing review badges counts credits used
since you selected this game, split into searches and individual listings.
Condition comparisons and manual checks count toward this total.
Cached requests cost zero. An unconfirmed request may have been charged if
the reply was interrupted. Selecting a game again starts a fresh count.
If CompSniper reports a limit, automatic CompSniper requests pause for that
selection. Earlier results still need verification. Review incomplete searches
before labeling.

Managers can select **Test without cache** before starting a lookup to
measure fresh CompSniper costs in that tab. It bypasses the shop's CompSniper
cache and asks Chrome for fresh original checks. Each request can use a
credit. When an edition and its standard game request the same search page
during one lookup, they share that page and check their listings separately.
Turn off the test or reload after testing.

Searches send a game query and date range. Detail checks send the listing ID.
Allow one credit per uncached page or successful listing check. The shop
shares six-hour searches, one-hour active item details and 24-hour closed
item details. All registers share the provider's monthly allowance and rate limits.

Managers can switch **Use AI pricing** on or off under **Settings → AI floor pricing**.
Turning it off keeps the saved key. For first-time setup, open **OpenAI project key**,
save the key, then turn the switch on.
Use the organization linked to the shop's Pro credit benefit. OpenAI can use
paid billing after free credits run out if the organization has paid billing.
Stay on the scanned game while **Researching** is displayed. When the shelf
price appears and **Add to list** becomes available, use that number and scan
the next game. **AI checked listing titles** means GPT-6.2 Sol reviewed leading
listings. It also rechecks high-priced sales excluded for
ambiguous title or edition wording. If the highest potential match is still
unclear, the tool checks the original listing photos and retries once if
needed. Look for **Title confirmed by photos** beside the sale. Unclear
matches stay excluded. A confirmed title still goes through the usual
condition, verification and price checks. The store rules
choose the price and apply premiums and rounding. If the AI check times out,
the tool uses the store rules with the available evidence and flags the result
for review. A confirmed GameStop or MSRP rule can supply the price directly.

With AI pricing on, Amazon match details show the evidence for the selected
game and any listings excluded by AI. The check uses Amazon's catalog title,
platform, product description and up to two catalog photos. If the cover
clearly shows a different game year or console, the tool checks other matching
offers. Missing or inconclusive artwork leaves the usual catalog checks in place.
For regular games, an Amazon Exclusive listing can match when the catalog
identifies a simple printed bonus such as a poster or art card. Check Amazon
match details for this note. Premium editions and bundles stay separate.

With Market Helper **1.1.14 or newer**, a full eBay check also compares up to
three original listing photos with the item being priced. A clearly different
game, edition or bundle appears among the exclusions with a photo note.
A named premium set is priced separately from the game inside. The photo
check compares the outer box and contents too, even if the inner case matches.
Stock
art and incomplete views are inconclusive. For unfamiliar sale wording, the
tool can use an explicit eBay status banner when the sold search and original
item prices agree. Hidden offers and ended listings stay excluded.

1. Type a **session name** (like "PS2 wall, Oct 1") and your name.
2. Scan or search a game and click it. Pick **Loose / CIB / New**, and
   tick **Manual missing** for a CIB game without its manual.
   Each scan or selected search result opens that game and starts its checks
   immediately. The connected Market Helper checks current eBay listings.
   Use **Save session** to keep items you added to the list.
   Ordinary games with a **PriceCharting value below $15 in that condition**
   show a **Quick price** from the **highest matching PriceCharting sale** for
   that condition, with normal rounding and deductions. The tool reads one
   PriceCharting page and checks titles, editions, platforms, regions, packaging,
   bundles and unusually high prices. Individual listings may be opened for
   title photos or loose condition checks. An isolated high sale recovered
   by photos also needs the helper to verify the exact sold price. The full
   sales list stays visible with skipped rows
   showing their reasons and the selected sale highlighted; click a title
   to inspect it or **Show all** to see more than the first eight rows.
   If no sale passes these checks, it clearly labels the average as a fallback.
   These skip Amazon and direct eBay research and do not use GameStop as a minimum.
   Click **Research this item** beside the price whenever a closer check is
   needed; it runs the normal sold-listing, Amazon and GameStop checks.
   At $15 or above, or with a missing value, full research runs automatically.
   Hardware, toys-to-life, special edition baselines and specific pricing rules
   keep their full checks. Changing conditions re-evaluates the cutoff; once
   you request research, it stays enabled for that item. Quick prices are marked
   in saved review notes, and their rechecks use updated PriceCharting sales.
   The $15 research cutoff still uses the condition's average; the resulting
   quick price can be higher than $15.
   Budget reprints also qualify using their own version's average. Specific
   premiums still take priority and keep their normal research.
   The game name, system, **Loose / CIB / New** buttons, **Shelf price**, and
   **Add to list** share a pinned bar (compact stacked rows on phones).
   **Manual missing** stays pinned with the condition buttons for CIB games.
   Switch conditions while scrolling without returning to the top.
   A brief market-reference line stays pinned below the controls and shows
   GameStop pre-owned, PriceCharting for the selected condition, and Amazon.
   The market amounts are red for GameStop, green for PriceCharting, and blue
   for Amazon; other GameStop mentions use normal text colors.
   Click a market reference to open its source in a new tab: PriceCharting's
   product page, the matched Amazon listing (or search if none is found),
   or the GameStop product linked from that exact PriceCharting entry. If that
   entry has no usable GameStop product link, GameStop search is the fallback.
   Related figure entries never replace the selected variant's GameStop link.
   A small status beside GameStop shows **In stock online**, **Out of stock online**,
   or **Check stock** for its pre-owned copy. It checks the product's cart and
   Ship to Home controls without adding anything to a cart. Blocked requests or
   unclear product/condition evidence stay unknown; click the link to check.
   Hover for the check time. Results may be cached for 10 minutes; local store
   stock may differ. **Confirmed out of stock removes GameStop's minimum**;
   its amount remains a reference. In-stock or unconfirmed listings retain the
   normal minimum. A priced GameStop stock check finishes before publishing the
   automatic recommendation. Specific premiums, deductions and rounding still apply.
   Saved-list rechecks and history comparisons also check availability.
   **Install/update the helper:** click **Download helper** at the top of Floor
   Pricing. **Install / update** expands the short instructions. First time: extract
   to a permanent folder, enable Developer mode at `chrome://extensions`, then
   **Load unpacked** from the folder containing `manifest.json`. Later: replace the
   files in that folder with the new download and click **Reload** on the helper card.
   Keep only one Play2Win helper enabled and refresh the pricing tool afterward.
   **Connected · v1.1.5** shows the responding version; **Update needed** opens the
   instructions. **Not connected** means the page received no usable reply. Returning
   to the pricing window rechecks automatically. Manual copies do not auto-update.
   [Manual guide](trade-in/helper-setup.html) · [Connection checks](trade-in/helper.html).

   **Automatic stock checks with the Chrome helper:** download [the helper ZIP](trade-in/gamestop-stock-helper.zip),
   extract it, then open `chrome://extensions`, enable Developer mode, and choose
   **Load unpacked** → the extracted folder containing `manifest.json`. Reload the
   pricing tool in that Chrome profile. The helper needs access only to Play2Win's
   trade-in pages and GameStop product pages; it reads stock controls, never adds
   items to a cart. It opens and closes its own background GameStop tab per check.
   A confirmed Not Available becomes Out of stock online; blocked checks still
   say Check stock. Each Chrome profile needs installation; the in-app browser
   cannot run it. Remove or reload it on Chrome's extensions page.
   **Helper 1.1.10** fixes stock checks when GameStop redirects to its Xbox Series
   X|S category. Download, replace the installed files, Reload the extension, and
   refresh the pricing tool. Xbox model wording no longer marks matching games
   as sequels; two-game listings such as Farming Simulator 19 and 22 stay excluded.
   **PAL copies:** select the PAL catalog entry. Matching PAL/PEGI/UK releases
   are eligible; a sale filed under that PAL catalog can omit PAL in its title,
   but an explicit US/Japanese conflict stays excluded. A direct eBay or Amazon
   listing must identify the matching region. A specifically named language must
   also match. The **Region / language mismatch** group describes a mismatch with
   your selected copy, not a blanket rejection of foreign games. The separate
   seller-location rule allows sellers worldwide for PAL/import games, but the
   copy must still match its region (PAL with PAL, Japanese with Japanese).
   Standard US inventory still excludes sellers outside North America.

   **eBay sold** opens sold listings for the current game, highest price plus
   shipping first. **New** selects Brand New. **Loose** and **CIB** select
   used, open-box and refurbished grades. On eBay, check each listing for the
   included packaging. The tool checks packaging, edition and bundles when pricing.
   **Type a different price**, its price field, and **Use automatic price** stay
   pinned beside the shelf price while editing on wider screens (beneath it on
   phones). Desktop controls align horizontally in two rows, with condition and
   manual controls beside the market links. Phones retain the stacked layout.
   The pinned controls stay at the top while scrolling the
   game's sales, then leave with the pricing panel. Short badges flag
   excluded listings, outliers, incomplete checks, and prices needing review.
   Expand **Review notes**, **Market references**, **Pricing rules**, or
   **Amazon match details** for the full explanation. **Add to list** stays
   disabled until the required price checks finish.
   **Unrelated eBay results** has its own collapsed section, separate from
   meaningful exclusions. These titles do not identify the selected game and
   cannot set its price. Ordinary descriptions such as “Videogame,” “Gently
   Used,” or PS4 listings mentioning a PS5 upgrade are not different games.
3. The price fills in by itself from the game's recent eBay sales (the
   ones PriceCharting lists for that condition), highest first:
   - **Loose games:** listings with a box, case, manual, or CIB description are
     excluded, even if PriceCharting filed them as loose. “No box/manual” stays
     eligible. Opened toys-to-life packaging still counts as loose.
   - **Direct eBay sold search (helper 1.1.7):** the tool also looks directly on
     eBay for sales PriceCharting missed. It checks pages highest-first until it finds
     a valid sale for the selected condition, then stops. It
     labels recovered rows **Direct eBay**, including condition and shipping.
       Accepted offers/crossed prices are excluded. Direct sale prices include known
       shipping once, with the item/shipping breakdown shown. Unknown shipping is
       labeled. Searches use short names such as **WWE 2K20 PS4**, without requiring
       “complete” or “CIB.” A matching used or disc-only sale can support a higher
       CIB price; wrong games, bundles, editions and empty cases still cannot.
     the usual pricing rules and premiums still apply. **Partial search** or
     **unavailable** means review the linked search; it does not mean no sales.
     Sign in to eBay in the same Chrome profile if requested. Download the helper
     update, replace the unpacked files, Reload it in chrome://extensions, and
     refresh pricing. Allow the added eBay search-page access if Chrome asks.
     Changing condition searches for that condition using cached pages where possible.
     Verified sold cards avoid extra item tabs. Failed or repeated pages still need review.
     **Shared eBay cache** means Floor Pricing reused results from a recent scan
     on any register. With helper **1.1.12+**, older cached results can be refreshed
     by checking recent sales. The tool still verifies sales that can set the
     price. Choose **Run full search** to search eBay again from the start.
   - **Targeted eBay checks:** with Chrome Market Helper **1.1.5+**, the tool
     checks GameStop and the first potential price-driving eBay sale together,
     then checks further eBay sales **in pairs**. There is **no three-sale cap**:
     it stops at a verified price-driving sale, when another source determines the
     price, or when eligible listings run out. Amazon can finish in parallel.
     **Historical evidence — not verified** does not stop these checks: the tool
     keeps that reference and checks the next eligible sales, highest first,
     without reopening old archive pages. Historical evidence still needs review.
     Console comparisons allow ordinary controllers, power supplies and cables.
     Separate accessories, explicitly broken/untested consoles and extra-game
     bundles cannot set the console price; excluded rows remain available to review.
     This includes counted carts/cartridges and added game names in equipment
     lists, such as "14 game carts" or "controllers, PSU, and Pac Man".
     An added unnamed game, VCS adapter or trackball also makes a separate bundle;
     normal RF and power adapters remain eligible.
     Stock handhelds also exclude capture-card modifications and other special
     console editions. A model number such as RED-001 does not prove the color.
     Replacement parts and accessories cannot set the console's market price.
     If the helper's first sale-check connection fails but search returned rows,
     the tool retries the connection once. **Individual sale verification unavailable**
     means those listings still need checking; **Retry sale checks** resumes that
     step without rereading the search pages. A partial search does not block it.
     A verified highest sale settles the eBay check without waiting for its backup;
     the final price still waits for the other sources. Ended listings and hidden
     accepted-offer prices are excluded. Unreadable checked listings are skipped
     and flagged **Needs review**, never called sold or ended. If no usable sale
     is found, review the fallback before labeling. Without a connected helper,
     the provisional price also needs review. Add to list waits during the check;
     you can still type your own reviewed price. Specific premiums stay intact.
     Review notes follow saved items. Bulk rechecks and audits never open eBay tabs.
     **Check selected sale** is still available for manual checks.
     Reload the updated helper at `chrome://extensions`, then refresh the tool.
     On other computers, replace the extension folder with the updated helper ZIP
     first. Website deployment does not update an unpacked extension.
   - **Barcode editions:** scanning prices the matching edition and also checks
     related PriceCharting entries for misplaced matching sales. It checks the
     listing title, platform, region and condition; duplicates count once.
     Most variants also use the standard game's same-condition price as a minimum:
     if the variant is $20 and the standard game is $25, its baseline is $25.
     Specific premiums and deductions still apply, followed by one rounding
     step. Other special editions do not raise the standard game's price.
     This includes named collections such as **WWII Valor Collection**; choose
     that version only when pricing the collection itself. Ordinary compilation
     games and seller wording such as “from my personal collection” still qualify.
     **Platinum Hits, PlayStation Hits, Greatest Hits, Player's Choice and
     Nintendo Selects** use their own edition's sales and Amazon matches at
     every price. They can price below the standard release and never borrow
     its minimum or Amazon fallback.
     **PS1 and PS2 editions** also price independently: black-label and reprint
     copies do not borrow a standard-game minimum or standard Amazon fallback.
     For **Link to the Past on GBA**, **Four Swords** is part of the same cartridge
     and is accepted in listing titles. Other Zelda games and seller-added bundles
     still need to be excluded.
     Expand **Standard game** to inspect that evidence, or use **Other editions**
     to change the selected version. Failed or capped searches are flagged.
   - **Every system:** compare the **highest valid eBay sale**, the
     **lowest matching Amazon offer including shipping**, and **GameStop**.
     The highest of those three numbers sets the baseline. Specific rules
     and premiums take priority afterward. For example, eBay $150,
     Amazon $134, and GameStop below $150 gives a $150 shelf price.
   - **Slow marketplace checks** get 15 seconds during automatic research.
     The card marks unfinished checks for review and uses available evidence
     under the usual pricing rules. A partial Amazon search cannot set a price.
     **Retry unfinished checks** allows 45 seconds and reuses completed work.
     PriceCharting and required product details load separately. If a figure
     has no qualifying sale, set it aside for review.
   - **Sale age and location:** use sales from the last 90 days. If fewer
     than three matching sales are found, CompSniper searches back three years
     and flags the game for review. Older sales within that window can remain as
     clearly labeled slow-selling evidence. An incomplete search does not prove
     an item is slow-selling. **Limited sales history** shows the recent-sale
     count, latest matching date and PriceCharting fallback when used. While
     checking is incomplete, **Older matching sales · reference only** keeps
     those rows available with amber dates without letting them set the automatic
     price. Open that group to review the history.
     Historical listings receive automatic original-page checks too. A page that
     says **Ended** without confirmed sold evidence is excluded, regardless of
     age; the tool continues checking the next eligible sales. For slow sellers,
     unreadable old PriceCharting history may remain in **amber**, with
     **Historical · not verified** and a review warning. Unreadable pages are not
     repeatedly reopened. Staff can still check them manually. Accepted offers,
     wrong items and price outliers remain excluded.
     Amber dates identify sales outside the normal 90-day window.
     **Market Helper 1.1.21** searches eBay sold listings by North American
     item location. Imported game editions still get a worldwide search.
     Automatic searches include all seller grades. The tool flags missing
     locations for review and includes known shipping once, even when expensive.
     For Canadian prices, the helper checks that eBay’s USD conversion on the
     original listing matches the item price in the sold results.
     The helper retries an unreadable or failed eBay page once automatically.
     If the retry fails, usable sales stay available and Review notes explain what
     still needs checking. Download the latest ZIP, replace the installed files,
     reload the helper in Chrome, then refresh the pricing tool.
     When PriceCharting supplies an Amazon product ID (ASIN), Floor Pricing
     checks it along with the barcode and title searches. The linked listing
     still has to match the game, system, region and edition.
     Amazon now overlaps independent catalog reads and batches Used comparisons
     for sealed items, while retaining all matching and pricing checks. These
     website improvements only need a page refresh; no new helper install.
     Failed or incomplete Amazon lookups also retry once automatically, resuming
     unfinished checks. If that still fails, partial offers remain reference-only
     and the message says it was retried. A completed search with no matches does
     not trigger extra attempts. This Amazon update only needs a page refresh.
   - **PriceCharting's own market price is only a fallback** when none
     of those three references is available. Fallback prices always say **Double-check**.
     PriceCharting's retail-sell number is a reference, not a pricing rule.
   - **Never counted:** lots, sealed copies, bundles with a console, and
     sales of another edition (Steelbook, GOTY, Collector's…) listed under
     the plain game. Open **Excluded listings** to review them by reason:
     wrong game, edition, language/region, platform, bundle, condition, sale
     verification or outlier. Each group shows its count; links and manual
     review remain available inside. The main list shows eight eligible
     sales, with **Show all eligible sales / Show fewer** when needed.
   - **Read the listing titles:** both eBay and Amazon are checked for
     different language/packaging versions (French, Spanish, etc.),
     regions/imports, special editions/reprints, bundled extras/bonus discs,
     and clearly different platforms. The reason appears beside excluded
     listings and remains in saved-list review notes. Matching selected
     variants can still qualify. Missing titles need review too. An Amazon
     listing or eBay sale with an extra sequel/subtitle after the game name
     is held for review even when the base name is long: **Dynasty Warriors:
     Gundam Reborn** cannot price the original **Dynasty Warriors: Gundam**.
     Added words before the name are checked too: **Nightmare Creatures**
     cannot price **Creatures**. Excluded matches stay available for review,
     and the direct eBay search continues looking for the correct game.
     Lists of extra games are also excluded without a "bundle" label, including
     short names such as **Fallout4** and **Diablo 3**. Normal pack-in contents
     such as maps and manuals remain allowed.
     An Amazon barcode match does not bypass these checks: a mismatched catalog title
     excludes its offers from pricing. Amazon provides a shared product
     title, not every seller's description, so open the listing when unsure.
     Normal contents such as **Disc + Case + Manual** are CIB, not a bundle;
     separate games, controllers, bonus discs and other extras remain excluded.
     For a matching **special edition**, likely original contents such as bonus
     posters, art books, soundtracks, steelbook cases, figures and bonus discs
     are allowed. The title must confirm the selected edition; explicitly added
     extras and parts-only listings still do not qualify. Check contents when unsure.
     Steelbook wording is also allowed when the listing confirms your selected
     special edition; it does not qualify a steelbook listing for the standard game.
     Numbered sequel pairs such as **Kingdom Hearts 1 & 2** and **God of War
     I + II** count as game bundles even without the word "bundle." A genuine
     selected compilation and multi-disc games keep their normal matching.
   - **Specific pricing rules come first:** matching Pokémon and other configured
     game rules bypass the general 3× PriceCharting, isolated-high-sale and
     median-group outlier exclusions. This includes discounts and explicit 0%
     rules. The percentage still applies once to the chosen valid baseline.
     Wrong games, bundles, wrong conditions, foreign variants and invalid sale
     evidence remain excluded.
   - **PriceCharting reference limit:** for items without a specific pricing
     rule, sales **above 3×** the selected
     game's condition-specific PriceCharting value **plus $2** are excluded from automatic
     pricing, even if only one sale was found. A $30 CIB value excludes sales
     above $92; the tool uses the next eligible sale and continues eBay
     pages if needed. Known shipping counts toward the sale total. No valid
     PriceCharting value means no reference limit. Excluded rows remain available
     for review with the reference and threshold in the notes. This is an
     evidence filter, not a final price ceiling: specific premiums, other market
     references, rounding and deliberate staff overrides still apply.
     Toys-to-life keep their separate rules.
   - **Possible high outliers:** for items without a specific pricing rule,
     General price-only exclusion cutoffs allow a **$2 grace** above the limit,
     including the 3× PriceCharting check and isolated/group outlier tests.
     This does not change specific premiums, toy policies, conditions or dates.
     The $500 expensive-Amazon exception starts above $502.
     One isolated high sale is flagged and left
     out of the automatic price when at least three lower comparable sales
     support a lower value. The top sale must be at least 50% and $5 above
     the next highest valid sale. A group of **two or three high sales** is
     also flagged if it is less than half the eligible sales, has at least
     three lower comparables, and even its lowest price is **3× the median**
     (middle price) or more. The group must also have the same 50%/$5 gap
     above the next lower sale. Skylanders/Disney Infinity retain their looser
     3×/$25 gap. The median is calculated once from eligible sales for that
     condition, never repeatedly lowered by removing sales. This catches
     $175/$149.95 above a $35–$45 range. For any title, $34.95 beside $26 stays
     eligible; an isolated $18 beside $10 is flagged. There is no
     Kingdom Hearts exception. The row stays visible for review. Open its
     link and check that it actually sold and matches the item; click the
     row to include it if warranted. **Back to the automatic price** excludes
     it again. The flag is a pricing warning, not proof a listing was unsold.
     Review notes remain visible on saved lists and price re-checks. Bundle,
     edition, condition and sold-status checks still apply, as do premiums.
   - **High-value games (sold or lowest verified Amazon above $502):** when a valid sale exists, use the highest
     eligible PriceCharting sale, with the GameStop minimum. Amazon and
     Renewed offers remain visible but do not set the price. For example,
     a $1,300 sale and $1,700 Amazon offer give a $1,300 baseline. The cutoff
     uses the selected condition's filtered sale or lowest verified Amazon offer
     before adjustments and rounding, not PriceCharting's average. A $450 sale
     with $700 Amazon therefore uses $450; no valid sale keeps the fallback rules. Specific premiums,
     discounts, missing-manual deductions and final rounding still apply.
     Consoles, accessories and toys-to-life figures keep their existing rules.
   - **Amazon rate limits:** if Amazon temporarily throttles a lookup, the tool
     waits and retries up to twice, with increasing delays and a shared cooldown.
     If it still fails, use **Retry Amazon** after waiting. The check remains
     flagged as incomplete; an error never means no offers or a verified price.
   - **Amazon's offers show on every game**, listed under the sales
     (prices include shipping). Outside the high-value game rule, only the lowest matching offer affects
     the price. Expensive higher offers and having no offers add no markup.
     The tool compares barcode and title/platform searches and follows additional
     result pages, even when the barcode already found a price. For variants,
     it also checks the standard game's matching listings separately. Searches
     use Amazon US; other regions, languages and editions still need to match
     your copy. Large searches finish automatically, including additional pages
     and Renewed checks when needed; no Continue clicks are required. Keep the
     page open while it checks. If a request fails, offers already found are
     labeled **partial/reference only** and do not affect automatic pricing.
     An unfinished search with no price says **No priced offer found yet**,
     not that Amazon has no offers. **Retry Amazon** resumes after a failure
     without repeating completed checks. Unfinished progress expires after one hour.
     Catalog searches continue while matching offer prices are checked in batches.
     Shared results avoid repeating checks across staff computers. Amazon's limits
     still apply. Variant and standard-game searches overlap and
     share duplicate requests. All pages, matching checks and pricing rules remain
     in place; busy periods or Amazon throttling can still take longer.
     For used/CIB items, if barcode and title/platform searches find no usable
     regular used offer, the tool searches **Renewed** listings. A verified match
     is labeled **Amazon Renewed fallback offers**. Compare its lowest offer
     with the highest eligible eBay sale and applicable GameStop price; use the
     highest. For example, $15.48 Renewed with a $24.95 eligible sale points to
     $25 before any specific adjustment. Renewed does not replace a higher sale.
     If Renewed is **more than twice the PriceCharting value for the selected
     condition plus $2**, it stays visible for reference but cannot raise the price.
     The tool then uses the other eligible sources; specific premiums still apply.
     For Loose games, sales that include posters, maps or other printed inserts
     are excluded. Those original contents remain valid for CIB. Loose sales
     need clear evidence such as "disc only", "cartridge only", "loose" or "no case".
     "Game only", "black label", "no poster", "no manual" or "tested" alone do not prove a loose copy; these
     stay under **Excluded listings → Condition / packaging** for staff review.
     This applies to both PriceCharting sales and direct eBay results.
     "Black label" is a printing description, not proof of packaging. Check the
     photos when the title is ambiguous. Explicit partially-working, skipping,
     unreadable, untested/not-tested or parts-only games are also excluded from working-copy pricing.
     PS1 **Thunder Force V** and **Thunder Force V: Perfect System** are matched
     as the same release. The subtitle does not exclude Amazon or sold listings;
     region, platform, bundle and condition checks still apply.
     Regular eligible Used or New offers take priority over Renewed for all
     pre-owned items. Specific premiums, deductions and the high-value exception remain.
     **Amazon conditions for Loose games:** use the **lowest matching offer
     across all Used grades and New**, including shipping. Good is not preferred
     over Acceptable; a cheaper Very Good/Like New (CIB-grade) or New copy counts
     too. CIB Used uses the cheaper of **Very Good** and **Like New** (Mint), with
     either eligible alone. If neither is available across matching Amazon
     listings, it falls back to **Good**, then **Acceptable**, labeled **fallback**.
     It compares the selected Used grade against **New** and uses the lower
     price. If **only New is available**, it stays visible for reference but
     does not price Loose/CIB inventory. Use the normal sales/PriceCharting
     fallback and applicable specific rules instead. Sealed/New inventory
     still uses New offers. A lower
     grade is a pricing reference, not confirmation that a seller includes the
     case/manual. Check seller notes when exact contents matter.
     Hardware and figures keep their existing rules. The Amazon Used reference
     shows the selected grade. Open **Amazon condition guide** above the offers
     for a quick explanation. If either required Used or New lookup fails for
     pre-owned inventory, pricing waits for the completed comparison rather than assuming no offers.
     If an edition has no usable Amazon price, **Standard Amazon** in the pinned
     row shows the standard game's verified fallback prices. Its match stays
     separate from your edition; specific premiums still apply.
     **New Amazon fallback:** use New first across all matching listings. If
     none are available, use **Like New (Mint) only**, clearly labeled fallback.
     Brand-new Amazon offers can price Loose or CIB when cheaper than eligible Used.
     Very Good, Good, Acceptable, open-box and Renewed do not supply this New
     Amazon fallback. eBay/PriceCharting condition checks remain unchanged. Used-grade
     filters still apply to CIB; all Used grades remain eligible for Loose games. GameStop pre-owned
     cannot set a minimum for New inventory. Specific premiums and rounding remain.
     **Amazon Used and New are shown separately** in the pinned row and each
     opens its matching listing. Renewed appears separately when checked.
     **Selected** marks the Amazon reference, while **Sets baseline** in the
     comparison table means Amazon actually sets the shelf baseline. eBay,
     GameStop or a specific rule can still take priority. For New inventory,
     Used is comparison-only while New offers exist; if New is unavailable,
     only Like New can supply the Amazon fallback.
     Renewed matches still need the correct title, platform, language and
     edition; they do not confirm original packaging/inserts and cannot price
     a sealed copy. Specific premiums and deductions still apply.
     The selected game's sales appear while related editions and references are
     still being checked. A price labeled **Estimate** may change as those checks
     finish; it includes the usual premiums and rounding. **Add to list** waits
     for the required checks before the label becomes **Shelf price**. Recent
     PriceCharting reads are reused for five minutes in the open page; refreshing
     clears that browser cache. Large uncached Amazon searches can still take
     longer because Amazon limits request speed.
   - **Loose Switch games with GameStop stock:** When the matching pre-owned game
     is confirmed in stock online, Nintendo-published games use GameStop;
     other publishers subtract $5, then both use normal shelf rounding (nearest
     $5 through $80; existing higher tiers above $80). For example, $34.99 becomes
     $35.00 first-party or $30.00 third-party. The minimum is $5. No extra premiums
     or sports deductions apply. Unknown or
     conflicting publisher details need review. A discount producing zero or less
     needs a typed price. If stock is unavailable, unknown or mismatched, or no
     usable GameStop price exists, normal pricing applies. CIB and New keep their
     existing rules. This applies to Switch and Switch 2 games.
   - **Recent Nintendo-published Switch games:** Outside the in-stock loose rule, Nintendo-published Switch and
     Switch 2 games released in the last 3 years use **MSRP minus $5, then normal shelf rounding**, for both Loose and CIB.
     For example, $59.99 MSRP minus $5 rounds to **$55.00**. This basis overrides market
     prices, premiums and missing-manual deductions. The MSRP link
     appears next to the market references. If the publisher, release date or matching
     manufacturer's MSRP cannot be confirmed (or listings disagree), the tool
     automatically uses normal market pricing and flags **MSRP review later**.
     Staff can add the automatic price without entering MSRP; the reason stays
     in the saved review notes for the owner. Third-party games, older games and
     New copies retain their existing rules.
     Nintendo characters or console branding alone do not establish the publisher.
     Luigi’s Mansion 2 HD qualifies under this three-year window.
   - **For other games, specific rules take priority:** configured premiums and discounts
     apply to the baseline, and missing-manual deductions still apply.
     A specific discount can lower the price below the market references.
     Managers can edit premiums under Settings → Floor price premiums.
     The longest matching phrase wins; a system-specific rule beats the
     same phrase without a system. A 0% rule exempts a title from a broader premium.
   - **Consoles and controllers** can be priced here too. They go by
     their sales without the game rules (a badge says so).
   - **Instrument games** (Guitar Hero, Rock Band, DJ Hero…): pick the
     **Disc only** or **With instruments** product. Disc prices ignore
     sales that came with instruments, and bundle prices ignore disc-only
     sales. Sellers often list guitar bundles under the plain game, so a
     disc's price also ignores sales far above what the disc alone sells
     for (Guitar Hero Live for Wii U: $10, not the ~$50 bundle price). If
     a **loose** bundle (no box) shows no automatic price, PriceCharting's
     loose sales for it are mostly just the disc: click a sale that clearly
     has the instruments, or type a price.
   - Lots, sealed copies, and other odd listings are marked "odd
     listing" and never count.
4. Only look closer when it says **Double-check** (a possible outlier, very few sales, no
   sale in the last 90 days, or a price of $100 or more). Clicking a sale
   includes it in the comparison but cannot undercut the highest valid sale.
   For a manual override, choose **Type a different price**. **Back to the automatic
   price** undoes that. The **eBay sold ↗**, **GameStop ↗**, **Amazon ↗**,
   and **PriceCharting ↗** links are there if you want to check.
   A separate **Sales history comparison** page at `trade-in/history-audit.html`
   can run a prepared history review against live recommendations. It uses
   the current pricing rules and only reads market data. History stays in
   the browser. Download results before closing; the download can also be
   loaded as a checkpoint to resume unfinished comparisons.
5. **Through $80, round to the nearest $5**, including cents; halfway ties
   round up. $14.95 → $15, $17 → $15, $22 → $20, $22.50 → $25,
   $27.99 → $30, and $52 → $50. This applies to all ordinary sources after
   premiums/discounts. Toy steps stay intact; Nintendo MSRP prices use normal shelf rounding.
   **Amazon close to the highest sale:** for ordinary automatic game pricing,
   when the highest eligible sale is $80 or less and a matching usable Amazon
   offer is up to $2 lower, use Amazon if GameStop is no higher than that offer.
   A $17.05 sale and $15.17 Amazon offer therefore give **$15**. Failed,
   incomplete or reference-only offers do not qualify. Specific pricing rules,
   sports, toys, hardware, manual deductions and staff overrides stay intact.
   This also applies to standard-game baselines.
   Amazon uses that same nearest-$5 rounding, including Renewed and standard-game
   fallbacks. The $10 minimum ($5 for shitbox games) still applies before
   missing-manual deductions. Specific adjustments take priority.
   Prices **over $80 through $500 round once to the nearest multiple of $10 or $25**:
   $402.17 → $400, $145 → $150, $165 → $170, while $125 and $175 stay as
   they are. **Above $500, round once to the nearest $50**: $524.99 → $500,
   $525 → $550, and $576 → $600. Do not round to $10/$25 first.
   Exact ties round up. This happens after
   premiums and missing-manual deductions. If you type
   a price below GameStop's, you'll see a warning. Click **Add to list**.
   (If that game is already on the list in the same condition, it asks
   before adding it twice.)
   **Toys to life:** figures use $2 steps below $15, then $5 steps. Amiibo
   always uses $5 steps. Rounding chooses the nearest step, with ties up.
   **When a verified Amazon listing has a usable offer for the selected
   condition**, Skylanders/Disney Infinity use the normal baseline: the highest
   of the highest eligible eBay sale, lowest matching Amazon offer (shipping
   included), and GameStop. A wrong, unpriced or failed Amazon match does not
   activate this rule. Wait for the Amazon check to finish before labeling.
   Without a usable verified Amazon offer, they use the PriceCharting market
   average **below $15**, or the highest eligible sale **at $15 or more**.
   The unrounded value for the selected condition sets the ordinary figure group.
   Recognized special Skylanders take priority over this cutoff.
   You can select **Common** or **Uncommon** to override the automatic group.
   **Rare variant** Skylanders use that sale with a **$20 minimum**;
   Spring Time/Easter, Legendary, Lightcore, Dark, Nitro, Jade, Enchanted,
   Power Blue, holiday/promo variants and recognized rare finishes get this
   minimum automatically, even below the cutoff. Unrecognized variant suffixes
   need review instead of silently becoming common. Mark other rare variants explicitly.
   Skylanders also checks up to sixteen related entries for the same character.
   Only exact-variant titles are recovered; duplicates
   count once. Recovered rows link their source entry. Failed or truncated
   searches are flagged as incomplete; other entries' averages are never used.
   Matching special figures may say **Rare**, **Special**, **Chase Variant**,
   **Exclusive**, or **Limited Edition** without being excluded just for those
   descriptions. The actual character and finish still need to match.
   If the catalog says only **Flocked**, a seller may also describe a white
   finish or a pink Springtime figure. The listing must confirm Flocked.
   **Crystal**, **Clear**, and **Crystal Clear** are equivalent finish names;
   **GITD** and **Glow in Dark** also match. Missing or conflicting variant
   labels now say which label needs review. Error-box/misprinted packaging
   listings require separate review. Explicit **(New)**, **[New]** or trailing
   **New** condition tags stay out of Loose. Like-new and opened figures
   still count as Loose. **BNIFSP** means factory-sealed packaging
   and belongs under New; reglued/opened packaging counts as Loose. **Not Sealed**
   and opened-box wording are valid used-figure evidence. **All toys-to-life CIB
   and opened original packaging count as Loose**, including sales filed under
   CIB on PriceCharting. Figures offer Loose and New controls; loose averages
   apply to opened figures. Sealed figures stay separate; empty boxes and
   multiple-character lots stay excluded. A saved CIB figure is rechecked as
   Loose, and accepting that suggestion updates its condition.
   Automatic groups are recalculated on recheck; staff overrides stay saved.
   Skylanders/Infinity tolerate higher sold prices: only isolated spikes at
   least 3× the next valid sale and $25 higher, supported by three lower
   comparables, are excluded. Wrong variants and bundles remain excluded.
   Figures do not use game minimums or manual
   deductions. Existing percentage premiums still apply. Other toy lines
   keep the usual market baseline with the toy rounding rules.
6. Prices in the list can be changed by hand. **Save session** keeps the
   list on the website under its name, so anyone can open it later from
   **Saved sessions**. If someone else saved the same session after you
   opened it, your save won't erase theirs: it offers to save yours as a
   copy instead. **Copy list** copies it for a spreadsheet, **Print list**
   prints it, and **Print labels** prints a price sticker for every game
   on **Avery 5160** label sheets (30 per page; print at 100% / "Actual
   size").
7. **Prices change.** Open an older session and click **Re-check prices**
   to price every game again with today's sales (about 5 seconds a game;
   click **Stop** to stop). Games whose price moved show **Now $X ▲/▼**:
   click **Use** or **Keep** on each, or **Use N new prices** for all of
   them at once. Prices you typed in by hand are never changed by that
   button. Save the session afterwards.

**Amazon keys (managers):** Amazon prices come from the shop's own
Amazon seller API app. Its three keys (Client ID, Client secret, Refresh
token) go in **Settings → Amazon (Selling Partner API)**; click **Save
Amazon keys**, then **Test connection**. Never email or text them. If
Amazon ever says the keys stopped working, make a new refresh token in
Amazon's Solution Provider Portal (Authorize app) and paste it there.

**Compare with Fulcrum:** open **Fulcrum stock and sales reference** on
the Floor Pricing tab and choose the stock pricing, sales line items,
and transactions CSV exports. Files stay in that browser tab; refresh,
log out, or **Clear exports** removes them. Load all three from the same
export period so transaction headers can be checked. When you price a
game, its exact title, system, condition and missing-manual state are
matched to your stock prices and completed sales. Editions and regions
stay separate. The sales median uses the line subtotal after discounts,
weighted by units sold; trade intake, voids and zero-price lines don't
count. Returns appear separately.

The inventory review shows historical differences from PriceCharting's
retail-sell reference. These are **not pricing exceptions or shelf-change
recommendations**: the exports lack live eBay sold evidence and GameStop/
Amazon checks. Filter by title or system, then click a title and verify
the edition and condition using the live eBay-first rule. No Fulcrum
prices or calculator rules are changed by importing.

The recent sales are read from PriceCharting's website. If PriceCharting
changes their site and the sales stop showing, the tool flags the fallback
for review; use the links to verify it or type a price.

**Extra info on game lines:**
- **"Slow seller" badge:** fewer than 50 copies sell per year and it's worth
  $10+. Check eBay sold listings before making an offer.
- **"GameStop: pays $X cash":** what GameStop would give in cash, which is
  handy when a customer mentions GameStop.

**Changing prices (managers):**
- **Your price instead of PriceCharting's:** add an item on the
  **Hardware Prices** tab named exactly like PriceCharting names it (for
  example `Joy-Con Neon Blue`). Scanning or searching that item then uses
  your price. Tags like `[Left]` or `[V2]` can be left off unless that
  version needs its own price.
- **"+ N built-in items" button:** when a calculator update adds new
  buying-guide items (like the standard Joy-Con colors), this button on
  the **Hardware Prices** tab adds the ones you don't have yet. Click it,
  then **Save changes**. Nothing you already have is changed.
- **Buying guide prices:** edit them on the **Hardware Prices** tab and
  click **Save changes**.
- **Everything else:** percentages, deductions, the dead-games and
  sports lists, and floor price premiums are on the **Settings** tab.
  Unsaved changes there stay put if you switch tabs; **Discard changes**
  throws them away.
- Changes apply to every device right away.
- **Made a mistake?** Both tabs have a **Change history** panel at the
  bottom: the last 50 saves, with what changed in each. **Load this
  version** puts an older one back on the page; check it, then save.

**If staff turnover happens:** a manager can change either password under
**Settings → Passwords**. Changing a password logs out every other device.

**Tips & gotchas:**
- **Demo mode (yellow bar)** means no PriceCharting token is saved, so game
  prices are fake. A manager adds the token under **Settings**.
- **"Looking up…" rows** when scanning a stack quickly are normal.
  PriceCharting allows one lookup per second, so they fill in one at a time.
- **The shop PC's offline copy** (the `TradeInCalculator` folder) has to
  be updated when the website's calculator changes. Download
  `scripts/shop-pc/Update-TradeInCalculator.ps1` from GitHub once and put
  it in that folder. Then right-click it → **Run with PowerShell** (or have
  the dev add it to the start shortcut so it runs every time). It only
  replaces the calculator's page files, keeps backups, and never touches
  prices, settings, or the offline trade log. Offline, Floor Pricing
  can't read sales or save sessions, and Change history isn't available.
- **Forgot the manager password, or need a fresh start?** Contact the dev.
  The saved passwords, token, and prices live in a private folder on the
  GoDaddy hosting account (`p2w-trade-in-data`, next to `public_html`),
  **not** in GitHub.

---

### Edit the careers page

**When to do this:** You want to change the listed roles, the
intro copy, the "what we look for" blurb, or you want to pause
hiring temporarily.

**File to edit:** `careers.html`.

**Where applications land.** Submitted applications go to
**`careers@play2wingames.com`** (separate inbox from the general
`inquiries@`). Resumes come in two ways — either via the **Send
Resume** button (a mailto link that opens the applicant's mail
app) or as a follow-up email from the applicant after submitting
the form. Formspree's free tier can't accept file attachments
through the form itself, so the two-step flow is intentional.

#### Change the listed roles

1. Open `careers.html`. Search (**Ctrl + F**) for
   **`Roles we're currently hiring`** to find the role cards
   section.
2. Each role is an `<article>` with an `<h3>` (role title) and a
   `<p>` (one-line description). Edit the text or copy/paste an
   article to add a role.
3. **Also update the role-interest checkboxes** in the form
   itself — search for `name="role_interest"`. Each role listed
   above should have a matching checkbox here. Add/remove
   `<label class="ptw-upgrade-check">…</label>` lines to match.
4. Commit with a message like
   *"Careers: add Repair tech apprentice role"*.

#### Pause hiring temporarily

The cleanest way is to **replace the role cards section with a
short message and hide the form**:

1. In `careers.html`, find the `<section class="careers-form-section">`
   line.
2. Either delete that entire section, **or** wrap it in a
   `<!-- … -->` HTML comment to hide without losing the markup.
3. In the **"Roles we're currently hiring"** section above it,
   replace the role cards with a one-line message like
   *"We're not actively hiring right now — check back soon, or
   email careers@play2wingames.com if you'd like us to keep
   your résumé on file."*
4. Commit. To re-enable hiring later: uncomment the form section
   and restore the role cards (use **Revert** on the original
   commit, see [Undoing a mistake](#undoing-a-mistake)).

#### Change the receiving email

The form action and the Send Resume button both reference
`careers@play2wingames.com`. To route to a different address:

1. Search across all files for `careers@play2wingames.com`.
2. Update each occurrence to the new address.
3. **Separately** — log into the shop's Formspree account and
   update the form's notification email there too. The page-side
   change alone won't reroute submissions; Formspree decides
   where the email goes.

---

### Swap out a featured Google review

**When to do this:** A new amazing review came in that's better than
one of the three currently featured on the home page.

**File to edit:** `index.html`.

1. Open `index.html`.
2. **Ctrl + F** `"review-card"` — there are three blocks, one per
   featured review.
3. Pick the one you want to replace.
4. **Inside that block:**
   - Change the text between `<p>"…"</p>` to the new review's text.
     Keep the curly quotes (`&ldquo;…&rdquo;`).
   - Change the `<span class="review-author">First L.</span>` to the
     new reviewer's first name + last initial.
   - Change the `<span class="review-when">…</span>` to the new
     reviewer's date (e.g., "1 month ago").
5. Commit.

**What makes a good featured review:** mentions a specific service
(repair, trade, TCG); sounds like a real person, not a template; recent
(under a year); first name attaches a face to the words.

---

### Update the Google review link

**When to do this:** Almost never — but if you ever rebuild the Google
Business Profile or it migrates accounts.

**Files to edit:** `index.html`, `repairs.html`, `sell-trade.html` —
**three places**, same link.

1. Use the **search across all files** to find the current link:
   `g.page/r/CSxEUPh9daG2EAE/review`.
2. In each of the three files, change the link to the new URL.
3. Commit each file.

---

### Update contact info

Phone, email, and address appear in **many places**. Use search across
all files for each one.

| What | Current value | Where it appears |
|---|---|---|
| Phone | `865-910-8357` (or `+18659108357` in some links) | Every page's header + footer, `contact.html`, `index.html` JSON-LD, `privacy.html` |
| Email (general) | `inquiries@play2wingames.com` | Every page's footer, `contact.html`, `index.html` JSON-LD, `privacy.html` |
| Email (careers) | `careers@play2wingames.com` | `careers.html` (Send Resume button + form-success copy) |
| Address | `3903 Western Avenue` | Every page's footer, `contact.html`, `index.html` JSON-LD, `privacy.html`, map link |

**Rule:** if you change one, search across all files for the **old**
value and update everywhere it appears.

---

### Update the TCG inventory link

**When to do this:** The CrystalCommerce site URL changes (rare).

**Search across all files** for `playtowingames.crystalcommerce.com`.
There are several places (the "TCG Inventory" button in every page's
header, the home-page inventory band, etc.). Update each.

---

## When something is wrong

### The site is down ("page not found")

1. Open [github.com/cmclark00/p2w/actions](https://github.com/cmclark00/p2w/actions)
   in a browser. (Or `play2wingames/p2w/actions` after the move.)
2. Look at the most recent run at the top.
3. **Green checkmark** = deploy succeeded; the issue is probably DNS or
   browser cache. Wait 5 minutes, hard-refresh.
4. **Red X** = deploy failed. Click into it; the error message is
   usually clear. **If you can't tell what to do, contact the dev.**

### A page looks broken (jumbled text, weird layout)

A recent edit probably introduced a typo in the HTML. Best move:

1. Go to **github.com/cmclark00/p2w/commits/main**.
2. Find the most recent commit before the break.
3. Click the **"…"** menu → **Revert**.
4. Confirm. The site will return to the working version within 90
   seconds.

### Forms stopped sending email

The forms run through a service called **Formspree**.

1. Sign in at [formspree.io](https://formspree.io) with the shop's
   Formspree account (credentials should be in the shared password
   manager — see [External services](#external-services)).
2. Look at the Upgrade Request, Event Inquiry, and Careers forms —
   is the account active? Are there submissions piling up?
3. Often the cause is a paused or out-of-quota Formspree account.

### Events aren't updating on the events page

The events page reads from `events.json`, which is updated nightly by
a workflow that talks to Google Calendar.

1. Open [github.com/cmclark00/p2w/actions](https://github.com/cmclark00/p2w/actions).
2. Look at the **"Sync events from Google Calendar"** workflow. Did it
   fail recently?
3. The most common cause is an expired Google credential. **Contact
   the dev** for this one — it requires re-issuing a service account
   key in Google Cloud.

### Something else

Don't guess. **Use the [Emergency contact](#emergency-contact)
section** at the bottom of this guide.

---

## Shop preview and order recovery

The new shop at `/shop` is still a **password-protected preview**. Public site
links continue to use CrystalCommerce. Do not remove the preview password or
turn on public payments as part of normal content editing.

**Testing:** use PayPal sandbox and test inventory together. Sandbox payments
can reserve **real cards** only when a manager deliberately enables the test
variant allowlist. A sandbox receipt is not real payment. Cancel real inventory
test reservations in CrystalCommerce after checking them.

**Website orders:** use the existing kiosk staff sign-in link (the private
`KIOSK_STAFF_KEY`; never paste it into public docs), then open `/shop/manage`.
This page shows open website orders, payment/capture references, CC order IDs,
and receipt failures. Use Check status to reconcile a result. Enable receipt
retry, then Check status, to resend a failed receipt. Email retries may send a
second receipt; they do not take a second payment.

If a payment or inventory create is **unknown**, do not ask the customer to
pay again and do not create a second CC order. Look in PayPal by order/capture
ID and in CC by website reference plus capture ID. If you find the CC order,
link its ID on the staff page; the site verifies its comments match. A failed
CC readback does not mean the CC order is absent. Old checkouts without the
new recovery format need manual review in both services.

Only refund in PayPal after establishing what happened to the CC order.
For a manually refunded order, cancel/void it in CC so stock is released and
it cannot be handed out as paid. The staff page can verify PayPal REFUNDED
and CC Void. Unknown creates without an ID must first be located in CC; keep
the exception open until both systems agree. Escalate unresolved outcomes to
a manager; do not blindly retry.

**Pickup:** shoppers are told to wait for the store to confirm their cards
are ready. Contact them after pulling the order. Website orders marked paid
have already been paid online: **do not charge again**. After pickup, move the
CC order through the established Payment Received → Shipped steps and mark
picked up on the website list. That button updates our list only.

**Kiosk orders:** these are different: KIOSK - NOT PAID, payable at the register
in Fulcrum as TCG singles. Complete their CC status after payment. If a kiosk
asks for staff verification, use its reference in CC before retrying. The kiosk staff page lists interrupted attempts. Locate the CC order by
reference; enter its ID and use **Verify closed in CC** after staff have
completed it as Shipped or cancelled it as Void. Reset the kiosk cart after
resolving the exception. Private `kiosk-attempt-*.json` records preserve
the attempt for a manager’s review. Cancel unclaimed orders in CC to
release inventory; closing our local list does not cancel CC.

**Hosting managers:** set matching `SHOP_SYNC_KEY` in the private server `.env`
and GitHub Actions secrets. Schedule `shop/sync.php` every ten minutes and
`shop/reconcile.php` every minute with cPanel cron. Check full-catalog age and
open exceptions daily. Preserve private order records and signing keys in
backups; restore-test to a separate private test location. Confirm the FTPS
hostname matches the hosting certificate; deployment now requires encrypted
control and data connections. Never disable certificate checks to clear a
failed deploy.

## External services

The website depends on these outside services. **The shop's owners
should have credentials for each in a shared password manager** (1Password,
Bitwarden, Apple Passwords shared with family, etc.).

| Service | What it does | Where to manage | Account holder |
|---|---|---|---|
| **GitHub** | Hosts the code; "Pages" hosts the website itself for now | Currently `github.com/cmclark00/p2w` → moving to **`github.com/play2wingames/p2w`** at migration. GitHub auto-redirects, so existing bookmarks keep working. | _{{ FILL IN owner of `play2wingames` GitHub account — usually whoever created the org }}_ |
| **GoDaddy** | Will host the website after the move; owns the domain `play2wingames.com` | godaddy.com → My Products | _{{ FILL IN }}_ |
| **Google Workspace** (the `admin@play2wingames.com` account) | Receives form emails; controls the calendar that drives events on the site | google.com → sign in as admin@play2wingames.com | _{{ FILL IN }}_ |
| **Google Calendar** | Source of truth for events shown on the site | calendar.google.com (shop calendar) | _{{ FILL IN }}_ |
| **Google Cloud / service account** | Behind-the-scenes credential that lets the website read the calendar | console.cloud.google.com | _{{ FILL IN — currently Corey's account, must transfer at handoff }}_ |
| **Firebase** | Powers the leaderboard for the hidden Konami easter-egg game | firebase.google.com → "p2w-leaderboard" project | _{{ FILL IN — currently Corey, must transfer at handoff }}_ |
| **Formspree** | Receives the two contact forms and emails them to you | formspree.io | _{{ FILL IN — currently Corey, must move at handoff }}_ |
| **Google Business Profile** | Your "Play2Win Games" listing on Google Maps; where reviews live | business.google.com | _{{ FILL IN }}_ |
| **CrystalCommerce** | TCG inventory authority; native shop preview creates CC orders | playtowingames.crystalcommerce.com admin login | _{{ FILL IN }}_ |

> **Action item — owners:** schedule a 30-minute session to (a) make
> sure all the above accounts are in a shared password vault Mark and
> Josiah both have access to, and (b) confirm each one is in the
> **shop's** name and not the developer's personal account. The
> handoff details are in `CLAUDE.md` under "Migration runbook."

---

## Things you should NOT touch

These files exist for good reasons. Editing them by hand will almost
certainly break the site. **Always contact the dev for these.**

| File / area | Why | What it controls |
|---|---|---|
| `404.html` | Special easter-egg page; owner-protected | The "page not found" retro game page |
| `styles.css` | One giant file that styles everything | Colors, spacing, fonts, layout — all pages |
| `nav.js`, `konami.js`, `assets/files/intake-form.js` | JavaScript | Mobile menu, the hidden game, the upgrade-request form |
| `.github/workflows/*.yml` | The automation that deploys the site and syncs events | If broken, nothing publishes |
| `assets/fonts/` | The web fonts | Removing these breaks the look on every page |
| `sitemap.xml`, `robots.txt` | Tell Google what to index | Not user-visible but important for being found in search |
| `CLAUDE.md` | Technical-developer documentation | Not the team guide — that's this file |
| `.gitignore` | Tells Git what to skip | Editing wrong can leak private info |
| `trade-in/` | The staff trade-in calculator's code | Prices and settings are changed **on the page** by a manager, never in these files |

**Rule of thumb:** if it doesn't end in `.html`, and you're not sure,
**ask first.**

---

## Using Claude when this guide isn't enough <a id="using-claude"></a>

The shop has a Claude subscription. Claude is the same AI that helped
build this site — and crucially, the `CLAUDE.md` file in this repo was
written specifically so a fresh Claude session can pick up where the
dev left off. It knows the conventions, what not to touch, and the
deliberate "don't fix this" rules.

**Use Claude when:**

- This guide doesn't cover what you need (a new page, a brand-new
  service, a layout change).
- The site looks broken and the [When something is wrong](#when-something-is-wrong)
  checklist didn't solve it.
- You want to add something genuinely new (e.g., "a banner for our
  10-year anniversary sale").
- The backup dev is unreachable or it's something small enough that
  you'd rather try yourself first.

**Use the rest of this guide first** when the change is something
covered here (hours, prices, team members, FAQ, reviews, contact). Don't
spend Claude budget on routine edits you can do faster yourself in the
GitHub web editor.

### How to actually do it

1. Open Claude. Whichever way the shop has it set up — the Claude
   desktop app with the repo folder open, the VS Code Claude
   extension, or Claude Code in a terminal. Whoever set up the
   subscription should show you which to launch.
2. **Point Claude at the project folder** (`p2w`). Claude needs to be
   able to read the files in the repo.
3. **Tell Claude what you want plainly.** Examples:
   - *"I need to add a new page for gift cards. We sell them in
     denominations of $25, $50, and $100. Use the same look as the
     contact page."*
   - *"The repairs page link on the home page is broken. Can you fix
     it?"*
   - *"Add a banner across the top of every page that says we're
     closed Thursday."*
4. **Claude will read `CLAUDE.md` first** (it tells Claude how this
   site is built and what the rules are). Then it'll propose changes
   and show you a diff (a colored before/after view of every file it
   wants to touch).
5. **Read every diff before approving.** This is not optional. Claude
   can misunderstand or hallucinate. If a diff includes a file you
   don't recognize, or a change that looks weird, **stop** and either
   ask Claude to explain, or contact the backup dev.
6. **Approve the changes**, let Claude commit them, and **then visit
   the live site in your browser** to confirm the result looks right.
   Hard-refresh (Ctrl + Shift + R) to bypass cache.

### Hard rules

- **Always read the diff before approving.** A junior developer's
  changes get reviewed; Claude's should too.
- **If Claude tries to do something CLAUDE.md says NOT to do** — edit
  `404.html`, remove a form honeypot, "fix" the deliberate
  non-bundled liquid metal price, etc. — **stop and contact the
  backup dev.** CLAUDE.md spells these out for a reason.
- **Don't use Claude for credential or external-service work**
  (Formspree, Firebase, Google Cloud, GoDaddy, password changes).
  Claude can't reach those systems, and those changes should always
  be done by a human with the credentials. See [External services](#external-services).
- **Don't blanket-trust prices, dates, or names Claude generates.**
  If Claude makes up a price ("the new battery is $X"), check with
  Keith. If it writes a bio, check with the person it's about.
- **One focused task at a time.** Don't open a chat and ramble — be
  specific. Saves you money and gives better results.

### What Claude can't do

- See the rendered website. It reads code, not pixels. "Does this
  look right?" is a human's job — open the live site after every
  change.
- Test that forms actually deliver to your inbox. Submit the form
  yourself after any forms-related change.
- Know about real-world changes you haven't told it. If Keith left
  the shop, Claude doesn't know — you have to say so. If a price
  changed in Keith's head but not on the page, Claude can't tell.
- Reach external services. It can edit HTML referencing a Formspree
  endpoint, but it can't log into Formspree.
- Replace a human's call on ambiguous decisions. If you're not sure
  whether something is a good idea, **don't ship it just because
  Claude said so.**

### What to do if Claude suggests something that doesn't seem right

1. Ask Claude to **explain why** — "Why did you change the hero
   height? CLAUDE.md says don't lower it."
2. **Cross-reference with `CLAUDE.md`.** Search the file for the
   topic. The notes section near the bottom has invariants Claude
   should respect.
3. If still unsure, **don't approve the change.** Save what Claude
   suggested somewhere (paste it into a doc), and ask the backup dev.
4. **Git is your safety net.** Even if you do approve something bad,
   it can be reverted — see [Undoing a mistake](#github-basics).

---

## Emergency contact

> **Primary technical contact:**
> _{{ FILL IN name }}_
> _{{ FILL IN phone or email }}_
> _{{ FILL IN preferred contact hours }}_
>
> **Backup technical contact:**
> _{{ FILL IN name }}_
> _{{ FILL IN phone or email }}_
>
> **What this person has access to:** _{{ FILL IN — typically: GitHub
> repo write access, GoDaddy account, password vault read access }}_
>
> **Service-level expectation:** _{{ FILL IN — e.g., "responds within
> 24 hours for non-emergencies; same day if the site is down" }}_

If both are unreachable and the site is on fire:

1. The site can be reverted to a known-good version by anyone with
   GitHub repo write access — see [The site is down](#when-something-is-wrong).
2. The shop continues operating regardless of website status. The
   site is a storefront and discovery channel, not a critical system.
   Customers can still call, walk in, or use the
   [external TCG inventory](https://playtowingames.crystalcommerce.com).
3. Facebook and Discord are reachable independently and can be used to
   communicate with customers if the website is down for an extended
   period.

---

*Last updated by the dev when this guide was written. If you find
something out of date, **edit this file** — it's just another file in
the repo. The dev who maintains the site should be reviewing this
guide whenever the site structure changes meaningfully.*
