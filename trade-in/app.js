'use strict';

/* ================================================================== constants */

const CATEGORIES = {
  game: 'Video Game',
  pokemon: 'Pokémon Game',
  console: 'Console',
  handheld: 'Handheld',
  accessory: 'Accessory / Controller',
  other: 'Other',
};
const GAME_CATEGORIES = ['game', 'pokemon'];
const HW_CATEGORIES = ['console', 'handheld', 'accessory', 'other'];
const GAME_CONDITIONS = { loose: 'Loose', cib: 'CIB', new: 'New' };
// Trade-only presentation: PriceCharting has no game + box/no-manual field.
// Retain CIB as the reference condition and record missing contents separately.
const TRADE_NO_MANUAL = 'no-manual';
const TRADE_NO_MANUAL_LABEL = 'Game + box, no manual';
const MANUAL_ONLY = 'manual';
const CASE_MANUAL = 'case-manual';
const CASE_MANUAL_LABEL = 'Case + manual, no disc';
const isCaseManualLine = (line) => line.source === 'pc' && line.condition === CASE_MANUAL;
const isManualLine = (line) => line.source === 'pc' && line.condition === MANUAL_ONLY;
const tradeNoManual = (line) => line.source === 'pc' && isGameCat(line.category) && line.condition === 'cib' && !!line.manualMissing;
const tradeGameConditions = (category) => isGameCat(category)
  ? [['loose', 'Loose'], ['cib', 'CIB'], [TRADE_NO_MANUAL, TRADE_NO_MANUAL_LABEL], ['new', 'New'], [MANUAL_ONLY, 'Manual only'], [CASE_MANUAL, CASE_MANUAL_LABEL]]
  : Object.entries(GAME_CONDITIONS);
function setTradeCondition(line, condition) {
  line.manualMissing = line.source === 'pc' && isGameCat(line.category) && condition === TRADE_NO_MANUAL;
  line.condition = condition === TRADE_NO_MANUAL ? 'cib' : condition;
  if (!line.manualMissing) delete line.manualCost;
}
const HW_FIELDS = ['complete', 'unit', 'parts'];
const isGameCat = (cat) => GAME_CATEGORIES.includes(cat);
const hwConditionLabels = (cat) => (cat === 'accessory'
  ? { unit: 'Working', parts: 'Parts' }
  : { complete: 'Complete', unit: 'Console only', parts: 'Parts' });
// Hardware can also be CIB or New, priced from the PriceCharting product attached to the line.
const HW_PC_CONDITIONS = { cib: 'CIB', new: 'New' };
const isPcCondition = (c) => c in HW_PC_CONDITIONS;
// PriceCharting hardware (special editions with no buying-guide row) can also be bought for Parts.
const isHwCat = (cat) => ['console', 'handheld', 'accessory'].includes(cat);
// Includes the owner's Logitech G Cloud exception alongside PC handhelds.
const PC_HANDHELD_RE = /\b(?:steam ?deck|rog (?:xbox )?ally|legion go|msi claw|aya ?neo|onexplayer|one x player|onexfly|gpd win|ayn loki|nitro blaze|zotac zone|logitech(?: g)? cloud|logitech g cloud|(?:handheld|portable)(?: gaming)? pc|pc (?:gaming )?handheld|windows (?:gaming )?handheld)\b/i;
// A third-party version of a buying-guide controller pays a % of the first-party Working price.
const THIRD_PARTY = 'thirdparty';
const CONTROLLER_RE = /\b(controller|joy ?cons?|remote|nunchuk|joystick|pad|zapper)\b/;
const NOT_CONTROLLER_RE = /\b(memory|adapter|3rd party|third party)\b/;
const takesThirdParty = (hw) => hw.category === 'accessory' && hw.unit != null
  && CONTROLLER_RE.test(norm(hw.name)) && !NOT_CONTROLLER_RE.test(norm(hw.name));
const thirdPartyPrice = (hw, s = settings) => Math.round((hw.unit * (Number(s.thirdPartyPct) || 0)) / 100);
// The guide item behind a hardware line, or the prices saved on the line if it was deleted since.
const lineHw = (line) => hwItem(line) || { ...line.hwPrices, name: line.name, category: line.category };

// PriceCharting returns every price as an integer number of pennies.
const PC_FIELDS = {
  'retail-buy': { loose: 'retail-loose-buy', cib: 'retail-cib-buy', new: 'retail-new-buy' },
  market: { loose: 'loose-price', cib: 'cib-price', new: 'new-price' },
  // PriceCharting's suggested shop selling price (Floor Pricing, modern systems).
  'retail-sell': { loose: 'retail-loose-sell', cib: 'retail-cib-sell', new: 'retail-new-sell' },
};
const PRICE_KEYS = [...Object.values(PC_FIELDS['retail-buy']), ...Object.values(PC_FIELDS.market)];
// PriceCharting's "box only" price (an empty case or box), for Case only game lines. Kept when a product has it,
// but not required (search results may lack it; a Case only line loads it when it needs it).
const BOX_KEY = 'box-only-price';
const MANUAL_KEY = 'manual-only-price';
// Case only: a game's empty case (owner, Oct 2026): a first-party game's case is valued like the game (its box's
// share of the CIB price, through the game rule, so cash = credit ÷ 1.5); anything else pays settings.cases.amount
// ($0.25) flat.
const CASE_ONLY = 'case';

// Systems subject to the guide's "disc only" rules. Loose PSP UMD games sell
// normally, so PSP (including PAL/JP) is intentionally excluded.
const DISC_PLATFORM_RE = /^(pal |jp )?(playstation( [2-5])?|xbox( 360| one| series x)?|gamecube|wii( u)?|sega (cd|saturn|dreamcast)|turbografx cd|3do|neo geo cd|jaguar cd)$/;

// Games: store credit = 105% of PriceCharting (Game Buying Guide), cash = 70% of PriceCharting,
// so store credit is 50% more than cash.
const GAME_CREDIT_PCT = 105;
const GAME_CASH_PCT = 70;
// The version 4 game cash (70% of the store credit), for migrating saves that still use it.
const V4_GAME_CASH_PCT = GAME_CREDIT_PCT * 0.7;
// The version 3 game rule (credit 100%, cash = credit ÷ 1.5), for migrating saves that still use it.
const V3_GAME_CASH_PCT = 100 / 1.5;
// Slow-seller flags only matter on items worth this much (cents); cheap items get the guide's flat prices.
const SLOW_SELLER_MIN_VALUE = 1000;
// Trade-ins worth this much or less (cents) get no scratch/resurfacing deduction.
const SCRATCH_FREE_MAX = 50;

// Pricing and rules from the shop's Game Buying Guide (Google Sheet) and pricing policy.
const DEFAULT_SETTINGS = {
  version: 12,
  defaultCondition: 'loose',
  rules: {
    game:      { basis: 'retail-buy', cashPct: GAME_CASH_PCT, creditPct: GAME_CREDIT_PCT },
    pokemon:   { basis: 'market', cashPct: 50, creditPct: 75 },
    console:   { cashPct: 100, creditPct: 120 },
    handheld:  { cashPct: 100, creditPct: 120 },
    accessory: { cashPct: 100, creditPct: 120 },
    other:     { cashPct: 100, creditPct: 100 },
  },
  roundMode: 'down',
  roundStep: 1,   // cents
  lowValue: 100,  // cents - flag items whose cash offer is under this
  slowSalesPerYear: 50, // flag items selling fewer copies a year than this on PriceCharting (0 = off)
  thirdPartyPct: 20, // third-party controllers: % of the first-party controller's guide Working price
  boxedStepPct: 10, // guide controllers: CIB pays at least Working + this %, New at least CIB + this %
  // Steering wheels and the like: anything whose name has one of these phrases pays a flat amount (cents),
  // cash and credit, in any condition.
  flatItems: {
    amount: 500,
    keywords: ['Racing Wheel', 'Steering Wheel', 'Speed Wheel', 'Driving Force', 'Speed Force', 'Pedals', 'Flight Stick', 'HOTAS'],
  },
  partsPctOfLoose: 15, // PriceCharting hardware (special editions) on Parts: % of loose price, min = regular model's Parts price
  // Floor Pricing: the shop's premium on certain games (owner, Oct 2026: "real eBay sold listings, as well as
  // premiums on certain games, like Pokemon"). A % on top of the automatic shelf price for names containing the
  // phrase; the most specific (longest) matching phrase wins, so "pokemon x" at 0 exempts one game. A line can
  // name a system ("Pokemon @ Nintendo DS = 0"), and beats the same phrase without one. Fit Oct 7 2026 on the
  // live tool (Amazon included) against the shop's loose prices for 19 Pokemon games + Conker: older-system
  // Pokemon +25%, DS/3DS Pokemon none (the shop prices those at the sales / GameStop), Conker +15% took it
  // from 5 to 13 of 20 within $10 (avg miss $24 -> $14). Other systems keep the earlier +10% (no data).
  // The per-game lines (owner request, same day) put the other 6 exactly on the shop's price; a negative %
  // lowers the price. "Pokemon Black Version 2 = 0" keeps the "Pokemon Black" line off Black 2.
  floorPremiums: [
    { phrase: 'Pokemon', pct: 10 },
    { phrase: 'Pokemon', system: 'GameBoy', pct: 25 }, // also matches GameBoy Color / Advance
    { phrase: 'Pokemon', system: 'Nintendo 64', pct: 25 },
    { phrase: 'Pokemon', system: 'Gamecube', pct: 25 },
    { phrase: 'Pokemon', system: 'Nintendo DS', pct: 0 },
    { phrase: 'Pokemon', system: 'Nintendo 3DS', pct: 0 },
    // Was 15 (Oct 7 fit); Oct 14 2026 the same rules gave $290 (top sale $199.99, +25% toward Amazon = $250, +15%)
    // against the shop's $275, which +10% hits exactly.
    { phrase: "Conker's Bad Fur Day", pct: 10 },
    { phrase: 'Pokemon Colosseum Bonus Disc', pct: 52 }, // $400
    { phrase: 'Pokemon Red', system: 'GameBoy', pct: -5 }, // $125
    { phrase: 'Pokemon LeafGreen', pct: 10 }, // $175
    { phrase: 'Pokemon Black', system: 'Nintendo DS', pct: -14 }, // $120
    { phrase: 'Pokemon Black Version 2', pct: 0 },
    { phrase: 'Pokemon SoulSilver', pct: 13 }, // $200
    { phrase: 'Hey You Pikachu', pct: 80 }, // $35
  ],
  // Case only game lines: names containing one of these phrases are first-party games (Nintendo, Sony,
  // Microsoft), whose cases pay PriceCharting's box-only price (credit) / ÷ 1.5 (cash); every other case pays
  // amount (cents). Staff can mark a single line either way. PriceCharting doesn't say who published a game.
  cases: {
    amount: 25,
    firstParty: [
      // Nintendo
      'Mario', 'Luigi', 'Zelda', 'Pokemon', 'Kirby', 'Metroid', 'Donkey Kong', 'Yoshi', 'Wario', 'Smash Bros', 'Animal Crossing',
      'Splatoon', 'Pikmin', 'Fire Emblem', 'Xenoblade', 'Star Fox', 'F-Zero', 'Wii Sports', 'Wii Fit', 'Wii Play', 'Nintendogs',
      'Brain Age', 'Ring Fit', '1-2-Switch', 'Advance Wars', 'Kid Icarus', 'Punch-Out', 'EarthBound', 'Golden Sun', 'Bayonetta 2',
      'Bayonetta 3', 'Excite', 'Chibi-Robo', 'Custom Robo', 'Pilotwings', 'WarioWare',
      // Sony
      'God of War', 'Uncharted', 'The Last of Us', "Marvel's Spider-Man", 'Horizon Zero Dawn', 'Horizon Forbidden West',
      'Gran Turismo', 'Ratchet', 'Jak and Daxter', 'Jak 2', 'Jak 3', 'Sly Cooper', 'Killzone', 'Infamous', 'Ghost of Tsushima',
      'Bloodborne', 'The Last Guardian', 'Shadow of the Colossus', 'Ico', 'LittleBigPlanet', 'Days Gone', 'Returnal',
      "Demon's Souls", 'Until Dawn', 'Detroit Become Human', 'Heavy Rain', 'Twisted Metal', 'MLB The Show', 'Resistance',
      'MotorStorm', 'Wipeout', 'Astro Bot', 'Sackboy', 'Knack', 'Ape Escape', 'Gravity Rush', 'Patapon', 'LocoRoco',
      'Syphon Filter', 'SOCOM', 'Death Stranding',
      // Microsoft
      'Halo', 'Gears of War', 'Forza', 'Fable', 'Sea of Thieves', 'State of Decay', 'Crackdown', 'Perfect Dark', 'Banjo',
      'Viva Pinata', 'Kameo', 'Ori and the', 'Starfield', 'Flight Simulator', 'Age of Empires', 'Kinect Sports', 'Project Gotham',
      'Lost Odyssey', 'Blue Dragon',
    ],
  },
  deductions: [
    { id: 'scratch-light', label: 'Light scratching (resurface)', amount: 200, appliesTo: 'game', resurface: true },
    { id: 'scratch-heavy', label: 'Heavy scratching (resurface)', amount: 300, appliesTo: 'game', resurface: true },
    { id: 'broken-case', label: 'Broken case', amount: 300, appliesTo: 'game', resurface: false },
    { id: 'no-av', label: 'Missing AV/HDMI cable', amount: 1500, appliesTo: 'hardware' },
    { id: 'no-power', label: 'Missing power cable', amount: 1500, appliesTo: 'hardware' },
    { id: 'no-ctrl', label: 'Missing controller (standard)', amount: 3000, appliesTo: 'hardware' },
    { id: 'no-ctrl-ps5', label: 'Missing controller (PS5)', amount: 5000, appliesTo: 'hardware' },
    { id: 'no-joycon-s2', label: 'Missing Joy-Cons (Switch 2)', amount: 11000, appliesTo: 'hardware' },
    { id: 'no-joycon-s1', label: 'Missing Joy-Cons (Switch 1)', amount: 6500, appliesTo: 'hardware' },
    { id: 'no-ctrl-xone', label: 'Missing controller (Xbox One)', amount: 4000, appliesTo: 'hardware' },
    { id: 'no-ctrl-xseries', label: 'Missing controller (Xbox Series)', amount: 5000, appliesTo: 'hardware' },
    { id: 'no-ctrl-vb', label: 'Missing controller (Virtual Boy)', amount: 14500, appliesTo: 'hardware' },
    { id: 'no-gamepad-wiiu', label: 'Missing Wii U GamePad or console', amount: 7000, appliesTo: 'hardware' },
    { id: 'modded', label: 'Modded', amount: 6000, appliesTo: 'hardware' },
  ],
  guide: {
    enabled: true,
    deadGames: [], // Independent manager overrides; curated restrictions are scoped in dead-games.js.
    lowValueTitles: ['Destiny'],
    accessoryKeywords: ['Kinect', 'PlayStation Move', 'EyeToy', 'Wii Fit', 'DJ Hero', 'Band Hero', 'SingStar', 'Karaoke'],
    sportsKeywords: ['Madden', 'FIFA', 'NBA', 'NFL', 'NHL', 'MLB', 'NCAA', 'PGA', 'Tiger Woods', 'NASCAR',
      'Football', 'Basketball', 'Baseball', 'Hockey', 'Golf', 'Soccer'],
    sportsExceptions: ['Wii Sports', 'NFL Street', 'NBA Street', 'NFL Blitz'],
  },
  shopName: 'Play2Win Games',
  quoteFooter: 'Offer valid today only and subject to inspection.',
};

// Cash prices from the Game Buying Guide. Consoles/handhelds: [name, complete, console only, parts].
// Accessories: [name, working, parts].
const SEED_HARDWARE = {
  console: [
    ['PS1 / PSOne (PlayStation 1)', 35, 15, 5], ['PS2 Fat / Slim (PlayStation 2)', 65, 20, 5],
    ['PS3 2 USB Port (PlayStation 3)', 55, 25, 5], ['PS3 Backwards Compatible 4 USB Port – A (PlayStation 3)', 200, 150, 20],
    ['PS3 Backwards Compatible 4 USB Port – E (PlayStation 3)', 150, 100, 15], ['PS4 (PlayStation 4)', 45, 25, 5],
    ['PS4 Pro (PlayStation 4)', 65, 45, 5], ['PS5 Digital (PlayStation 5)', 210, 90, 20], ['PS5 Disc (PlayStation 5)', 250, 120, 30],
    ['Xbox Original', 60, 30, 10], ['Xbox 360 Fat – HDMI', 40, 15, 5], ['Xbox 360 Fat – Non-HDMI', 15, 10, 5],
    ['Xbox 360 Slim / E', 45, 20, 5], ['Xbox One', 25, 10, 5], ['Xbox One S', 65, 35, 5], ['Xbox One X', 75, 45, 5],
    ['Xbox Series S', 160, 100, 30], ['Xbox Series X', 225, 160, 40],
    ['NES Top Loader (Nintendo)', 70, 50, 5], ['NES (Nintendo Entertainment System)', 40, 20, 5],
    ['SNES Jr. (Super Nintendo)', 50, 30, 5], ['SNES (Super Nintendo)', 40, 20, 5], ['N64 (Nintendo 64)', 30, 15, 5],
    ['GameCube', 65, 40, 5], ['Wii – GameCube Compatible', 60, 20, 5], ['Wii – Non-GameCube', 50, 15, 5], ['Wii Mini', 50, 15, 5],
    ['Wii U (GamePad + System)', 75, 25, 5], ['Nintendo Switch', 75, 20, 5], ['Nintendo Switch OLED', 100, 30, 10],
    ['Nintendo Switch 2', 260, 60, 30], ['Nintendo Virtual Boy', 175, 30, 10],
    ['Sega Genesis', 25, 10, 5], ['Sega Dreamcast', 60, 30, 5], ['Sega Saturn', 80, 50, 5], ['Sega CD Model 1', 140, 120, 20],
    ['Sega CD Model 2', 70, 50, 10], ['Sega 32X', 70, 50, 5], ['Sega Master System 1', 40, 20, 5], ['Sega Master System 2', 50, 30, 5],
    ['Atari 2600', 30, 10, 5], ['Atari 5200', 50, 10, 5], ['Atari 7800', 50, 10, 5], ['Atari Jaguar', 180, 140, 5],
    ['ColecoVision', 50, 10, 5], ['Intellivision', 50, 40, 5], ['TurboGrafx-16', 130, 40, 5], ['Vectrex', 225, 100, 25],
  ],
  handheld: [
    ['PS Portal (PlayStation)', 65, 50, 5], ['PSP (PlayStation Portable)', 50, 35, 5], ['PS Vita (PlayStation Vita)', 80, 65, 5],
    ['Nintendo Switch Lite', 60, 40, 5], ['Game Boy Original (DMG)', 30, 30, 5], ['Game Boy Pocket', 30, 30, 5],
    ['Game Boy Color (GBC)', 40, 40, 5], ['Game Boy Advance (GBA)', 40, 40, 5], ['Game Boy Advance SP (GBA SP)', 50, 35, 5],
    ['Game Boy Micro', 75, 70, 5], ['Nintendo DS', 40, 25, 5], ['Nintendo DS Lite', 40, 25, 5], ['Nintendo DSi', 30, 15, 5],
    ['Nintendo DSi XL', 50, 35, 5], ['Nintendo 2DS', 60, 45, 5], ['Nintendo 2DS XL', 70, 55, 5], ['Nintendo 3DS', 100, 85, 5],
    ['Nintendo 3DS XL', 130, 115, 5], ['New Nintendo 2DS XL', 100, 85, 5], ['New Nintendo 3DS', 140, 125, 5],
    ['New Nintendo 3DS XL', 150, 135, 5], ['Sega Nomad', 125, 75, 5], ['Sega Game Gear', 25, 25, 5], ['Atari Lynx / Lynx 2', 80, 80, 5],
  ],
  accessory: [
    ['PS5 Controller (DualSense)', 20, 2], ['PS4 Controller (DualShock 4)', 15, 2], ['PS3 Controller (DualShock 3)', 15, 2],
    ['PS2 Wired Controller (DualShock 2)', 15, 1], ['PS1 Standard Wired Controller', 5, 1], ['PS1 DualShock Wired Controller', 10, 1],
    ['Xbox Series Controller', 20, 2], ['Xbox Elite Series 2 Controller', 25, 3], ['Xbox Elite Series 1 Controller', 20, 2],
    ['Xbox One Wireless Controller', 15, 2], ['Xbox 360 Wireless Controller', 15, 1], ['Xbox Original Controller (OG)', 10, 1],
    ['GameCube Controller (GC)', 20, 1], ['GameCube WaveBird Controller w/ Dongle', 40, 1], ['Switch 2 Pro Controller', 35, 4],
    ['Switch Pro Controller', 15, 2], ['Switch 2 Joy-Con (1)', 20, 2], ['Switch Joy-Con (1)', 10, 2],
    ['Switch GameCube Controller', 35, 5], ['Wii Remote', 10, 2], ['Wii Remote Motion Plus (M+)', 15, 2],
    ['Wii Motion Plus Adapter (M+)', 5, 1], ['Wii Nunchuk', 5, 0], ['Wii Classic Controller', 10, 1], ['Wii U Pro Controller', 5, 1],
    ['N64 Controller', 10, 1], ['SNES Controller', 5, 1], ['NES Controller', 3, 0], ['NES Zapper', 3, 1],
    ['Dreamcast Controller', 20, 1], ['Saturn Controller', 20, 1], ['Genesis 3-Button Controller', 3, 0],
    ['Genesis 6-Button Controller', 4, 1], ['Atari Joystick', 5, 1], ['TurboGrafx-16 Turbo Pad', 10, 1], ['PC Engine Controller', 10, 1],
    ['GameCube Memory Card', 5, 0], ['GameCube Memory Card (3rd Party)', 5, 0], ['N64 Memory Card (Controller Pak)', 5, 0],
    ['N64 Memory Card (3rd Party)', 5, 0], ['PS1 Memory Card', 5, 0], ['PS1 Memory Card (3rd Party)', 5, 0],
    ['PS2 Memory Card', 5, 0], ['PS2 Memory Card (3rd Party)', 5, 0], ['PSP Memory Card / Stick', 5, 0],
    ['PS Vita Memory Card', 5, 0], ['Xbox Memory Unit', 5, 0], ['Dreamcast Memory Card', 5, 0], ['Dreamcast VMU', 15, 1],
    ['N64 Rumble Pak', 5, 0], ['N64 Expansion Pak', 20, 2], ['N64 Transfer Pak', 5, 1], ['Super Game Boy', 10, 1],
    ['Game Boy Player (GameCube)', 15, 0],
    // Standard-color Joy-Cons, named exactly as PriceCharting lists them so scans match (see hardwareMatch).
    // One entry covers PriceCharting's [Left]/[Right] and PAL versions. Singles $10 / pairs $20; Switch 2
    // singles $20 / pairs $40. Special editions (Zelda, Pikachu & Eevee, etc.) stay on PriceCharting pricing.
    ['Joy-Con Neon Blue', 10, 2], ['Joy-Con Neon Red', 10, 2], ['Joy-Con Neon Green', 10, 2], ['Joy-Con Neon Yellow', 10, 2],
    ['Joy-Con Gray', 10, 2], ['Joy-Con Grey', 10, 2], ['Joy-Con Red', 10, 2], ['Joy-Con Pink', 10, 2], ['Joy-Con Pastel Pink', 10, 2],
    ['Joy-Con Neon Red & Neon Blue', 20, 4], ['Joy-Con Neon Pink & Neon Green', 20, 4], ['Joy-Con Neon Green & Neon Pink', 20, 4],
    ['Joy-Con Neon Purple & Neon Orange', 20, 4], ['Joy-Con Blue & Yellow', 20, 4],
    ['Joy-Con Pastel Pink & Pastel Yellow', 20, 4], ['Joy-Con Pastel Purple & Pastel Green', 20, 4],
    ['Joy Con 2 Light Blue', 20, 2], ['Joy Con 2 Light Red', 20, 2], ['Joy Con 2 Light Blue & Light Red', 40, 4],
    ['Nintendo Switch 2 Joy-Con 2 Light Purple / Light Green', 40, 4], ['Nintendo Switch 2 Joy Cons', 40, 4],
  ],
};

// Fake sample products used until an API token is saved (same shape as the PriceCharting API).
const DEMO_PRODUCTS = [
  { id: 'demo-1', 'product-name': 'Super Mario 64', 'console-name': 'Nintendo 64', upc: '045496870010', genre: 'Platformer', 'sales-volume': 6709, 'gamestop-trade-price': 1540, 'gamestop-price': 5499, 'loose-price': 3150, 'cib-price': 8900, 'new-price': 52000, 'retail-loose-buy': 1900, 'retail-cib-buy': 5300, 'retail-new-buy': 31000 },
  { id: 'demo-2', 'product-name': 'Zelda Ocarina of Time', 'console-name': 'Nintendo 64', upc: '045496870027', genre: 'Action & Adventure', 'loose-price': 3800, 'cib-price': 11500, 'new-price': 61000, 'retail-loose-buy': 2300, 'retail-cib-buy': 6900, 'retail-new-buy': 36500 },
  { id: 'demo-3', 'product-name': 'Pokemon Emerald', 'console-name': 'GameBoy Advance', upc: '045496736897', genre: 'RPG', 'loose-price': 11000, 'cib-price': 29500, 'new-price': 98000, 'retail-loose-buy': 6600, 'retail-cib-buy': 17700, 'retail-new-buy': 58800 },
  { id: 'demo-4', 'product-name': 'Halo 3', 'console-name': 'Xbox 360', upc: '882224445508', genre: 'FPS', 'loose-price': 450, 'cib-price': 800, 'new-price': 2600, 'retail-loose-buy': 200, 'retail-cib-buy': 450, 'retail-new-buy': 1500 },
  { id: 'demo-5', 'product-name': 'Grand Theft Auto V', 'console-name': 'Playstation 4', upc: '710425474506', genre: 'Action & Adventure', 'loose-price': 1100, 'cib-price': 1400, 'new-price': 2400, 'retail-loose-buy': 600, 'retail-cib-buy': 800, 'retail-new-buy': 1400 },
  { id: 'demo-6', 'product-name': 'Mario Kart 8 Deluxe', 'console-name': 'Nintendo Switch', upc: '045496590420', genre: 'Racing', 'loose-price': 3100, 'cib-price': 3500, 'new-price': 4600, 'retail-loose-buy': 1900, 'retail-cib-buy': 2100, 'retail-new-buy': 2800 },
  { id: 'demo-7', 'product-name': 'Madden NFL 08', 'console-name': 'Playstation 2', upc: '014633154765', genre: 'Football', 'loose-price': 150, 'cib-price': 250, 'new-price': 1200, 'retail-loose-buy': 50, 'retail-cib-buy': 100, 'retail-new-buy': 700 },
  { id: 'demo-8', 'product-name': 'Wii Sports', 'console-name': 'Wii', upc: '045496901134', genre: 'Sports', 'loose-price': 500, 'cib-price': 900, 'new-price': 3500, 'retail-loose-buy': 250, 'retail-cib-buy': 500, 'retail-new-buy': 2100 },
  { id: 'demo-9', 'product-name': 'Kingdom Hearts', 'console-name': 'Playstation 2', upc: '662248900971', genre: 'RPG', 'loose-price': 900, 'cib-price': 1600, 'new-price': 6500 },
  { id: 'demo-10', 'product-name': 'God of War', 'console-name': 'Playstation 2', upc: '711719735728', genre: 'Action & Adventure', 'loose-price': 1450, 'cib-price': 2100, 'new-price': 9000, 'retail-loose-buy': 800, 'retail-cib-buy': 1200, 'retail-new-buy': 5400 },
  { id: 'demo-11', 'product-name': 'Kinect Adventures', 'console-name': 'Xbox 360', upc: '885370201915', genre: 'Party', 'loose-price': 300, 'cib-price': 500, 'new-price': 1500, 'retail-loose-buy': 100, 'retail-cib-buy': 250, 'retail-new-buy': 900 },
  { id: 'demo-12', 'product-name': 'Anthem', 'console-name': 'Playstation 4', upc: '014633736977', genre: 'Action & Adventure', 'loose-price': 250, 'cib-price': 350, 'new-price': 900, 'retail-loose-buy': 100, 'retail-cib-buy': 150, 'retail-new-buy': 500 },
  { id: 'demo-13', 'product-name': 'Super Mario 64 [Not for Resale]', 'console-name': 'Nintendo 64', upc: '045496870034', genre: 'Platformer', 'sales-volume': 14, 'loose-price': 17235, 'cib-price': 45000, 'new-price': 120000, 'retail-loose-buy': 9000, 'retail-cib-buy': 25000, 'retail-new-buy': 70000 },
];

/* ================================================================== helpers */

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
const clone = (o) => JSON.parse(JSON.stringify(o));
const money = (c) => (c == null ? '—' : (c / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' }));
const plain = (c) => (c == null ? '' : (c / 100).toFixed(2));
const pctText = (n) => Number(Number(n).toFixed(4)); // 66.666… -> 66.6667 for display
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const lines = (text) => String(text || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);

// Dollars text -> cents. Empty -> null, garbage -> NaN.
function parseMoney(str) {
  const s = String(str ?? '').replace(/[$,\s]/g, '');
  if (s === '') return null;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : NaN;
}

// Title matching: lowercase, no accents or punctuation. baseTitle also drops [edition] / (variant) text.
const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
const baseTitle = (s) => norm(String(s || '').replace(/\[[^\]]*\]|\([^)]*\)/g, ' '));
const hasPhrase = (text, phrase) => { const p = norm(phrase); return !!p && ` ${text} `.includes(` ${p} `); };

const store = {
  get(key, fallback) {
    try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; } catch { return fallback; }
  },
  set(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch { /* storage unavailable - trade just won't survive a refresh */ }
  },
};

function mergeSettings(saved) {
  const s = clone(DEFAULT_SETTINGS);
  if (!saved || typeof saved !== 'object') return s;
  for (const k of ['defaultCondition', 'roundMode', 'roundStep', 'lowValue', 'slowSalesPerYear', 'partsPctOfLoose', 'thirdPartyPct', 'boxedStepPct', 'shopName', 'quoteFooter']) {
    if (saved[k] !== undefined) s[k] = saved[k];
  }
  // Retire the blanket ID notice while preserving custom shop footers.
  if (s.quoteFooter === 'Offer valid today only and subject to inspection. A valid photo ID is required for any console or handheld with a serial number.') {
    s.quoteFooter = DEFAULT_SETTINGS.quoteFooter;
  }
  if (saved.flatItems && typeof saved.flatItems === 'object') Object.assign(s.flatItems, saved.flatItems);
  if (saved.cases && typeof saved.cases === 'object') Object.assign(s.cases, saved.cases);
  if (Array.isArray(saved.floorPremiums)) s.floorPremiums = saved.floorPremiums;
  if (saved.version >= 2) { // version 1 saves used a different percentage format - keep the new defaults
    for (const cat of Object.keys(s.rules)) Object.assign(s.rules[cat], saved.rules?.[cat] || {});
    if (Array.isArray(saved.deductions)) s.deductions = saved.deductions;
    Object.assign(s.guide, saved.guide || {});
  }
  // Version 3: game cash changed from half of the PriceCharting price to the price ÷ 1.5.
  const game = s.rules.game;
  if (saved.version < 3 && game.cashPct === 50) game.cashPct = V3_GAME_CASH_PCT;
  // Version 4: games follow the buying guide's 105% store credit unless a manager set custom numbers.
  if (saved.version < 4 && game.creditPct === 100 && Math.abs(game.cashPct - V3_GAME_CASH_PCT) < 0.001) {
    Object.assign(game, { cashPct: GAME_CASH_PCT, creditPct: GAME_CREDIT_PCT });
  }
  // Version 5: game cash changed from 70% of the store credit (73.5%) to 70% of PriceCharting.
  if (saved.version < 5 && game.creditPct === GAME_CREDIT_PCT && Math.abs(game.cashPct - V4_GAME_CASH_PCT) < 0.001) {
    game.cashPct = GAME_CASH_PCT;
  }
  // Version 6: new "Modded" hardware deduction ($60) joins saved deduction lists.
  if (saved.version < 6 && !s.deductions.some((d) => d.id === 'modded')) {
    s.deductions.push(clone(DEFAULT_SETTINGS.deductions.find((d) => d.id === 'modded')));
  }
  // Versions 7-8: per-system Pokemon premiums + Conker (v7), then per-game lines (v8), replace an untouched
  // earlier default list (v6: Pokemon = 10; v7: the first 7 lines of today's list).
  const premiumKey = (list) => JSON.stringify(list.map((p) => [p.phrase, p.system || '', Number(p.pct)]));
  // (The v7 list had Conker at 15, as it shipped.)
  const v7List = DEFAULT_SETTINGS.floorPremiums.slice(0, 7).map((p) => (/conker/i.test(p.phrase) ? { ...p, pct: 15 } : p));
  const oldDefaults = [[{ phrase: 'Pokemon', pct: 10 }], v7List].map(premiumKey);
  if (saved.version < 8 && oldDefaults.includes(premiumKey(s.floorPremiums))) {
    s.floorPremiums = clone(DEFAULT_SETTINGS.floorPremiums);
  }
  // Version 10: Conker's premium 15% -> 10% (owner's $275), unless a manager had already changed it.
  if (saved.version < 10) {
    for (const p of s.floorPremiums) if (norm(p.phrase) === 'conker s bad fur day' && !p.system && Number(p.pct) === 15) p.pct = 10;
  }
  // Version 11: outlier detection makes the old Killzone -45% default redundant (owner, Oct 17).
  // Retire it from older saved settings; preserve other rules and deliberately changed percentages.
  if ((Number(saved.version) || 0) < 11) {
    s.floorPremiums = s.floorPremiums.filter((p) => !(norm(p.phrase) === 'killzone shadow fall'
      && norm(p.system) === 'playstation 4' && Number(p.pct) === -45));
  }
  // Version 12: replace only the entire untouched legacy list with the exact-console register.
  // A customized list is independent shop policy and must never be silently discarded.
  if ((Number(saved.version) || 0) < 12 && globalThis.P2WDeadGames) {
    s.guide.deadGames = globalThis.P2WDeadGames.migrateLegacy(s.guide.deadGames);
  }
  // An incomplete offline update must not mark the legacy policy as already migrated.
  if ((Number(saved.version) || 0) < 12 && !globalThis.P2WDeadGames) s.version = 11;
  return s;
}

let toastTimer;
function toast(msg, kind = 'info') {
  const t = $('#toast');
  t.textContent = msg;
  t.className = `show ${kind}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.className = ''; }, kind === 'error' ? 6000 : 2500);
}

/* ================================================================== state */

let settings = clone(DEFAULT_SETTINGS);
let hardware = [];
let tokenSet = false;
// The shop's Amazon SP-API keys are saved on the server (Settings), and whether they're the sandbox app's.
let amazonSet = false;
let floorAiSet = false;
// A temporary rate limit still gets normal recovery. Only known API
// billing errors defer further unverified photos on the current scan.
function floorAiBudgetError(err) {
  if (err?.status !== 429) return false;
  if (err.message === 'API credits exhausted.') return 'API credits exhausted';
  if (err.message === 'API billing or usage limit reached.') return 'API billing or usage limit reached';
  return false;
}
const floorPhotoBudgetHit = cur => Object.values(cur?.ebayChecks?.results || {}).find(v => v?.photoLimit)?.photoLimit;
function floorAiBudgetHit(cur) {
  return floorPhotoBudgetHit(cur) || floorPhotoBudgetHit(cur.standardGame)
    || cur.directEbay?.shortSearch?.apiLimit || cur.aiReviews?.[floorAiScope(cur, floorQuickPricing(cur))]?.apiLimit
    || cur.amazon?.apiLimit || cur.amazon?.standard?.apiLimit || cur.amazon?.cibComparison?.apiLimit;
}
function floorScanAiLimit(cur) {
  return floorAiBudgetHit(cur) || (floorNeedsCibFloor(cur) && floorAiBudgetHit(floorCibCur(cur)));
}
function floorAiBadges(cur, b) {
  const problem = floorScanAiLimit(cur);
  if (problem) return '<span class="badge warn">' + esc(problem) + ' · ' + (b.aiReviewed ? 'some titles checked' : 'checks incomplete') + '</span>';
  if (b.aiUnavailable) return '<span class="badge warn">' + (b.aiReviewed ? 'AI checked some titles · review incomplete' : 'AI unavailable · store rules used') + '</span>';
  return b.aiReviewed ? '<span class="badge info">AI checked listing titles</span>' : '';
}
let floorAiKeySaved = false;
let floorAiSaving = false;
let floorAiVersion = 0;

function renderFloorAiSetting() {
  const toggle = $('#floorAiToggle');
  toggle.checked = floorAiSet;
  toggle.disabled = floorAiSaving || !floorAiKeySaved;
  $('#floorAiSave').disabled = floorAiSaving;
  $('#floorAiStatus').textContent = !floorAiKeySaved ? 'Save a key to turn on AI pricing.'
    : floorAiSet ? 'On · Key saved' : 'Off · Key saved';
}

async function showFloorAiUsage() {
  const el = $('#floorAiUsage');
  if (!el || !auth.enabled || !isManager() || $('#floorAiPanel').hidden) return;
  el.textContent = 'Checking request count… ';
  try {
    const usage = await api('floor/ai-usage');
    if (!Number.isSafeInteger(usage.calls) || usage.calls < 0) throw new Error();
    el.textContent = usage.calls.toLocaleString('en-US') + ' AI requests across all registers since midnight UTC. No daily cutoff. ';
  } catch {
    el.textContent = 'Request count unavailable. ';
  }
}

async function configureFloorAi(body) {
  if (floorAiSaving) return;
  const field = $('#floorAiKey'), status = $('#floorAiStatus');
  floorAiSaving = true;
  floorAiVersion++;
  $('#floorAiToggle').disabled = $('#floorAiSave').disabled = true;
  let error;
  try {
    const result = await api('floor/ai-key', { method: 'PUT', body });
    if ('key' in body) field.value = '';
    const changed = floorAiSet !== result.enabled;
    floorAiSet = result.enabled;
    floorAiKeySaved = result.keySaved;
    if (changed && floorCur?.amazon && amazonSet && !floorQuickPricing(floorCur)) void loadFloorAmazon();
    else if (floorCur) renderFloorPricer();
  } catch (err) { error = err.message; }
  finally {
    floorAiSaving = false;
    floorAiVersion++;
    renderFloorAiSetting();
    if (error) status.textContent = error;
  }
}

// Open registers learn about a manager's change on their next scan, without
// holding up the ordinary recommendation. The server gates every AI request.
async function syncFloorAiOnScan(cur) {
  if (!auth.enabled || floorAiSaving) return;
  const version = floorAiVersion;
  try {
    const status = await api('status');
    if (floorCur !== cur || version !== floorAiVersion || !status.role) return;
    const changed = floorAiSet !== !!status.floorAiSet;
    floorAiSet = !!status.floorAiSet;
    floorAiKeySaved = !!status.floorAiKeySaved;
    renderFloorAiSetting();
    if (changed && cur.amazon && amazonSet && !floorQuickPricing(cur)) void loadFloorAmazon();
    else if (changed) renderFloorPricer();
  } catch { /* Continue with the current store price when offline. */ }
}
let amazonSandbox = false;
let hwDirty = false;
let currentView = 'trade';
// auth.enabled is true on the website (api.php), false on the shop PC's local server.
const auth = { enabled: false, role: null, mode: 'login' };
const isManager = () => auth.role === 'manager';
const trade = store.get('p2w-trade', null) || { customer: '', staff: '', lines: [] };
trade.lines = trade.lines.filter((l) => !l.pending); // drop lookups interrupted by a reload
// Split payouts used to be cash-only ({ cash }); now staff type either part ({ by, amount }).
if (trade.split && !trade.split.by) trade.split = { by: 'cash', amount: trade.split.cash ?? null };

/* ================================================================== server + PriceCharting */

// Both servers answer at api.php?route=... (the local PowerShell server maps it too).
async function api(route, { method = 'GET', body, params, signal, keepalive = false } = {}) {
  const query = new URLSearchParams({ route, ...params });
  let res;
  try {
    res = await fetch(`api.php?${query}`, {
      method, keepalive,
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    });
  } catch {
    throw Object.assign(new Error(auth.enabled
      ? 'Cannot reach the website. Check the internet connection.'
      : 'Cannot reach the calculator server. Is the "Start Trade-In Calculator" window still open?'), { networkError:true });
  }
  let data = null;
  try { data = await res.json(); } catch { /* non-JSON body */ }
  if (res.status === 401 && auth.enabled && route !== 'login') {
    auth.role = null;
    showAuth('login');
    throw new Error('Your login expired. Please log in again.');
  }
  if (!res.ok || data?.status === 'error') {
    throw Object.assign(new Error(data?.['error-message'] || `Request failed (HTTP ${res.status})`), { status: res.status, data });
  }
  return data;
}

// Share overlapping catalog reads and short-lived results, without sharing mutable
// product objects. This also reuses the search that staff just selected a game from.
const pcReadCache = new Map();
async function pcReadRequest(route, params) {
  if (!['pc/product', 'pc/products', 'pc/sales'].includes(route)) return api(route, { params });
  const key = JSON.stringify([route, Object.entries(params || {}).sort().map(([k, v]) =>
    [k, k === 'q' ? String(v).trim().toLowerCase().replace(/\s+/g, ' ') : String(v)])]);
  let entry = pcReadCache.get(key);
  if (!entry || entry.expires <= Date.now()) {
    entry = { expires: Infinity };
    entry.promise = api(route, { params }).then(data => {
      if (route === 'pc/sales' && (data?.salesPageUnconfirmed || !data?.sales
        || !['loose','cib','new'].some(c => Array.isArray(data.sales[c])))) {
        throw new Error('PriceCharting sold tables could not be confirmed.');
      }
      entry.expires = Date.now() + 5 * 60 * 1000;
      return data;
    }).catch(err => {
      if (pcReadCache.get(key) === entry) pcReadCache.delete(key);
      throw err;
    });
    pcReadCache.set(key, entry);
    if (pcReadCache.size > 500) pcReadCache.delete(pcReadCache.keys().next().value);
  }
  return JSON.parse(JSON.stringify(await entry.promise));
}

const Demo = {
  async byUpc(upc) {
    await delay(350);
    const p = DEMO_PRODUCTS.find((d) => d.upc === upc);
    if (!p) throw new Error('No product matches that UPC (demo data).');
    return p;
  },
  async byId(id) { await delay(350); return DEMO_PRODUCTS.find((d) => d.id === id); },
  async search(q) {
    await delay(350);
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return DEMO_PRODUCTS.filter((p) => words.every((w) => `${p['product-name']} ${p['console-name']}`.toLowerCase().includes(w)));
  },
};

const PC = {
  async byUpc(upc) {
    if (!tokenSet) return Demo.byUpc(upc);
    const d = await pcReadRequest('pc/product', { upc });
    if (!d?.id) throw new Error('No PriceCharting product matches that UPC.');
    return d;
  },
  async byId(id) {
    if (!tokenSet) return Demo.byId(id);
    return pcReadRequest('pc/product', { id });
  },
  async search(q) {
    if (!tokenSet) return Demo.search(q);
    const d = await pcReadRequest('pc/products', { q });
    return d?.products || [];
  },
};

// PriceCharting redirects /game/<product id> to that product's page.
const pcUrl = (id) => `https://www.pricecharting.com/game/${encodeURIComponent(id)}`;
function pcLink(id, text, cls = '') {
  const c = cls ? ` class="${cls}"` : '';
  if (!/^\d+$/.test(id || '')) return `<span${c}>${esc(text)}</span>`; // demo items have no real page
  return `<a${c} href="${esc(pcUrl(id))}" target="_blank" rel="noopener noreferrer" title="Open on PriceCharting">${esc(text)}</a>`;
}

function slimProduct(p) {
  const prices = {};
  for (const k of [...PRICE_KEYS, BOX_KEY, MANUAL_KEY]) if (p[k] != null && p[k] !== '') prices[k] = Number(p[k]);
  const positive = (v) => (Number(v) > 0 ? Number(v) : null); // PriceCharting uses 0 for "GameStop doesn't carry it"
  return {
    id: String(p.id), name: p['product-name'] || 'Unknown item', platform: p['console-name'] || '',
    upc: p.upc || '', genre: p.genre || '', prices,
    salesVolume: p['sales-volume'] != null && p['sales-volume'] !== '' ? Number(p['sales-volume']) : null, // units sold per year
    gamestop: { trade: positive(p['gamestop-trade-price']), sell: positive(p['gamestop-price']) }, // trade = GameStop's cash offer
  };
}

// Standalone toys-to-life readers are hardware, even when cataloged under a disc console.
// Keep starter/game bundles and the actual software out of this classification.
function toyPortalAccessory(name) {
  const n = norm(name);
  if (/\b(?:starter|bundle|game only|disc only|disk only|software only)\b/.test(n)
    || /\b(?:with|includes|including|and|plus) (?:the )?(?:game|disc|software)\b/.test(n)
    || /\b(?:game|disc|software) (?:with|and|plus)\b/.test(n)) return false;
  return /\bdisney infinity\b/.test(n) && /\b(?:portal|base)\b/.test(n)
    || /\bskylanders\b/.test(n) && /\bportal\b/.test(n)
    || /\b(?:portal of power|traptanium portal)\b/.test(n)
    || /\blego dimensions\b/.test(n) && /\b(?:toy pad|toypad|portal|base)\b/.test(n);
}

function guessCategory(name, genre = '') {
  const n = name.toLowerCase();
  if (flatItemMatch(name) || toyPortalAccessory(name)) return 'accessory';
  // Rhythm games first: "Rocksmith [With Cable]" and "Taiko … [Controller Bundle]" are games with their
  // instrument; "Rock Band Drum Kit" and "DJ Hero Turntable" are instruments.
  if (RHYTHM_RE.test(name) && !RHYTHM_CONSOLE_RE.test(name)) return rhythmKind(name) ? 'game' : 'accessory';
  if (/\b(controller|joy-?cons?|remote|nunchuk|memory card|adapter|cable|charger|headset|dock)\b/.test(n)) return 'accessory';
  if (PC_HANDHELD_RE.test(n)) {
    if (/\b(?:case|cover|protector|skin|stand|grip|replacement|repair|battery|shell)\b/.test(n)
      && !/\b(?:with|bundle|includes|including)\b/.test(n)) return 'accessory';
    return 'handheld';
  }
  // Catalog handheld names often omit "system", including special editions.
  // Check accessory-only products before accepting the model name.
  if (/^(?:new )?(?:nintendo )?(?:new )?[23]ds\b/.test(n)) {
    if (/\b(?:case|cover|protector|skin|stand|grip|replacement|battery|shell|stylus|screen|housing)\b/.test(n)
      && !/\b(?:with|bundle|includes|including)\b/.test(n)) return 'accessory';
    return 'handheld';
  }
  if (/\b(console|system)\b/.test(n) || /^(?:systems?|consoles?)$/i.test(genre)) {
    return /game ?boy|\bds\b|\b[23]ds\b|\bdsi\b|psp|vita|game gear|switch lite/.test(n) ? 'handheld' : 'console';
  }
  return /pok[eé]mon/.test(n) ? 'pokemon' : 'game';
}

// Rhythm games played with an instrument (guitar, drums, turntable, bongos, maracas, dance mat). PriceCharting
// lists the disc and each instrument bundle as separate products ("Guitar Hero World Tour" vs "Guitar Hero
// World Tour [Band Kit]"), so the tool labels which is which. Its Loose price for a bundle is unreliable: it
// often holds disc-only sales (World Tour [Band Kit], Oct 2026: loose $5.45, CIB $361).
// (Longer titles first, so "Taiko Drum Master" is a title, not a drum.)
const RHYTHM_RE = /\b(guitar hero|rock band|band hero|dj hero|rock revolution|power gig|rocksmith|donkey konga|samba de amigo|taiko drum master|taiko no tatsujin|taiko|drum 'n' fun|drum session|drum ?mania|guitar ?freaks|beatmania|dance dance revolution)\b/i;
const RHYTHM_ALL_RE = new RegExp(RHYTHM_RE.source, 'gi');
// The bracketed edition of an instrument bundle: [Bundle], [Guitar Bundle], [Guitar Kit], [Band Kit],
// [Superbundle], [Complete Band Pack], [Dual Guitar], [With Guitar Grip], Rocksmith [With Cable], Rock Band's
// [Special Edition]… ("[Fan Pack]" and "[Not For Resale]" aren't.)
const INSTRUMENT_BUNDLE_RE = /\[[^\]]*\b(bundles?|superbundle|kit|band|guitars?|drums?|turntable|controller|mat|pad|bongos?|maracas|instruments?|cable|grip|special edition)\b[^\]]*\]/i;
// Unbracketed bundles: "Rock Band 2 Bundle", "Band Hero Superbundle", "Donkey Konga w/ Bongos", "DDR Ultramix w/ Pad".
const INSTRUMENT_WITH_RE = /\b(super ?)?bundles?\b|\b(w\/|with)\s+(\w+\s+)?(bongos?|guitars?|drums?|turntables?|cable|pad|mat|grip|controllers?)\b/i;
// "(Game Only)", "[Game Only]", "[No Cable]": the disc, even when the base product is a bundle.
const RHYTHM_DISC_ONLY_RE = /\b(game|disc|disk|software) only\b|\[no [^\]]*\]/i;
// "[Guitar Only]": the instrument without the game.
const INSTRUMENT_ONLY_RE = /\b(guitars?|drums?|controllers?|turntables?) only\b/i;
// Words that make a rhythm-game product an instrument or accessory on its own ("Rock Band Drum Kit", "DJ Hero
// Turntable", "Rock Band 4 Pro Cymbals", "Rocksmith Real Tone Cable", "Guitar Hero Live Dongle").
const INSTRUMENT_WORD_RE = /\b(controllers?|guitars?|bass|drums?|drum (kit|set)|cymbals?|turntables?|keyboard|keytar|microphones?|bongos?|maracas|dance (pad|mat)s?|cable|adapter|dongle|memory card|stage kit|ottoman|pedals?|grip|stratocaster|telecaster|les paul|jaguar|mustang)\b/i;
// A console or handheld bundled with a rhythm game ("Nintendo DS Lite [Guitar Hero Limited Edition Pack]").
const RHYTHM_CONSOLE_RE = /\b(console|system)\b|^(nintendo )?(ds ?lite|dsi|[23]ds)\b|^psp\b|^ps ?vita\b/i;

// 'bundle' (the game with its instruments), 'disc' (the game alone), or null (not an instrument rhythm game,
// an instrument or accessory sold by itself, or a console bundle). Checked against ~340 real PriceCharting
// names (Oct 2026).
function rhythmKind(name) {
  const n = String(name || '');
  if (!RHYTHM_RE.test(n) || RHYTHM_CONSOLE_RE.test(n) || INSTRUMENT_ONLY_RE.test(n)) return null;
  if (RHYTHM_DISC_ONLY_RE.test(n)) return 'disc';
  if (INSTRUMENT_BUNDLE_RE.test(n) || INSTRUMENT_WITH_RE.test(n)) return 'bundle';
  if (INSTRUMENT_WORD_RE.test(n.replace(RHYTHM_ALL_RE, ' ').replace(/\[[^\]]*\]/g, ' '))) return null;
  return 'disc';
}

// Rhythm-game discs: PriceCharting's CIB / New prices for a disc often come from instrument bundles sold under
// the disc's listing (Guitar Hero Live, Wii U, Oct 2026: loose $7.00, CIB $38.90, New $59.95; half its CIB
// sales were "Guitar And Game" bundles). So in trade-ins a disc's CIB value is capped at 2× its loose value and
// New at 3× (same price basis: retail buy or market). prices = PriceCharting fields (a product or line.prices).
const RHYTHM_DISC_CAP = { cib: 2, new: 3 };
function rhythmDiscCap(name, prices, basis, cond) {
  const mult = RHYTHM_DISC_CAP[cond];
  if (!mult || rhythmKind(name) !== 'disc') return null;
  const loose = Number(prices?.[PC_FIELDS[basis || 'retail-buy'].loose]);
  return loose > 0 ? Math.round(loose * mult) : null;
}

// A small label for search results and the pricer: which kind of rhythm-game product this is.
function rhythmTag(name) {
  const kind = rhythmKind(name);
  if (kind === 'disc') return ' <span class="badge info">Disc only</span>';
  if (kind === 'bundle') return ' <span class="badge guide">With instruments</span>';
  return '';
}

/* ================================================================== buying guide */

// Why a game counts as a low-value ("shitbox") game per the guide, or null.
function autoShitboxReason(line, g = settings.guide) {
  // A rhythm game bundled with its instruments isn't a cheap "needs an accessory" disc: it comes with it.
  if (rhythmKind(line.name) === 'bundle') return null;
  const text = norm(line.name);
  if (g.lowValueTitles.some((t) => hasPhrase(text, t))) return 'guide-list game';
  const acc = g.accessoryKeywords.find((k) => hasPhrase(text, k));
  if (acc) return `${acc} game`;
  const sportsGenre = /sport|football|basketball|baseball|hockey|golf|soccer/i.test(line.genre || '');
  const sportsName = g.sportsKeywords.some((k) => hasPhrase(text, k));
  const exception = g.sportsExceptions.some((t) => { const n = norm(t); return n && (text === n || text.startsWith(`${n} `)); });
  if ((sportsGenre || sportsName) && !exception) return 'sports game';
  return null;
}

function shitboxReason(line, g) {
  if (line.guideFlag === 'normal') return null;
  if (line.guideFlag === 'shitbox') return 'shitbox game';
  return autoShitboxReason(line, g);
}

// The shop's premium for a game on the shelf ({ phrase, system?, pct }), or null. The longest matching phrase
// wins; for the same phrase, a line naming the game's system beats one without (system = PriceCharting console).
// A negative pct lowers the price; 0 exempts the game from shorter lines.
// Only whole system labels are aliases. Leave the actual rule list intact.
function floorGbSystem(value) {
  const label = norm(value);
  return label.replace(/^(?:(pal|jp|asian english|asian|korean) )?(?:nintendo )?(game ?boy(?: advance| color)?|gb[ac]?)$/,
    (_, region, system) => (region ? region + ' ' : '') +
      (/advance|^gba$/.test(system) ? 'gameboy advance' : /color|^gbc$/.test(system) ? 'gameboy color' : 'gameboy'));
}
function floorGbGame(product) {
  const game = floorGbSystem(floorGamePlatform(product));
  return /^gameboy(?: color| advance)?$/.test(game) && !floorIsHardware(product) && !floorToyFamily(product) ? game : '';
}
function floorGbEvidence(value) {
  // A capacity such as 32 GB does not establish the original Game Boy.
  const label = norm(value).replace(/\b\d+ gb\b/g,' ');
  const signals = new Set();
  for (const m of label.matchAll(/\b(?:game ?boy(?: advance| color)?|gb(?: color)?|gba|gbc)\b/g)) {
    signals.add(floorGbSystem(m[0] === 'gb color' ? 'gbc' : m[0]));
  }
  return signals;
}
function floorGbCheck(value, system, product) {
  const title = String(value || '');
  const parts = title.split(/\b(?:works (?:on|with)|compatible with|playable on|plays on|for use with)\s+/i);
  // "Game Boy blue ... cart" can describe the cartridge under an
  // explicit GBC or GBA release. A second GB platform label still conflicts.
  const release = system !== 'gameboy' && floorGbEvidence(parts[0]).has(system)
    ? norm(parts[0]).replace(/\bgame ?boy (?=(?:blue|red|green|yellow|black|gray|grey|clear|gold|silver) (?:[a-z]+ )?(?:cart|cartridge)\b)/g,' ')
    : parts[0];
  // A labeled protector identifies packaging, not another cartridge.
  const identifiers = norm(release).replace(/\b(?:with|w) (?:a )?(?:nintendo )?(?:game ?boy(?: color| advance)?|gb[ac]?) (?:box|case) protector\b/g, ' ');
  const tags = floorGbEvidence(identifiers);
  const stem = norm(floorVariantName(product));
  const primary = (' '+norm(parts[0])+' ').replace(' '+stem+' ',' ');
  const foreign = FLOOR_PLATFORMS.some(re=>re.test(primary) && !re.test('gameboy gameboy advance gameboy color'));
  if (foreign) return {conflict:true};
  if ([...tags].some(tag=>tag!==system)) return {conflict:true};
  if (parts.length>1 && !tags.size && floorGbEvidence(parts.slice(1).join(' ')).size) return {conflict:true};
  // Strip an explicit compatibility note only after the release system.
  const cleaned=tags.has(system) ? title.replace(/\b(?:works (?:on|with)|compatible with|playable on|plays on|for use with)\s+(?:the\s+)?(?:nintendo\s+)?(?:game\s*boy(?:\s+(?:advance(?:\s+sp)?|color))?|gba(?:\s+sp)?|gbc|gb)\b(?=\s*(?:[.,)!-]*\s*(?:$|cib\b|complete\b|tested\b|cartridge only\b|loose\b)))/gi,' ') : title;
  if (parts.length>1 && cleaned===title && [...floorGbEvidence(parts.slice(1).join(' '))].some(tag=>tag!==system)) return {conflict:true};
  return {title:cleaned, confirmed:tags.has(system)};
}
function floorGbAmazon(candidate, product) {
  const system = floorGbGame(product);
  if (!system) return null;
  const signals = [candidate.title,...(Array.isArray(candidate.platforms)?candidate.platforms:[])].map(s=>floorGbCheck(s,system,product));
  return {conflict:signals.some(x=>x.conflict),confirmed:signals.some(x=>x.confirmed),title:signals[0].title};
}

function floorPricingRule(name, system = '', s = settings) {
  const text = norm(name);
  const sys = norm(system), gbSystem = floorGbSystem(system);
  const rank = (pr) => norm(pr.phrase).length * 2 + (pr.system ? 1 : 0);
  let best = null, byAlias = false;
  for (const pr of s.floorPremiums || []) {
    if (!hasPhrase(text, pr.phrase)) continue;
    const alias = !!pr.system && !hasPhrase(sys, pr.system);
    if (alias && !hasPhrase(gbSystem, floorGbSystem(pr.system))) continue;
    if (!best || rank(pr) > rank(best) || (rank(pr) === rank(best) && byAlias && !alias)) {
      best = pr;
      byAlias = alias;
    }
  }
  return best;
}
function floorPremium(name, system = '', s = settings) {
  const best = floorPricingRule(name, system, s);
  return best && best.pct !== 0 ? best : null;
}
// "Pokemon on GameBoy premium +25%" / "Pokemon Red on GameBoy discount −5%"
const premiumText = (pr) => `${pr.system ? `${pr.phrase} on ${pr.system}` : pr.phrase} ${pr.pct > 0 ? 'premium +' : 'discount −'}${pctText(Math.abs(pr.pct))}%`;

// Settings text <-> premiums: one "phrase = 10" or "phrase @ system = -5" per line (more than -100).
const premiumsText = (list) => (list || []).map((p) => `${p.phrase}${p.system ? ` @ ${p.system}` : ''} = ${pctText(p.pct)}`).join('\n');
function premiumsFromText(text) {
  return lines(text).map((l) => l.match(/^(.*?)\s*[=:]\s*([-−]?\d+(?:\.\d+)?)\s*%?$/)).filter((m) => m && m[1].trim())
    .map((m) => {
      const [phrase, system] = m[1].split('@').map((x) => x.trim());
      const pct = Number(m[2].replace('−', '-'));
      return system ? { phrase, system, pct } : { phrase, pct };
    })
    .filter((p) => p.phrase && p.pct > -100);
}

// The flat-price phrase (steering wheels etc.) an item's name contains, or undefined.
const flatItemMatch = (name, s = settings) => {
  const text = norm(name);
  return (s.flatItems?.keywords || []).find((k) => hasPhrase(text, k));
};

// Applies the flat-price items rule to any scanned/guide item, then the Game Buying Guide to a PriceCharting game line.
// Returns null (price normally), { dontBuy, note }, { flat, note } (fixed offer in cents), or { info, note }.
function guideCheck(line, s) {
  const flatKey = (line.source === 'pc' || line.source === 'hw') && flatItemMatch(line.name, s);
  if (flatKey) return { flat: s.flatItems.amount, note: `${flatKey} → ${money(s.flatItems.amount)}` };
  const g = s.guide;
  if (!g.enabled || line.source !== 'pc' || !isGameCat(line.category) || toyPortalAccessory(line.name)) return null;
  if (/\bpc games?\b/.test(norm(line.platform))) return { dontBuy: true, note: "PC game – we don't buy PC games" };
  const title = baseTitle(line.name);
  if (g.deadGames.some((t) => baseTitle(t) === title)) return { dontBuy: true, note: 'Manager title-wide override - do not buy' };
  const dead = deadGameMatch(line.name, line.platform);
  if (dead?.category === 'unplayable') return { dontBuy: true, note: `Confirmed unplayable on ${line.platform} - check Dead Games (${dead.reviewedAt})` };

  const reason = shitboxReason(line, g);
  const loose = line.prices?.['loose-price'];
  const component = isCaseLine(line) || isManualLine(line) || isCaseManualLine(line);
  // A manual/box must inherit its game's title policy. Use CIB for the $20
  // exception, not the component value or an undefined condition field.
  const condMarket = component ? line.prices?.[PC_FIELDS.market.cib]
    : tradeNoManual(line) ? tradeNoManualValue(line)?.value : line.prices?.[PC_FIELDS.market[line.condition]];
  // A loose rhythm-game bundle is the disc plus its instruments, not a disc-only game.
  const discOnly = line.condition === 'loose' && DISC_PLATFORM_RE.test(norm(line.platform)) && rhythmKind(line.name) !== 'bundle';

  // The guide's "outliers" (outlier: true) are divided by 5 when the disc needs resurfacing.
  if (discOnly) {
    if (loose > 2000) return reason ? { info: true, note: `${reason}, but over $20 – priced normally` } : null;
    if (reason) return { flat: 10, outlier: true, note: `Disc-only ${reason} → $0.10` };
    if (loose > 0 && loose < 1000) return { flat: 50, outlier: true, note: 'Disc-only under $10 → $0.50' };
    if (loose >= 1000) return { flat: 100, outlier: true, note: 'Disc-only $10–$20 → $1.00' };
    return null;
  }
  if (reason && line.condition !== 'loose') {
    if (condMarket > 2000) return { info: true, note: `${reason}, but over $20 – priced normally` };
    return { flat: 25, outlier: true, note: `${reason}${component ? ' component (CIB game rule)' : ' in box'} → $0.25` };
  }
  return null;
}

/* ================================================================== pricing */

const hwItem = (line) => hardware.find((h) => h.id === line.hwId);

const SHARED_CONSOLE_FAMILY = /\b(?:wii ?u|switch|(?:ps|play ?station) ?(?:[45]|portal)|xbox ?(?:one|series))\b/;

// Recognize only stock models. Keep edition text inside brackets and parentheses:
// a new themed release must keep its own CIB price even if its name omits "edition".
function standardTradeConsole(name, platform = '') {
  let model = norm(name);
  if (!model) return false;
  if (!SHARED_CONSOLE_FAMILY.test(model)) model = norm(`${platform} ${model}`);
  const key = consoleMarketKey(model.replace(/\bneon blue and neon red\b/g, 'neon blue and red'))
    .replace(/\bwiiu\b/, 'wii u').replace(/\bxbox(one|series)\b/, 'xbox $1')
    .replace(/\bplaystation([45])\b/g, 'playstation $1')
    .replace(/^(playstation [45])\b(.*?) \1$/, '$1$2')
    .replace(/^ps portal playstation$/, 'playstation portal');
  return /^wii u(?: gamepad| basic(?: set)?| deluxe(?: set)?| premium(?: pack)?)?$/.test(key)
    || /^switch(?: 2| lite(?: coral)?| oled(?: model)?(?: set)?| v[12])?$/.test(key)
    || /^playstation [45](?: slim| pro)?(?: disc| digital)?$/.test(key)
    || /^(?:ps|playstation) portal(?: remote player)?$/.test(key)
    || /^xbox one(?: [sx])?(?: all digital)?$/.test(key)
    || /^xbox series [sx](?: digital| robot| carbon)?$/.test(key);
}

// Only the payout uses the equivalent condition. Receipts and market comparisons keep CIB.
function offerCondition(line, condition = line.condition) {
  if (condition !== 'cib' || !['console', 'handheld'].includes(line.category)) return condition;
  if (!standardTradeConsole(line.name, line.platform) || (line.matchedFrom && !standardTradeConsole(line.matchedFrom, line.platform))) return condition;
  return line.source === 'pc' ? 'loose' : 'complete';
}

const pcPriceKey = (line, rule) => PC_FIELDS[rule.basis || 'retail-buy'][offerCondition(line)];

// Buying-guide names use short system names ("PS4 Controller"); PriceCharting spells systems out.
const SYSTEM_ALIASES = {
  playstation: 'ps1 psone', 'playstation 2': 'ps2', 'playstation 3': 'ps3', 'playstation 4': 'ps4', 'playstation 5': 'ps5',
  psp: 'playstation portable', 'playstation vita': 'ps vita', 'nintendo 64': 'n64', 'super nintendo': 'snes',
  nes: 'nintendo entertainment system', gamecube: 'gc', gameboy: 'game boy', 'gameboy color': 'game boy color gbc',
  'gameboy advance': 'game boy advance gba', 'nintendo switch': 'switch', 'nintendo switch 2': 'switch 2',
  xbox: 'xbox original og', 'xbox series x': 'xbox series',
};
const MATCH_FILLER = new Set(['the', 'of', 'and', 'edition', 'w', 'with']);
const matchWords = (s) => new Set(norm(s).split(' ').filter((w) => w && !MATCH_FILLER.has(w)));

// The regular buying-guide model behind a PriceCharting hardware item (e.g. a special edition):
// the same-type guide item whose name shares the most words with it (ties go to the lower Parts price).
// Numbers only count from the system name: "Splatoon 2" must not match "Switch 2 Pro Controller".
function regularModel(line) {
  const have = matchWords(`${line.platform} ${SYSTEM_ALIASES[norm(line.platform)] || ''}`);
  for (const w of matchWords(line.name)) if (!/^\d+$/.test(w)) have.add(w);
  let best = null;
  for (const h of hardware) {
    if (h.category !== line.category || h.parts == null || !h.name) continue;
    const want = matchWords(h.name);
    let shared = 0;
    for (const w of want) if (have.has(w)) shared += 1;
    const score = shared - (want.size - shared) / 2;
    if (shared >= 2 && (!best || score > best.score || (score === best.score && h.parts < best.hw.parts))) best = { hw: h, score };
  }
  return best?.hw || null;
}

// PriceCharting hardware on Parts: a % of the loose price, never below the regular model's guide Parts price.
function pcPartsPrice(line, s = settings) {
  const loose = line.prices?.['loose-price'];
  const pct = loose > 0 ? Math.round((loose * (Number(s.partsPctOfLoose) || 0)) / 100) : null;
  const regular = regularModel(line);
  if (pct == null && !regular) return null;
  return { price: Math.max(pct ?? 0, regular?.parts ?? 0), pct, regular };
}

// A guide controller bought CIB/New: compare credit values. Convert the guide's
// cash minimum to credit so CIB cash stays at least Working + boxedStepPct,
// and New at least that CIB + boxedStepPct.
function boxedPrice(prices, unit, category, condition, s = settings) {
  const rule = s.rules[category] || s.rules.other;
  const pc = (c) => { const v = prices?.[PC_FIELDS[rule.basis || 'retail-buy'][c]]; return v > 0 ? v : null; };
  if (category !== 'accessory' || unit == null) return pc(condition);
  const step = 1 + (Number(s.boxedStepPct) || 0) / 100;
  const cib = Math.max(pc('cib') ?? 0, Math.round(Math.round(unit * step) * 1.2));
  return condition === 'cib' ? cib : Math.max(pc('new') ?? 0, Math.round(cib * step));
}

// Case only: is this a first-party game's case? Staff's mark on the line wins over the settings list.
function caseFirstParty(line, s = settings) {
  if (line.firstParty === 'yes') return true;
  if (line.firstParty === 'no') return false;
  const text = norm(line.name);
  return (s.cases?.firstParty || []).some((k) => hasPhrase(text, k));
}
const isCaseLine = (line) => line.source === 'pc' && line.condition === CASE_ONLY;
// Packaging, not system age: PlayStation/Genesis/GameCube normally used plastic cases.
const cardboardGameBox = (line) => line.packaging ? line.packaging === 'cardboard'
  : /^(?:nes|super nintendo|nintendo 64|gameboy|gameboy color|gameboy advance|game boy|game boy color|game boy advance|virtual boy|game gear|atari 2600|atari 5200|atari 7800|atari lynx|atari jaguar|intellivision|colecovision|odyssey 2|sega 32x)$/.test(norm(line.platform).replace(/^(?:pal|jp) /, ''));
const valuedCase = (line, s = settings) => cardboardGameBox(line) || caseFirstParty(line, s);
// Compare independent market estimates, not the box directly with the whole
// game. The CIB-minus-Loose gap includes packaging/manuals; small differences
// are normal. Only a large relative AND dollar disparity needs staff review.
const CASE_VALUE_REVIEW_RATIO = 3;
const CASE_VALUE_REVIEW_GAP = 500;
function caseValueReview(line, s = settings) {
  if (!isCaseLine(line) || !valuedCase(line, s)) return null;
  const box = line.prices?.[BOX_KEY], cib = line.prices?.[PC_FIELDS.market.cib], loose = line.prices?.[PC_FIELDS.market.loose];
  if (![box, cib, loose].every(v => Number.isFinite(v) && v > 0)) return null;
  const difference = cib - loose, gap = Math.max(0, difference);
  return Math.max(box, gap) > Math.min(box, gap) * CASE_VALUE_REVIEW_RATIO
    && Math.abs(box - gap) >= CASE_VALUE_REVIEW_GAP
    ? `Review box value: PriceCharting box-only ${money(box)} versus CIB ${money(cib)} − Loose ${money(loose)} = ${money(difference)}; values are more than 3× and at least $5 apart${difference < 0 ? ' (negative difference compared as $0)' : ''}` : null;
}

// Component market values are estimates for this condition, not cash offers.
// Translate their share of CIB through the existing CIB buying basis/category rule.
function caseManualValue(line) {
  const cib = line.prices?.['cib-price'], loose = line.prices?.['loose-price'];
  return Number.isFinite(cib) && Number.isFinite(loose) && loose > 0 && cib > loose ? cib - loose : null;
}

function tradeNoManualValue(line) {
  const price = key => { const n = line.prices?.[key]; return Number.isFinite(n) && n > 0 ? n : null; };
  const loose = price('loose-price'), box = price(BOX_KEY), cib = price('cib-price'), manual = price(MANUAL_KEY);
  if (loose != null && box != null) {
    const sum = loose + box, value = cib != null ? Math.min(sum, cib) : sum;
    return { value, method: 'loose-plus-box', note: `Loose ${money(loose)} + box ${money(box)}${value < sum ? `, capped at CIB ${money(cib)}` : ''} = ${money(value)}` };
  }
  if (cib != null && manual != null && manual < cib) {
    return { value: cib - manual, method: 'cib-minus-manual', note: `CIB ${money(cib)} − manual ${money(manual)} = ${money(cib - manual)}` };
  }
  return null;
}

function autoBase(line, rule, s = settings) {
  if (line.source === 'bulk') return line.bulkTotal ?? null;
  if (isCaseManualLine(line)) {
    const gap = caseManualValue(line);
    if (gap == null || caseValueReview({ ...line, condition: CASE_ONLY, firstParty: 'yes' }, s)) return null;
    if (rule.basis === 'market') return gap;
    const cibBasis = line.prices?.[PC_FIELDS['retail-buy'].cib], cibMarket = line.prices?.[PC_FIELDS.market.cib];
    return Number.isFinite(cibBasis) && cibBasis > 0 ? Math.round(gap * Math.min(cibBasis, cibMarket) / cibMarket) : null;
  }
  if (isManualLine(line)) {
    const value = line.prices?.[MANUAL_KEY];
    return Number.isFinite(value) && value > 0 ? value : null;
  }
  if (tradeNoManual(line)) {
    const value = tradeNoManualValue(line)?.value;
    if (value == null) return null;
    if (rule.basis === 'market') return value;
    const cib = line.prices?.['cib-price'];
    const complete = autoBase({ ...line, manualMissing: false }, rule, s);
    return Number.isFinite(cib) && cib > 0 && complete != null
      ? Math.round(complete * Math.min(1, value / cib)) : null;
  }
  // A first-party case is valued like the game: the box's share of the CIB market price, applied to the game's own
  // buying basis (retail buy for games). PriceCharting's box-only price is a market price, and paid as-is it beat
  // the whole game (The Last Guardian, PS4, Oct 2026: box $6.40 vs CIB $16.44 market, but the CIB offer comes from
  // the much lower retail buy). Others are flat.
  if (isCaseLine(line)) {
    if (caseValueReview(line, s)) return null;
    const box = line.prices?.[BOX_KEY];
    if (!valuedCase(line, s) || !(box > 0)) return null;
    if ((rule.basis || 'retail-buy') === 'market') return box;
    const cibBasis = line.prices?.[PC_FIELDS['retail-buy'].cib];
    const cibMarket = line.prices?.[PC_FIELDS.market.cib];
    return cibBasis > 0 && cibMarket > 0 ? Math.round((box * Math.min(cibBasis, cibMarket)) / cibMarket) : null;
  }
  if (line.source === 'pc' && line.condition === 'parts') return pcPartsPrice(line, s)?.price ?? null;
  if (line.source === 'pc') {
    const v = line.prices?.[pcPriceKey(line, rule)];
    if (!(v > 0)) return null;
    const cap = rhythmDiscCap(line.name, line.prices, rule.basis, line.condition);
    return cap != null && v > cap ? cap : v;
  }
  if (line.source === 'hw') {
    const hw = lineHw(line);
    const condition = offerCondition(line);
    if (isPcCondition(condition)) return boxedPrice(line.prices, hw.unit, line.category, condition, s);
    if (condition === THIRD_PARTY) return hw.unit != null ? thirdPartyPrice(hw, s) : null;
    return hw[condition] ?? null;
  }
  return null;
}

// Hardware bought for parts is a flat parts price: missing cables/controllers don't matter,
// and there's no store credit bump (credit = cash).
const isPartsLine = (line) => (line.source === 'hw' || line.source === 'pc') && line.condition === 'parts';
// Custom items: the typed cash is the final offer, so there's nothing for a deduction to come off.
// Case only lines are a flat case price too.
const takesDeductions = (line) => !isPartsLine(line) && !isCaseLine(line) && !isManualLine(line) && !isCaseManualLine(line) && line.source !== 'bulk' && line.source !== 'custom';

function lineDeductions(line, s = settings) {
  if (!takesDeductions(line)) return []; // kept on the line in case it's switched back from Parts
  return (line.deductions || []).map((id) => s.deductions.find((d) => d.id === id)).filter(Boolean);
}

function roundOffer(cents, s) {
  const step = Number(s.roundStep) || 1;
  const fn = s.roundMode === 'nearest' ? Math.round : Math.floor;
  return fn(cents / step + 1e-9) * step;
}

// Trade only. Strip the franchise before looking for a physical instrument:
// "Guitar Hero III" is software, "Guitar Hero III Guitar" is hardware.
// Some controllers are catalogued by model without the franchise in the name.
function bandInstrument(name) {
  const title = norm(name);
  if (!title || RHYTHM_CONSOLE_RE.test(title) || /\b(?:game|disc|disk|software|case|box|manual) only\b/.test(title)) return false;
  const item = title.replace(/\b(?:guitar ?hero|rock ?band)\b/g, ' ');
  const branded = item !== title;
  const model = /\b(?:riff ?master|fender (?:stratocaster|jaguar|mustang|telecaster)|red ?octane x ?plorer|x ?plorer guitar|guitar x ?plorer|les paul (?:wireless )?guitar)\b/;
  if (!branded && !model.test(title)) return false;
  if (/\b(?:no|without) (?:instruments?|guitars?|drums?|grip|controller)\b/.test(item)) return false;
  // A guitar WITH a receiver is still a guitar. A receiver FOR a guitar isn't.
  const main = item.replace(/\b(?:with|without|w|no|includes|including|plus|and)\b.*$/, '');
  if (/\b(?:dongles?|receivers?|adapters?|cables?|pedals?|straps?|stands?|faceplates?|sticks?|drumsticks?|battery|cover|bags?|cases?|replacement|neck|pickguards?|repair kit)\b/.test(main)) return false;
  if (!branded) return true;
  return rhythmKind(name) === 'bundle'
    || /\b(?:instruments?|controllers?|guitars?|bass|drums?|drumset|cymbals?|keyboards?|keytar|mics?|microphones?|grip|stratocaster|telecaster|les paul|jaguar|mustang|x ?plorer|riff ?master|band kit|band in a box)\b/.test(item);
}

function instrumentTrade(line) {
  return (line.source === 'pc' || line.source === 'hw')
    && !isCaseLine(line) && !isManualLine(line) && !isCaseManualLine(line)
    && (bandInstrument(line.name) || bandInstrument(line.matchedFrom));
}

// Staff can type a line's cash offer (line.cashOverride, cents each). It is the final cash for the item, and
// store credit keeps the line's normal credit-to-cash ratio. Management can also give one item a custom
// store credit: credit = cash + line.creditBonus %.
function priceLine(line, s = settings) {
  let p = priceBeforeCredit(line, s);
  if (line.cashOverride != null && !line.pending && !line.failed) {
    const ratio = 1 + normalCreditBonusOf(line, p, s) / 100;
    // Custom items are always priced this way, so they don't get the "Cash edited" flag.
    p = { ...p, cash: line.cashOverride, credit: roundOffer(line.cashOverride * ratio, s), dontBuy: false, cashEdited: line.source !== 'custom', guideDontBuy: p.dontBuy };
  }
  if (p.cash == null || p.dontBuy) return p;
  if (line.creditBonus != null) {
    p = { ...p, credit: roundOffer((p.cash * (100 + line.creditBonus)) / 100, s), customCredit: true };
  }
  // Divide the finished per-item offers once, after deductions and before quantity.
  // A staff-entered Cash amount is already final. Keep the original value for inventory.
  if (line.cashOverride == null && instrumentTrade(line)) {
    return { ...p, cash: roundOffer(p.cash / 3, s), credit: roundOffer(p.credit / 3, s), instrumentRate: true };
  }
  return p;
}

// The line's normal credit bump (% more than cash), e.g. 50 for games, 20 for hardware.
function normalCreditBonus(line, s = settings) {
  return Math.round(normalCreditBonusOf(line, priceBeforeCredit(line, s), s));
}

// Exact, from the category rule: flat guide prices, Parts, and TCG bulk pay the same in cash and credit.
// PriceCharting hardware/Other values are credit offers, not the guide's cash prices.
// Keep guide conditions and Parts on their own rules.
const pcHardwareCreditBasis = line => HW_CATEGORIES.includes(line.category) && line.condition !== 'parts'
  && (line.source === 'pc' || (line.source === 'hw' && isPcCondition(offerCondition(line))));
function tradeOfferRule(line, s = settings) {
  if (isManualLine(line)) return { basis: 'market', cashPct: 30, creditPct: 45 };
  const rule = s.rules[line.category] || s.rules.other;
  return pcHardwareCreditBasis(line) ? { ...rule, cashPct: 100 / 1.2, creditPct: 100 } : rule;
}

function normalCreditBonusOf(line, p, s) {
  if (isPartsLine(line) || line.source === 'bulk' || p.flat) return 0;
  const rule = tradeOfferRule(line, s);
  return rule.cashPct > 0 ? (rule.creditPct / rule.cashPct - 1) * 100 : 0;
}

// A trade-in worth SCRATCH_FREE_MAX or less without its scratch (resurfacing) deductions isn't docked for them.
// The guide's outlier prices ($0.10 / $0.25 / $0.50 / $1) always take their ÷5 instead: that is the guide's
// resurfacing rule for them, and the waiver would otherwise cancel it on every tier but $1.
function priceBeforeCredit(line, s = settings) {
  const deds = lineDeductions(line, s);
  let out = priceWith(line, s, deds);
  if (deds.some((d) => d.resurface)) {
    const clean = priceWith(line, s, deds.filter((d) => !d.resurface));
    if (!clean.dontBuy && !clean.guide?.outlier && clean.cash != null && clean.cash <= SCRATCH_FREE_MAX) {
      out = { ...clean, scratchWaived: true };
    }
  }
  out = tradeNoManualOffer(line, s, out);
  // Rhythm-disc CIB values can include instrument bundles. Components cannot
  // escape that game's existing cap by using their independent PC values.
  if ((isCaseLine(line) || isManualLine(line) || isCaseManualLine(line))
      && line.override == null && !out.flat && !out.dontBuy && out.cash != null
      && rhythmDiscCap(line.name, line.prices, s.rules[line.category]?.basis, 'cib') != null) {
    const complete = priceBeforeCredit({ ...line, condition: 'cib', manualMissing: false, deductions: [] }, s);
    if (complete.cash != null && complete.credit != null && (out.cash > complete.cash || out.credit > complete.credit)) {
      out = { ...out, cash: Math.min(out.cash, complete.cash), credit: Math.min(out.credit, complete.credit),
        guide: { ...out.guide, note: `${out.guide?.note || 'Component offer'} · Limited to the rhythm game's CIB offer` } };
    }
  }
  return out;
}

// Compare completing the copy against selling it as-is. Reserve the FULL manual
// cost after the CIB cash calculation, not a percentage of that cost.
function tradeNoManualOffer(line, s, asIs) {
  if (!tradeNoManual(line) || line.pending || line.failed || line.override != null || asIs.flat || asIs.dontBuy) return asIs;
  const estimate = tradeNoManualValue(line);
  // CIB-minus-manual is useful as a market reference, but is not independent
  // evidence for an as-is payout competing with the completion-cost deduction.
  const asIsCash = estimate?.method === 'loose-plus-box' ? asIs.cash : null;
  const quoted = Number.isFinite(line.manualCost) && line.manualCost >= 0;
  const pcManual = line.prices?.[MANUAL_KEY];
  const cost = quoted ? line.manualCost : Number.isFinite(pcManual) && pcManual > 0 ? pcManual : null;
  const complete = priceBeforeCredit({ ...line, manualMissing: false }, s);
  if (complete.dontBuy || complete.flat) return complete;
  const completionCash = cost != null && complete.cash != null ? complete.cash - cost : null;
  const useCompletion = completionCash > 0 && (asIsCash == null || completionCash >= asIsCash);
  const calculation = { method: useCompletion ? 'complete-copy' : asIsCash != null ? 'sell-as-is' : 'review',
    manualCost: cost, costSource: quoted ? 'staff-delivered-cost' : 'pricecharting-estimate',
    cibCash: complete.cash, asIsCash };
  if (useCompletion) {
    const cash = roundOffer(completionCash, s);
    const ratio = 1 + normalCreditBonusOf(line, complete, s) / 100;
    return { ...complete, cash, credit: roundOffer(cash * ratio, s), noManual: calculation };
  }
  return { ...asIs, cash: asIsCash, credit: asIsCash == null ? null : asIs.credit, noManual: calculation };
}

function tradeManualNote(p) {
  const m = p.noManual;
  if (!m) return '';
  if (p.cashEdited) return 'Staff cash offer';
  if (m.method === 'complete-copy' && p.instrumentRate) return 'CIB less manual, then instrument rate: ' + money(p.cash) + ' cash';
  if (m.method === 'complete-copy') return `CIB cash ${money(m.cibCash)} − manual ${money(m.manualCost)} = ${money(p.cash)}`;
  if (m.method === 'sell-as-is') return `Sell as-is: ${money(p.cash)} cash${m.manualCost == null ? ' · Manual cost unavailable' : ' · Better offer than completing'}`;
  return 'Completion not practical or prices missing — review and enter a cash offer';
}

// value = item value (PriceCharting price or guide price) minus deductions; cash/credit = value x category %.
// Guide flat amounts (disc-only, shitbox, $0.25 stack) are paid as-is in both cash and credit.
function priceWith(line, s, deds) {
  const out = { base: null, cash: null, credit: null, guide: null, flat: false, dontBuy: false };
  if (line.pending || line.failed) return out;
  const rule = tradeOfferRule(line, s);
  out.base = line.override ?? autoBase(line, rule, s);
  // Title restrictions and low-value rules apply to every condition, including
  // components. Explicit staff prices still win; disc tiers/damage remain
  // condition-specific in guideCheck() and lineDeductions().
  out.guide = line.override == null ? guideCheck(line, s) : null;
  if (out.guide?.dontBuy) {
    Object.assign(out, { cash: 0, credit: 0, dontBuy: true });
    return out;
  }
  if (out.guide?.flat != null) {
    let flat = out.guide.flat;
    if (out.guide.outlier && deds.some((d) => d.resurface)) {
      flat = Math.floor(flat / 5);
      out.guide = { ...out.guide, note: `${out.guide.note}, ÷5 for resurfacing = ${money(flat)}` };
    }
    Object.assign(out, { cash: flat, credit: flat, flat: true });
    return out;
  }
  if (isCaseManualLine(line)) {
    const review = caseValueReview({ ...line, condition: CASE_ONLY, firstParty: 'yes' }, s);
    const gap = caseManualValue(line);
    out.guide = { info: true, note: line.override != null ? `Case + manual: typed value, game rule${review ? `. ${review}` : ''}`
      : review || (gap == null ? 'Case + manual: missing or invalid CIB-minus-Loose value — enter a reviewed Cash offer'
        : `Case + manual: CIB ${money(line.prices['cib-price'])} − Loose ${money(line.prices['loose-price'])} = ${money(gap)} market value, valued like the case`) };
    if (out.base == null) return out;
    const cash = roundOffer(out.base * rule.cashPct / 100, s);
    const credit = roundOffer(out.base * rule.creditPct / 100, s);
    const caseOffer = priceWith({ ...line, condition: CASE_ONLY, override: null }, s, []);
    if (line.override == null && (caseOffer.cash == null || cash <= caseOffer.cash || credit <= caseOffer.credit)) {
      out.guide = { info: true, note: 'Review case + manual: calculated offer does not exceed case-only, or the case needs review — enter a reviewed Cash offer' };
      return out;
    }
    Object.assign(out, { cash, credit });
    return out;
  }
  // Ordinary standalone manuals retain their own rate, without disc tiers or damage deductions.
  if (isManualLine(line)) {
    out.guide = { info: true, note: 'Manual only: 30% cash · 45% store credit of manual value' };
    if (out.base != null) Object.assign(out, {
      cash: roundOffer(out.base * rule.cashPct / 100, s),
      credit: roundOffer(out.base * rule.creditPct / 100, s),
    });
    return out;
  }
  // Case only: a first-party case pays its value (see autoBase, or a typed Value) through the game's own rule, so
  // store credit follows the game's rule. Cardboard never falls back to the flat plastic-case amount.
  // Title-wide guide rules have already run above.
  if (isCaseLine(line)) {
    const cardboard = cardboardGameBox(line), first = valuedCase(line, s);
    const review = caseValueReview(line, s);
    if (review && line.override == null) {
      out.guide = { info: true, note: `${review}. Automatic offer withheld; enter a reviewed Cash offer.` };
      return out;
    }
    if (first && out.base != null) {
      const box = line.prices?.[BOX_KEY];
      Object.assign(out, { cash: roundOffer((out.base * rule.cashPct) / 100, s), credit: roundOffer((out.base * rule.creditPct) / 100, s),
        guide: { info: true, note: line.override == null
          ? `${cardboard ? 'Cardboard box' : 'First-party case'}: box ${money(box)} of CIB ${money(line.prices?.[PC_FIELDS.market.cib])} on PriceCharting, valued like the game`
          : `Case/box: typed value, game rule${review ? `. ${review}` : ''}` } });
      return out;
    }
    if (cardboard) {
      out.guide = { info: true, note: 'Cardboard box: missing PriceCharting box/CIB value — enter an offer' };
      return out;
    }
    const amount = s.cases?.amount ?? 25;
    Object.assign(out, { cash: amount, credit: amount, flat: true,
      guide: { note: first ? `First-party case, PriceCharting is missing its box or CIB price → ${money(amount)}` : `Case only → ${money(amount)}` } });
    return out;
  }
  const dedTotal = deds.reduce((sum, d) => sum + d.amount, 0);
  if (out.base == null) return out;
  if (line.source === 'bulk') { // TCG bulk rates are flat: cash and store credit pay the same
    Object.assign(out, { cash: out.base, credit: out.base });
    return out;
  }
  const value = out.base - dedTotal;
  if (isGameCat(line.category) && dedTotal > 0 && value < 25) {
    out.guide = { note: 'Deductions exceed value → $0.25 stack' };
    Object.assign(out, { cash: 25, credit: 25, flat: true });
    return out;
  }
  out.cash = roundOffer((Math.max(0, value) * rule.cashPct) / 100, s);
  out.credit = isPartsLine(line) ? out.cash : roundOffer((Math.max(0, value) * rule.creditPct) / 100, s);
  return out;
}

/* ================================================================== trade lines */

function saveTrade() { store.set('p2w-trade', trade); }

function commit() {
  saveTrade();
  renderLines();
  ensureTradeConsoleReferences();
}

function flash(id) {
  const tr = $(`#lineBody tr[data-id="${id}"]`);
  if (!tr) return;
  tr.classList.remove('flash');
  void tr.offsetWidth;
  tr.classList.add('flash');
}

const isPlain = (l) => l.override == null && l.cashOverride == null && l.manualCost == null && !(l.deductions || []).length && !l.guideFlag && !l.firstParty && !l.packaging && l.creditBonus == null;

function placeLine(line, replaceId) {
  const i = replaceId ? trade.lines.findIndex((l) => l.id === replaceId) : -1;
  if (i >= 0) trade.lines[i] = line;
  else trade.lines.unshift(line);
}

// A PriceCharting item whose name matches a Hardware Prices item uses the buying-guide price instead.
// An exact name wins; otherwise [bracket]/(paren) tags are ignored, so "Joy-Con Neon Blue [Left]"
// matches an item named "Joy-Con Neon Blue". The console name may be included either side of the name.
// Spaces and hyphens are ignored too, so "Joycon", "Joy Con", and "Joy-Con" all match.
function hardwareMatch(raw) {
  const name = raw['product-name'] || '';
  const system = raw['console-name'] || '';
  const squash = (s) => s.replace(/ /g, '');
  const variants = [name, `${system} ${name}`, `${name} ${system}`];
  const exact = variants.map((v) => squash(norm(v)));
  const loose = variants.map((v) => squash(baseTitle(v)));
  return hardware.find((h) => h.name && exact.includes(squash(norm(h.name))))
    || hardware.find((h) => {
      if (!h.name || !loose.includes(squash(baseTitle(h.name)))) return false;
      if (!['console', 'handheld'].includes(h.category) || !SHARED_CONSOLE_FAMILY.test(norm(`${system} ${h.name}`))) return true;
      return standardTradeConsole(h.name) && standardTradeConsole(name, system);
    })
    || null;
}

// PriceCharting lines already in the trade (added before a matching Hardware Prices item existed,
// or before an update) switch to the buying-guide price. Lines with a typed-in value are left alone.
function applyHardwareMatches() {
  let changed = false;
  trade.lines = trade.lines.map((l) => {
    if (l.source !== 'pc' || l.override != null || isManualLine(l) || isCaseLine(l) || isCaseManualLine(l)) return l;
    const hw = hardwareMatch({ 'product-name': l.name, 'console-name': l.platform });
    if (!hw) return l;
    changed = true;
    return {
      id: l.id, source: 'hw', hwId: hw.id, name: hw.name, category: hw.category, condition: hwConditionFor(hw, l.condition),
      qty: l.qty, override: null, deductions: [], hwPrices: { complete: hw.complete, unit: hw.unit, parts: hw.parts }, matchedFrom: l.name, matchedPcId: l.pcId,
      platform: l.platform, prices: l.prices, cashOverride: l.cashOverride, creditBonus: l.creditBonus, // an agreed price or credit % stays
    };
  });
  if (changed) saveTrade();
}

// Repair previously inferred game categories on unfinished trades without resetting staff prices.
function migrateToyPortalLines() {
  let changed = false;
  for (const line of trade.lines) {
    if (line.source !== 'pc' || !isGameCat(line.category) || !toyPortalAccessory(line.name)) continue;
    line.category = 'accessory';
    line.deductions = (line.deductions || []).filter((id) => settings.deductions.find((d) => d.id === id)?.appliesTo === 'hardware');
    delete line.guideFlag; delete line.manualMissing; delete line.manualCost;
    if ([CASE_ONLY, MANUAL_ONLY, CASE_MANUAL].includes(line.condition)) line.condition = 'loose';
    // Preserve quantity, condition, reference prices and any staff-entered offer.
    changed = true;
  }
  if (changed) saveTrade();
}

// Custom items used to take their price in the Value box, with deductions off it. Convert any still on a
// saved trade to the typed cash they came to, so their offer doesn't change.
function migrateCustomLines() {
  let changed = false;
  for (const l of trade.lines) {
    if (l.source !== 'custom' || l.override == null) continue;
    const rule = settings.rules[l.category] || settings.rules.other;
    const ded = (l.deductions || []).reduce((sum, id) => sum + (settings.deductions.find((d) => d.id === id)?.amount || 0), 0);
    if (l.cashOverride == null) l.cashOverride = Math.max(0, Math.round(l.override - (ded * rule.cashPct) / 100));
    Object.assign(l, { override: null, deductions: [] });
    changed = true;
  }
  if (changed) saveTrade();
}

// PriceCharting condition -> buying-guide condition: accessories are "Working"; loose consoles are "Console only".
function hwConditionFor(hw, pcCondition) {
  if (pcCondition === 'cib' && offerCondition(hw, pcCondition) === 'complete') return 'cib';
  if (pcCondition === 'parts' && hw.parts != null) return 'parts';
  const want = hw.category === 'accessory' || pcCondition === 'loose' ? 'unit' : 'complete';
  return want in hwConditionLabels(hw.category) && hw[want] != null ? want : defaultHwCondition(hw);
}

function addPcProduct(raw, condition, replaceId = null) {
  const hw = [MANUAL_ONLY, CASE_MANUAL].includes(condition) ? null : hardwareMatch(raw);
  if (hw) {
    addHardware(hw, hwConditionFor(hw, condition), replaceId, pcInfo(raw));
    return;
  }
  const p = slimProduct(raw);
  const category = guessCategory(p.name, p.genre);
  const selected = { source: 'pc', category };
  setTradeCondition(selected, condition);
  const same = trade.lines.find((l) => l.source === 'pc' && l.pcId === p.id && l.condition === selected.condition
    && tradeNoManual(l) === tradeNoManual(selected) && isPlain(l) && l.id !== replaceId);
  if (same) {
    same.qty += 1;
    // An item added again moves to the top of the list.
    trade.lines = [same, ...trade.lines.filter((l) => l !== same && l.id !== replaceId)];
    commit();
    flash(same.id);
    return;
  }
  const line = {
    id: replaceId || uid(), source: 'pc', pcId: p.id, name: p.name, platform: p.platform, upc: p.upc, genre: p.genre,
    prices: p.prices, salesVolume: p.salesVolume, gamestop: p.gamestop,
    condition: selected.condition, manualMissing: selected.manualMissing, category, qty: 1, override: null, deductions: [],
  };
  placeLine(line, replaceId);
  commit();
  flash(line.id);
}

function defaultHwCondition(hw) {
  return Object.keys(hwConditionLabels(hw.category)).find((f) => hw[f] != null) || Object.keys(hwConditionLabels(hw.category))[0];
}

// The parts of a PriceCharting product a hardware line keeps, for its CIB/New prices and link.
const pcInfo = (raw) => ({ id: String(raw.id), name: raw['product-name'] || '', platform: raw['console-name'], prices: slimProduct(raw).prices });

// pc: the PriceCharting product ({ id, name, prices }) when a scanned/searched item was matched to this hardware item.
function addHardware(hw, condition = defaultHwCondition(hw), replaceId = null, pc = null) {
  const same = trade.lines.find((l) => l.source === 'hw' && l.hwId === hw.id && l.condition === condition && isPlain(l) && l.id !== replaceId
    && (l.matchedPcId || null) === (pc?.id || null));
  if (same) {
    same.qty += 1;
    // An item added again moves to the top of the list.
    trade.lines = [same, ...trade.lines.filter((l) => l !== same && l.id !== replaceId)];
    commit();
    flash(same.id);
    return;
  }
  const line = {
    id: replaceId || uid(), source: 'hw', hwId: hw.id, name: hw.name, category: hw.category, condition, qty: 1, override: null, deductions: [],
    hwPrices: { complete: hw.complete, unit: hw.unit, parts: hw.parts },
    matchedFrom: pc?.name || null, matchedPcId: pc?.id || null, platform: pc?.platform, prices: pc?.prices,
  };
  placeLine(line, replaceId);
  commit();
  flash(line.id);
}

function addCustom() {
  const line = { id: uid(), source: 'custom', name: '', category: 'other', qty: 1, override: null, deductions: [] };
  trade.lines.unshift(line);
  commit();
  $(`#lineBody tr[data-id="${line.id}"] [data-field="name"]`)?.focus();
}

function addPending(label) {
  const line = { id: uid(), pending: true, name: label, qty: 1, category: 'game' };
  trade.lines.unshift(line);
  commit();
  return line;
}

async function scanUpc(code) {
  const pending = addPending(`Looking up ${code}…`);
  try {
    let product;
    try {
      product = await PC.byUpc(code);
    } catch (err) {
      // EAN-13 barcodes with a leading 0 are UPC-A codes with an extra digit.
      if (code.length === 13 && code.startsWith('0')) product = await PC.byUpc(code.slice(1));
      else throw err;
    }
    if (!trade.lines.some((l) => l.id === pending.id)) return; // trade was cleared meanwhile
    addPcProduct(product, settings.defaultCondition, pending.id);
  } catch (err) {
    const line = trade.lines.find((l) => l.id === pending.id);
    if (!line) return;
    Object.assign(line, { pending: false, failed: true, name: `No match for UPC ${code}`, error: err.message });
    commit();
  }
}

// Search results may lack some price fields; fetch the full product when they do.
async function withFullPrices(raw) {
  if (!tokenSet || PRICE_KEYS.every((k) => k in raw)) return raw;
  return { ...raw, ...(await PC.byId(raw.id)) };
}

async function addFromSearch(raw, condition) {
  if (!tokenSet || PRICE_KEYS.every((k) => k in raw)) {
    addPcProduct(raw, condition);
    return;
  }
  const pending = addPending(`Loading ${raw['product-name'] || 'item'}…`);
  let full = raw;
  try {
    full = await withFullPrices(raw);
  } catch (err) {
    toast(`Couldn't load full prices: ${err.message}`, 'error');
  }
  if (trade.lines.some((l) => l.id === pending.id)) addPcProduct(full, condition, pending.id);
}

// A buying-guide item added as CIB/New from a matched PriceCharting search result.
async function addHardwareFromSearch(hw, raw, condition) {
  let full = raw;
  try {
    full = await withFullPrices(raw);
  } catch (err) {
    toast(`Couldn't load full prices: ${err.message}`, 'error');
  }
  addHardware(hw, condition, null, pcInfo(full));
}

// Attaches the PriceCharting product staff picked (see openPcPicker) to a hardware line.
async function attachPcProduct(target, raw, condition) {
  let full = raw;
  try {
    full = await withFullPrices(raw);
  } catch (err) {
    toast(`Couldn't load full prices: ${err.message}`, 'error');
  }
  const line = trade.lines.find((l) => l.id === target.lineId);
  if (!line) return; // removed meanwhile
  const pc = pcInfo(full);
  if (target.referenceOnly && line.condition === 'cib' && offerCondition(line) === 'complete' && !standardTradeConsole(pc.name, pc.platform)) {
    toast('Choose the standard model for this reference. Add special editions as their own trade item.');
    return;
  }
  Object.assign(line, { condition: target.referenceOnly ? line.condition : condition, matchedFrom: pc.name, matchedPcId: pc.id, platform: pc.platform, prices: pc.prices });
  commit();
  flash(line.id);
  if (target.referenceOnly) toast('PriceCharting reference linked. Click Complete trade to see the total.');
}

// Use the same guarded lookup for cases, manuals and incomplete games, including restored drafts.
function loadBoxPrice(line) { return loadTradeManualPrices(line); }

// Search responses/older drafts may lack components. One attempt per line;
// failures expose an explicit retry, never a render-triggered request loop.
const tradeManualLoads = new WeakMap();
const tradeManualExpanded = new WeakSet(); // View state only; never part of a saved trade.
const needsComponentPrices = line => tradeNoManual(line) || isManualLine(line) || isCaseManualLine(line)
  || (isCaseLine(line) && (valuedCase(line) || (settings.guide.enabled && shitboxReason(line, settings.guide))));
const tradeManualPending = () => trade.lines.some(l => needsComponentPrices(l) && tradeManualLoads.get(l)?.pending);
function loadTradeManualPrices(line) {
  if (!needsComponentPrices(line) || !tokenSet || !/^\d+$/.test(line.pcId || '')) return null;
  let fields = isManualLine(line) ? [MANUAL_KEY, PC_FIELDS.market.cib] : (isCaseLine(line) || isCaseManualLine(line))
    ? [BOX_KEY, PC_FIELDS.market.loose, PC_FIELDS.market.cib, PC_FIELDS['retail-buy'].cib] : [...PRICE_KEYS, BOX_KEY, MANUAL_KEY];
  if (rhythmKind(line.name) === 'disc') fields = [...new Set([...fields, ...PRICE_KEYS])];
  if (fields.every(k => k in (line.prices || {}))) return null;
  const previous = tradeManualLoads.get(line);
  const fieldKey = fields.join('|');
  if (previous?.id === line.pcId && previous.fieldKey === fieldKey) return previous.promise;
  const attempt = { id: line.pcId, fieldKey, pending: true, error: false };
  tradeManualLoads.set(line, attempt);
  attempt.promise = PC.byId(line.pcId).then(full => {
    if (!full || String(full.id) !== attempt.id) throw Error('No matching product returned');
    if (!trade.lines.includes(line) || line.pcId !== attempt.id) return;
    const prices = slimProduct(full).prices;
    line.prices = { ...line.prices, ...prices };
    // An omitted component after a full lookup is unavailable, not worth $0.
    for (const key of fields) if (!(key in line.prices)) line.prices[key] = 0;
  }).catch(() => { attempt.error = true; }).finally(() => {
    attempt.pending = false;
    if (trade.lines.includes(line) && line.pcId === attempt.id) {
      commit();
      if ($('#completeDialog').open) renderCompletePc();
    }
  });
  return attempt.promise;
}

// A hardware line switched to CIB/New whose stored PriceCharting prices lack that condition's price
// (e.g. it came from a search result with partial prices): fetch the full product once.
async function loadLinePrices(line) {
  try {
    const full = await PC.byId(line.matchedPcId);
    if (!full) return;
    line.prices = pcInfo(full).prices;
    commit();
  } catch (err) {
    toast(`Couldn't load PriceCharting prices: ${err.message}`, 'error');
  }
}

function conditionLabel(line) {
  if (isCaseManualLine(line)) return CASE_MANUAL_LABEL;
  if (isManualLine(line)) return 'Manual only';
  if (tradeNoManual(line)) return TRADE_NO_MANUAL_LABEL;
  if (line.source === 'pc') return line.condition === 'parts' ? 'Parts' : line.condition === CASE_ONLY ? 'Case only' : GAME_CONDITIONS[line.condition];
  if (line.source === 'hw' && line.condition === THIRD_PARTY) return '3rd party';
  if (line.source === 'hw') return HW_PC_CONDITIONS[line.condition] ||hwConditionLabels((hwItem(line) || line).category)[line.condition] || '';
  return '';
}

function refLine(line) {
  const p = line.prices || {};
  const fmt = (basis) => Object.entries(PC_FIELDS[basis]).map(([c, k]) => `${GAME_CONDITIONS[c]} ${money(p[k] > 0 ? p[k] : null)}`).join(' · ');
  const gs = line.gamestop || {};
  const gamestop = gs.trade || gs.sell ? `<br>GameStop: pays ${money(gs.trade)} cash · sells for ${money(gs.sell)}` : '';
  const box = p[BOX_KEY] > 0 ? ` · Box only ${money(p[BOX_KEY])}` : '';
  const manual = p[MANUAL_KEY] > 0 ? ` · Manual only ${money(p[MANUAL_KEY])}` : '';
  return `Retail buy: ${fmt('retail-buy')}<br>Market: ${fmt('market')}${box}${manual}${gamestop}`;
}

function conditionSelect(line) {
  const selected = tradeNoManual(line) ? TRADE_NO_MANUAL : line.condition;
  const opt = ([v, label]) => `<option value="${v}"${v === selected ? ' selected' : ''}>${label}</option>`;
  if (line.source === 'pc') {
    const conds = tradeGameConditions(line.category);
    if (isHwCat(line.category) || line.condition === 'parts') conds.push(['parts', 'Parts']);
    if (isGameCat(line.category) || line.condition === CASE_ONLY) conds.push([CASE_ONLY, 'Case only']);
    return `<select data-field="condition">${conds.map(opt).join('')}</select>`;
  }
  if (line.source === 'hw') {
    const hw = lineHw(line);
    const guide = Object.entries(hwConditionLabels(hw.category)).filter(([f]) => hw[f] != null || f === line.condition);
    if (takesThirdParty(hw) || line.condition === THIRD_PARTY) guide.push([THIRD_PARTY, '3rd party']);
    const pc = Object.entries(HW_PC_CONDITIONS).filter(([c]) => isPcCondition(offerCondition(line, c)));
    if (offerCondition(line, 'cib') === 'complete') guide.push(['cib', 'CIB']);
    return `<select data-field="condition"><optgroup label="Buying guide">${guide.map(opt).join('')}</optgroup>
      <optgroup label="PriceCharting">${pc.map(opt).join('')}</optgroup></select>`;
  }
  return '<span class="muted">—</span>';
}

function adjustHtml(line) {
  const chips = lineDeductions(line).map((d) => `<span class="chip">${esc(d.label)} −${money(d.amount)}<button type="button" data-action="undeduct" data-ded="${esc(d.id)}" aria-label="Remove">×</button></span>`);
  if (line.guideFlag) {
    chips.push(`<span class="chip">${line.guideFlag === 'shitbox' ? 'Marked as shitbox game' : 'Priced normally'}<button type="button" data-action="unflag" aria-label="Undo">×</button></span>`);
  }
  const applied = new Set(line.deductions || []);
  const target = isGameCat(line.category) ? 'game' : 'hardware';
  const dedOpts = settings.deductions.filter((d) => takesDeductions(line) && d.appliesTo === target && !applied.has(d.id))
    .map((d) => `<option value="ded:${esc(d.id)}">${esc(d.label)} (−${money(d.amount)})</option>`).join('');
  let guideOpt = '';
  if (isCaseLine(line) || isCaseManualLine(line)) {
    guideOpt += cardboardGameBox(line)
      ? '<option value="packaging:plastic">Plastic case – use case rules</option>'
      : '<option value="packaging:cardboard">Cardboard box – use box value</option>';
    if (line.packaging) chips.push(`<span class="chip">${line.packaging === 'cardboard' ? 'Cardboard box' : 'Plastic case'}<button type="button" data-action="unpackaging" aria-label="Use platform packaging">×</button></span>`);
  }
  if ((isCaseLine(line) || isCaseManualLine(line)) && !cardboardGameBox(line)) {
    // Case only: staff can override whether it's a first-party game's case.
    if (line.firstParty) {
      chips.push(`<span class="chip">${line.firstParty === 'yes' ? 'Marked first-party' : 'Marked not first-party'}<button type="button" data-action="unfirstparty" aria-label="Undo">×</button></span>`);
    } else {
      guideOpt += caseFirstParty(line)
        ? '<option value="firstparty:no">Not a first-party game – flat case price</option>'
        : '<option value="firstparty:yes">First-party game – box-only price</option>';
    }
  } else if (line.source === 'pc' && !isCaseLine(line) && !isManualLine(line) && !isCaseManualLine(line) && isGameCat(line.category) && settings.guide.enabled && !line.guideFlag) {
    guideOpt = autoShitboxReason(line)
      ? '<option value="flag:normal">Not a shitbox game – price normally</option>'
      : '<option value="flag:shitbox">Mark as shitbox game</option>';
  }
  const select = dedOpts || guideOpt
    ? `<select class="adjust-select" data-field="adjust" aria-label="Add deduction or adjustment"><option value="">+ Deduction…</option>${dedOpts ? `<optgroup label="Deductions">${dedOpts}</optgroup>` : ''}${guideOpt ? `<optgroup label="Buying guide">${guideOpt}</optgroup>` : ''}</select>`
    : '';
  return `<div class="adjust">${chips.join('')}${select}</div>`;
}

// Store credit column: a "Custom %" button, or the custom % field once one is set.
function creditControlHtml(line) {
  if (line.creditBonus == null) {
    return '<button type="button" class="link credit-custom" data-action="credit" title="Management approved more store credit on this item">Custom %</button>';
  }
  return `<span class="chip credit-chip">+<input type="number" data-field="creditBonus" min="0" step="1" value="${line.creditBonus}"
    aria-label="Custom store credit, percent more than cash">%<button type="button" data-action="uncredit" title="Back to normal store credit" aria-label="Back to normal store credit">×</button></span>`;
}

// Measure actual columns so custom credit controls and larger amounts cannot
// overlap the adjacent pinned cash column when the table resizes.
function pinTradePayouts(table) {
  const credit = $('th.credit', table), remove = $('th:last-child', table);
  const measure = () => {
    table.style.setProperty('--remove-width', `${remove.getBoundingClientRect().width}px`);
    table.style.setProperty('--credit-width', `${credit.getBoundingClientRect().width}px`);
  };
  const observer = new ResizeObserver(measure);
  observer.observe(credit);
  observer.observe(remove);
  measure();
}

function rowHtml(line) {
  const removeBtn = '<button type="button" class="icon-btn" data-action="remove" title="Remove" aria-label="Remove">×</button>';
  if (line.pending) {
    return `<tr data-id="${line.id}" class="pending"><td colspan="7"><span class="spinner"></span>${esc(line.name)}</td><td class="remove-cell">${removeBtn}</td></tr>`;
  }
  if (line.failed) {
    return `<tr data-id="${line.id}" class="failed"><td colspan="7"><strong>${esc(line.name)}</strong>
      <div class="sub">${esc(line.error)} Try typing the name instead.</div></td><td class="remove-cell">${removeBtn}</td></tr>`;
  }
  const catOpts = Object.entries(CATEGORIES)
    .map(([v, label]) => `<option value="${v}"${v === line.category ? ' selected' : ''}>${esc(label)}</option>`).join('');
  let item;
  let typeCell = `<select data-field="category">${catOpts}</select>`;
  let qtyCell = `<input type="number" class="qty" data-field="qty" min="1" step="1" value="${line.qty}">`;
  if (line.source === 'bulk') {
    item = `<div class="item-name">${esc(line.name)}</div><div class="sub">${esc(bulkBreakdown(line.bulkItems))}</div>
      <button type="button" class="link" data-action="editbulk">Edit counts</button>`;
    typeCell = '<span class="muted">TCG bulk</span>';
    qtyCell = '<span class="muted">—</span>';
  } else if (line.source === 'custom') {
    item = `<input type="text" class="name-input" data-field="name" value="${esc(line.name)}" placeholder="Describe the item">
      <div class="sub">Type the cash offer in the Cash column</div>`;
  } else if (line.source === 'hw') {
    const fromPc = isPcCondition(offerCondition(line));
    const pcName = line.matchedFrom ? ` · PriceCharting “${pcLink(line.matchedPcId, line.matchedFrom)}”` : '';
    let source = 'Buying guide price';
    if (fromPc) source = 'PriceCharting price';
    else if (line.condition === 'cib') source = 'Buying guide Complete price';
    else if (line.condition === THIRD_PARTY) source = `3rd party: ${pctText(settings.thirdPartyPct)}% of the first-party Working price`;
    item = `<div class="item-name">${esc(line.name)}</div><div class="sub">${source}${pcName}</div>
      ${fromPc && line.prices ? `<div class="ref">${refLine(line)}</div>` : ''}`;
  } else {
    const offerNote = line.condition === 'cib' && offerCondition(line) === 'loose' ? ' · CIB uses the unboxed offer' : '';
    item = `<div>${pcLink(line.pcId, line.name, 'item-name')}</div>
      <div class="sub">${esc(line.platform)}${line.upc ? ` · UPC ${esc(line.upc)}` : ''}${offerNote}</div>
      <div class="ref">${refLine(line)}</div>`;
  }
  return `<tr data-id="${line.id}">
    <td class="item">${item}<div class="flags" data-cell="flags"></div>${adjustHtml(line)}</td>
    <td>${typeCell}</td>
    <td>${conditionSelect(line)}</td>
    <td class="num">${qtyCell}</td>
    <td class="num value-cell">${line.source === 'custom' ? '<span class="muted">—</span>' : '<span class="money-input"><span>$</span><input type="text" data-field="value" inputmode="decimal" autocomplete="off" placeholder="Price"></span><button type="button" class="reset" data-action="reset" title="Back to automatic price" hidden>↺ auto</button>'}</td>
    <td class="num cash value-cell"><span class="money-input"><span>$</span><input type="text" data-field="cash" inputmode="decimal" autocomplete="off" placeholder="Cash" aria-label="Cash offer each"></span><button type="button" class="reset" data-action="resetcash" title="Back to the calculated cash offer" hidden>↺ auto</button><small data-cell="cash-total"></small></td>
    <td class="num credit"><div data-cell="credit"></div>${creditControlHtml(line)}</td>
    <td class="remove-cell">${removeBtn}</td>
  </tr>`;
}

function offerCell(each, qty) {
  if (each == null) return '<span class="muted">—</span>';
  return qty > 1 ? `${money(each * qty)}<small>${money(each)} ea.</small>` : money(each);
}

function updateRow(tr, line) {
  if (line.pending || line.failed) return;
  const p = priceLine(line);
  const custom = line.source === 'custom';
  const input = $('[data-field="value"]', tr); // custom items have no Value box
  if (input) {
    if (document.activeElement !== input) input.value = plain(p.base);
    input.classList.toggle('overridden', line.override != null);
    input.classList.toggle('missing', p.cash == null);
    $('[data-action="reset"]', tr).hidden = line.override == null;
  }
  tr.classList.toggle('dont-buy', p.dontBuy);
  const cashInput = $('[data-field="cash"]', tr);
  if (document.activeElement !== cashInput) cashInput.value = plain(p.cash);
  cashInput.classList.toggle('overridden', line.cashOverride != null && !custom);
  cashInput.classList.toggle('missing', p.cash == null && custom);
  $('[data-action="resetcash"]', tr).hidden = line.cashOverride == null || custom;
  $('[data-cell="cash-total"]', tr).textContent = p.cash != null && line.qty > 1 ? `${money(p.cash * line.qty)} for ${line.qty}` : '';
  $('[data-cell="credit"]', tr).innerHTML = offerCell(p.credit, line.qty);

  const flags = [];
  if ((isCaseLine(line) && valuedCase(line)) || isCaseManualLine(line)) {
    const load = tradeManualLoads.get(line);
    if (load?.pending) flags.push('<span class="badge info">Loading box price…</span>');
    if (load?.error) flags.push('<button type="button" class="link" data-action="retry-no-manual">Retry box price</button>');
  }
  if (isManualLine(line)) {
    const load = tradeManualLoads.get(line);
    if (load?.pending) flags.push('<span class="badge info">Loading manual price…</span>');
    if (load?.error) flags.push('<button type="button" class="link" data-action="retry-no-manual">Retry manual price</button>');
  }
  if (tradeNoManual(line)) {
    const estimate = tradeNoManualValue(line), load = tradeManualLoads.get(line);
    const note = load?.pending ? 'Loading box/manual prices…' : tradeManualNote(p);
    const status = load?.pending ? note : p.cashEdited ? 'Staff cash offer' : p.noManual?.method === 'sell-as-is'
      ? (p.noManual.manualCost == null ? 'Sell as-is · manual cost unavailable' : 'Sell as-is · better offer without buying a manual') : p.noManual?.method === 'complete-copy'
      ? 'Offer includes the cost of a replacement manual' : note;
    flags.push(`<div class="manual-pricing">
      <div class="manual-pricing-status${p.cash == null ? ' needs-review' : ''}">${esc(status)}</div>
      <details data-manual-details${tradeManualExpanded.has(line) ? ' open' : ''}>
        <summary>Manual cost &amp; calculation</summary>
        <div class="manual-pricing-body">
          <label class="manual-cost">Manual cost, including shipping
            <span class="money-input"><span>$</span><input type="text" inputmode="decimal" data-field="manualCost" aria-label="Manual replacement cost including delivery" value="${plain(line.manualCost)}" placeholder="${plain(line.prices?.[MANUAL_KEY]) || 'Unknown'}"></span>
          </label>
          <p>${line.manualCost != null ? 'Your cost · clear to use the estimate.' : 'PriceCharting estimate · check shipping and availability.'}</p>
          <p>${esc(note)}</p>
          ${estimate ? `<p>As-is market value: ${esc(estimate.note)}</p>` : ''}
          ${load?.error ? '<button type="button" class="link" data-action="retry-no-manual">Retry box/manual prices</button>' : ''}
        </div>
      </details>
    </div>`);
  }
  if (isGameCat(line.category) && line.condition !== CASE_ONLY && !isManualLine(line) && !isCaseManualLine(line)) flags.push(deadGameNotice(line.name, line.platform, 'Trade-In'));
  if (p.cash == null) flags.push('<span class="badge warn">Needs a price</span>');
  if (p.dontBuy) flags.push(`<span class="badge danger">Don't buy: ${esc(p.guide.note)}</span>`);
  else if (p.flat) flags.push(`<span class="badge guide">Guide: ${esc(p.guide.note)}</span>`);
  else if (p.guide?.info) flags.push(`<span class="badge info">${esc(p.guide.note)}</span>`);
  if (!p.flat && !p.dontBuy && p.cash != null && p.cash < settings.lowValue) flags.push('<span class="badge low">Low value</span>');
  if (line.category === 'pokemon') flags.push('<span class="badge info">Check authenticity – fakes exist</span>');
  const rhythm = line.source === 'pc' && !isManualLine(line) && !isCaseManualLine(line) ? rhythmKind(line.name) : null;
  if (rhythm === 'disc') flags.push('<span class="badge info">Disc only. Instruments with it? Add them as their own items, or pick the bundle</span>');
  if (rhythm === 'disc' && line.override == null) {
    const rule = settings.rules[line.category] || settings.rules.other;
    const cap = rhythmDiscCap(line.name, line.prices, rule.basis, line.condition);
    if (cap != null && line.prices?.[pcPriceKey(line, rule)] > cap) {
      flags.push(`<span class="badge guide">${GAME_CONDITIONS[line.condition]} value capped at ${RHYTHM_DISC_CAP[line.condition]}× loose (${money(cap)}): PriceCharting's ${GAME_CONDITIONS[line.condition]} price for this disc includes instrument bundles</span>`);
    }
  }
  if (rhythm === 'bundle' && line.condition === 'loose') flags.push('<span class="badge warn">Loose bundle: PriceCharting\'s loose price is often just the disc. Check it, or add the disc and each instrument separately</span>');
  else if (rhythm === 'bundle') flags.push('<span class="badge info">Bundle with instruments: check every instrument is there and works</span>');
  if (isGameCat(line.category) && p.base >= 10000) flags.push('<span class="badge info">Over $100: anything missing or damaged? Ask Keith or Mark</span>');
  // Front End Processes: expensive, slow-selling, or rare items get checked against eBay sold listings.
  if (line.salesVolume != null && line.salesVolume < settings.slowSalesPerYear && p.base >= SLOW_SELLER_MIN_VALUE && !p.flat && !p.dontBuy) {
    flags.push(`<span class="badge slow">Slow seller: ${line.salesVolume} sold/yr – check eBay solds</span>`);
  }
  if (line.source === 'pc' && line.condition === 'parts' && line.override == null && !p.flat) {
    const parts = pcPartsPrice(line);
    const pct = parts?.pct != null ? `${pctText(settings.partsPctOfLoose)}% of loose = ${money(parts.pct)}` : 'no loose price';
    const min = parts?.regular ? `min ${money(parts.regular.parts)} (${esc(parts.regular.name)} parts)` : 'no regular model found – no minimum';
    flags.push(`<span class="badge info">Parts: ${pct} · ${min}</span>`);
  }
  if (line.condition === THIRD_PARTY) flags.push('<span class="badge info">Premium brand (8BitDo, Hori, Scuf, Nacon…)? Search PriceCharting instead</span>');
  if (p.scratchWaived) flags.push(`<span class="badge guide">${money(SCRATCH_FREE_MAX)} or less – no scratch deduction</span>`);
  if (line.source === 'hw' && line.category === 'accessory' && isPcCondition(line.condition) && line.override == null && !p.flat && p.base != null) {
    const pcValue = line.prices?.[pcPriceKey(line, settings.rules[line.category] || settings.rules.other)];
    if (!(pcValue >= p.base)) { // the controller minimum beat PriceCharting's price
      const from = line.condition === 'cib' ? 'Working' : 'CIB';
      flags.push(`<span class="badge info">${HW_PC_CONDITIONS[line.condition]} minimum: ${from} +${pctText(settings.boxedStepPct)}%</span>`);
    }
  }
  if (p.instrumentRate) flags.push('<span class="badge guide">Instrument &middot; 1/3 cash and credit</span>');
  if (p.cashEdited) flags.push('<span class="badge edited">Cash edited</span>');
  if (p.guideDontBuy) flags.push(`<span class="badge warn">Guide says don't buy: ${esc(p.guide.note)}</span>`);
  if (p.customCredit) flags.push(`<span class="badge edited">Custom store credit +${line.creditBonus}%</span>`);
  if (line.override != null) flags.push('<span class="badge edited">Price edited</span>');
  $('[data-cell="flags"]', tr).innerHTML = flags.join('');
  const manualDetails = $('[data-manual-details]', tr);
  manualDetails?.addEventListener('toggle', () => {
    if (manualDetails.open) tradeManualExpanded.add(line);
    else tradeManualExpanded.delete(line);
  });
}

let tradeSort = store.get('p2w-trade-sort', 'added');
function sortedTradeLines(lines, mode = tradeSort) {
  if (!['value-desc', 'value-asc'].includes(mode)) return [...lines];
  // Sort the displayed Value ea., not quantity or payout. Missing values stay last.
  // Decorate once: calculating prices inside the comparator is needlessly costly.
  return lines.map((line, index) => ({ line, index, value: line.pending || line.failed || line.source === 'custom'
    ? null : priceLine(line).base })).sort((a, b) => {
    const aKnown = Number.isFinite(a.value), bKnown = Number.isFinite(b.value);
    if (aKnown !== bKnown) return aKnown ? -1 : 1;
    return (aKnown ? (a.value - b.value) * (mode === 'value-desc' ? -1 : 1) : 0) || a.index - b.index;
  }).map(entry => entry.line);
}

function renderLines() {
  for (const line of trade.lines) loadTradeManualPrices(line);
  const body = $('#lineBody');
  body.innerHTML = sortedTradeLines(trade.lines).map(rowHtml).join('');
  for (const line of trade.lines) {
    const tr = $(`tr[data-id="${line.id}"]`, body);
    if (tr) updateRow(tr, line);
  }
  $('#emptyState').hidden = trade.lines.length > 0;
  renderTotals();
}

function refreshComputed() {
  for (const line of trade.lines) {
    const tr = $(`#lineBody tr[data-id="${line.id}"]`);
    if (tr) updateRow(tr, line);
  }
  renderTotals();
}

// Trade totals (cash and credit) round to the nearest dollar: $8.50 → $9, $8.49 → $8. Items keep their cents.
const TOTAL_ROUND = 100;
const roundTotal = (cents) => Math.round(cents / TOTAL_ROUND) * TOTAL_ROUND;

// cash/credit are the rounded totals; itemsCash/itemsCredit what the items add up to.
function tradeTotals() {
  let count = 0, cash = 0, credit = 0, missing = 0, notBuying = 0;
  for (const l of trade.lines) {
    if (l.pending || l.failed) continue;
    const p = priceLine(l);
    if (p.dontBuy) { notBuying += 1; continue; }
    count += l.qty;
    if (p.cash == null) { missing += 1; continue; }
    cash += p.cash * l.qty;
    credit += p.credit * l.qty;
  }
  const t = { count, cash: roundTotal(cash), credit: roundTotal(credit), itemsCash: cash, itemsCredit: credit, missing, notBuying };
  // Staff typed a different cash total: store credit scales by the same ratio. The adjustment only
  // counts while the items still add up to what they did when it was typed (see renderTotals).
  const adj = trade.cashTotal;
  if (adj && adj.base === cash && cash > 0) {
    t.adjustedFrom = { cash: t.cash, credit: t.credit };
    t.cash = adj.cash;
    t.credit = roundTotal((credit * adj.cash) / cash);
  }
  const creditAdj = trade.creditTotal;
  if (creditAdj && creditAdj.baseCash === cash && creditAdj.baseCredit === credit
      && Number.isSafeInteger(creditAdj.credit) && creditAdj.credit >= 0) {
    t.creditAdjustedFrom = t.credit;
    t.credit = creditAdj.credit;
  }
  return t;
}

// Explains why the totals differ from what the items add up to, or '' when they don't.
function totalsNote(t) {
  if (t.creditAdjustedFrom != null) {
    const cashNote = t.adjustedFrom ? `Cash adjusted from ${money(t.adjustedFrom.cash)} to ${money(t.cash)}. ` : '';
    return `${cashNote}Store credit adjusted from ${money(t.creditAdjustedFrom)} to ${money(t.credit)}; item prices are unchanged.`;
  }
  if (t.adjustedFrom) {
    return `Totals adjusted from ${money(t.adjustedFrom.cash)} cash · ${money(t.adjustedFrom.credit)} credit (store credit scaled to match).`;
  }
  if (t.itemsCash == null || (t.itemsCash === t.cash && t.itemsCredit === t.credit)) return '';
  return `Totals are rounded to the nearest dollar (items add up to ${money(t.itemsCash)} cash · ${money(t.itemsCredit)} credit).`;
}

// Staff typed a cash total: store it with what the items added up to at the time.
function setCashTotal(input) {
  const t = tradeTotals();
  const auto = t.adjustedFrom ? t.adjustedFrom.cash : t.cash;
  const cents = parseMoney(input.value);
  if (Number.isNaN(cents)) toast('Enter a cash total like 50', 'error');
  else if (cents == null || t.itemsCash <= 0 || roundTotal(cents) === auto) trade.cashTotal = null;
  else trade.cashTotal = { cash: roundTotal(cents), base: t.itemsCash };
  saveTrade();
  renderTotals();
  input.value = money(tradeTotals().cash);
}

// The final credit offer is independent of cash and never rewrites item prices.
function applyCreditTotal(value) {
  const cents = parseMoney(value);
  if (cents != null && (!Number.isSafeInteger(cents) || !Number.isSafeInteger(roundTotal(cents)))) return false;
  const t = tradeTotals(), auto = t.creditAdjustedFrom ?? t.credit;
  trade.creditTotal = cents == null || !t.count || roundTotal(cents) === auto ? null
    : { credit: roundTotal(cents), baseCash: t.itemsCash, baseCredit: t.itemsCredit };
  saveTrade();
  return true;
}
function setCreditTotal(input) {
  if (!applyCreditTotal(input.value)) { toast('Enter a store credit total like 50', 'error'); return false; }
  renderTotals();
  input.value = money(tradeTotals().credit);
  if ($('#completeDialog').open) { renderCompleteCredit(); updateDialogSplit(); }
  return true;
}
function renderCompleteCredit() {
  $('#payCredit').value = money(tradeTotals().credit);
  $('#payCreditReset').hidden = tradeTotals().creditAdjustedFrom == null;
}
function resetCreditTotal() {
  trade.creditTotal = null; saveTrade(); renderTotals();
  if ($('#completeDialog').open) { renderCompleteCredit(); updateDialogSplit(); }
}

function renderTotals() {
  let t = tradeTotals();
  if (trade.cashTotal && !t.adjustedFrom) { // items changed since the cash total was typed
    trade.cashTotal = null;
    saveTrade();
    toast('The trade changed, so the adjusted cash total was cleared.');
    t = tradeTotals();
  }
  if (trade.creditTotal && t.creditAdjustedFrom == null) {
    trade.creditTotal = null; saveTrade();
    toast('The trade changed, so the adjusted store credit total was cleared.');
    t = tradeTotals();
  }
  $('#itemCount').textContent = t.count;
  const cashInput = $('#totalCash');
  if (document.activeElement !== cashInput) cashInput.value = money(t.cash);
  cashInput.classList.toggle('adjusted', !!t.adjustedFrom);
  $('#cashReset').hidden = !t.adjustedFrom;
  const creditInput = $('#totalCredit');
  if (document.activeElement !== creditInput) creditInput.value = money(t.credit);
  creditInput.classList.toggle('adjusted', t.creditAdjustedFrom != null);
  $('#creditReset').hidden = t.creditAdjustedFrom == null;
  cashInput.title = totalsNote(t) || 'Type a different cash total to adjust the offer. Store credit scales to match.';
  creditInput.title = totalsNote(t) || 'Type a different store credit total. Cash stays unchanged.';
  const notes = [];
  if (t.missing) notes.push(`${t.missing} need${t.missing === 1 ? 's' : ''} a price`);
  if (t.notBuying) notes.push(`${t.notBuying} not buying`);
  const warn = $('#needsPrice');
  warn.hidden = !notes.length;
  warn.textContent = notes.map((n) => ` · ${n}`).join('');
  renderSplit(t);
}

function onLineChange(e) {
  const tr = e.target.closest('tr[data-id]');
  const line = tr && trade.lines.find((l) => l.id === tr.dataset.id);
  const field = e.target.dataset.field;
  if (!line || !field) return;
  const v = e.target.value;
  if (field === 'adjust') {
    const i = v.indexOf(':');
    const kind = v.slice(0, i);
    const val = v.slice(i + 1);
    if (kind === 'ded') line.deductions = [...(line.deductions || []), val];
    if (kind === 'flag') line.guideFlag = val;
    if (kind === 'packaging' && ['cardboard', 'plastic'].includes(val)) line.packaging = val;
    if (kind === 'firstparty') {
      line.firstParty = val;
      if (val === 'yes') loadBoxPrice(line);
    }
    commit();
    return;
  }
  if (field === 'creditBonus') {
    const n = Number(v);
    if (v.trim() !== '' && Number.isFinite(n) && n >= 0) line.creditBonus = n;
    e.target.value = line.creditBonus;
  }
  if (field === 'category') {
    line.category = v;
    const target = isGameCat(v) ? 'game' : 'hardware';
    line.deductions = (line.deductions || []).filter((id) => settings.deductions.find((d) => d.id === id)?.appliesTo === target);
    if (!isGameCat(v)) { delete line.guideFlag; delete line.manualMissing; delete line.manualCost; }
    if (line.source === 'pc' && line.condition === 'parts' && !isHwCat(v)) line.condition = 'loose';
    if (line.source === 'pc' && [CASE_ONLY, MANUAL_ONLY, CASE_MANUAL].includes(line.condition) && !isGameCat(v)) line.condition = 'loose';
    commit();
    return;
  }
  if (field === 'qty') {
    line.qty = Math.max(1, parseInt(v, 10) || 1);
    e.target.value = line.qty;
  } else if (field === 'manualCost' && tradeNoManual(line)) {
    const cents = parseMoney(v);
    if (Number.isNaN(cents) || (cents != null && cents < 0)) toast('Enter a delivered manual cost like 8.00', 'error');
    else line.manualCost = cents;
  } else if (field === 'value') {
    const auto = autoBase(line, settings.rules[line.category] || settings.rules.other);
    const cents = parseMoney(v);
    if (Number.isNaN(cents)) toast('Enter a price like 12.50', 'error');
    else line.override = cents == null || cents === auto ? null : cents;
    e.target.value = plain(line.override ?? auto);
  } else if (field === 'cash') {
    // A typed cash offer is final for the line; typing the calculated number (or clearing it) goes back to auto.
    const auto = priceLine({ ...line, cashOverride: null, creditBonus: null }).cash;
    const cents = parseMoney(v);
    if (Number.isNaN(cents)) toast('Enter a cash offer like 12.50', 'error');
    else line.cashOverride = cents == null || cents === auto ? null : cents;
    e.target.value = plain(priceLine(line).cash);
  } else if (field === 'condition') {
    const fromPc = line.source === 'hw' && isPcCondition(offerCondition(line, v));
    if (fromPc && !line.matchedPcId) {
      // No PriceCharting product on this line yet: keep the old condition until staff pick one.
      e.target.value = line.condition;
      openPcPicker(line, v);
      return;
    }
    setTradeCondition(line, v);
    if (line.source === 'hw') {
      const rule = settings.rules[line.category] || settings.rules.other;
      if (fromPc && !(pcPriceKey(line, rule) in (line.prices || {}))) loadLinePrices(line);
      commit(); // Parts hides/shows the deduction menu; CIB/New show PriceCharting prices
      return;
    }
    if (line.source === 'pc') { // Parts and Case only hide/show the deduction menu
      if (v === CASE_ONLY || v === CASE_MANUAL) loadBoxPrice(line);
      commit();
      return;
    }
  } else if (field === 'name') {
    line.name = v.trim();
  }
  saveTrade();
  updateRow(tr, line);
  renderTotals();
}

function onLineClick(e) {
  const btn = e.target.closest('[data-action]');
  const tr = btn?.closest('tr[data-id]');
  if (!tr) return;
  const line = trade.lines.find((l) => l.id === tr.dataset.id);
  const action = btn.dataset.action;
  if (action === 'remove') {
    trade.lines = trade.lines.filter((l) => l.id !== tr.dataset.id);
    commit();
    focusScan();
    return;
  }
  if (!line) return;
  if (action === 'retry-no-manual') {
    tradeManualLoads.delete(line);
    commit();
  } else if (action === 'reset') {
    line.override = null;
    saveTrade();
    updateRow(tr, line);
    renderTotals();
  } else if (action === 'undeduct') {
    line.deductions = (line.deductions || []).filter((id) => id !== btn.dataset.ded);
    commit();
  } else if (action === 'unflag') {
    delete line.guideFlag;
    commit();
  } else if (action === 'unfirstparty') {
    delete line.firstParty;
    loadBoxPrice(line);
    commit();
  } else if (action === 'unpackaging') {
    delete line.packaging;
    commit();
  } else if (action === 'resetcash') {
    line.cashOverride = null;
    saveTrade();
    updateRow(tr, line);
    renderTotals();
  } else if (action === 'credit') {
    line.creditBonus = normalCreditBonus(line);
    commit();
    $(`#lineBody tr[data-id="${line.id}"] [data-field="creditBonus"]`)?.select();
  } else if (action === 'uncredit') {
    delete line.creditBonus;
    commit();
  } else if (action === 'editbulk') {
    editBulkLine(line);
  }
}

/* ================================================================== scan / search box */

// attachTo: { lineId, name, category, unit, condition } while picking a PriceCharting product for a hardware line's CIB/New price.
const search = { q: '', hw: [], pc: null, loading: false, error: null, active: -1, items: [], seq: 0, attachTo: null };

function focusScan() {
  if (currentView === 'trade') $('#scanInput').focus();
}

// "joycons" -> "joycon", "joy-cons" -> "joy-con". Only words over 3 letters ending in a single "s".
const singular = (q) => q.split(/\s+/).map((w) => (w.length > 3 && /[^s]s$/i.test(w) ? w.slice(0, -1) : w)).join(' ');

// Buying-guide items for the dropdown. Spaces, hyphens, and a trailing "s" don't matter,
// so "joycons", "joy cons", and "Joy-Con" all find "Joy-Con Neon Blue".
function matchHardware(q) {
  const words = norm(q).split(' ').filter(Boolean);
  if (!words.length) return [];
  return hardware
    .filter((h) => {
      if (!h.name) return false;
      const hay = norm(`${h.name} ${CATEGORIES[h.category] || ''}`).replace(/ /g, '');
      return words.every((w) => hay.includes(w) || hay.includes(singular(w)));
    })
    .slice(0, 25);
}

function closeResults() {
  search.seq += 1;
  Object.assign(search, { q: '', hw: [], pc: null, loading: false, error: null, active: -1, attachTo: null });
  renderResults();
}

// PriceCharting search for a buying-guide name: "PS4 (PlayStation 4)" -> "PS4 console".
// Its search is fuzzy, so the (parenthetical) mostly pulls in games; "console" pulls in consoles.
function pcQuery(hw) {
  const q = hw.name.replace(/\([^)]*\)/g, ' ').replace(/[–/]/g, ' ').replace(/\s+/g, ' ').trim();
  return hw.category === 'console' && !/\b(console|system)\b/i.test(q) ? `${q} console` : q;
}

// A hardware line switched to CIB/New without a PriceCharting product: search PriceCharting
// in the scan box so staff pick the exact product (model, color, bundle) to price it from.
function openPcPicker(line, condition, referenceOnly = false) {
  const input = $('#scanInput');
  const q = pcQuery(line);
  input.value = q;
  input.focus();
  input.scrollIntoView({ block: 'nearest' });
  runPcSearch(q);
  search.attachTo = { ...lineHw(line), lineId: line.id, condition, referenceOnly };
  renderResults();
}

async function runPcSearch(q) {
  const seq = ++search.seq;
  Object.assign(search, { q, hw: matchHardware(q), pc: null, loading: true, error: null, active: -1, alt: null });
  renderResults();
  try {
    let results = await PC.search(q);
    if (seq !== search.seq) return;
    // PriceCharting's search doesn't match plurals ("joycons" finds 2 items, "joycon" finds 80+),
    // so when a plural search comes back thin, also search the singular and add those results.
    const alt = singular(q);
    if (results.length < 5 && alt.toLowerCase() !== q.toLowerCase()) {
      const more = await PC.search(alt);
      if (seq !== search.seq) return;
      const seen = new Set(results.map((p) => String(p.id)));
      const added = more.filter((p) => !seen.has(String(p.id)));
      if (added.length) {
        results = [...results, ...added];
        search.alt = alt;
      }
    }
    search.pc = results;
  } catch (err) {
    if (seq !== search.seq) return;
    search.error = err.message;
  }
  search.loading = false;
  renderResults();
}

function basisPrice(raw, cond, category = guessCategory(raw['product-name'] || '', raw.genre)) {
  if (cond === CASE_MANUAL) return autoBase({ source: 'pc', category, condition: CASE_MANUAL,
    name: raw['product-name'], platform: raw['console-name'], prices: slimProduct(raw).prices }, settings.rules[category] || settings.rules.game);
  if (cond === MANUAL_ONLY) {
    const value = Number(raw[MANUAL_KEY]);
    return Number.isFinite(value) && value > 0 ? value : null;
  }
  if (cond === TRADE_NO_MANUAL) return autoBase({ source: 'pc', category, condition: 'cib', manualMissing: true,
    name: raw['product-name'], platform: raw['console-name'], prices: slimProduct(raw).prices }, settings.rules[category] || settings.rules.game);
  if (flatItemMatch(raw['product-name'])) return settings.flatItems.amount; // steering wheels etc.
  const rule = settings.rules[category] || settings.rules.game;
  const condition = offerCondition({ source: 'pc', category, platform: raw['console-name'], name: raw['product-name'] }, cond);
  const v = Number(raw[PC_FIELDS[rule.basis || 'retail-buy'][condition]]);
  if (!(v > 0)) return null;
  const cap = rhythmDiscCap(raw['product-name'], raw, rule.basis, cond);
  return cap != null && v > cap ? cap : v;
}

// Result buttons show the flat price for steering wheels etc., which pay the same in any condition.
const flatOr = (name, price) => (flatItemMatch(name) ? settings.flatItems.amount : price);
const condBtn = (cond, label, price) => `<button type="button" class="cond-btn" data-cond="${cond}">${label} <b>${money(price)}</b></button>`;
// CIB/New buttons for hardware, priced from a PriceCharting product (with the controller minimums when unit is given).
const pcCondBtns = (p, hw) => Object.entries(HW_PC_CONDITIONS)
  .filter(([c]) => isPcCondition(offerCondition(hw, c)))
  .map(([c, label]) => condBtn(c, label, flatOr(p['product-name'], boxedPrice(slimProduct(p).prices, hw.unit, hw.category, c)))).join('');

function guideCondBtns(hw, matchedFrom) {
  const line = { source: 'hw', name: hw.name, hwId: hw.id, hwPrices: hw, category: hw.category, matchedFrom };
  // Buying guide buttons advertise cash, unlike the PriceCharting value buttons.
  const instrument = instrumentTrade(line);
  const cash = (condition, value) => instrument
    ? priceLine({ ...line, condition }).cash : flatOr(hw.name, value);
  const buttons = Object.entries(hwConditionLabels(hw.category)).filter(([c]) => hw[c] != null)
    .map(([c, label]) => condBtn(c, label, cash(c, hw[c])));
  if (hw.complete != null && offerCondition(hw, 'cib') === 'complete') buttons.push(condBtn('cib', 'CIB', cash('cib', hw.complete)));
  if (takesThirdParty(hw)) buttons.push(condBtn(THIRD_PARTY, '3rd party', cash(THIRD_PARTY, thirdPartyPrice(hw))));
  return buttons.join('');
}

function renderResults() {
  const el = $('#results');
  const attach = search.attachTo;
  search.items = [];
  let html = '';

  if (attach) {
    html += `<div class="results-note picker">Pick the exact PriceCharting model for <strong>${esc(attach.name)}</strong>.
      ${attach.referenceOnly ? 'Market reference only; your buying-guide payout stays unchanged.' : `Price it ${esc(HW_PC_CONDITIONS[attach.condition])}.`}
      Not the right results? Edit the search and press <kbd>Enter</kbd>, or <kbd>Esc</kbd> to cancel.</div>`;
  } else if (search.hw.length) {
    html += '<div class="results-group">Buying guide <span>cash prices · click a condition to add</span></div>';
    for (const h of search.hw) {
      const i = search.items.push({ kind: 'hw', hw: h }) - 1;
      const conds = guideCondBtns(h);
      html += `<div class="result" data-i="${i}">
        <div class="r-main"><div class="r-name">${esc(h.name)}</div><div class="sub">${esc(CATEGORIES[h.category])}</div></div>
        <div class="r-conds">${conds || '<span class="badge warn">No price yet</span>'}</div></div>`;
    }
  }

  if (search.loading) {
    html += '<div class="results-group">PriceCharting</div><div class="results-note"><span class="spinner"></span>Searching…</div>';
  } else if (search.error) {
    html += `<div class="results-group">PriceCharting</div><div class="results-note error">${esc(search.error)}</div>`;
  } else if (search.pc) {
    html += `<div class="results-group">PriceCharting <span>${search.alt ? `including results for “${esc(search.alt)}” · ` : ''}click a condition to ${attach ? 'use' : 'add'}</span></div>`;
    if (!search.pc.length) html += `<div class="results-note">No matches. Try fewer words${attach ? '' : ', or add it as a custom item'}.</div>`;
    for (const p of search.pc) {
      const sub = `<div class="r-main"><div class="r-name">${esc(p['product-name'])}${rhythmTag(p['product-name'])}</div><div class="sub">${esc(p['console-name'])}`;
      if (attach) {
        const i = search.items.push({ kind: 'pc', product: p }) - 1;
        const buttons = attach.referenceOnly
          ? condBtn('reference', 'Use market reference', Number(p[PC_FIELDS.market[tradePcCondition(attach)]]) || null)
          : pcCondBtns(p, { ...attach, matchedFrom: p['product-name'], platform: p['console-name'] });
        html += `<div class="result" data-i="${i}">${sub}</div></div><div class="r-conds">${buttons}</div></div>`;
        continue;
      }
      const hw = hardwareMatch(p);
      if (hw) { // priced from the buying guide, plus CIB/New from PriceCharting
        const i = search.items.push({ kind: 'hw', hw, product: p }) - 1;
        const conds = guideCondBtns(hw, p['product-name']);
        html += `<div class="result" data-i="${i}">${sub} · buying guide price (${esc(hw.name)})</div></div>
          <div class="r-conds">${conds}${pcCondBtns(p, hw)}</div></div>`;
        continue;
      }
      const i = search.items.push({ kind: 'pc', product: p }) - 1;
      const category = guessCategory(p['product-name'] || '', p.genre);
      let conds = tradeGameConditions(category).map(([c, label]) => condBtn(c, label, basisPrice(p, c))).join('');
      if (isHwCat(category)) {
        const parts = pcPartsPrice({ name: p['product-name'], platform: p['console-name'], category, prices: slimProduct(p).prices });
        conds += condBtn('parts', 'Parts', flatOr(p['product-name'], parts?.price ?? null));
      }
      html += `<div class="result" data-i="${i}">${sub}</div></div><div class="r-conds">${conds}</div></div>`;
    }
  } else if (search.q.length >= 2 && !/^\d+$/.test(search.q)) {
    html += `<div class="results-hint">Press <kbd>Enter</kbd> to search PriceCharting for “${esc(search.q)}”</div>`;
  }

  el.innerHTML = html;
  el.hidden = !html;
  $$('.result', el).forEach((r) => r.classList.toggle('active', Number(r.dataset.i) === search.active));
  $('.result.active', el)?.scrollIntoView({ block: 'nearest' });
}

function choose(item, condition) {
  const attach = search.attachTo;
  const input = $('#scanInput');
  input.value = '';
  closeResults();
  input.focus();
  if (attach) {
    attachPcProduct(attach, item.product, isPcCondition(condition) ? condition : attach.condition);
  } else if (item.kind === 'hw') {
    const cond = condition || defaultHwCondition(item.hw);
    if (isPcCondition(offerCondition(item.hw, cond))) addHardwareFromSearch(item.hw, item.product, cond);
    else addHardware(item.hw, cond, null, item.product ? pcInfo(item.product) : null);
  } else {
    addFromSearch(item.product, condition || settings.defaultCondition);
  }
}

function onScanKeydown(e) {
  const input = e.target;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    if (!search.items.length) return;
    e.preventDefault();
    const n = search.items.length;
    search.active = e.key === 'ArrowDown' ? (search.active + 1) % n : (search.active - 1 + n) % n;
    renderResults();
  } else if (e.key === 'Escape') {
    input.value = '';
    closeResults();
  } else if (e.key === 'Enter') {
    e.preventDefault();
    const q = input.value.trim();
    if (search.active >= 0 && search.items[search.active]) { choose(search.items[search.active]); return; }
    if (!q) return;
    if (/^\d{8,14}$/.test(q)) {
      input.value = '';
      closeResults();
      scanUpc(q);
      return;
    }
    runPcSearch(q);
  }
}

function onScanInput(e) {
  const q = e.target.value.trim();
  search.seq += 1;
  Object.assign(search, {
    q, pc: null, loading: false, error: null, active: -1,
    hw: q.length >= 2 && !/^\d+$/.test(q) ? matchHardware(q) : [],
  });
  renderResults();
}

function onResultsClick(e) {
  const row = e.target.closest('.result');
  if (!row) return;
  const item = search.items[Number(row.dataset.i)];
  if (item) choose(item, e.target.closest('.cond-btn')?.dataset.cond);
}

/* ================================================================== hardware tab */

function hwMoneyInput(h, field, placeholder) {
  return `<span class="money-input"><span>$</span><input type="text" data-field="${field}" inputmode="decimal" value="${plain(h[field])}" placeholder="${placeholder}"></span>`;
}

function hwRowHtml(h) {
  const catOpts = HW_CATEGORIES.map((c) => `<option value="${c}"${c === h.category ? ' selected' : ''}>${esc(CATEGORIES[c])}</option>`).join('');
  const accessory = h.category === 'accessory';
  return `<tr data-id="${h.id}">
    <td><input type="text" class="name-input" data-field="name" value="${esc(h.name)}" placeholder="Item name"></td>
    <td><select data-field="category">${catOpts}</select></td>
    <td class="num">${accessory ? '<span class="muted">—</span>' : hwMoneyInput(h, 'complete', '—')}</td>
    <td class="num">${hwMoneyInput(h, 'unit', '—')}</td>
    <td class="num">${hwMoneyInput(h, 'parts', '—')}</td>
    <td><button type="button" class="icon-btn" data-action="delete" title="Delete" aria-label="Delete">×</button></td>
  </tr>`;
}

function renderHardware() {
  const words = $('#hwFilter').value.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = hardware.filter((h) => words.every((w) => `${h.name} ${CATEGORIES[h.category]}`.toLowerCase().includes(w)));
  $('#hwBody').innerHTML = shown.map(hwRowHtml).join('')
    || '<tr><td colspan="6" class="empty-cell">No items match. Use “+ Add item” to create one.</td></tr>';
  const r = settings.rules.console;
  $('#hwRuleNote').textContent = `Store credit is ${r.creditPct}% of these prices and cash is ${r.cashPct}% (change on the Settings tab). Parts pay the same in cash and credit.`;
  $('#hwSave').disabled = !hwDirty;
  const missing = missingBuiltIns().length;
  $('#hwBuiltIn').hidden = !missing;
  $('#hwBuiltIn').textContent = `+ ${missing} built-in item${missing === 1 ? '' : 's'}`;
}

function setHwDirty(dirty) {
  hwDirty = dirty;
  $('#hwSave').disabled = !dirty;
  $('#hwSave').textContent = dirty ? 'Save changes •' : 'Save changes';
}

function onHwChange(e) {
  const tr = e.target.closest('tr[data-id]');
  const h = tr && hardware.find((x) => x.id === tr.dataset.id);
  const field = e.target.dataset.field;
  if (!h || !field) return;
  if (HW_FIELDS.includes(field)) {
    const cents = parseMoney(e.target.value);
    if (Number.isNaN(cents)) toast('Enter a price like 45.00', 'error');
    else h[field] = cents;
    e.target.value = plain(h[field]);
  } else if (field === 'name') {
    h.name = e.target.value.trim();
  } else if (field === 'category') {
    h.category = e.target.value;
    if (h.category === 'accessory') h.complete = null;
    tr.outerHTML = hwRowHtml(h);
  }
  setHwDirty(true);
  refreshComputed();
}

function sortHardware() {
  hardware.sort((a, b) => HW_CATEGORIES.indexOf(a.category) - HW_CATEGORIES.indexOf(b.category) || a.name.localeCompare(b.name));
}

async function saveHardware() {
  hardware = hardware.filter((h) => h.name);
  sortHardware();
  try {
    await api('hardware', { method: 'PUT', body: hardware });
    setHwDirty(false);
    toast('Hardware prices saved');
    applyHardwareMatches();
  } catch (err) {
    toast(`Save failed: ${err.message}`, 'error');
  }
  renderHardware();
}

function categoryFromText(s) {
  const t = String(s || '').toLowerCase();
  if (/hand/.test(t)) return 'handheld';
  if (/access|control|periph|memory/.test(t)) return 'accessory';
  if (/console|system/.test(t)) return 'console';
  if (/other|misc/.test(t)) return 'other';
  return null;
}

// Rows: Name, [Category], prices... Consoles take Complete, Console only, Parts; accessories take Working, Parts.
function applyPaste() {
  let added = 0, updated = 0, skipped = 0;
  for (const row of lines($('#hwPasteText').value)) {
    const parts = (row.includes('\t') ? row.split('\t') : row.split(',')).map((p) => p.trim());
    const name = parts.shift();
    const category = parts.length && Number.isNaN(parseMoney(parts[0])) ? categoryFromText(parts.shift()) : null;
    const nums = parts.slice(0, 3).map(parseMoney);
    if (!name || !nums.length || nums.some(Number.isNaN) || nums.every((n) => n == null)) { skipped += 1; continue; }
    let item = hardware.find((h) => h.name.toLowerCase() === name.toLowerCase());
    if (item) {
      updated += 1;
    } else {
      item = { id: uid(), name, category: category || categoryFromText(name) || 'console', complete: null, unit: null, parts: null };
      hardware.push(item);
      added += 1;
    }
    if (category) item.category = category;
    const fields = item.category === 'accessory' ? ['unit', 'parts'] : HW_FIELDS;
    fields.forEach((f, i) => { if (nums[i] !== undefined) item[f] = nums[i]; });
  }
  sortHardware();
  setHwDirty(added + updated > 0 || hwDirty);
  $('#hwPasteText').value = '';
  $('#hwPastePanel').hidden = true;
  renderHardware();
  refreshComputed();
  toast(`${added} added, ${updated} updated${skipped ? `, ${skipped} skipped (no price found)` : ''}. Click Save changes to keep them.`);
}

// Built-in items whose name isn't on the saved list yet (compared the same loose way as hardwareMatch).
function missingBuiltIns() {
  const key = (name) => norm(name).replace(/ /g, '');
  const have = new Set(hardware.map((h) => key(h.name)));
  return seedHardware().filter((h) => !have.has(key(h.name)));
}

function addBuiltIns() {
  const add = missingBuiltIns();
  if (!add.length) return;
  hardware.push(...add);
  sortHardware();
  $('#hwFilter').value = '';
  setHwDirty(true);
  renderHardware();
  refreshComputed();
  toast(`${add.length} built-in item${add.length === 1 ? '' : 's'} added. Click Save changes to keep them.`);
}

function seedHardware() {
  return Object.entries(SEED_HARDWARE).flatMap(([category, rows]) => rows.map(([name, ...dollars]) => {
    const cents = dollars.map((d) => Math.round(d * 100));
    const [complete, unit, parts] = category === 'accessory' ? [null, ...cents] : cents;
    return { id: uid(), name, category, complete, unit, parts };
  }));
}

/* ================================================================== settings tab */

const GUIDE_LISTS = ['deadGames', 'lowValueTitles', 'accessoryKeywords', 'sportsKeywords', 'sportsExceptions'];

function rulesFromForm() {
  const rules = clone(settings.rules);
  for (const cat of Object.keys(rules)) {
    for (const key of ['cashPct', 'creditPct']) {
      const n = Number($(`#rulesBody [name="${key}-${cat}"]`).value);
      // The box shows 4 decimals; keep the exact stored value (e.g. 66.666…%) if it wasn't changed.
      if (Number.isFinite(n) && n >= 0 && n !== pctText(rules[cat][key])) rules[cat][key] = n;
    }
    const basis = $(`#rulesBody [name="basis-${cat}"]`);
    if (basis) rules[cat].basis = basis.value;
  }
  return rules;
}

function renderRuleExamples() {
  const s = { ...settings, rules: rulesFromForm() };
  for (const cat of Object.keys(s.rules)) {
    const { cash, credit } = priceLine({ source: 'example', category: cat, override: 1000, qty: 1 }, s);
    $(`#rulesBody [data-example="${cat}"]`).textContent = `${money(cash)} cash · ${money(credit)} credit`;
  }
}

function basisCell(cat, rule) {
  if (isGameCat(cat)) {
    return `<select name="basis-${cat}">
      <option value="retail-buy"${rule.basis === 'retail-buy' ? ' selected' : ''}>PriceCharting retail buy</option>
      <option value="market"${rule.basis === 'market' ? ' selected' : ''}>PriceCharting market</option></select>`;
  }
  return '<span class="muted">Buying guide price · CIB/New: PriceCharting retail buy</span>';
}

function dedRowHtml(d) {
  return `<tr data-id="${esc(d.id)}">
    <td><input type="text" class="name-input" data-k="label" value="${esc(d.label)}" placeholder="Deduction name"></td>
    <td><select data-k="appliesTo">
      <option value="game"${d.appliesTo === 'game' ? ' selected' : ''}>Games</option>
      <option value="hardware"${d.appliesTo === 'hardware' ? ' selected' : ''}>Hardware</option></select></td>
    <td class="num"><span class="money-input"><span>−$</span><input type="text" data-k="amount" inputmode="decimal" value="${plain(d.amount)}"></span></td>
    <td class="center"><input type="checkbox" data-k="resurface"${d.resurface ? ' checked' : ''} aria-label="Counts as resurfacing"></td>
    <td><button type="button" class="icon-btn" data-action="del-ded" title="Delete" aria-label="Delete">×</button></td>
  </tr>`;
}

function deductionsFromForm() {
  return $$('#dedBody tr[data-id]').map((tr) => ({
    id: tr.dataset.id,
    label: $('[data-k="label"]', tr).value.trim(),
    appliesTo: $('[data-k="appliesTo"]', tr).value,
    amount: parseMoney($('[data-k="amount"]', tr).value) || 0,
    resurface: $('[data-k="resurface"]', tr).checked,
  })).filter((d) => d.label);
}

// Unsaved edits in the Settings form: kept when switching tabs (the form isn't refilled), and the
// page warns before closing.
let settingsDirty = false;
function setSettingsDirty(dirty) {
  settingsDirty = dirty;
  $('#settingsStatus').textContent = dirty ? 'Unsaved changes' : '';
  $('#settingsStatus').classList.toggle('warn-text', dirty);
}

// s = the live settings, or a saved version from Change history (which then still needs saving).
function fillSettingsForm(s = settings) {
  const f = $('#settingsForm').elements;
  f.defaultCondition.value = s.defaultCondition;
  f.roundMode.value = s.roundMode;
  f.roundStep.value = String(s.roundStep);
  f.lowValue.value = plain(s.lowValue);
  f.slowSalesPerYear.value = s.slowSalesPerYear;
  f.partsPctOfLoose.value = pctText(s.partsPctOfLoose);
  f.thirdPartyPct.value = pctText(s.thirdPartyPct);
  f.boxedStepPct.value = pctText(s.boxedStepPct);
  f.flatKeywords.value = s.flatItems.keywords.join('\n');
  f.flatAmount.value = plain(s.flatItems.amount);
  f.caseFirstParty.value = (s.cases?.firstParty || []).join('\n');
  f.caseAmount.value = plain(s.cases?.amount);
  f.floorPremiums.value = premiumsText(s.floorPremiums);
  f.shopName.value = s.shopName;
  f.quoteFooter.value = s.quoteFooter;
  f.guideEnabled.checked = s.guide.enabled;
  for (const key of GUIDE_LISTS) f[key].value = s.guide[key].join('\n');
  $('#rulesBody').innerHTML = Object.entries(s.rules).map(([cat, rule]) => `<tr>
    <td>${esc(CATEGORIES[cat])}</td>
    <td>${basisCell(cat, rule)}</td>
    <td class="num"><span class="pct-input"><input type="number" min="0" step="any" name="cashPct-${cat}" value="${pctText(rule.cashPct)}"><span>%</span></span></td>
    <td class="num"><span class="pct-input"><input type="number" min="0" step="any" name="creditPct-${cat}" value="${pctText(rule.creditPct)}"><span>%</span></span></td>
    <td class="num muted" data-example="${cat}"></td>
  </tr>`).join('');
  $('#dedBody').innerHTML = s.deductions.map(dedRowHtml).join('');
  renderRuleExamples();
  renderTokenStatus();
  renderAmazonStatus();
  setSettingsDirty(s !== settings); // a version loaded from Change history still needs saving
}

async function saveSettings(e) {
  e.preventDefault();
  const f = e.target.elements;
  const lowValue = parseMoney(f.lowValue.value);
  const flatAmount = parseMoney(f.flatAmount.value);
  const caseAmount = parseMoney(f.caseAmount.value);
  const guide = { enabled: f.guideEnabled.checked };
  for (const key of GUIDE_LISTS) guide[key] = lines(f[key].value);
  const next = {
    ...settings,
    defaultCondition: f.defaultCondition.value,
    roundMode: f.roundMode.value,
    roundStep: Number(f.roundStep.value),
    lowValue: Number.isNaN(lowValue) || lowValue == null ? 0 : lowValue,
    slowSalesPerYear: Math.max(0, Math.round(Number(f.slowSalesPerYear.value) || 0)),
    partsPctOfLoose: Math.max(0, Number(f.partsPctOfLoose.value) || 0),
    thirdPartyPct: Math.max(0, Number(f.thirdPartyPct.value) || 0),
    boxedStepPct: Math.max(0, Number(f.boxedStepPct.value) || 0),
    flatItems: {
      amount: Number.isNaN(flatAmount) || flatAmount == null ? settings.flatItems.amount : flatAmount,
      keywords: lines(f.flatKeywords.value),
    },
    cases: {
      amount: Number.isNaN(caseAmount) || caseAmount == null ? settings.cases.amount : caseAmount,
      firstParty: lines(f.caseFirstParty.value),
    },
    floorPremiums: premiumsFromText(f.floorPremiums.value),
    shopName: f.shopName.value.trim(),
    quoteFooter: f.quoteFooter.value.trim(),
    rules: rulesFromForm(),
    deductions: deductionsFromForm(),
    guide,
  };
  try {
    await api('settings', { method: 'PUT', body: next });
    settings = next;
    fillSettingsForm();
    renderLines();
    $('#settingsStatus').textContent = 'Saved ✓';
    setTimeout(() => { $('#settingsStatus').textContent = ''; }, 2500);
  } catch (err) {
    toast(`Save failed: ${err.message}`, 'error');
  }
}

function renderTokenStatus(extra = '') {
  $('#tokenStatus').textContent = extra || (tokenSet ? 'A token is saved. Paste a new one to replace it, or save a blank box to remove it.' : 'No token saved. The calculator is using demo data.');
  $('#demoBanner').hidden = tokenSet;
  $('#demoBanner [data-goto]').hidden = !isManager();
}

async function saveToken() {
  const input = $('#tokenInput');
  const token = input.value.trim();
  // PriceCharting tokens are 40 letters/numbers - catch paths or other clipboard leftovers before saving.
  if (token && !/^[A-Za-z0-9]+$/.test(token)) {
    renderTokenStatus(`That doesn't look like a PriceCharting token. It should be 40 letters and numbers, but this has ${token.length} characters including symbols or spaces${/[\\/:]/.test(token) ? ' (it looks like a file path)' : ''}. Copy the token from PriceCharting again and paste it here.`);
    return;
  }
  try {
    const r = await api('token', { method: 'PUT', body: { token } });
    pcReadCache.clear();
    tokenSet = !!r.tokenSet;
    input.value = '';
    const lengthNote = token && token.length !== 40 ? ` Note: it's ${token.length} characters; PriceCharting tokens are usually 40.` : '';
    renderTokenStatus(tokenSet ? `Token saved ✓ Click “Test connection” to check it.${lengthNote}` : 'Token removed.');
  } catch (err) {
    toast(`Couldn't save token: ${err.message}`, 'error');
  }
}

async function testToken() {
  if (!tokenSet) { renderTokenStatus('Save a token first.'); return; }
  renderTokenStatus('Testing…');
  try {
    const results = await PC.search('super mario');
    renderTokenStatus(`Connected ✓ PriceCharting returned ${results.length} results for “super mario”.`);
  } catch (err) {
    renderTokenStatus(`Connection failed: ${err.message}`);
  }
}

function renderAmazonStatus(extra = '') {
  $('#amzSandbox').checked = amazonSandbox;
  $('#amzStatus').textContent = extra || (amazonSet
    ? `Amazon keys are saved${amazonSandbox ? ' (sandbox app: sample data only)' : ''}. Paste new ones to replace them.`
    : 'No Amazon keys saved. Floor Pricing leaves Amazon out until they are.');
}

async function saveAmazonKeys() {
  const body = {
    clientId: $('#amzClientId').value.trim(), clientSecret: $('#amzClientSecret').value.trim(),
    refreshToken: $('#amzRefresh').value.trim(), sandbox: $('#amzSandbox').checked,
  };
  if (!amazonSet && !(body.clientId && body.clientSecret && body.refreshToken)) {
    renderAmazonStatus('Fill in all three boxes the first time.');
    return;
  }
  try {
    const r = await api('amazon', { method: 'PUT', body });
    amazonSet = !!r.amazonSet;
    amazonSandbox = !!r.amazonSandbox;
    ['#amzClientId', '#amzClientSecret', '#amzRefresh'].forEach((sel) => { $(sel).value = ''; });
    floorAmazonCache.clear();
    floorAmazonProgress.clear();
    renderAmazonStatus(amazonSet ? 'Amazon keys saved ✓ Click “Test connection” to check them.' : 'Saved, but a key is still missing.');
  } catch (err) {
    toast(`Couldn't save the Amazon keys: ${err.message}`, 'error');
  }
}

async function testAmazonKeys() {
  if (!amazonSet) { renderAmazonStatus('Save the Amazon keys first.'); return; }
  renderAmazonStatus('Testing…');
  try {
    const r = await api('amazon/test');
    renderAmazonStatus(r.sandbox
      ? 'Connected ✓ These are sandbox keys, so Amazon only answers with sample data. Swap in the production app’s keys for real prices.'
      : 'Connected ✓ Amazon accepted the keys.');
  } catch (err) {
    renderAmazonStatus(`Connection failed: ${err.message}`);
  }
}

async function clearAmazonKeys() {
  if (!amazonSet || !confirm('Remove the Amazon keys? Floor Pricing will stop checking Amazon.')) return;
  try {
    await api('amazon', { method: 'PUT', body: { clear: true } });
    amazonSet = false;
    amazonSandbox = false;
    floorAmazonCache.clear();
    floorAmazonProgress.clear();
    renderAmazonStatus('Amazon keys removed.');
  } catch (err) {
    toast(err.message, 'error');
  }
}

/* ================================================================== change history (settings, hardware) */

// The server keeps the last 50 saves of each (api.php add_history). Each row says what changed from the
// save before it, and an older version can be loaded back in for a manager to check and save.
const historyLists = { settings: [], hardware: [] };

const SETTING_LABELS = {
  defaultCondition: 'Default condition', roundMode: 'Rounding', roundStep: 'Rounding step', lowValue: 'Low-offer flag',
  slowSalesPerYear: 'Slow-seller flag', partsPctOfLoose: 'Special-edition Parts %', thirdPartyPct: 'Third-party controller %',
  boxedStepPct: 'Boxed controller minimums', flatItems: 'Flat-price items', cases: 'Case only', floorPremiums: 'Floor price premiums',
  shopName: 'Shop name', quoteFooter: 'Quote footer', deductions: 'Deductions', guide: 'Buying guide rules',
};

// What changed from an older settings save (a) to a newer one (b).
function settingsChanges(a, b) {
  if (!a) return ['Oldest saved version'];
  const out = [];
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (k === 'version' || JSON.stringify(a[k]) === JSON.stringify(b[k])) continue;
    if (k !== 'rules') { out.push(SETTING_LABELS[k] || k); continue; }
    for (const [cat, rule] of Object.entries(b.rules || {})) {
      const old = a.rules?.[cat] || {};
      const name = CATEGORIES[cat] || cat;
      if (old.cashPct !== rule.cashPct) out.push(`${name} cash ${pctText(old.cashPct)}% → ${pctText(rule.cashPct)}%`);
      if (old.creditPct !== rule.creditPct) out.push(`${name} credit ${pctText(old.creditPct)}% → ${pctText(rule.creditPct)}%`);
      if ((old.basis || '') !== (rule.basis || '')) out.push(`${name} value source`);
    }
  }
  return out.length ? out : ['No changes'];
}

// What changed from an older hardware price list (a) to a newer one (b), by item name.
function hardwareChanges(a, b) {
  if (!a) return ['Oldest saved version'];
  const byName = (list) => new Map((list || []).map((h) => [norm(h.name), h]));
  const A = byName(a);
  const B = byName(b);
  const few = (names) => `${names.slice(0, 3).join(', ')}${names.length > 3 ? ` and ${names.length - 3} more` : ''}`;
  const added = [...B.entries()].filter(([k]) => !A.has(k)).map(([, h]) => h.name);
  const removed = [...A.entries()].filter(([k]) => !B.has(k)).map(([, h]) => h.name);
  const changed = [...B.entries()].filter(([k, h]) => A.has(k) && ['category', ...HW_FIELDS].some((f) => A.get(k)[f] !== h[f])).map(([, h]) => h.name);
  const out = [];
  if (changed.length) out.push(`Changed: ${few(changed)}`);
  if (added.length) out.push(`Added: ${few(added)}`);
  if (removed.length) out.push(`Removed: ${few(removed)}`);
  return out.length ? out : ['No changes'];
}

async function showHistory(of) {
  const box = $(`#${of}History`);
  box.hidden = false;
  box.innerHTML = '<p class="muted"><span class="spinner"></span>Loading…</p>';
  try {
    historyLists[of] = (await api('history', { params: { of } })) || [];
  } catch (err) {
    box.innerHTML = `<p class="error-text">${esc(err.message)}</p>`;
    return;
  }
  const list = historyLists[of];
  if (!list.length) { box.innerHTML = '<p class="muted">No saves recorded yet. History starts with the next save.</p>'; return; }
  const diff = of === 'settings' ? settingsChanges : hardwareChanges;
  box.innerHTML = `<table class="history"><thead><tr><th>Saved</th><th>By</th><th>What changed</th><th></th></tr></thead><tbody>${list.map((h, i) => {
    const changes = diff(list[i + 1]?.data, h.data);
    return `<tr><td class="nowrap">${esc(fmtTime(h.time))}</td><td>${esc(h.role === 'before history' ? '—' : `${h.role || ''} login`)}</td>
      <td>${changes.map(esc).join('<br>')}</td>
      <td>${i === 0 ? '<span class="muted">Current</span>' : `<button type="button" class="btn small" data-restore="${of}:${i}">Load this version</button>`}</td></tr>`;
  }).join('')}</tbody></table>`;
}

function restoreHistory(of, i) {
  const h = historyLists[of][i];
  if (!h) return;
  if (of === 'settings') {
    fillSettingsForm(mergeSettings(h.data)); // migrates an old version to today's format; still needs Save
    $('#settingsForm').scrollIntoView({ behavior: 'smooth' });
  } else {
    if (hwDirty && !confirm('Replace your unsaved hardware price changes with this older version?')) return;
    hardware = clone(h.data);
    setHwDirty(true);
    renderHardware();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  toast(`Loaded the version saved ${fmtTime(h.time)}. Check it, then save to put it back.`);
}

/* ================================================================== print */

const fmtTime = (iso) => new Date(iso).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });

// What the customer actually took, going by the amounts: a corrected trade could have its type say one
// thing and its amounts another (store credit, $0 credit, $40 cash), and the amounts are what was paid.
function payoutKind(p) {
  if (!p) return '';
  const cash = p.cash > 0;
  const credit = p.credit > 0;
  return cash && credit ? 'split' : cash ? 'cash' : credit ? 'credit' : p.type || '';
}

function payoutText(p) {
  if (!p) return '';
  const kind = payoutKind(p);
  if (kind === 'cash') return `${money(p.cash)} cash`;
  if (kind === 'credit') return `${money(p.credit)} store credit`;
  return `${money(p.cash)} cash + ${money(p.credit)} store credit`;
}

// Snapshot of the current trade's lines, in the same shape the trade log stores.
function tradeItems() {
  return trade.lines.filter((l) => !l.pending && !l.failed).map((l) => {
    const p = priceLine(l);
    return {
      name: l.name || 'Custom item', platform: l.platform || '', type: CATEGORIES[l.category] || '', condition: conditionLabel(l),
      qty: l.qty, cash: p.cash, credit: p.credit, dontBuy: p.dontBuy || undefined,
      deductions: lineDeductions(l).filter((d) => !(p.scratchWaived && d.resurface)).map((d) => d.label), note: p.guide?.note || undefined, upc: l.upc || undefined, serial: l.serial || undefined,
      creditBonus: p.customCredit ? l.creditBonus : undefined,
      cashEdited: p.cashEdited || undefined,
      ...(p.noManual ? { noManualPricing: { ...p.noManual, staffCashOverride: !!p.cashEdited }, note: [p.guide?.note, tradeManualNote(p)].filter(Boolean).join(' · ') } : {}),
      ...(l.source === 'bulk' ? { type: 'TCG bulk', condition: '', detail: bulkBreakdown(l.bulkItems) } : {}),
    };
  });
}

const creditBonusText = (it) => (it.creditBonus != null ? `Custom store credit +${it.creditBonus}%` : '');

// One printed sheet for both quotes (current trade) and receipts (a logged trade).
function printSheet({ receipt, time, customer, items, totals, payout, staff, id, edits }) {
  const rows = items.map((it) => {
    const detail = [it.detail, it.platform, it.condition, ...(it.deductions || []), creditBonusText(it), it.serial ? `Serial ${it.serial}` : ''].filter(Boolean).join(' · ');
    const cell = (c) => (it.dontBuy ? 'Not buying' : c == null ? '—' : money(c * it.qty));
    return `<tr><td>${esc(it.name)}${detail ? `<div class="sub">${esc(detail)}</div>` : ''}</td>
      <td class="num">${it.qty}</td><td class="num">${cell(it.cash)}</td><td class="num">${cell(it.credit)}</td></tr>`;
  }).join('');
  const meta = [receipt ? 'Trade-in receipt' : 'Trade-in quote', receipt && id ? `Trade #${id}` : '', fmtTime(time), customer, receipt && staff ? `Bought in by ${staff}` : '',
    receipt && edits?.length ? `Corrected ${fmtTime(edits[edits.length - 1].time)}` : ''].filter(Boolean);
  $('#printArea').innerHTML = `
    <h1>${esc(settings.shopName)}</h1>
    <p class="print-meta">${meta.map(esc).join(' · ')}</p>
    <table><thead><tr><th>Item</th><th class="num">Qty</th><th class="num">Cash</th><th class="num">Store credit</th></tr></thead>
    <tbody>${rows}</tbody>
    <tfoot><tr><td>Total (${totals.count} items)</td><td></td><td class="num">${money(totals.cash)}</td><td class="num">${money(totals.credit)}</td></tr></tfoot></table>
    ${totalsNote(totals) ? `<p class="print-meta">${esc(totalsNote(totals))}</p>` : ''}
    ${payout ? `<p class="print-payout">${receipt ? 'Paid' : 'Customer is taking'}: <strong>${esc(payoutText(payout))}</strong></p>` : ''}
    ${receipt ? '<p class="print-sign">Customer signature: ______________________________</p>' : ''}
    ${settings.quoteFooter ? `<p class="print-footer">${esc(settings.quoteFooter)}</p>` : ''}`;
  window.print();
}

function printQuote() {
  const items = tradeItems();
  if (!items.length) { toast('Add some items first.'); return; }
  const t = tradeTotals();
  const split = trade.split ? splitPayout(t, trade.split.amount ?? 0, trade.split.by) : null;
  printSheet({
    time: new Date().toISOString(), customer: trade.customer, items, totals: t,
    payout: split ? { type: 'split', ...split } : null,
  });
}

/* ================================================================== split payout */

// Customer takes part in cash; the rest becomes store credit in proportion
// (credit rates differ by category, so this keeps every item's cash/credit ratio).
// Staff type either part (by = 'cash' or 'credit'); the other is worked out from it.
// Both parts round to whole dollars, like the totals.
function splitPayout(t, amount, by = 'cash') {
  const other = by === 'cash' ? 'credit' : 'cash';
  if (amount == null || Number.isNaN(amount) || t[by] <= 0) return null;
  const typed = roundTotal(Math.min(Math.max(0, amount), t[by]));
  // Subtract in cents first. 1 - 9/10 otherwise puts $1.50 just below the tie.
  return { [by]: typed, [other]: roundTotal(t[other] * (t[by] - typed) / t[by]) };
}

const SPLIT_INPUTS = { cash: '#splitCash', credit: '#splitCredit' };
const PAY_SPLIT_INPUTS = { cash: '#paySplitCash', credit: '#paySplitCredit' };

// What a split box shows: the typed part as typed, the other part worked out from it.
function splitShown(t, k) {
  const { by, amount } = trade.split;
  if (k === by) return plain(amount);
  const s = splitPayout(t, amount ?? 0, by);
  return plain(s ? s[k] : null);
}

function renderSplit(t) {
  const open = !!trade.split;
  $('#splitBtn').hidden = open;
  $('#splitBox').hidden = !open;
  if (!open) return;
  for (const [k, sel] of Object.entries(SPLIT_INPUTS)) {
    const input = $(sel);
    if (document.activeElement !== input) input.value = splitShown(t, k);
  }
}

/* ================================================================== complete trade + trade log */

const SERIAL_CATEGORIES = ['console', 'handheld'];

function tradeSerialRequired(line) {
  // Older saved trades may have imported a special-edition system as a game.
  // Recognize it for ID/serial checks without rewriting its agreed payout/category.
  const category = ['game', 'pokemon', 'other'].includes(line.category)
    ? guessCategory(line.name || '', line.genre) : line.category;
  if (!SERIAL_CATEGORIES.includes(category)) return false;
  const name = norm(`${line.name || ''} ${line.platform || ''} ${line.matchedFrom || ''}`);
  const condition = norm(line.condition || '');
  const sealedName = name.replace(/\b(?:not|never) (?:factory )?sealed\b|\bun sealed\b/g, '');
  if (['new', 'sealed'].includes(condition) || /\b(?:sealed|brand new|new in box)\b/.test(sealedName)) return true;
  return /\b(?:switch(?: 2| oled| lite)?|xbox series [sx]|ps ?[45]|playstation ?[45]|[23]ds)\b/.test(name)
    || PC_HANDHELD_RE.test(name)
    || (line.category === 'handheld' && /^(?:pc|windows|handheld pc|pc handheld)$/i.test((line.platform || '').trim()));
}

function tradeSerialFields(lines) {
  return lines.filter(tradeSerialRequired).map((l) => `<label>Serial number – ${esc(l.name)} (required)${l.qty > 1 ? ` (×${l.qty}, separate with commas)` : ''}
    <input type="text" data-serial="${esc(l.id)}" value="${esc(l.serial || '')}" required autocomplete="off" spellcheck="false"></label>`).join('');
}

function tradeSerialIssue(lines) {
  for (const line of lines.filter((l) => !l.pending && !l.failed && tradeSerialRequired(l))) {
    const count = String(line.serial || '').split(',').filter((s) => s.trim()).length;
    const qty = Math.max(1, Number(line.qty) || 1);
    if (count !== qty) return `Enter ${qty === 1 ? 'a serial number' : `${qty} serial numbers, separated by commas,`} for ${line.name}.`;
  }
  return null;
}

// Buying-guide Complete means usable with cables/controller, not an original box.
function tradePcCondition(line) {
  return ['unit', 'complete'].includes(line.condition) ? 'loose' : line.condition;
}

function tradePcReference(line) {
  if (isCaseManualLine(line)) {
    const value = caseManualValue(line);
    return value == null ? null : { value, id: line.pcId || null, name: line.name, method: 'cib-minus-loose' };
  }
  if (tradeNoManual(line)) {
    const estimate = tradeNoManualValue(line);
    return estimate ? { ...estimate, id: line.pcId || null, name: line.name } : null;
  }
  const condition = tradePcCondition(line);
  const key = condition === MANUAL_ONLY ? MANUAL_KEY : condition === CASE_ONLY ? BOX_KEY : PC_FIELDS.market[condition];
  if (!['pc', 'hw'].includes(line.source) || !key) return null;
  const direct = line.prices?.[key];
  if (Number.isFinite(direct) && direct > 0) return { value: direct, id: line.pcId || line.matchedPcId || null, name: line.matchedFrom || line.name };
  const auto = line.consoleMarket;
  const value = auto?.signature === consoleMarketSignature(line) ? auto.prices?.[key] : null;
  return Number.isFinite(value) && value > 0 ? { value, id: auto.id, name: auto.name } : null;
}
const tradePcValue = (line) => tradePcReference(line)?.value ?? null;

// Match a base model, not a seller title. Leftover words reject bundles/editions/accessories.
function consoleMarketKey(name) {
  return norm(name).replace(/\bplay station\b/g, 'playstation').replace(/\bps ?([1-5])\b/g, 'playstation $1')
    .replace(/\bplaystation 1\b/g, 'playstation').replace(/\bgameboy\b/g, 'game boy')
    .replace(/\bnintendo entertainment system\b/g, 'nes').replace(/\bsuper nintendo\b/g, 'snes')
    .replace(/\bnintendo 64\b/g, 'n64').replace(/\b(?:sony|nintendo|microsoft)\b/g, '')
    .replace(/\bdigital (?:edition|version)\b/g, 'digital')
    .replace(/\b(?:with )?(?:gray|grey|blue and red|neon blue and red) joy cons?\b/g, '')
    .replace(/\b\d+\s*(?:gb|tb)\b/g, '')
    .replace(/\b(?:console|system|original|standard|matte|jet|onyx|charcoal|cosmic|polar|arctic|glacier|indigo|black|white|gray|grey|silver|blue|red|purple|turquoise|yellow)\b/g, '')
    .replace(/\s+/g, ' ').trim();
}

function consoleMarketProfile(line) {
  if (line.source !== 'hw' || !['console', 'handheld'].includes(line.category)
    || !PC_FIELDS.market[tradePcCondition(line)]) return null;
  let name = (line.name || '').replace(/\([^)]*\)/g, '').trim();
  const aliases = [
    [/^ps1\s*\/\s*psone$/i, 'Playstation'], [/^ps2 fat\s*\/\s*slim$/i, 'Playstation 2'],
    [/^ps3 2 usb port$/i, 'Playstation 3 40GB'],
    [/^ps3 backwards compatible 4 usb port.*\bA$/i, 'Playstation 3 60GB'],
    [/^ps3 backwards compatible 4 usb port.*\bE$/i, 'Playstation 3 80GB Backward Compatible'],
    [/^ps5 disc$/i, 'Playstation 5'], [/^ps5 digital$/i, 'Playstation 5 Digital Edition'],
    [/^xbox 360 fat.*non.hdmi$/i, 'Xbox 360 20GB'], [/^xbox 360 fat.*hdmi$/i, 'Xbox 360 20GB With HDMI'],
    [/^xbox 360 slim\s*\/\s*e$/i, 'Xbox 360 Slim 4GB'],
    [/^nes top loader$/i, 'NES Top Loader'], [/^snes jr\.?$/i, 'Super Nintendo Jr'],
    [/^wii.*gamecube/i, 'Wii'], [/^sega genesis$/i, 'Sega Genesis Model 1'],
    [/^sega master system 1$/i, 'Sega Master System'], [/^sega master system 2$/i, 'Sega Master System II'],
    [/^game boy original$/i, 'Game Boy'], [/^ps portal$/i, 'Playstation Portal'],
    [/^psp$/i, 'PSP 1000'], [/^ps vita$/i, 'Playstation Vita'], [/^atari lynx\s*\/\s*lynx 2$/i, 'Atari Lynx'],
  ];
  for (const [pattern, base] of aliases) if (pattern.test(name)) { name = base; break; }
  const capacity = name.match(/\b(\d+)\s*(gb|tb)\b/i);
  return { key: consoleMarketKey(name), query: `${name} system`, capacity: capacity ? Number(capacity[1]) * (capacity[2].toLowerCase() === 'tb' ? 1000 : 1) : null };
}

const consoleMarketSignature = (line) => `${line.category}:${line.name}`;
function selectBaseConsole(products, profile) {
  const capacity = (p) => { const m = p['product-name']?.match(/\b(\d+)\s*(gb|tb)\b/i); return m ? Number(m[1]) * (m[2].toLowerCase() === 'tb' ? 1000 : 1) : 0; };
  const color = (p) => /\bblack\b/i.test(p['product-name']) ? 0 : /\bgr[ae]y\b/i.test(p['product-name']) ? 1 : 2;
  return products.filter((p) => /^\d+$/.test(String(p.id))
    && !/\b(?:pal|jp|japan|japanese|europe|import)\b/i.test(`${p['console-name']} ${p['product-name']}`)
    && (!p.genre || /^systems?$/i.test(p.genre))
    && consoleMarketKey(p['product-name'] || '') === profile.key
    && (profile.capacity == null || capacity(p) === profile.capacity))
    .sort((a, b) => capacity(a) - capacity(b) || color(a) - color(b) || String(a.id).localeCompare(String(b.id), 'en', { numeric: true }))[0] || null;
}

const consoleMarketLookups = new Map();
const consoleMarketAttempts = new WeakMap();
let consoleMarketQueue = Promise.resolve();
function fetchBaseConsole(profile) {
  const key = profile.query;
  const cached = consoleMarketLookups.get(key);
  if (cached && Date.now() - cached.time < 30 * 60 * 1000) return cached.promise;
  const promise = consoleMarketQueue.then(async () => {
    const selected = selectBaseConsole(await PC.search(profile.query), profile);
    if (!selected) return null;
    const full = await PC.byId(selected.id);
    return selectBaseConsole([full], profile) ? pcInfo(full) : null;
  });
  consoleMarketQueue = promise.catch(() => null);
  consoleMarketLookups.set(key, { time: Date.now(), promise });
  promise.catch(() => { if (consoleMarketLookups.get(key)?.promise === promise) consoleMarketLookups.delete(key); });
  return promise;
}

function consoleMarketPending() {
  return trade.lines.filter((l) => consoleMarketAttempts.get(l)?.pending).length;
}

function ensureTradeConsoleReferences() {
  if (!tokenSet) return;
  for (const line of trade.lines) {
    if (line.pending || line.failed || priceLine(line).dontBuy || tradePcValue(line) != null) continue;
    const profile = consoleMarketProfile(line);
    if (!profile) continue;
    const signature = consoleMarketSignature(line);
    const previous = consoleMarketAttempts.get(line);
    if (previous?.signature === signature && (previous.pending || Date.now() - previous.time < 60000)) continue;
    const attempt = { signature, time: Date.now(), pending: true };
    consoleMarketAttempts.set(line, attempt);
    fetchBaseConsole(profile).then((pc) => {
      if (!pc || !trade.lines.includes(line) || consoleMarketSignature(line) !== signature || tradePcValue(line) != null) return;
      // Separate from payout prices: never alter CIB/New buying bases, overrides or deductions.
      line.consoleMarket = { ...pc, signature };
      saveTrade();
    }).catch(() => { /* Missing reference stays visible; staff can retry or choose manually. */ })
      .finally(() => { attempt.pending = false; if ($('#completeDialog').open) renderCompletePc(); });
  }
}

function renderCompletePc() {
  const pc = tradePriceChartingTotal();
  const pending = consoleMarketPending();
  $('#completePcValue').textContent = pending ? 'Checking console values…' : pc.count ? money(pc.total) : 'Unavailable';
  $('#completePcNote').textContent = pending ? 'Matching base console models automatically.' : pc.missing
    ? `Partial total · ${pc.missing} item${pc.missing === 1 ? '' : 's'} without a matching PriceCharting value. Selected condition × quantity; not the payout.`
    : 'Selected condition × quantity; not the payout.';
  if (trade.lines.some(tradeNoManual)) $('#completePcNote').textContent += ' No-manual games use a component-value estimate.';
  $('#completePcMatches').innerHTML = pending ? '' : trade.lines.filter((l) => !l.pending && !l.failed && l.source === 'hw' && !priceLine(l).dontBuy
    && PC_FIELDS.market[tradePcCondition(l)] && tradePcValue(l) == null)
    .map((l) => `<button type="button" class="link" data-pc-match="${esc(l.id)}">Match ${esc(l.name)} on PriceCharting</button>`).join('<br>');
}

// Reference value only: never substitute the buying-guide price or staff offer.
function tradePriceChartingTotal(lines = trade.lines) {
  let total = 0, count = 0, missing = 0;
  for (const line of lines) {
    if (line.pending || line.failed || priceLine(line).dontBuy) continue;
    const value = tradePcValue(line);
    if (value == null) { missing += line.qty; continue; }
    total += value * line.qty;
    count += line.qty;
  }
  return { total, count, missing };
}

function tradePcSnapshot() {
  return { ...tradePriceChartingTotal(), capturedAt: new Date().toISOString(),
    items: trade.lines.filter((l) => !l.pending && !l.failed && !priceLine(l).dontBuy).map((l) => ({
      name: l.name, qty: l.qty, condition: tradeNoManual(l) ? TRADE_NO_MANUAL_LABEL : tradePcCondition(l), value: tradePcValue(l),
      ...(tradeNoManual(l) ? { valuation: tradeNoManualValue(l)?.method || null } : {}),
      pcId: tradePcReference(l)?.id || null, matchedFrom: tradePcReference(l)?.name || null,
    })) };
}

function openComplete() {
  if (tradeManualPending()) { toast('Wait for the box/manual prices to finish loading.'); return; }
  const t = tradeTotals();
  const lines = trade.lines.filter((l) => !l.pending && !l.failed);
  if (!lines.length) { toast('Add some items first.'); return; }
  if (trade.lines.some((l) => l.pending)) { toast('Wait for the lookups to finish.'); return; }
  if (t.missing) { toast(`${t.missing} item${t.missing === 1 ? '' : 's'} still need a price.`, 'error'); return; }
  const f = $('#completeForm').elements;
  ensureTradeConsoleReferences();
  renderCompletePc();
  $('#payCash').textContent = money(t.cash);
  renderCompleteCredit();
  f.payout.value = trade.split ? 'split' : 'credit';
  dialogSplitBy = trade.split?.by || 'cash';
  $(PAY_SPLIT_INPUTS[dialogSplitBy]).value = plain(trade.split?.amount ?? null);
  updateDialogSplit();
  // Staff and customer names belong to this trade only: both start blank on every new trade.
  $('#staffName').value = trade.staff || '';
  $('#completeCustomer').value = trade.customer || '';
  $('#completeNotes').value = '';
  $('#serialFields').innerHTML = tradeSerialFields(lines);
  $('#idCheckRow').hidden = !lines.some(tradeSerialRequired);
  $('#idChecked').checked = false;
  $('#completeError').textContent = '';
  $('#completeDialog').showModal();
  $(!trade.staff ? '#staffName' : !trade.customer ? '#completeCustomer' : '#completeSave').focus();
}

// The dialog's split part staff typed last ('cash' or 'credit'); the other box is worked out from it.
let dialogSplitBy = 'cash';

function updateDialogSplit() {
  const other = dialogSplitBy === 'cash' ? 'credit' : 'cash';
  const s = splitPayout(tradeTotals(), parseMoney($(PAY_SPLIT_INPUTS[dialogSplitBy]).value) ?? 0, dialogSplitBy);
  $(PAY_SPLIT_INPUTS[other]).value = plain(s ? s[other] : null);
}

// True while a completed trade is being sent, so a double-click can't log it twice.
let completing = false;

async function saveCompleted(print) {
  if (completing) return;
  const error = $('#completeError');
  error.textContent = '';
  if (consoleMarketPending()) { error.textContent = 'Wait for the console market values to finish checking.'; return; }
  if (tradeManualPending()) { error.textContent = 'Wait for the box/manual prices to finish loading.'; return; }
  let t = tradeTotals();
  const staff = $('#staffName').value.trim();
  const customer = $('#completeCustomer').value.trim();
  if (!staff) { error.textContent = 'Enter your name.'; $('#staffName').focus(); return; }
  if (!customer) { error.textContent = "Enter the customer's name."; $('#completeCustomer').focus(); return; }
  let payout;
  const type = $('#completeForm').elements.payout.value;
  if (type === 'credit' || type === 'split') {
    if (!applyCreditTotal($('#payCredit').value)) {
      error.textContent = 'Enter a valid store credit total.'; $('#payCredit').focus(); return;
    }
    t = tradeTotals();
  }
  if (type === 'cash') payout = { type, cash: t.cash, credit: 0 };
  else if (type === 'credit') payout = { type, cash: 0, credit: t.credit };
  else {
    const s = splitPayout(t, parseMoney($(PAY_SPLIT_INPUTS[dialogSplitBy]).value), dialogSplitBy);
    if (!s) { error.textContent = 'Enter how much of it is cash or store credit.'; return; }
    payout = { type: 'split', ...s };
  }
  $$('#serialFields [data-serial]').forEach((input) => {
    const line = trade.lines.find((l) => l.id === input.dataset.serial);
    if (line) line.serial = input.value.trim();
  });
  const serialIssue = tradeSerialIssue(trade.lines);
  if (serialIssue) { error.textContent = serialIssue; return; }
  const needsId = trade.lines.some((l) => !l.pending && !l.failed && tradeSerialRequired(l));
  if (needsId && !$('#idChecked').checked) { error.textContent = "Check the customer's photo ID for the items requiring serial numbers."; return; }
  Object.assign(trade, { staff, customer });
  saveTrade();
  const record = {
    priceCharting: tradePcSnapshot(),
    staff, customer, payout, totals: { cash: t.cash, credit: t.credit, count: t.count, adjustedFrom: t.adjustedFrom, creditAdjustedFrom: t.creditAdjustedFrom },
    idChecked: needsId || undefined, notes: $('#completeNotes').value.trim() || undefined, items: tradeItems(),
  };
  let saved;
  const buttons = $$('#completeSave, #completePrint');
  completing = true;
  buttons.forEach((b) => { b.disabled = true; });
  try {
    saved = await api('trades', { method: 'POST', body: record });
  } catch (err) {
    error.textContent = `Couldn't save the trade: ${err.message}`;
    return;
  } finally {
    completing = false;
    buttons.forEach((b) => { b.disabled = false; });
  }
  $('#completeDialog').close();
  if (print) printSheet({ ...record, receipt: true, time: saved.time, id: saved.id });
  resetTrade();
  toast(`Trade${saved?.id ? ` #${saved.id}` : ''} saved to the trade log.`);
}

// New trade: empty list, and the staff and customer names start blank again.
function resetTrade() {
  Object.assign(trade, { lines: [], customer: '', staff: '', split: null, cashTotal: null, creditTotal: null, bulk: { counts: {}, lineId: null } });
  $('#customerName').value = '';
  commit();
  focusScan();
}

/* ---------------------------------------------------------------- held trades */

// Hold the current trade (the customer is still shopping, or went to get more games) and start another.
// Held trades live on this computer only (localStorage), with the prices they had when held.
const HELD_KEY = 'p2w-held-trades';
let heldTrades = store.get(HELD_KEY, []);

const heldEntry = () => ({ id: uid(), heldAt: new Date().toISOString(), trade: clone(trade) });

function holdTrade() {
  if (trade.lines.some((l) => l.pending)) { toast('Wait for the lookups to finish.'); return; }
  if (!trade.lines.some((l) => !l.failed)) { toast('Add some items first.'); return; }
  const who = trade.customer.trim() || 'The trade';
  heldTrades.unshift(heldEntry());
  store.set(HELD_KEY, heldTrades);
  resetTrade();
  renderHeld();
  toast(`${who} is on hold. Pick it from “Held trades” to finish it.`);
}

function resumeHeld(id) {
  const i = heldTrades.findIndex((h) => h.id === id);
  if (i < 0) return;
  if (trade.lines.some((l) => l.pending)) { toast('Wait for the lookups to finish.'); return; }
  const [h] = heldTrades.splice(i, 1);
  if (trade.lines.length) heldTrades.unshift(heldEntry()); // swap: the open trade goes on hold instead
  store.set(HELD_KEY, heldTrades);
  Object.assign(trade, { customer: '', staff: '', split: null, cashTotal: null, creditTotal: null, bulk: { counts: {}, lineId: null } }, h.trade);
  $('#customerName').value = trade.customer || '';
  commit();
  renderHeld();
  focusScan();
  toast(`Back to ${trade.customer || 'the held trade'}.`);
}

function renderHeld() {
  const sel = $('#heldSelect');
  sel.hidden = !heldTrades.length;
  const items = (t) => t.lines.filter((l) => !l.pending && !l.failed).reduce((n, l) => n + (l.qty || 1), 0);
  sel.innerHTML = `<option value="">Held trades (${heldTrades.length})…</option>${heldTrades.map((h) => `<option value="${esc(h.id)}">
    ${esc(h.trade.customer || 'No name')} · ${items(h.trade)} item${items(h.trade) === 1 ? '' : 's'} · held ${esc(fmtTime(h.heldAt))}</option>`).join('')}`;
}

/* ---------------------------------------------------------------- trade log */

let logRecords = [];
let logQuery = {}; // what the shown records were loaded with (for the export's file name)

// A local calendar day (YYYY-MM-DD, from a date box) -> the UTC time it starts at, in the trade log's format.
function dayStartIso(day, addDays = 0) {
  const d = new Date(`${day}T00:00:00`);
  d.setDate(d.getDate() + addDays);
  return d.toISOString().replace(/\.\d{3}Z$/, '+00:00');
}
const localDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

async function loadLog() {
  const q = $('#logSearch').value.trim();
  const from = $('#logFrom').value;
  const to = $('#logTo').value;
  if (from && to && to < from) { toast('The "To" date is before the "From" date.', 'error'); return; }
  const params = {};
  if (q) params.q = q;
  if (from) params.from = dayStartIso(from);
  if (to) params.to = dayStartIso(to, 1); // through the end of that day
  $('#logNote').textContent = 'Loading…';
  try {
    logRecords = (await api('trades', { params })) || [];
  } catch (err) {
    $('#logNote').textContent = err.message;
    return;
  }
  // The shop PC's offline server ignores from/to, so the range is applied here too.
  const inRange = (r) => (!params.from || new Date(r.time) >= new Date(params.from)) && (!params.to || new Date(r.time) < new Date(params.to));
  logRecords = logRecords.filter(inRange);
  logQuery = { q, from, to };
  $('#logBody').innerHTML = logRecords.map(logRowHtml).join('')
    || `<tr><td colspan="5" class="empty-cell">${q || from || to ? 'No trades match.' : 'No trades yet. They show up here after “Complete trade”.'}</td></tr>`;
  renderLogSummary(from || to);
  const cap = from || to ? 2000 : 100;
  $('#logNote').textContent = logRecords.length >= cap
    ? `Showing the newest ${cap}.${from || to ? ' Pick a shorter date range to see them all.' : ' Pick dates or search to find older trades.'}` : '';
}

// Totals of what was actually paid out (the payout chosen at "Complete trade"), for the trades shown.
function logTotals(records) {
  return records.reduce((t, r) => ({
    trades: t.trades + 1,
    items: t.items + (r.totals?.count ?? (r.items || []).length),
    cash: t.cash + (r.payout?.cash || 0),
    credit: t.credit + (r.payout?.credit || 0),
  }), { trades: 0, items: 0, cash: 0, credit: 0 });
}

function renderLogSummary(show) {
  const el = $('#logSummary');
  el.hidden = !show || !logRecords.length;
  if (el.hidden) return;
  const t = logTotals(logRecords);
  el.innerHTML = `<strong>${t.trades}</strong> trade${t.trades === 1 ? '' : 's'} · ${t.items} item${t.items === 1 ? '' : 's'} · `
    + `<strong>${money(t.cash)}</strong> cash paid out · <strong>${money(t.credit)}</strong> store credit issued`;
}

// One row per trade, for a spreadsheet or the bookkeeper.
function exportLog() {
  if (!logRecords.length) { toast('Search or pick dates first, then export what is shown.'); return; }
  const cell = (v) => { const s = String(v ?? ''); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const dollars = (c) => (c == null ? '' : (c / 100).toFixed(2));
  const rows = logRecords.map((r) => [
    fmtTime(r.time), r.id || '', r.customer || '', r.staff || '', r.totals?.count ?? (r.items || []).length,
    payoutKind(r.payout), dollars(r.payout?.cash || 0), dollars(r.payout?.credit || 0),
    dollars(r.totals?.cash), dollars(r.totals?.credit), r.idChecked ? 'yes' : '',
    (r.items || []).map((it) => `${it.qty > 1 ? `${it.qty} × ` : ''}${it.name}${it.platform ? ` (${it.platform})` : ''}${it.serial ? ` [serial ${it.serial}]` : ''}`).join('; '),
    r.notes || '',
    (r.edits || []).map((e) => `${fmtTime(e.time)}: ${e.reason || ''}`).join('; '),
    r.priceCharting?.count ? dollars(r.priceCharting.total) : '', r.priceCharting?.missing ?? '',
  ]);
  const head = ['Date', 'Trade #', 'Customer', 'Staff', 'Items', 'Payout', 'Cash paid', 'Store credit issued', 'Cash offer', 'Store credit offer', 'Photo ID checked', 'Items list', 'Notes', 'Edits', 'PriceCharting value at completion', 'Items missing PriceCharting value'];
  const csv = [head, ...rows].map((r) => r.map(cell).join(',')).join('\r\n');
  const { from, to } = logQuery;
  const name = `trade-log${from ? `-${from}` : ''}${to && to !== from ? `-to-${to}` : ''}.csv`;
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([`﻿${csv}`], { type: 'text/csv' })), download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function logRowHtml(r, i) {
  return `<tr class="log-row" data-i="${i}">
      <td>${esc(fmtTime(r.time))}${r.id ? `<div class="sub">#${esc(r.id)}</div>` : ''}</td><td>${esc(r.customer || '—')}</td><td>${esc(r.staff || '')}</td>
      <td class="num">${r.totals?.count ?? (r.items || []).length}</td>
      <td>${esc(payoutText(r.payout))}${r.edits?.length ? ' <span class="badge info">edited</span>' : ''}</td></tr>`;
}

function logDetailHtml(r, i) {
  const items = (r.items || []).map((it) => {
    const detail = [it.detail, it.platform, it.type, it.condition, ...(it.deductions || []), creditBonusText(it), it.cashEdited ? 'Cash edited' : '', it.serial ? `Serial ${it.serial}` : '', it.note].filter(Boolean).join(' · ');
    const cell = (c) => (it.dontBuy ? 'Not buying' : money(c == null ? null : c * it.qty));
    return `<tr><td>${esc(it.name)}<div class="sub">${esc(detail)}</div></td><td class="num">${it.qty}</td><td class="num">${cell(it.cash)}</td><td class="num">${cell(it.credit)}</td></tr>`;
  }).join('');
  const facts = [r.idChecked ? 'Photo ID checked' : '', r.notes ? `Notes: ${r.notes}` : '', `Logged by ${r.staff}${r.role ? ` (${r.role} login)` : ''}`].filter(Boolean);
  return `<tr class="log-detail"><td colspan="5">
    <p><strong>PriceCharting value at completion: ${r.priceCharting ? (r.priceCharting.count ? money(r.priceCharting.total) : 'Unavailable') : 'Not recorded'}</strong>
      ${r.priceCharting?.missing ? ` · Partial total (${esc(r.priceCharting.missing)} items without a value)` : ''}
      ${r.priceCharting && r.edits?.some((e) => e.before?.items) ? '<br><small>Original completion snapshot; later item corrections are not reflected.</small>' : ''}</p>
    <table class="log-items"><thead><tr><th>Item</th><th class="num">Qty</th><th class="num">Cash</th><th class="num">Credit</th></tr></thead><tbody>${items}</tbody></table>
    <p class="muted small-print">${facts.map(esc).join(' · ')}</p>
    ${logEditsHtml(r)}
    <div class="row-start">
      <button type="button" class="btn small" data-reprint="${i}">Print receipt</button>
      ${canEditLog() && r.id ? `<button type="button" class="btn small" data-log-edit="${i}">Edit trade</button>` : ''}
    </div></td></tr>`;
}

/* ---------------------------------------------------------------- editing a logged trade (managers) */

// Managers can correct a logged trade (PUT api.php?route=trades). Every edit needs a reason, and the
// server keeps what the trade looked like before on its "edits" list, shown under its details.
const canEditLog = () => auth.enabled && isManager();
const LOG_FIELD_LABELS = { customer: 'customer', staff: 'staff name', notes: 'notes', items: 'items', payout: 'payout', totals: 'totals' };

function logEditsHtml(r) {
  if (!r.edits?.length) return '';
  const was = (k, v) => {
    if (k === 'customer' || k === 'staff') return `${LOG_FIELD_LABELS[k]} was “${v || ''}”`;
    if (k === 'payout') return `payout was ${payoutText(v) || '—'}`;
    if (k === 'totals') return `totals were ${money(v?.cash)} cash / ${money(v?.credit)} credit`;
    if (k === 'items') return `items were ${(v || []).map((it) => `${it.qty > 1 ? `${it.qty} × ` : ''}${it.name} ${it.dontBuy ? '(not buying)' : `${money(it.cash)}/${money(it.credit)}`}`).join(', ')}`;
    return `${LOG_FIELD_LABELS[k] || k} changed`;
  };
  return `<div class="log-edits"><div class="eyebrow">Edits</div>${r.edits.map((e) => `<p class="small-print">
    <strong>${esc(fmtTime(e.time))}</strong>${e.role ? ` (${esc(e.role)} login)` : ''}: ${esc(e.reason || '')}
    <span class="muted">· ${esc(Object.entries(e.before || {}).map(([k, v]) => was(k, v)).join(' · '))}</span></p>`).join('')}</div>`;
}

const logEditField = (k, it) => `<input type="text" data-k="${k}" value="${esc(it[k] ?? '')}" autocomplete="off">`;
const logEditMoneyField = (k, v) => `<span class="money-input"><span>$</span><input type="text" inputmode="decimal" data-k="${k}" value="${esc(plain(v))}" autocomplete="off"></span>`;

// One item row in the editor; j = its index in the logged trade, or "new" for an added item.
function logEditItemRow(it, j) {
  return `<tr data-j="${j}">
      <td><input type="text" class="name-input" data-k="name" value="${esc(it.name || '')}" placeholder="Item" autocomplete="off"></td>
      <td>${logEditField('platform', it)}</td><td>${logEditField('condition', it)}</td>
      <td class="num"><input type="number" data-k="qty" min="1" step="1" value="${it.qty || 1}"></td>
      <td class="num">${logEditMoneyField('cash', it.cash)}${it.dontBuy ? '<div class="sub">Not buying</div>' : ''}</td>
      <td class="num">${logEditMoneyField('credit', it.credit)}</td>
      <td>${logEditField('serial', it)}</td>
      <td><button type="button" class="icon-btn" data-edit-remove title="Remove item" aria-label="Remove item">×</button></td></tr>`;
}

function logEditorHtml(r, i) {
  const moneyField = logEditMoneyField;
  const p = r.payout || { type: 'cash', cash: 0, credit: 0 };
  return `<tr class="log-detail log-editing"><td colspan="5"><div class="log-edit" data-i="${i}">
    <div class="grid-2">
      <label>Customer <input type="text" data-f="customer" value="${esc(r.customer || '')}" autocomplete="off"></label>
      <label>Staff <input type="text" data-f="staff" value="${esc(r.staff || '')}" autocomplete="off"></label>
    </div>
    <div class="table-wrap"><table class="log-edit-items">
      <thead><tr><th>Item</th><th>System</th><th>Condition</th><th class="num">Qty</th><th class="num">Cash ea.</th><th class="num">Credit ea.</th><th>Serial</th><th></th></tr></thead>
      <tbody>${(r.items || []).map(logEditItemRow).join('')}</tbody></table></div>
    <div class="row-start"><button type="button" class="btn small" data-edit-add>+ Add item</button></div>
    <div class="log-edit-money">
      <label>Totals: cash ${moneyField('totalCash', r.totals?.cash)}</label>
      <label>credit ${moneyField('totalCredit', r.totals?.credit)}</label>
      <button type="button" class="btn small" data-edit-total>Total the items</button>
      <label>Customer took <select data-f="payoutType">
        ${['cash', 'credit', 'split'].map((t) => `<option value="${t}"${p.type === t ? ' selected' : ''}>${{ cash: 'Cash', credit: 'Store credit', split: 'Split' }[t]}</option>`).join('')}</select></label>
      <label>cash ${moneyField('payoutCash', p.cash)}</label>
      <label>credit ${moneyField('payoutCredit', p.credit)}</label>
    </div>
    <label>Notes <textarea data-f="notes" rows="2">${esc(r.notes || '')}</textarea></label>
    <label>Why is this being changed? (required, kept with the trade)
      <input type="text" data-f="reason" autocomplete="off" placeholder="e.g. Wrong price on Halo 3, customer was paid $12"></label>
    <p class="error-text" data-edit-error role="alert"></p>
    <div class="row-end">
      <button type="button" class="btn" data-edit-cancel>Cancel</button>
      <button type="button" class="btn primary" data-edit-save>Save changes</button>
    </div></div></td></tr>`;
}

// The editor's items as trade-log items: each existing item keeps its other fields (deductions, upc…);
// a key is only set when its box differs, so an untouched item stays exactly as logged.
function logEditItems(box, r) {
  return $$('.log-edit-items > tbody > tr[data-j]', box).map((tr) => {
    const j = tr.dataset.j;
    const it = j === 'new' ? { type: 'Other' } : clone(r.items[Number(j)]);
    const get = (k) => $(`[data-k="${k}"]`, tr).value.trim();
    for (const k of ['name', 'platform', 'condition', 'serial']) if (get(k) !== (it[k] ?? '')) it[k] = get(k);
    if (!it.name) throw new Error('Every item needs a name.');
    const qty = Number(get('qty'));
    if (!Number.isInteger(qty) || qty < 1) throw new Error(`Check the quantity for ${it.name}.`);
    if (qty !== it.qty) it.qty = qty;
    for (const k of ['cash', 'credit']) {
      const cents = parseMoney(get(k));
      if (Number.isNaN(cents)) throw new Error(`Check the ${k} amount for ${it.name}.`);
      if (cents !== (it[k] ?? null)) it[k] = cents;
    }
    if (it.dontBuy && it.cash > 0) delete it.dontBuy; // a price typed on a "not buying" item means it was bought
    return it;
  });
}

function logEditMoney(box, k) {
  const cents = parseMoney($(`[data-k="${k}"]`, box).value);
  if (cents == null || Number.isNaN(cents)) throw new Error('Check the totals and payout amounts.');
  return cents;
}

// Totals from the editor's items (rounded like a trade's totals), and the payout to match for cash / credit.
function logEditTotal(box) {
  let items;
  try { items = logEditItems(box, logRecords[Number(box.dataset.i)]); } catch (err) { $('[data-edit-error]', box).textContent = err.message; return; }
  const sum = (k) => roundTotal(items.filter((it) => !it.dontBuy).reduce((s, it) => s + (it[k] || 0) * it.qty, 0));
  $('[data-k="totalCash"]', box).value = plain(sum('cash'));
  $('[data-k="totalCredit"]', box).value = plain(sum('credit'));
  logEditPayoutFill(box);
}

function logEditPayoutFill(box) {
  const type = $('[data-f="payoutType"]', box).value;
  if (type === 'split') return; // staff type both parts of a split
  $('[data-k="payoutCash"]', box).value = type === 'cash' ? $('[data-k="totalCash"]', box).value : '0.00';
  $('[data-k="payoutCredit"]', box).value = type === 'credit' ? $('[data-k="totalCredit"]', box).value : '0.00';
}

async function saveLogEdit(box) {
  const i = Number(box.dataset.i);
  const r = logRecords[i];
  const error = $('[data-edit-error]', box);
  error.textContent = '';
  const val = (f) => $(`[data-f="${f}"]`, box).value.trim();
  const changes = {};
  try {
    for (const k of ['customer', 'staff']) {
      if (!val(k)) throw new Error(`${k === 'customer' ? 'Customer' : 'Staff'} can't be blank.`);
      if (val(k) !== (r[k] || '')) changes[k] = val(k);
    }
    if (val('notes') !== (r.notes || '')) changes.notes = val('notes');
    const items = logEditItems(box, r);
    if (!items.length) throw new Error('A trade needs at least one item. To cancel a trade, note it instead.');
    if (JSON.stringify(items) !== JSON.stringify(r.items)) changes.items = items;
    const totals = { cash: logEditMoney(box, 'totalCash'), credit: logEditMoney(box, 'totalCredit'), count: items.filter((it) => !it.dontBuy).reduce((n, it) => n + it.qty, 0) };
    if (totals.cash !== r.totals?.cash || totals.credit !== r.totals?.credit || totals.count !== r.totals?.count) changes.totals = totals;
    const payout = { type: val('payoutType'), cash: logEditMoney(box, 'payoutCash'), credit: logEditMoney(box, 'payoutCredit') };
    payout.type = payoutKind(payout); // the amounts decide, so the type can't contradict them
    if (payout.type !== r.payout?.type || payout.cash !== r.payout?.cash || payout.credit !== r.payout?.credit) changes.payout = payout;
  } catch (err) {
    error.textContent = err.message;
    return;
  }
  if (!Object.keys(changes).length) { error.textContent = 'Nothing was changed.'; return; }
  if (!val('reason')) { error.textContent = 'Say why the trade is being changed.'; $('[data-f="reason"]', box).focus(); return; }
  const btn = $('[data-edit-save]', box);
  btn.disabled = true;
  try {
    const res = await api('trades', { method: 'PUT', body: { id: r.id, month: r.time.slice(0, 7), reason: val('reason'), changes } });
    logRecords[i] = res.record;
  } catch (err) {
    error.textContent = `Couldn't save: ${err.message}`;
    btn.disabled = false;
    return;
  }
  const row = $(`#logBody tr.log-row[data-i="${i}"]`);
  box.closest('tr').remove();
  row.outerHTML = logRowHtml(logRecords[i], i);
  const fresh = $(`#logBody tr.log-row[data-i="${i}"]`);
  fresh.classList.add('open');
  fresh.insertAdjacentHTML('afterend', logDetailHtml(logRecords[i], i));
  renderLogSummary(logQuery.from || logQuery.to);
  toast('Trade updated. The change and its reason are kept with the trade.');
}

function onLogClick(e) {
  const reprint = e.target.closest('[data-reprint]');
  if (reprint) {
    const r = logRecords[Number(reprint.dataset.reprint)];
    printSheet({ ...r, receipt: true });
    return;
  }
  const edit = e.target.closest('[data-log-edit]');
  if (edit) {
    const i = Number(edit.dataset.logEdit);
    edit.closest('tr').outerHTML = logEditorHtml(logRecords[i], i);
    $(`#logBody .log-edit[data-i="${i}"] [data-f="reason"]`).scrollIntoView({ block: 'nearest' });
    return;
  }
  const box = e.target.closest('.log-edit');
  if (box) {
    if (e.target.closest('[data-edit-remove]')) e.target.closest('tr[data-j]').remove();
    else if (e.target.closest('[data-edit-add]')) {
      const body = $('.log-edit-items > tbody', box);
      body.insertAdjacentHTML('beforeend', logEditItemRow({ name: '', qty: 1, cash: 0, credit: 0 }, 'new'));
      $('[data-k="name"]', body.lastElementChild).focus();
    } else if (e.target.closest('[data-edit-total]')) logEditTotal(box);
    else if (e.target.closest('[data-edit-save]')) saveLogEdit(box);
    else if (e.target.closest('[data-edit-cancel]')) {
      const i = Number(box.dataset.i);
      box.closest('tr').outerHTML = logDetailHtml(logRecords[i], i);
    }
    return;
  }
  const row = e.target.closest('tr.log-row');
  if (!row) return;
  const editing = $('#logBody .log-edit');
  if (editing && !confirm('Close the trade you are editing without saving?')) return;
  const open = row.nextElementSibling?.classList.contains('log-detail');
  $$('#logBody tr.log-detail').forEach((d) => d.remove());
  $$('#logBody tr.log-row').forEach((r) => r.classList.remove('open'));
  if (!open) {
    row.insertAdjacentHTML('afterend', logDetailHtml(logRecords[Number(row.dataset.i)], row.dataset.i));
    row.classList.add('open');
  }
}

/* ================================================================== views + init */

/* ================================================================== TCG bulk tab */

// Rates come from the website's assets/bulk-rates.json (also shown on bulk-rates.html).
// price is dollars per `per` cards: per 1000 for per-1k rates, per 1 for per-card rates.
let bulkRates = null;
let bulkError = '';
// Counts being entered; lineId is set while editing a bulk line already on the trade.
trade.bulk = trade.bulk || { counts: {}, lineId: null };

const bulkRateText = (it) => (Number(it.per) === 1 ? `${money(Math.round(it.price * 100))} each`
  : `${money(Math.round(it.price * 100))} / ${Number(it.per) === 1000 ? '1k' : it.per}`);
const bulkItemTotal = (it, count) => Math.round((count * Math.round(it.price * 100)) / Number(it.per || 1));
// "2,350 × Pokémon – Commons"; Other TCGs items already name their game.
const bulkBreakdown = (items) => (items || []).map((i) => `${Number(i.count).toLocaleString('en-US')} × ${i.groupId === 'other' || !i.group ? i.name : `${i.group} – ${i.name}`}`).join(' · ');

async function loadBulkRates() {
  bulkError = '';
  try {
    const res = await fetch('../assets/bulk-rates.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    bulkRates = await res.json();
  } catch (err) {
    bulkError = `Couldn't load the bulk rates (${err.message}).`;
  }
  renderBulk();
}

function bulkGroups() {
  return (bulkRates?.groups || []).filter((g) => g.items?.length);
}

function renderBulk() {
  const box = $('#bulkGroups');
  if (bulkError) {
    box.innerHTML = `<div class="panel"><p class="error">${esc(bulkError)}</p><button type="button" class="btn" data-bulk-retry>Try again</button></div>`;
  } else if (!bulkRates) {
    box.innerHTML = '<p class="muted"><span class="spinner"></span>Loading bulk rates…</p>';
  } else {
    const counts = trade.bulk.counts;
    box.innerHTML = bulkGroups().map((g) => `<div class="table-wrap bulk-group">
      <table>
        <caption>${esc(g.name)}${g.note ? `<span class="muted">${esc(g.note)}</span>` : ''}</caption>
        <thead><tr><th>Item</th><th class="num">Rate</th><th class="num">Cards</th><th class="num">Pays</th></tr></thead>
        <tbody>${g.items.map((it) => `<tr>
          <td>${esc(it.name)}</td>
          <td class="num muted">${esc(bulkRateText(it))}</td>
          <td class="num"><input type="number" class="bulk-count" data-bulk="${esc(it.id)}" min="0" step="1" inputmode="numeric"
            value="${counts[it.id] || ''}" placeholder="0" aria-label="${esc(it.name)} cards"></td>
          <td class="num" data-bulk-total="${esc(it.id)}"></td></tr>`).join('')}</tbody>
      </table></div>`).join('');
  }
  updateBulkTotals();
}

// The rate items with a count, snapshotted (name/rate/total) so a logged trade keeps today's rates.
function bulkSelection() {
  const counts = trade.bulk.counts;
  return bulkGroups().flatMap((g) => g.items
    .filter((it) => counts[it.id] > 0)
    .map((it) => ({ id: it.id, name: it.name, group: g.name, groupId: g.id, count: counts[it.id], price: it.price, per: it.per, total: bulkItemTotal(it, counts[it.id]) })));
}

function updateBulkTotals() {
  for (const g of bulkGroups()) {
    for (const it of g.items) {
      const cell = $(`[data-bulk-total="${CSS.escape(it.id)}"]`);
      const n = trade.bulk.counts[it.id] || 0;
      if (cell) cell.innerHTML = n ? money(bulkItemTotal(it, n)) : '<span class="muted">—</span>';
    }
  }
  const sel = bulkSelection();
  const total = sel.reduce((sum, i) => sum + i.total, 0);
  const cards = sel.reduce((sum, i) => sum + i.count, 0);
  $('#bulkTotal').textContent = money(total);
  $('#bulkCount').textContent = cards ? `${cards.toLocaleString('en-US')} cards` : '';
  const editing = trade.lines.some((l) => l.id === trade.bulk.lineId);
  const btn = $('#bulkAdd');
  btn.textContent = editing ? 'Update trade line' : 'Add to trade';
  btn.disabled = total <= 0;
}

function addBulkToTrade() {
  const items = bulkSelection();
  const total = items.reduce((sum, i) => sum + i.total, 0);
  if (total <= 0) return;
  const i = trade.lines.findIndex((l) => l.id === trade.bulk.lineId);
  const existing = trade.lines[i];
  const line = {
    id: existing?.id || uid(), source: 'bulk', name: 'TCG bulk', category: 'other', qty: 1, override: null, deductions: [],
    bulkItems: items, bulkTotal: total, creditBonus: existing?.creditBonus,
  };
  if (existing) trade.lines[i] = line; // editing keeps its place (and any custom store credit %)
  else trade.lines.unshift(line);
  trade.bulk = { counts: {}, lineId: null };
  saveTrade();
  showView('trade');
  flash(line.id);
  toast(`${existing ? 'Updated' : 'Added'} TCG bulk: ${money(total)}`);
}

function editBulkLine(line) {
  const counts = {};
  for (const i of line.bulkItems || []) counts[i.id] = i.count;
  trade.bulk = { counts, lineId: line.id };
  saveTrade();
  showView('bulk');
}

function onBulkInput(e) {
  const id = e.target.dataset.bulk;
  if (!id) return;
  const n = Math.max(0, Math.floor(Number(e.target.value) || 0));
  if (n) trade.bulk.counts[id] = n;
  else delete trade.bulk.counts[id];
  saveTrade();
  updateBulkTotals();
}

function showBulk() {
  if (!bulkRates && !bulkError) loadBulkRates();
  else renderBulk();
}

/* ================================================================== Fulcrum reference data */

// These exports stay in memory in this tab: no upload, localStorage, or saved-session payload.
const fulcrum = { stock: null, sales: null, transactions: null, files: {}, seq: 0 };
const FULCRUM_CONDITIONS = {
  loose: ['loose', false], completeInBox: ['cib', false], new: ['new', false], cartWithBox: ['cib', true],
};
const fulcrumKey = (name, system, condition, manual = false) => JSON.stringify([norm(name), norm(system), condition, !!manual]);
const fulcrumNumber = (s) => String(s ?? '').trim() !== '' && Number.isFinite(Number(s)) ? Number(s) : null;
const fulcrumMoney = (s) => { const n = fulcrumNumber(s); return n == null ? null : Math.round(n * 100); };

// Quoted commas, escaped quotes, embedded newlines, UTF-8 BOM and CRLF are valid CSV.
function fulcrumCsv(text) {
  const rows = []; let row = [], cell = '', quoted = false, closed = false;
  const input = String(text).replace(/^\uFEFF/, '');
  const finishCell = () => { row.push(cell); cell = ''; closed = false; };
  const finishRow = () => { finishCell(); if (row.some((v) => v !== '')) rows.push(row); row = []; };
  for (let i = 0; i < input.length; i++) {
    const c = input[i];
    if (quoted) {
      if (c === '"' && input[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') { quoted = false; closed = true; }
      else cell += c;
    } else if (c === ',') finishCell();
    else if (c === '\r' || c === '\n') { finishRow(); if (c === '\r' && input[i + 1] === '\n') i++; }
    else if (c === '"' && !cell && !closed) quoted = true;
    else { if (closed || c === '"') throw new Error('Malformed CSV quoting. Export the file again from Fulcrum.'); cell += c; }
  }
  if (quoted) throw new Error('CSV ends inside a quoted field. Export the complete file again.');
  if (cell || row.length || closed) finishRow();
  const headers = rows.shift();
  if (!headers || new Set(headers).size !== headers.length) throw new Error('CSV needs unique column headers.');
  return { headers, rows: rows.map((r, i) => {
    if (r.length !== headers.length) throw new Error(`CSV record ${i + 2} has ${r.length} fields; expected ${headers.length}.`);
    return Object.fromEntries(headers.map((h, j) => [h, r[j]]));
  }) };
}

function fulcrumImport(text) {
  const data = fulcrumCsv(text);
  const schemas = {
    stock: ['stock_code', 'item_name', 'category', 'item_type', 'condition', 'sub_condition', 'quantity', 'sell_price', 'pc_retail_loose_sell', 'pc_retail_cib_sell', 'pc_retail_new_sell'],
    sales: ['transaction_number', 'date_local', 'transaction_type', 'line_mode', 'item_name', 'category', 'item_type', 'condition', 'sub_condition', 'quantity', 'line_subtotal'],
    transactions: ['transaction_number', 'date_local', 'transaction_type', 'purchases_total', 'line_count'],
  };
  const kind = Object.keys(schemas).find((k) => schemas[k].every((h) => data.headers.includes(h)));
  if (!kind) throw new Error('Choose a Fulcrum stock pricing, sales line items, or transactions CSV with the original columns.');
  // A transaction is one header; inventory_id is a product, not an individual stock lot.
  const id = kind === 'transactions' ? 'transaction_number' : kind === 'stock' ? 'stock_code' : null;
  if (id) {
    const keys = data.rows.map((r) => r[id]);
    if (keys.some((k) => !k) || new Set(keys).size !== keys.length) throw new Error(`Duplicate or missing ${id}: import one complete export, without repeated rows.`);
  }
  // Keep only fields used by the comparison (transaction exports can contain customer names).
  return { kind, rows: data.rows.map((r) => Object.fromEntries(schemas[kind].map((h) => [h, r[h]]))) };
}

function fulcrumGroupKey(row) {
  const c = FULCRUM_CONDITIONS[row.condition];
  if (row.item_type !== 'game' || row.sub_condition || !c) return null;
  return fulcrumKey(row.item_name, row.category, c[0], c[1]);
}

function fulcrumEvidence(data = fulcrum) {
  const groups = new Map();
  const get = (r) => {
    const key = fulcrumGroupKey(r);
    if (!key) return null;
    if (!groups.has(key)) groups.set(key, { key, name: r.item_name, system: r.category, condition: FULCRUM_CONDITIONS[r.condition][0], manual: FULCRUM_CONDITIONS[r.condition][1], stock: [], sales: [], returns: 0 });
    return groups.get(key);
  };
  for (const r of data.stock || []) {
    const qty = fulcrumNumber(r.quantity), price = fulcrumMoney(r.sell_price);
    if (!(qty > 0)) continue;
    const g = get(r);
    if (g) g.stock.push({ qty, price: price >= 0 ? price : null, row: r });
  }
  const tx = data.transactions == null ? null : new Map(data.transactions.map((r) => [r.transaction_number, r]));
  let excluded = 0, unmatched = 0;
  const dates = [];
  for (const r of data.sales || []) {
    const header = tx?.get(r.transaction_number);
    if (tx && !header) { unmatched++; continue; }
    // Unknown/void headers and trade intake shelf prices are not completed retail sales.
    if (!['Sale', 'Sale Return', 'Return'].includes(r.transaction_type)
      || (tx && (header.transaction_type !== r.transaction_type || header.date_local !== r.date_local))) { excluded++; continue; }
    const qty = fulcrumNumber(r.quantity), subtotal = fulcrumMoney(r.line_subtotal);
    if (r.line_mode === 'return' && qty && subtotal < 0) { const g = get(r); if (g) g.returns += Math.abs(qty); continue; }
    if (r.line_mode !== 'sale' || !(qty > 0) || !(subtotal > 0)) { excluded++; continue; }
    const g = get(r);
    if (g) {
      g.sales.push({ qty, price: Math.round(subtotal / qty), date: r.date_local.slice(0, 10) });
      dates.push(r.date_local.slice(0, 10));
    }
  }
  dates.sort();
  return { groups, excluded, unmatched, from: dates[0], to: dates.at(-1) };
}

// Quantity-weighted lower median: a multi-unit line counts as that many sales, not one observation.
function fulcrumMedian(sales) {
  const sorted = [...sales].sort((a, b) => a.price - b.price);
  const target = sorted.reduce((n, s) => n + s.qty, 0) / 2;
  let count = 0;
  for (const s of sorted) { count += s.qty; if (count >= target) return s.price; }
  return null;
}

let fulcrumData = null;
async function importFulcrumFiles(event) {
  const seq = ++fulcrum.seq;
  const files = [...event.target.files];
  $('#fulcrumStatus').textContent = 'Reading exports…';
  try {
    const parsed = [];
    for (const f of files) {
      if (f.size > 30 * 1024 * 1024) throw new Error(`${f.name}: the export exceeds 30 MB.`);
      parsed.push({ ...fulcrumImport(await f.text()), name: f.name });
    }
    if (seq !== fulcrum.seq) return;
    if (new Set(parsed.map((p) => p.kind)).size !== parsed.length) throw new Error('Choose only one export of each type. A new file replaces that type.');
    for (const p of parsed) { fulcrum[p.kind] = p.rows; fulcrum.files[p.kind] = p.name; }
    fulcrumData = fulcrumEvidence();
    renderFulcrum();
    renderFloorPricer();
  } catch (err) { if (seq === fulcrum.seq) $('#fulcrumStatus').textContent = err.message; }
  finally { event.target.value = ''; }
}

function fulcrumReference(cur, price) {
  if (!fulcrumData) return '';
  const key = fulcrumKey(cur.product['product-name'], cur.product['console-name'], cur.condition, cur.condition === 'cib' && cur.manualMissing);
  const g = fulcrumData.groups.get(key);
  if (!g) return '<p class="muted small-print">Fulcrum: no exact title, system and condition match. Editions and regions must match too.</p>';
  const prices = g.stock.map((s) => s.price).filter((v) => v != null);
  const units = g.stock.reduce((n, s) => n + s.qty, 0);
  const sold = g.sales.reduce((n, s) => n + s.qty, 0);
  const range = prices.length ? `${money(Math.min(...prices))}${Math.min(...prices) !== Math.max(...prices) ? `–${money(Math.max(...prices))}` : ''}` : 'price missing';
  const differs = price != null && prices.some((v) => Math.abs(v - price) > FLOOR_STEP);
  return `<div class="fulcrum-reference"><strong>Fulcrum reference</strong>
    <p>${fulcrum.stock == null ? 'Stock export not loaded.' : `${units} in stock${units ? ` at ${range}` : ''}.`}</p>
    <p>${fulcrum.sales == null ? 'Sales line items not loaded.' : sold ? `${sold} sold at a median ${money(fulcrumMedian(g.sales))} after line discounts (${esc(fulcrumData.from)}–${esc(fulcrumData.to)}).` : 'No verified positive-price sales for this match in the imported lines.'}${g.returns ? ` ${g.returns} returned, shown separately.` : ''}</p>
    ${differs ? '<p class="floor-need">Exception: the suggestion differs from a stock price by more than $5. Check before labeling.</p>' : ''}
    <p class="muted small-print">${fulcrum.transactions ? 'Transaction headers checked.' : 'Transaction headers not loaded; line status only.'} Imported prices are historical reference.</p></div>`;
}

function renderFulcrum() {
  const el = $('#fulcrumStatus');
  $('#fulcrumSources').textContent = Object.values(fulcrum.files).join(' · ');
  if (!fulcrumData) { el.textContent = 'No exports loaded.'; $('#fulcrumReview').innerHTML = ''; return; }
  el.textContent = `${fulcrum.stock?.length || 0} stock rows · ${fulcrum.sales?.length || 0} line items · ${fulcrum.transactions?.length || 0} transaction headers. ${fulcrumData.unmatched} lines without a matching header; ${fulcrumData.excluded} non-sale or unverified lines excluded. ${fulcrum.transactions ? 'Headers checked.' : 'Load transactions to verify headers.'}`;
  const query = norm($('#fulcrumFilter').value);
  const groups = [...fulcrumData.groups.values()].filter((g) => g.stock.length && (!query || norm(`${g.name} ${g.system}`).includes(query)));
  // This is a snapshot benchmark, not the live suggestion: exports have no GameStop or Amazon reference.
  const flagged = groups.map((g) => {
    if (floorTier(g.system).id !== 'modern' || floorIsHardware({ 'product-name': g.name })) return null;
    const suggested = g.stock.map((s) => {
      const basis = fulcrumMoney(s.row[`pc_retail_${g.condition}_sell`]);
      if (!(basis > 0) || rhythmKind(g.name)) return null;
      const premium = floorPremium(g.name, g.system);
      const reason = autoShitboxReason({ name: g.name });
      return floorPrice(basis, { shitbox: !!reason, sportsAdjustment: reason === 'sports game', manualMissing: g.manual, premium: premium?.system ? premium : null }).price;
    });
    const different = g.stock.filter((s, i) => s.price != null && suggested[i] != null && Math.abs(s.price - suggested[i]) > FLOOR_STEP);
    return different.length ? { g, different, suggested: [...new Set(suggested.filter((v) => v != null))] } : null;
  }).filter(Boolean);
  $('#fulcrumReview').innerHTML = `<p class="muted small-print">${flagged.length} modern title/system/condition groups differ by more than $5 from the historical PriceCharting retail-sell comparison. This is a secondary reference, not the pricing rule or a shelf-change recommendation. Review live eBay sold prices first, then GameStop/Amazon checks; use PriceCharting only as a fallback.</p>
    ${flagged.length ? `<div class="table-wrap"><table class="lines"><thead><tr><th>Review item</th><th>Stock price</th><th>Export benchmark</th><th>Sold units</th></tr></thead><tbody>${flagged.slice(0, 30).map(({ g, different, suggested }) => `<tr><td><button type="button" class="link" data-fulcrum-key="${esc(g.key)}">${esc(g.name)}</button><div class="sub">${esc(g.system)} · ${esc(GAME_CONDITIONS[g.condition])}${g.manual ? ' (no manual)' : ''}</div></td><td>${[...new Set(different.map((s) => money(s.price)))].join(', ')}</td><td>${suggested.map(money).join(', ')}</td><td>${fulcrum.sales == null ? 'Not loaded' : g.sales.reduce((n, s) => n + s.qty, 0)}</td></tr>`).join('')}</tbody></table></div><p class="muted small-print">Showing ${Math.min(30, flagged.length)} groups. Filter by title or system, then click a title to search PriceCharting and verify the edition.</p>` : ''}`;
}

function clearFulcrum() {
  fulcrum.seq++;
  Object.assign(fulcrum, { stock: null, sales: null, transactions: null, files: {} });
  fulcrumData = null;
  $('#fulcrumFiles').value = '';
  $('#fulcrumFilter').value = '';
  renderFulcrum();
  renderFloorPricer();
}

/* ================================================================== floor pricing */

// Owner correction, Oct 17 2026: max(highest valid eBay sale, lowest Amazon offer, GameStop).
// Games with eligible sold evidence ignore Amazon when either reference reaches $500. PriceCharting's own market price is only a fallback.
// Systems are PriceCharting console names (norm()'d, without a PAL/JP prefix).
const FLOOR_TIERS = [
  {
    id: 'retro', rule: "Baseline: highest of eBay sold, lowest Amazon offer, and GameStop. Specific rules take priority; PriceCharting is a fallback",
    systems: ['playstation', 'playstation 2', 'xbox', 'nes', 'super nintendo', 'nintendo 64', 'wii', 'wii u', 'gameboy',
      'gameboy color', 'gameboy advance', 'nintendo ds', 'nintendo 3ds', 'sega genesis', 'sega dreamcast', 'gamecube',
      'playstation 3', 'xbox 360'],
  },
  {
    id: 'modern', gamestop: true, amazon: true,
    rule: "Baseline: highest of eBay sold, lowest Amazon offer, and GameStop. Specific rules take priority; PriceCharting is a fallback",
    systems: ['playstation 4', 'playstation 5', 'xbox one', 'xbox series x', 'nintendo switch', 'nintendo switch 2'],
  },
];
const FLOOR_OTHER = { id: 'other', rule: "Baseline: highest of eBay sold, lowest Amazon offer, and GameStop. Specific rules take priority; PriceCharting is a fallback. Double-check this system" };
const FLOOR_FEW_SALES = 3;         // fewer non-odd sales than this: ask staff to double-check
const FLOOR_RECENT_SALE_MIN = 3;  // below this, older evidence may support a slow-selling item
function floorSaleDateProblem(date, today) {
  // Old snapshots may omit dates altogether. A supplied date, including
  // the parser's empty string, must describe a real day that has arrived.
  if (date === undefined) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date))
    || new Date(date).toISOString().slice(0, 10) !== date) return 'Invalid sale date';
  return date > today ? 'Future sale date' : null;
}
function floorSaleAgeWindow(now = Date.now()) {
  const today = new Date(now), year = today.getUTCFullYear(), month = today.getUTCMonth(), day = today.getUTCDate();
  const lastDay = new Date(Date.UTC(year, month - 5, 0)).getUTCDate();
  return { today: today.toISOString().slice(0, 10), cutoff: new Date(Date.UTC(year, month - 6, Math.min(day, lastDay))).toISOString().slice(0, 10) };
}
// Only explicit listing location is evidence of origin; shipping cost and
// language alone cannot establish where a seller is located.
function floorOriginLabel(text){
  return String(text||'')
    .replace(/(?:^|[,|•·\s]+)(?:(?:ships?|shipping|delivery|deliver(?:s)?)\s*:\s*|(?:ships?|shipping)\s+from\s+[^|•·]{1,60}?\s+to\b).*$/i,'')
    .trim().replace(/[\s|,•·-]+$/,'')
    .replace(/\b(Puerto Rico|US Virgin Islands)\s+\d{5}(?:-\d{4})?$/i,'$1')
    .replace(/\b(Canada)\s*\(CA\)$/i,'$1');
}

function floorOriginCountry(sale) {
  // A cached location can include the destination on the same line.
  // Use only the explicit origin preceding it. City and postal details
  // do not make Toronto, Canada a different country from Canada.
  const location = floorOriginLabel(sale.sellerCountry).replace(/(?:^|[,|•·\s]+)(?:ships?|shipping|deliver(?:y|s)?)\s+to\b.*$/i,'').trim();
  return norm(location.split(',').filter(part => part.trim()).at(-1))
    .replace(/\b(united states(?: of america)?|usa|us|u s a|u s) \d{5}(?: \d{4})?$/, '$1')
    .replace(/\b(canada) [a-z]\d[a-z] ?\d[a-z]\d$/, '$1')
    .replace(/^(?:united states of america|usa|us|u s a|u s)$/, 'united states');
}
function floorSaleLocation(sale) {
  const country = floorOriginCountry(sale);
  if (!country || /^(?:unknown|not specified|unspecified|worldwide|multiple locations|not available)$/.test(country)) return 'unknown';
  const north = ['united states', 'united states of america', 'usa', 'us', 'u s', 'u s a', 'north america', 'canada', 'mexico',
    'belize', 'guatemala', 'el salvador', 'honduras', 'nicaragua', 'costa rica', 'panama',
    'bahamas', 'barbados', 'cuba', 'dominica', 'dominican republic', 'grenada', 'haiti',
    'jamaica', 'saint kitts and nevis', 'saint lucia', 'saint vincent and the grenadines',
    'antigua and barbuda', 'trinidad and tobago', 'puerto rico', 'bermuda', 'greenland',
    'aruba', 'curacao', 'cayman islands', 'turks and caicos islands', 'british virgin islands',
    'us virgin islands', 'virgin islands', 'anguilla', 'montserrat', 'saint martin', 'sint maarten',
    'guadeloupe', 'martinique', 'saint barthelemy', 'saint pierre and miquelon'];
  if (north.some(name => country === name || country.endsWith(' ' + name))) return 'north-america';
  // Search cards report a country after "Located in". Unknown/missing labels
  // remain reviewable instead of assuming that high postage means overseas.
  return sale.locationSource === 'ebay-located-in' ? 'outside-north-america' : 'unknown';
}
// Routing uses the selected condition's raw guide, independent of the shelf-price review.
const FLOOR_STASH_OVER = 10000;
const floorGuideCents = (product, condition) => Number(product[PC_FIELDS.market[condition]]) || null;
function floorStashHtml(cents) {
  return cents > FLOOR_STASH_OVER
    ? '<div class="floor-stash"><span aria-hidden="true">!</span> Stash separately for Mark</div>' : '';
}
const FLOOR_REVIEW = 10000;        // shelf price this high or more (cents): ask staff to double-check (owner request)
const FLOOR_EXPENSIVE_GAME = 50000; // sold or lowest verified Amazon above $502 (a $2 buffer), with a valid sale: Amazon is reference-only for games
const FLOOR_MIN = 1000; // only shitbox games go on the shelf at $5
const FLOOR_MIN_SHITBOX = 500;
const FLOOR_STEP = 500;
// Use the catalog's figure line, not a game's title (Skylanders on Wii is a game).
function floorToyFamily(product) {
  const system = norm(product?.['console-name']).replace(/^(?:pal|jp) /, '');
  if (/^amiibo(?: figures)?$/.test(system)) return 'amiibo';
  return ({ skylanders: 'skylanders', 'disney infinity': 'infinity', 'lego dimensions': 'dimensions', starlink: 'starlink' })[system] || null;
}
const floorCondition = (product, condition) => floorToyFamily(product) && condition === 'cib' ? 'loose' : condition;
const floorConditionCur = (cur) => floorCondition(cur.product, cur.condition) === cur.condition ? cur
  : { ...cur, condition: 'loose', manualMissing: false, pick: null };
const floorFigureTitle = (title) => String(title || '').replace(/\b(?:not|no longer)\s+(?:factory\s+)?sealed\b|\bnot\s+brand[ -]new\b/gi, 'opened');
const floorFigurePackagingTitle = (title) => String(title || '').replace(/(?:\bwith\b|\bw\/|\+|&|\band\b)\s*(?:the\s+)?(?:original\s+)?(?:box|packaging|blister(?: pack)?)\b/gi, ' ');
const FLOOR_FIGURE_SEALED = /\b(?:sealed|brand new|new in box|nib|bnib|bnifsp|nrfb|unopened)\b/i;
function floorFigureSaleCondition(sale, condition) {
  const title = floorFigureTitle(sale.title);
  if (/\b(?:opened|unsealed|open[ -]box|not[ -]new|like[ -]new|reglued?|re[ -]glued?)\b/i.test(title)) return 'loose';
  // Related catalog pages sometimes file an explicit New condition tag
  // under Loose. Do not treat "New" within a character or series name as a tag.
  if (FLOOR_FIGURE_SEALED.test(title) || /(?:[\[(]\s*new\s*[\])]|(?:^|\s|[-|:])new[!.*\s]*$)/i.test(title)) return 'new';
  if (/\b(?:cib|mib|box|boxed|packaging|blister)\b/i.test(title)) return 'loose';
  return condition === 'cib' ? 'loose' : condition;
}
function floorSaleKey(sale) {
  return String(sale.url || '').match(/(?:\/itm\/(?:[^/?]+\/)?|[?&]item=)(\d{9,15})\b/)?.[1]
    || (sale.url ? sale.url.split('?')[0] : `${norm(sale.title)}|${sale.date}|${sale.price}`);
}
const FLOOR_TOY_UNCOMMON = 1500;
// Canonical labels shared by classification, catalog searches and sold-title matching.
const FLOOR_SKY_VARIANTS = /\b(?:spring time|legendary|lightcore|dark|nitro|jade|enchanted|crystal|chase|metallic|glitter|flocked|chrome|clear|gold|silver|glow in the dark|power blue|jolly|winterfest|frightful|halloween|pumpkin|snowderdash|mystical|birthday bash|missile tow|love potion|heartbreaker|egg ?cited|steel plated|polar|royal|scarlet|molten|gnarly|granite|volcanic|quickdraw|punch|patina|bronze|pearl|exclusive|variant|elite|e3|employee|toy fair|big bang|double dare|super shot|series [2-9]|purple|green|red|blue|white|black|pink|orange)\b/g;
function floorSkyText(text) {
  return norm(text).replace(/\bflocking\b/g, 'flocked').replace(/\bspringtime\b/g, 'spring time').replace(/\blight core\b/g, 'lightcore')
    .replace(/\b(?:gitd|glow in (?:the )?dark)\b/g, 'glow in the dark')
    .replace(/\bpowerblue\b/g, 'power blue').replace(/\beon s elite\b/g, 'elite')
    .replace(/\bno gold no glory\b/g, '').replace(/\beaster(?: egg)?\b/g, 'spring time')
    .replace(/\bspring edition\b/g, 'spring time edition').replace(/\begg cited\b/g, 'eggcited')
    .replace(/\b(?:green|orange|blue|red) base\b/g, 'base');
}
function floorSkyVariants(text) {
  return [...new Set([...floorSkyText(text).replace(/\b(?:dark )?creation crystal\b/g, '').matchAll(FLOOR_SKY_VARIANTS)].map((m) => m[0])
    // Crystal, Clear and Crystal Clear describe the same transparent finish.
    // Normalize identity labels, rather than requiring identical seller wording.
    .map((v) => v === 'crystal' ? 'clear' : v)
    .filter((v) => !['variant', 'exclusive'].includes(v)))].sort();
}
const floorSkyMarketingTitle = (title) => floorSkyText(title)
  .replace(/\b(?:limited|special|rare|exclusive|chase|collectible|spring time) edition\b/g, '');
function floorSkyCharacter(product) {
  if (/\bcreation crystal\b/i.test(product?.['product-name'] || '')) return floorSkyText(product['product-name'].split(/\s+-\s+|\[/)[0]);
  return floorSkyText((product?.['product-name'] || '').split(/\s+-\s+|\[/)[0])
    .replace(FLOOR_SKY_VARIANTS, '').replace(/\s+/g, ' ').trim();
}
function floorToyVariant(product) {
  const name = product?.['product-name'] || '';
  const suffix = name.split(/\s+-\s+|\[/).slice(1).join(' ');
  // Recognized special figures outrank the average-price cutoff. Whole-word
  // labels avoid mistaking Golden Queen for a gold finish.
  const sky = floorToyFamily(product) === 'skylanders';
  const labels = floorSkyVariants(name);
  const rare = sky && (labels.some((v) => !/^(?:series [2-9]|big bang|double dare|super shot)$/.test(v)) || /\b(?:exclusive|variant)\b/i.test(suffix));
  const named = rare || /\b(?:lightcore|dark|nitro|jade|enchanted|crystal|exclusive|variant)\b/i.test(suffix)
    || /^(?:dark|nitro|jade|enchanted|crystal)\s/i.test(name);
  const unknown = sky && !!floorSkyText(suffix).replace(FLOOR_SKY_VARIANTS, '')
    .replace(/\b(?:spyro s adventure|spyros adventure|giants|swap force|trap team|superchargers|super chargers|imaginators|master|trap master|series 1)\b/g, '').trim();
  return { rare, named, unknown: !rare && unknown };
}
function floorToyListingMismatch(title, product) {
  if (!floorToyFamily(product)) return null;
  const name = product['product-name'] || '';
  if (floorToyFamily(product) === 'skylanders') {
    const wanted = floorSkyVariants(name);
    const listed = floorSkyVariants(title).filter((v) => v !== 'chase' || wanted.includes('chase') || !wanted.length || !floorToyVariant(product).rare);
    // Catalog entries can name only the flocked finish while sellers also
    // describe its white coating or pink spring base. Never infer the finish.
    if (wanted.includes('flocked') && /\b(?:not|non|no|un) ?flocked\b/.test(floorSkyText(title))) return 'Different figure variant: not flocked';
    const finishOnly = wanted.length === 1 && wanted[0] === 'flocked' && listed.includes('flocked');
    const descriptors = finishOnly && listed.includes('spring time') ? ['spring time', 'pink'] : finishOnly ? ['white'] : [];
    const missing = wanted.filter(v => !listed.includes(v)), different = listed.filter(v => !wanted.includes(v) && !descriptors.includes(v));
    if (different.length) return `Different figure variant: ${different.join(', ')}`;
    if (missing.length) return `Listing does not confirm figure variant: ${missing.join(', ')}`;
    if (/\b(?:error box|box error|misprinted (?:box|packaging)|packaging error)\b/i.test(title)
      && !/\b(?:error|misprint)/i.test(name)) return 'Special/error packaging; review separately';
    if (/\b(?:[2-9]|\d{2,}|two|three|four|five)[\s-]*(?:pack|figures|characters)\b|\b(?:set of|lot of|choose|pick your)\b/i.test(title)) return 'Multiple figures or choice listing';
    // Once aliases match, character pairs must still not become single-figure comps.
    const character = floorSkyCharacter(product);
    const parts = floorSkyMarketingTitle(floorFigurePackagingTitle(floorBundleTitle(title)).replace(/\s*[&+]\s*/g, ' and ')).split(/\b(?:and|with)\b/);
    if (parts.length > 1 && parts.some((part) => (` ${part.trim()} `).includes(` ${character} `))
      && parts.some((part) => !(` ${part.trim()} `).includes(` ${character} `)
        && part.replace(FLOOR_SKY_VARIANTS, '').replace(/\b(?:skylanders?|s|spyro s adventure|giants|swap force|trap team|superchargers|imaginators|rare|special|limited|collectible|htf|vhtf|figures?|characters?|chase|variant|tested|working|works|authentic|original|complete|in|box|cib|mib|mint|condition|very|good|excellent|used|new|sealed|not|fast|free|shipping)\b/g, '').trim())) return 'Multiple figures or choice listing';
    if (floorToyVariant(product).unknown) return 'Unrecognized figure variant needs review';
    return null;
  }
  const variants = /\b(?:legendary|lightcore|dark|nitro|jade|enchanted|crystal|chase|metallic|glitter|flocked|chrome|clear|gold|silver|glow[ -]in[ -]the[ -]dark|series [2-9])\b/gi;
  const words = (s) => [...new Set([...String(s).matchAll(variants)].map((m) => norm(m[0])))].sort().join('|');
  if (words(title) !== words(name)) return 'Different or unconfirmed figure variant';
  return null;
}
function floorToyGroup(cur, automatic = false) {
  cur = floorConditionCur(cur);
  const family = floorToyFamily(cur.product);
  if (!family) return null;
  const variant = floorToyVariant(cur.product);
  // The rare-variant floor is a specific exception to the general cutoff.
  if (variant.rare) return 'rare';
  if (['skylanders', 'infinity'].includes(family)) {
    if (!automatic && ['common', 'uncommon'].includes(cur.toyGroup)) return cur.toyGroup;
    if (!automatic && family === 'skylanders' && cur.toyGroup === 'rare') return 'rare';
    if (variant.unknown) return 'review';
    const market = Number(cur.product[PC_FIELDS.market[cur.condition]]);
    if (Number.isFinite(market) && market > 0) return market >= FLOOR_TOY_UNCOMMON ? 'uncommon' : 'common';
    // Named variants are secondary evidence when the market value is absent.
    if (variant.named) return 'uncommon';
    return 'review';
  }
  return 'market';
}
function floorToyRound(price, family) {
  if (family === 'amiibo' || price >= 1500) return Math.max(500, Math.round(price / 500) * 500);
  // The allowed ladder is $2, $4, ... $14, $15, $20 ...; there is no $16 rung.
  const candidates = [200, 400, 600, 800, 1000, 1200, 1400, 1500];
  return candidates.sort((a, b) => Math.abs(a - price) - Math.abs(b - price) || b - a)[0];
}
// Apply the percentage in integer units before dividing. A fractional
// multiplier such as 1.13 can put an exact half cent below the rounding tie.
function floorPremiumBasis(basis, premium) {
  if (!premium) return basis;
  const pct = Number(premium.pct);
  const scale = 10 ** (String(pct).split('.')[1]?.length || 0);
  const numerator = basis * (100 * scale + Math.round(pct * scale));
  return Math.round(Number.isSafeInteger(numerator) ? numerator / (100 * scale) : basis * (100 + pct) / 100);
}

function floorToyPrice(basis, { family, group, premium }) {
  if (basis == null) return null;
  const premiumBasis = floorPremiumBasis(basis, premium);
  const min = group === 'rare' ? 2000 : family === 'amiibo' ? 500 : 200;
  const beforeShelfRound = Math.max(min, premiumBasis);
  return { full: beforeShelfRound, ded: 0, price: floorToyRound(beforeShelfRound, family), beforeShelfRound,
    min, premium, premiumBasis, toy: family, rareMinimum: group === 'rare' };
}
// Game offers above this multiple of the best eligible sale or GameStop plus $2 are display-only.
const FLOOR_AMAZON_OUTLIER = 2;
const FLOOR_PRICE_CUTOFF_BUFFER = 200; // $2 grace above general price-only exclusion thresholds
// A single isolated high sale needs at least three lower comparables before we exclude it automatically.
const FLOOR_SALE_OUTLIER_MIN = 4;
const FLOOR_SALE_OUTLIER_RATIO = 1.5;
const FLOOR_QUICK_CUTOFF = 1500; // PriceCharting cents for the selected condition
const FLOOR_SALE_OUTLIER_GAP = 500; // cents; avoid treating tiny dollar differences as outliers
const FLOOR_SALE_CLUSTER_MEDIAN_RATIO = 3;
const FLOOR_SALE_CLUSTER_MAX = 3;
const FLOOR_SALE_PC_LIMIT_RATIO = 3;
// Skylanders/Infinity are priced toward their high sales. Only a much larger
// isolated spike is excluded; other categories use the ordinary gap thresholds.
const FLOOR_TOY_OUTLIER_RATIO = 3;
const FLOOR_TOY_OUTLIER_GAP = 2500;
// Sales whose listing title suggests it isn't a normal copy: shown, but never picked automatically.
const ODD_SALE_RE = /\b(lot|lots|bundle|bundled|graded|wata|vga|cgc|psa|repro|reproduction|case only|box only|manual only|empty case|no game|art only|insert only|choose|pick|signed|autographed|autograph)\b/i;
// "Disc only" / "cart only" is exactly what a loose game is; it's only odd for CIB and New sales (Oct 2026: it was
// odd everywhere, which threw out 26 of Pokemon Colosseum's 30 loose sales).
// "Just the disc" and "only the cartridge" describe the same loose
// contents. Keep condition notes about a disc inside a complete case.
const FLOOR_MEDIA_ALONE = /\b(?:only|just) (?:the )?(?:dis[ck]s?|umd|cart|cartridge)\b(?! (?:has|have|is|are|shows?|needs?|missing|with|light|minor|wear|scratches|art|label|case|sleeve|manual|and|inside|in|was|were)\b)/i;
const NOT_COMPLETE_RE = /\b(?:dis[ck]s?|cart|cartridge|game|umd)[\s-]+only\b/i;
// "Disc 1 & 2 only" is a loose set. Require an explicit pair/range
// and "only", never infer missing packaging just from a disc count.
const FLOOR_LOOSE_DISC_SET = /\bdis[ck]s?\s*#?(?:[1-9]|one|two|three|four|five|six)\s*(?:[&+\/-]|and|through|to)\s*(?:dis[ck]\s*)?#?(?:[1-9]|one|two|three|four|five|six)\s+only\b(?!\s+(?:has|have|shows?|needs?|missing|with|light|minor)\b)/i;
// Sellers also list three or four numbers, with commas or spaces.
const FLOOR_LOOSE_DISC_LIST = /\bdis[ck]s?\s*#?[1-9](?:\s*(?:,|&|\+|\/|\band\b|\s)\s*(?:dis[ck]\s*#?)?[1-9]){2,5}\s+only\b(?!\s+(?:has|have|shows?|needs?|missing|with|light|minor)\b)/i;
// A loose game sold with the accessory it shipped with (Hey You Pikachu's VRU/mic, HeartGold's Pokewalker,
// Stadium's Transfer Pak): odd for loose, since a loose copy on the shelf doesn't have it.
const LOOSE_EXTRAS_RE = /\b(vru|microphone|mic|pokewalker|poke ?walker|(?:transfer|rumble|expansion)[ -]?pac?k)\b/i;
const SEALED_RE = /\b(sealed|brand new|new in box|nib)\b/i;
// The game sold together with a console or handheld ("DS Lite Onyx Black + Pokemon Diamond + Charger"): odd too.
// Kept narrow on purpose: compatibility lists ("Nintendo DS Lite DSi XL 3DS 2DS Game") and "Entertainment
// System" are normal game listings, so hardware only counts next to a "+", and "console/system" only after "with".
const BUNDLE_HW = String.raw`(?:nintendo |new )?(?:ds ?lite|dsi(?: xl)?|[23]ds(?: xl)?|game ?boy(?: advance| color| pocket| sp)?|gba(?: sp)?|psp|ps ?vita|console|system|handheld)`;
// A specific handheld model first, then "with"/"w/" ("Nintendo DS Lite w/ Pokemon Diamond"); not plain platform
// names, which normal listings start with ("Nintendo Game Boy Advance Pokemon Emerald CIB w/ poster").
const BUNDLE_MODEL = String.raw`(?:nintendo |new )?(?:ds ?lite|dsi(?: xl)?|[23]ds(?: xl)?|(?:game ?boy advance|gba) sp|psp|ps ?vita)`;
const CONSOLE_BUNDLE_SRC = String.raw`\b(charger|charging cable|power (cord|supply)|ac adapter)\b|\b(with|w\/) ?(the |a )?(console|system|handheld)\b|^${BUNDLE_HW}\b[^+]*\+|\+ ?${BUNDLE_HW}\b|^${BUNDLE_MODEL}\b.*?(\bwith\b|\bw\/)`;
// A platform-first game title followed by ordinary packaging can
// resemble "DS Lite with <game>". Only excuse the packaging connector
// when the selected game follows the plain platform, without a model.
function floorSaleBundle(title, product) {
  title = floorGameInventoryTitle(title, product);
  title=floorSellerWording(title,product);
  title=floorPostagePlus(title,product,true);
  if (!BUNDLE_RE.test(title)) return false;
  if (!product || floorIsHardware(product) || floorToyFamily(product)) return true;
  const head = title.match(/^(?:nintendo )?(?:3ds|game ?boy(?: advance| color)?|gba|psp|ps ?vita)\b/i);
  if (!head) return true;
  // "PSP ... game A + game B" can be the catalog pair itself. Keep
  // hardware, chargers and any other plus signs in the bundle check.
  const pair = floorGamePair(product);
  if (pair) {
    const spelled = floorPairSpelling(title, pair);
    const label = norm(spelled.slice(head[0].length));
    if (/^(?:umd )?(?:dual|double|twin) ?pack\b/.test(label) || pair.games.some(game => label.startsWith(norm(game) + ' ')))
      return BUNDLE_RE.test(floorCatalogJoin(spelled, product));
  }
  const name = norm(floorVariantName(product));
  if (!name || !(norm(title.slice(head[0].length))+' ').startsWith(name+' ')) return true;
  const stripped = title.replace(/(?:\bwith\b|\bw\/|\+)\s*(?=(?:(?:the|original|authentic|oem|instruction)\s+)*(?:manual|case|box|inserts?|booklet|poster|map|registration card|reg card)\b)/gi,' ');
  return BUNDLE_RE.test(stripped);
}
const BUNDLE_RE = new RegExp(CONSOLE_BUNDLE_SRC
  // "GameCube Console Tested With Controller And Cords", "Console With Cables", "+ controller"
  + String.raw`|\bconsole\b.*\b(controllers?|cables?|cords?)\b|\b(with|w\/|\+) ?(a |the )?(controllers?|cables|cords)\b`, 'i');
// Rhythm games (see rhythmKind). A disc-only product's sales that came with instruments aren't a disc...
// (A dongle / USB receiver is the wireless guitar's: Guitar Hero Live "Game w/ USB Dongle" sold for 2× a disc.)
const WITH_INSTRUMENTS_RE = /(?:\bwith|\bw\/|\+|&|\band|\bplus|\bincl(?:udes?|uding)?)\s*(?:the\s+|a\s+|an\s+|\d\s+|two\s+|both\s+)?(?:wireless\s+|wired\s+|original\s+)?(?:guitars?|drums?|drum (?:kit|set)|turntables?|instruments?|bongos?|maracas|dance (?:pad|mat)s?|(?:guitar|drum) controllers?)\b|\b(?:band kit|guitar kit|guitar bundle|drum kit|complete band|full band|band in a box|dongle|usb receiver)\b/i;
// ...and a bundle's sales that are just the disc aren't the bundle. PriceCharting files plenty of those under a
// bundle's Loose price (World Tour [Band Kit]: 30 of 30 loose sales were "(game only)").
const NO_INSTRUMENTS_RE = /\b(game only|disc only|disk only|software only|no (guitars?|drums?|instruments?|controllers?|turntable|mic))\b/i;
// For bundles, "bundle" in a title is normal, and so is "with controllers"; only console bundles stay odd.
const ODD_SALE_FOR_BUNDLES_RE = new RegExp(ODD_SALE_RE.source.replace('bundle|bundled|', ''), 'i');
const CONSOLE_BUNDLE_RE = new RegExp(CONSOLE_BUNDLE_SRC, 'i');

function floorTier(platform) {
  const p = norm(platform).replace(/^(pal|jp) /, '');
  return FLOOR_TIERS.find((t) => t.systems.includes(p)) || FLOOR_OTHER;
}

// Missing manual on a CIB game: by its normal CIB shelf price.
function manualDeduction(price) {
  if (price <= 2000) return 0;
  if (price <= 5000) return 500;
  if (price <= 10000) return 1000;
  if (price <= 20000) return 2000;
  return Math.round((price * 0.1) / 500) * 500; // $205+: 10%, to the nearest $5
}

// Final shelf presentation: above $500 use $50 steps; over $80 through $500 use $10/$25.
// Exact ties go up: $402 -> $400, $145 -> $150; $125/$175 stay unchanged.
// Apply after specific adjustments so a manual deduction cannot leave an awkward final price.
function floorShelfRound(price) {
  if (price <= 8000) return price;
  if (price > 50000) return Math.round(price / 5000) * 5000;
  const candidates = [1000, 2500].flatMap((step) => [Math.floor(price / step) * step, Math.ceil(price / step) * step]);
  return candidates.sort((a, b) => Math.abs(a - price) - Math.abs(b - price) || b - a)[0];
}

// Through $80, use nearest $5 for every source; exact half-way ties go up.
function floorLowRound(price) {
  return Math.round(price / FLOOR_STEP) * FLOOR_STEP;
}

// Basis (cents) -> shelf price: use the low-price rule through $80; above it,
// keep the unrounded amount until the single final rounding step for its tier,
// apply the $10 floor ($5 for shitbox games), then the missing-manual deduction.
// Market references receive the same rounding, so a raw $16 reference cannot force $20. Specific premiums/discounts and manual
// deductions take priority: floorResult omits the market minimums for those exceptions.
// Premiums apply to the basis before rounding; typed prices bypass rules and market minimums.
function floorPrice(basis, { shitbox, manualMissing, gs = null, premium = null, referenceMin = null, amazonRounding = false, sportsAdjustment = false }) {
  if (basis == null) return null;
  const min = shitbox ? FLOOR_MIN_SHITBOX : FLOOR_MIN;
  const premiumBasis = floorPremiumBasis(basis, premium);
  const lowRound = floorLowRound;
  const full = Math.max(min, premiumBasis <= 8000 ? lowRound(premiumBasis) : premiumBasis);
  const ded = manualMissing ? manualDeduction(full) : 0;
  const roundedReference = (value) => value > 0 ? (value <= 8000 ? lowRound(value) : value) : 0;
  const gsFloor = roundedReference(gs);
  const marketFloor = roundedReference(referenceMin);
  const beforeShelfRound = Math.max(full - ded, gsFloor, marketFloor);
  const normalPrice = beforeShelfRound <= 8000 && premiumBasis > 8000 ? lowRound(beforeShelfRound) : floorShelfRound(beforeShelfRound);
  // Use the existing source-specific rounding first, then subtract once. Keep
  // the under-$20 boundary on unrounded values and preserve the shelf minimum.
  const sportsDiscount = sportsAdjustment && Math.max(premiumBasis, gs || 0, referenceMin || 0) < 2000
    ? Math.min(FLOOR_STEP, Math.max(0, normalPrice - min)) : 0;
  return { full, ded, price: normalPrice - sportsDiscount, beforeShelfRound, min, gsRaised: gsFloor > full - ded && gsFloor >= marketFloor ? gsFloor : 0,
    marketRaised: marketFloor > Math.max(full - ded, gsFloor) ? marketFloor : 0,
    premium, premiumBasis, amazonRounding, sportsDiscount };
}

// GameStop's pre-owned price for the game being priced, or null (PriceCharting uses 0 when GameStop doesn't carry it).
const floorGs = (p) => (Number(p['gamestop-price']) > 0 ? Number(p['gamestop-price']) : null);

function floorLoosePackagingMismatch(title, condition, product = null) {
  if (condition !== 'loose' || floorToyFamily(product) || product && floorIsHardware(product)) return null;
  // Playback instructions are not paper inserts. Keep "insert, disc 2"
  // and any separate statement about printed contents intact.
  const packagingTitle = String(title || '').replace(/(^|[.!?\n])\s*(?:please\s+)?insert\s+dis[ck]\s*#?[1-9]\s+to\s+continue(?=\s*(?:$|[.!?\n]))/gi, '$1');
  // Remove the game name first: "The Orange Box" and "Complete Adventures" are identities, not condition claims.
  let text = ` ${norm(packagingTitle)} `;
  const name = norm(product?.['product-name']);
  if (name) text = text.replace(` ${name} `, ' ');
  const part = String.raw`(?:(?:original|retail|instruction|jewel|game)\s+)*(?:box(?:es)?|cases?|manuals?|instructions?|booklets?|packaging|posters?|maps?|inserts?|(?:registration|reg)\s+cards?)\b`;
  const parts = `${part}(?:\\s+(?:(?:and|or|nor)\\s+)?${part})*`;
  // Normalization erases punctuation. Don't read "No manual. Case
  // included" as a single absence list. "No case or manual included"
  // and "no case/manual" still describe a loose copy.
  if (new RegExp('\\b' + part + '[ \\t]*[.,;:!?|\\r\\n\\u2013\\u2014-]+\\s*(?:the\\s+)?' + part
    + '\\s+(?:(?:is|are)\\s+)?(?:included|present|provided|only)\\b', 'i').test(title))
    return 'Packaging or printed extras included — not loose';
  // Explicit absence is loose evidence. A remaining positive box/manual claim still excludes the sale.
  text = text.replace(new RegExp(`\\b(?:no|without|missing)\\s+(?:the\\s+)?${parts}`, 'g'), ' ')
    .replace(new RegExp(`\\b${parts}\\s+(?:(?:is|are)\\s+)?(?:not included|missing|absent)\\b`, 'g'), ' ')
    .replace(/\bnot (?:in (?:the )?box|boxed|cib|complete)\b/g, ' ');
  // A generic shipping case alone has no retail packaging value. A
  // regular jewel case, replacement case or printed extra still matters.
  const art = text.replace(/\b(?:no|without|missing) (?:the )?(?:original )?(?:artwork|cover art|art)\b/g, ' ')
    .replace(/\b(?:artwork|cover art) (?:is )?(?:not included|missing|absent)\b/g, ' ');
  if (/\b(?:cover art|artwork) (?:and|with|plus|included|provided|only|dis[ck])\b|\b(?:includes?|including|comes with|with|w|plus|and|only) (?:the )?(?:original )?(?:cover art|artwork)\b/.test(art))
    return 'Printed cover art included — not loose';
  if (/\b(?:dis[ck]s? only|only (?:the )?dis[ck]s?)\b/.test(text)
    && !/\b(?:art|artwork|inlay|sleeve|cover|original (?:generic |jewel )*case|case only)\b/.test(art))
    text = text.replace(/\bgeneric (?:cd |dvd |jewel )?case\b/g, ' ');
  // "Complete game, all 4 discs (discs only)" describes the media.
  // Keep independent packaging, missing-disc and bundle checks.
  text = text.replace(/\bcomplete (?:game )?(?:all [2-9]|both) dis[ck]s (?=dis[ck]s only\b(?! (?:have|show|need|with|light|minor|wear|scratches)\b))/g, ' ');
  return /\b(?:box|boxed|case|manual|instructions|booklet|packaging|cib|c i b|mib|complete)\b/.test(text)
    ? 'Box/manual included — not loose'
    : /\b(?:posters?|maps?|inserts?|(?:registration|reg)\s+cards?)\b/.test(text)
      ? 'Printed inserts included — not loose' : null;
}

// A missing manual/poster is not evidence that the case is missing. PriceCharting's
// Loose bucket and eBay's generic used grade can both contain boxed copies.
function floorLooseCard(title, product) {
  // "Card only" is physical media on these platforms. Registration,
  // memory and download cards are not game copies.
  return /^(?:nintendo (?:switch(?: 2)?|ds|3ds)|playstation vita|ps vita|vita)$/.test(floorGamePlatform(product))
    && /\bcard only\b/.test(norm(title))
    && !/\b(?:reg|registration|memory|sd|download|code|bonus|trading|collector|post|art|promo|amiibo|gift) card only\b/.test(norm(title));
}
// Restore only an explicit cartridge-only condition. Never fuzzy-match
// names, convert a loose label into game evidence, or change the raw title.
// Some Xbox disc releases name compatibility with two generations
// "Cross-Gen Bundle". Remove just that label for a Series X game.
// Leave every other bundle, format, edition and platform check in place.
function floorXboxDiscLabel(title, product) {
  if (floorGamePlatform(product)==='xbox series x' && /\bcross[ -]?gen(?:eration)?\s+bundle\b/i.test(title))
    title=title.replace(/\bxbox\s+series\s+x\s*[/|&]\s*one\b/i,'Xbox Series X / Xbox One');
  if (!/\bcross[ -]?gen(?:eration)?\s+bundle\b/i.test(title)
    || floorGamePlatform(product) !== 'xbox series x'
    || !/\bxbox\s+(?:one[\s/&|,-]+)?series\s+x\b/i.test(title)
    || !/\b(?:xbox\s+one|dis[ck]|physical)\b/i.test(title)
    || /\b(?:digital|download|codes?|keys?|voucher|dlc|console|hardware|system|controller|gift|pass|no dis[ck]|without dis[ck])\b/i.test(title)
    || /\b(?:cross[ -]?gen(?:eration)?|bundle)\b/i.test(product['product-name'])) return title;
  return title.replace(/\bcross[ -]?gen(?:eration)?\s+bundle(?:\s+edition)?\b/i,' ');
}
function floorMediaLabel(title, product) {
  let text = String(title || '').replace(/\b(?:cartrige|catridge|cartrigde|cartridge)[ -]+only\b/gi,'cartridge only');
  // "Game (Only Played Once)" describes usage. Keep "Game Only,
  // Played Once" and other explicit loose-media claims intact.
  text = text.replace(/\b(game|cart|cartridge|card|dis[ck]s?|umd|cd)\s+\(?only(?=\s+(?:played|opened|tested|used)\s+(?:once|twice|(?:one|two|a few|\d+) times?)\b)/gi,'$1 ');
  // "CD only" is loose on a disc system. CD can also be part of the
  // platform, release title, or a bonus/audio item. Preserve those words.
  if (/\bcd[ -]+only\b/i.test(text) && DISC_PLATFORM_RE.test(floorGamePlatform(product))
    && !/\bcd\b/i.test(product?.['product-name'] || '') && !floorAudioOnly(text))
    text = text.replace(/(?<!\bsega )(?<!\bneo geo )(?<!\bjaguar )(?<!\bturbografx )\bcd[ -]+only\b/gi,'disc only');
  return text;
}
function floorAudioOnly(text) {
  return /\b(?:(?:sound[ -]?track|music|audio|bonus|sampler|demo|ost)\s+(?:cd|dis[ck])|sound[ -]?track|ost)[ -]+only\b/i.test(text);
}
const floorCartridgeGame = product => !(product && /^(?:sega 32x|atari jaguar)$/.test(floorGamePlatform(product)) && /\bcd\b/i.test(product?.['product-name'])) && /^(?:pal |jp )?(?:playstation vita|ps vita|vita|sega genesis|sega mega drive|(?:sega )?game ?gear|nes|super nintendo|nintendo 64|gameboy(?: color| advance)?|nintendo (?:ds|3ds|switch(?: 2)?)|atari (?:2600|5200|7800|lynx|jaguar)|sega (?:master system|32x)|coleco ?vision|intellivision|neo geo)$/i.test(norm(product?.['console-name']));
function floorLooseConditionMismatch(title, condition, product) {
  const packaging = floorLoosePackagingMismatch(title, condition, product);
  if (packaging || condition !== 'loose' || !product || floorToyFamily(product) || floorIsHardware(product)) return packaging;
  let text = ` ${norm(floorMediaLabel(title, product))} `;
  const name = norm(product['product-name']);
  if (name) text = text.replace(` ${name} `, ' ');
  if (/\bnot loose\b/.test(text)) return 'Loose condition unconfirmed — review';
  // Disc sellers also use "game only" for a game in its original case/artwork.
  // On cartridge systems, explicit game-only wording is usable after the
  // packaging rejection above. Unknown platforms still need explicit evidence.
  const cartridgePlatform = floorCartridgeGame(product);
  const loose = /\b(?:loose|(?:disc|discs|disk|disks|cart|cartridge|umd) only)\b/.test(text) || FLOOR_MEDIA_ALONE.test(text)
    || FLOOR_LOOSE_DISC_SET.test(title) || FLOOR_LOOSE_DISC_LIST.test(title) || floorLooseCard(text, product)
    || cartridgePlatform && /\bgame only\b/.test(text)
    || /\b(?:no|without|missing) (?:the )?(?:original |retail |jewel |game )?(?:box|case|packaging)\b/.test(text)
    || /\b(?:box|case|packaging)(?: and manual)? (?:is |are )?(?:not included|missing|absent)\b/.test(text);
  return loose ? null : 'Loose condition unconfirmed — review';
}

// Explicit playability faults cannot establish the value of a working game.
// Keep bare "READ", cosmetic wear and negated faults out of this rejection.
function floorGameFaultMismatch(title, product) {
  if (!product || floorToyFamily(product) || floorIsHardware(product)) return null;
  let text = ` ${norm(title)} `;
  const name = norm(product['product-name']);
  if (name) text = text.replace(` ${name} `, ' ');
  text = text.replace(/\b(?:no|without) (?:skipping|freezing|playback issues|read errors|disc rot)(?: (?:and |or )?(?:skipping|freezing|playback issues|read errors|disc rot))*\b/g, ' ')
    .replace(/\b(?:does not|doesnt|doesn t) (?:skip|freeze)\b/g, ' ');
  // Disc damage and a cracked outer case are different conditions.
  // Strip negations and explicit packaging damage before matching the
  // media or hub itself. Avoid interpreting a game name as a defect.
  if (/\bcrack(?:s|ed)?\b/.test(text)) {
    const damage = text
      .replace(/\b(?:no|without|not|free of) (?:any |a )?(?:(?:small|tiny|hairline|hub|disc|disk|center ring) )*crack(?:s|ed)?\b|\bcrack free\b/g,' ')
      .replace(/\bcrack(?:s|ed)? (?:only )?(?:(?:in|on|to) )?(?:the )?(?:original |jewel |outer |plastic |game |dis[ck] )?(?:case|box|packaging|cover|sleeve|shell)\b/g,' ');
    if (/\b(?:cracked (?:game )?(?:dis[ck]s?|hub|center ring)|(?:dis[ck]s?|hub|center ring)(?: [1-9])?(?: only)?(?: has| is| with| w)?(?: a)?(?: small| tiny| hairline| center| hub)* crack(?:s|ed)?|cracks? (?:in|on|around) (?:the )?(?:game )?(?:dis[ck]s?|hub|center ring))\b/.test(damage))
      return 'Damaged disc or hub needs review';
  }
  // A dead clock battery and a broken save function aren't identical.
  // Both need condition review before pricing against clean copies.
  const battery = text.replace(/\b(?:not (?:a )?|no )(?:(?:dead|dry) (?:save )?batt(?:ery)?|battery (?:dry|dead))\b/g,' ')
    .replace(/\b(?:replaced|changed) (?:the )?(?:dead|dry) (?:save )?batt(?:ery)?\b|\b(?:dead|dry) (?:save )?batt(?:ery)? (?:(?:was|has been|now) )?(?:replaced|changed)\b/g,' ');
  const needsBattery = battery.replace(/\b(?:does not|doesn t|doesnt|never) need\b|\bno (?:need for|need to replace)\b/g,' ');
  if (/\b(?:needs? (?:a )?(?:rep|replacement|new) (?:save )?batt(?:ery)?|needs? (?:a )?(?:save )?batt(?:ery)? (?:replacement|replaced|changed)|(?:save )?batt(?:ery)? needs? (?:replacement|replacing|replaced|changing|changed|to be replaced))\b/.test(needsBattery)
    || /\b(?:(?:dry|dead) (?:save )?batt(?:ery)?|(?:save )?batt(?:ery)? (?:is |has )?(?:dry|dead|run dry|died)|(?:won t|wont|does not|doesn t|doesnt|cannot|can t) (?:hold (?:a )?)?sav(?:e|es))\b/.test(battery))
    return 'Battery or save condition needs review';
  text = text.replace(/\bnot (?:for )?parts (?:(?:or|and) )?repair\b/g, ' ');
  if (/\bparts (?:(?:or|and) )?repair\b/.test(text)) return 'Faulty / partially working condition';
  if (/\b(?:untested|not tested)\b/.test(text.replace(/\bnot untested\b/g, ' '))) return 'Untested condition — review';
  return /\b(?:partially works|works partially|partially working|only partially works|not (?:fully )?working|non working|does not (?:work|play|load|read)|doesn t (?:work|play|load|read)|doesnt (?:work|play|load|read)|won t (?:work|play|load|read)|wont (?:work|play|load|read)|unplayable|for parts|parts only|skips|skipping|freezes|freezing|read errors|disc rot)\b/.test(text)
    ? 'Faulty / partially working condition' : null;
}

// Explicit media-only wording applies even when a marketplace does not
// distinguish loose from complete copies in its condition grades.
function floorExplicitLooseMedia(title, product) {
  const label = (' ' + norm(title) + ' ').replace(' ' + norm(product['product-name']) + ' ', ' ')
    .replace(/\bnot loose\b|\bloose (?:hinge|tab|seal|shrink|wrap|manual|insert|in (?:the )?case)\b/g, ' ');
  if (/\b(?:no|without|missing) (?:the )?(?:(?:original|game|retail|jewel) )?(?:case|box|packaging)\b(?! (?:damage|wear|scratches|cracks|defects|issues|art|manual|inserts?)\b)|\b(?:case|box|packaging)(?: and manual)? (?:is |are )?(?:not included|absent)\b/.test(label)) return true;
  if (FLOOR_MEDIA_ALONE.test(label) || FLOOR_LOOSE_DISC_SET.test(title) || FLOOR_LOOSE_DISC_LIST.test(title) || floorLooseCard(label, product) || /\bloose\b/.test(label) && !/\b(?:cib|in (?:the )?(?:box|case)|sealed|inside)\b/.test(label)) return true;
  return false;
}
// A rhythm-game bundle keeps its instruments, a disc does not.
function floorOdd(sale, condition, rhythm = null, product = null, checkPackaging = true) {
  const toy = floorToyFamily(product);
  if (checkPackaging && condition !== 'loose' && floorPs1Game(product) && FLOOR_LONG_BOX.test(product['product-name'])
    && /\b(?:no|without|missing)\s+(?:the\s+)?(?:original\s+)?long[\s-]*(?:box|case)\b|\blong[\s-]*(?:box|case)\s+(?:is\s+)?(?:missing|not included)\b/i.test(sale.title)) return true;
  // "Complete" is part of Lunar's title, not proof that the collector pack-ins
  // or every game disc are present. Never erase explicit missing-part evidence.
  if (floorLunarCollectorProduct(product) && checkPackaging && condition !== 'loose'
    && /\b(?:no|missing|without)\s+(?:the\s+)?(?:(?:original|outer|big|game)\s+)?(?:disc\s*\d*|pend[ae]nt|amulet|map|standees?|soundtrack|omake|manual|box)\b|\b(?:disc\s*\d*|pend[ae]nt|amulet|map|standees?|soundtrack|omake)\s+(?:is\s+)?(?:missing|not included)\b/i.test(sale.title || '')) return true;
  if (floorLunarCollectorProduct(product) && /\b(?:pendants?|standees?|soundtrack|omake|(?:game )?disc\s*\d+)\s+only\b|\bonly\s+(?:the\s+)?(?:pendant|standees|soundtrack|omake)\b/i.test(sale.title || '')) return true;
  const game = product && !toy && !floorIsHardware(product);
  const gameSale = checkPackaging && game;
  if (game) {
    const release = floorXboxDiscLabel(sale.title, product);
    const media = checkPackaging ? floorMediaLabel(release, product) : release;
    let label = media;
    // A sealed pack of cards can accompany a used game. Remove only
    // the seal on the insert. Preserve a separate seal on the game.
    if (gameSale && condition !== 'loose' && /\bcards?\b/i.test(media)) {
      const withoutSeal = media.replace(/\b(?:(?:brand[ -]+)?new\s+)?(?:factory\s+)?(?:unopened|sealed)\s+((?:(?:ar|trading|promo|collector|bonus)\s+)?cards?)\b/gi,
        (match, cards, index) => /^(?:ar|trading|promo|collector|bonus)\b/i.test(cards)
          || /\b(?:with|w\/?|includes?|plus|and)\s*$/i.test(media.slice(0,index))
          || /\b(?:tested|played|used)\b/i.test(media) ? cards : match);
      if (withoutSeal !== media) {
        if (condition === 'cib' && !/\b(?:cib|complete|tested|used|played|working|disc|cartridge|manual|game|with|includes?)\b|\bw\/|[+&]/i.test(withoutSeal)) return true;
        if (condition === 'new' && !/\b(?:factory sealed|sealed|brand new|new in box|bnib|nib|unopened)\b/i.test(withoutSeal)) return true;
        label = withoutSeal;
      }
    }
    if (label !== sale.title) sale = { ...sale, title:label };
  }
  if (condition === 'new') {
    // Explicit evidence of use or a replacement seal contradicts a New
    // bucket, even after a positive identity check. Preserve negations.
    const label = gameSale ? (' ' + norm(sale.title) + ' ').replace(' ' + norm(product['product-name']) + ' ', ' ')
      .replace(/\bnever (?:been |before )?(?:opened|played|used|tested)(?: (?:or|nor) (?:opened|played|used|tested))*\b|\bfactory tested\b|\bunused code\b/g, ' ')
      .replace(/\b(?:not (?:a )?|never (?:been )?)(?:re ?seal(?:ed)?|re ?wrap(?:ped)?|re ?shrink ?wrapped)\b|\bnot opened\b/g, ' ') : sale.title || '';
    if (/\b(?:pre[ -]?owned|used|unsealed|opened|open box|new\s*(?:\(other\)| other\b)|like new|not sealed|no seal|loose copy|played (?:once|(?:one|1) time)|euc)\b/i.test(label)) return true;
    // A stated play result or treatment of the actual media means it
    // was accessed. Compatibility and cleaning the outer case are different.
    if (gameSale && /\b(?:works (?:fine|well|great|perfect(?:ly)?|flawlessly)(?! (?:with|on|for|in|as)\b)|(?:dis[ck]|cart(?:ridge)?|contacts?) (?:was |has been )?(?:cleaned|polished|buffed)|(?:cleaned|polished|buffed) (?:the )?(?:game )?(?:dis[ck]|cart(?:ridge)?|contacts?))\b/.test(
      label.replace(/\b(?:never |not |no )(?:been )?(?:cleaned|polished|buffed)\b/g,' '))) return true;
    // A replacement box or a stated defect on the media/manual implies
    // access to the contents. A crack in a sealed outer case does not.
    if (gameSale && /\b(?:(?:new|replaced|fresh) (?:save )?batt(?:ery)?|(?:save )?batt(?:ery)? (?:was )?replaced|replacement (?:jewel |game )?(?:case|box|manual)|(?:case|box|manual) (?:has been |was )?replaced|(?:manual|booklet) (?:is )?missing (?:its |the )?(?:cover|pages?)|(?:near mint|scratched) dis[ck]|dis[ck] (?:is |has )?(?:near mint|scratched|(?:light |some )?scratches))\b/.test(
      label.replace(/\b(?:no|not a|without a) replacement\b|\b(?:no|without) (?:dis[ck] scratches|scratched dis[ck])\b/g,' '))) return true;
    // Shrink wrap reapplied by the store is not a factory seal.
    if (gameSale && /\b(?:re ?wrap(?:ped)?|re ?shrink(?: ?wrap(?:ped)?)?|unwrapped|re ?packaged|(?:aftermarket|replacement|store) (?:seal(?:ed)?|shrink ?wrap(?:ped)?)|not (?:the )?original seal|not factory (?:wrapped|shrink ?wrapped)|sealed not factory|(?:seal|wrap) (?:(?:has been|was|is) )?(?:broken|removed|missing|gone|cut open))\b/.test(label)) return true;
    if (gameSale && /\b(?:tested|played|resurfaced|re ?seal(?:ed)?|(?:broken|removed|missing|no|not|without) (?:the )?(?:(?:factory|fact) )?seal|seal (?:is )?(?:broken|removed|missing)|(?:not|no longer|non) (?:factory )?sealed|non factory (?:seal|shrink ?wrap)|no shrink ?wrap|(?:not|nearly|almost|as|practically) new)\b/.test(label)) return true;
  }
  if (checkPackaging && floorLoosePackagingMismatch(sale.title, condition, product)) return true;
  // Respect the existing higher-used-sale policy for direct CIB comps.
  // Don't cross-price a catalog loose copy as boxed, or as new.
  if (gameSale && condition !== 'loose'
    && !(condition === 'cib' && sale.cibUsedEvidence)) {
    if (floorExplicitLooseMedia(sale.title, product)) return true;
  }
  if (gameSale && condition !== 'new') {
    // A bare condition label at the edge of a title is different from
    // "Like New", a replacement case, or "New" in a game/system name.
    const text = norm(sale.title).replace(/\bnew (?:nintendo )?(?:2ds|3ds)(?: xl)?\b/g, ' ')
      .replace(/\b(?:like|almost|as|not|looks|practically|nearly|opened|open box|better than) new\b|\bnew (?:other|case|box|cover|manual|shell|battery|artwork|open box)\b/g, ' ').trim();
    if (/\bnew\b/.test(text) && /(?:\(\s*new\s*\)|\[\s*new\s*\]|\*+\s*new\s*\*+)/i.test(sale.title)) return true;
    const wrap = text.replace(/\b(?:no|not|missing|broken|removed|without) (?:the )?(?:factory|fact) seal\b|\b(?:factory|fact) seal (?:is )?(?:broken|removed|missing)\b/g, ' ');
    if (/\b(?:fact|factory) seal\b/.test(wrap)) return true;
    if (/\bnew (?:video )?game\b(?! (?:boy|gear|cube|plus|case|cover|box|manual|battery|save|file|mode|sleeve|shell|artwork)\b)/.test(text)
      && !/\bnew\b/.test(norm(product['product-name'])) && !/\bnew game\s*\+/i.test(sale.title)) return true;
    // A seller's New condition can precede a genre, publisher or
    // platform in the middle. Preserve open copies, replacement parts,
    // cosmetic comparisons, new save data and game/system names.
    if (/\bnew\b/.test(text)) {
      const unqualified = text
        .replace(/\b(?:box|case|cover|shell|manual|battery|artwork)(?: itself)? (?:is |looks )?new\b/g,' ')
        .replace(/\bnew (?:jewel case|long ?box|hang ?tab|(?:save )?batt(?:ery|eries)?|save (?:data|file)|sleeve|replacement|plastic|protective|open(?:ed)? (?:package|box)|in open box|(?:mint|pristine|condition)|game (?:case|cover|box|manual|battery|save|file|mode|sleeve|shell|artwork|plus))\b/g,' ');
      if ((unqualified.match(/\bnew\b/g)||[]).length > (norm(product['product-name']).match(/\bnew\b/g)||[]).length && !/\bnew game\s*\+/i.test(sale.title)) return true;
    }
    if (/\b(?:bnib|unopened|never (?:been )?opened|shrink wrapped)\b/.test(text) || (!/\bnew\b/.test(norm(product['product-name']))
      && /(?:^new\b|\bnew$)/.test(text))) return true;
  }
  // Opened packaging is valid used-figure evidence, not a sealed collectible.
  const t = toy ? floorFigureTitle(sale.title) : floorConsoleProduct(product)
    ? String(sale.title || '').replace(/\bno games?(?:\s+(?:carts?|cartridges?))?\b/gi, '') : sale.title;
  const sealed = toy ? floorFigureSaleCondition(sale, condition) === 'new'
    : SEALED_RE.test(gameSale ? String(t).replace(/\b(?:not|no longer)\s+(?:factory\s+)?sealed\b/gi, '')
      .replace(/\b(?:like|almost|as|practically|nearly)[ -]+new\s+in\s+box\b/gi, 'in box') : t);
  if (toy && (floorFigureSaleCondition(sale, condition) !== floorCondition(product, condition)
    || condition === 'new' && /\b(?:used|opened|unsealed|like new)\b/i.test(t))) return true;
  if (rhythm === 'bundle') {
    return ODD_SALE_FOR_BUNDLES_RE.test(t) || CONSOLE_BUNDLE_RE.test(t) || NO_INSTRUMENTS_RE.test(t) || (condition !== 'new' && sealed);
  }
  // For a separately cataloged game or rhythm disc, "game only"
  // may exclude the peripheral. Require independent boxed evidence.
  let contents = t;
  // A catalogued "(Game Only)" product excludes the controller. During
  // Amazon discovery the New reference check runs even for Used offers.
  // Do not interpret that exact catalog qualifier as a missing case.
  if (!checkPackaging && game && condition === 'new' && FLOOR_GAME_ONLY_LABEL.test(product['product-name']))
    contents = t.replace(FLOOR_GAME_ONLY_LABEL, ' ');
  if (gameSale && condition === 'cib' && /\bgame[\s-]+only\b/i.test(t)
    && (rhythm === 'disc' || FLOOR_GAME_ONLY_LABEL.test(product['product-name']))) {
    const label = (' ' + norm(t) + ' ').replace(' ' + norm(floorVariantName(product)) + ' ', ' ');
    if (/\b(?:cib|complete in box|complete (?:with|w) (?:the )?manual)\b/.test(label)
      && !/\b(?:loose|incomplete|(?:not|no|without|missing) (?:the |a )?(?:original )?(?:cib|complete|manual|case|box))\b/.test(label))
      contents = t.replace(/\bgame[\s-]+only\b/gi,' ');
  }
  const equipment = gameSale ? floorCompatibilityText(t) : t;
  return ODD_SALE_RE.test(t) || (!floorConsoleProduct(product) && floorSaleBundle(equipment, product)) || (rhythm === 'disc' && WITH_INSTRUMENTS_RE.test(equipment))
    || (condition === 'loose' ? LOOSE_EXTRAS_RE.test(t) : !(condition === 'cib' && sale.cibUsedEvidence) && NOT_COMPLETE_RE.test(contents))
    || (condition !== 'new' && sealed);
}

// eBay grades describe wear or refurbishment. Loose vs. CIB requires inspecting the listing.
function floorEbaySearchUrl(query, condition, product) {
  const url = 'https://www.ebay.com/sch/i.html?_nkw=' + encodeURIComponent(query) + '&LH_Sold=1&LH_Complete=1&_sop=16&_ipg=120&_pgn=1'
    + (floorAllowsOverseasSellers(product) ? '' : '&LH_PrefLoc=3');
  if (condition === 'new') return url + '&LH_ItemCondition=1000';
  if (condition === 'loose' || condition === 'cib') {
    // Open box, refurbished grades, and used grades (including media-specific grades).
    return url + '&LH_ItemCondition=' + encodeURIComponent('1500|2000|2010|2020|2030|2500|2750|3000|4000|5000|6000');
  }
  return url;
}
// Links for double-checking a price on eBay, GameStop, Amazon, or PriceCharting.
function floorLinks(p, condition) {
  const name = baseTitle(p['product-name']) || p['product-name'];
  const sys = p['console-name'] || '';
  const q = (s) => encodeURIComponent(s.replace(/\s+/g, ' ').trim());
  return {
    // Short identity query, highest total first; do not require CIB/complete words.
    ebay: floorEbaySearchUrl(floorEbaySearchQuery(p), condition, p),
    gamestop: `https://www.gamestop.com/search/?q=${q(name)}`,
    amazon: `https://www.amazon.com/s?k=${q(floorNetworkAdapterProduct(p) ? floorEbaySearchQuery(p) : `${name} ${sys}`)}`,
    pc: /^\d+$/.test(String(p.id)) ? pcUrl(p.id) : '',
  };
}

// The list being priced. Kept in this browser so a refresh doesn't lose it; saved to the server by name.
const floor = Object.assign({ id: null, name: '', staff: '', items: [], dirty: false, savedAt: null }, store.get('p2w-floor', {}));
const saveFloorLocal = () => store.set('p2w-floor', floor);
// The game being priced right now: { product, condition, manualMissing, sales, salesError, pick, typed }.
let floorCur = null;
function cancelFloorTitlePhotos(cur) {
  for (const state of Object.values(cur?.aiReviews || {})) state.photoController?.abort();
}
function releaseFloorCard() {
  cancelFloorTitlePhotos(floorCur);
  floorCur?.quickLooseController?.abort();
  floorCur?.marketWindow?.ebayController?.abort();
  floorCur = null;
}
const floorSearch = { q: '', results: null, loading: false, error: null, seq: 0, variantProduct: null, note: '' };
// Bound reuse in long-running register tabs to the server's offer-cache
// interval. A rescan after this point must ask the server again.
const FLOOR_AMAZON_TTL = 6 * 60 * 60 * 1000;
let floorAmazonSequence = 0;
const floorAmazonCache = new Map(); // product identity + condition -> settled or pending lookup
const floorAmazonProgress = new Map(); // successful request results retained only while a search is unfinished
// The API has Used/New buckets; game subconditions distinguish Loose from CIB.
const amazonCond = (condition) => (condition === 'new' ? 'new' : 'used');
const AMZ_SUB = { new: 'New', mint: 'Mint', like_new: 'Like new', very_good: 'Very good', good: 'Good', acceptable: 'Acceptable', poor: 'Poor', club: 'Club', oem: 'OEM', warranty: 'Warranty', refurbished_warranty: 'Refurbished', refurbished: 'Refurbished', open_box: 'Open box', other: 'Other' };

const FLOOR_HELPER_RECOMMENDED = '1.1.24';
function floorHelperStatusInfo(helper) {
  if (!helper?.available) return { state: 'missing', text: 'Not connected', hint: 'Enable the helper in this Chrome profile, then refresh the page. No response does not prove it is uninstalled.' };
  const version = typeof helper.version === 'string' && /^\d+(?:\.\d+){0,3}$/.test(helper.version) ? helper.version : null;
  const parts = version?.split('.').map(Number) || [];
  const required = FLOOR_HELPER_RECOMMENDED.split('.').map(Number);
  let comparison = 0;
  for (let i = 0; i < Math.max(parts.length, required.length); i++) {
    comparison = (parts[i] || 0) - (required[i] || 0);
    if (comparison) break;
  }
  const ready = version && comparison >= 0 && helper.protocol === 2 && helper.targeted === 1 && helper.search === 1 && helper.pagination === 1 && helper.location === 1 && helper.searchRetry === 1 && helper.recentSearch === 1;
  return { state: ready ? 'connected' : 'update',
    text: `Connected · ${version ? `v${version}` : 'version unknown'}${ready ? '' : ' · Update needed'}`,
    hint: ready ? 'Helper is responding and supports automatic sale checks. Individual listings can still be unavailable.'
      : `Use helper ${FLOOR_HELPER_RECOMMENDED} or newer, then refresh this page. Download the latest ZIP and reload the extension. Keep only one helper enabled.` };
}
let floorHelperChecking = false;
function floorHelperStatusHtml(info) {
  if (info.state !== 'update') return esc(info.text);
  return `${esc(info.text.replace(/ · Update needed$/, ''))} · <a href="#floorHelperUpdateHelp" aria-describedby="floorHelperUpdateHelp" title="Show manual update steps">Update needed</a>`;
}
async function refreshFloorHelperStatus() {
  const status = $('#floorHelperStatus');
  if (!status || floorHelperChecking) return;
  floorHelperChecking = true;
  status.textContent = 'Checking helper…';
  status.className = 'floor-helper-status';
  let helper = null;
  try { helper = await window.P2WEbayHelper?.status?.(); } catch (_) { /* No usable connection. */ }
  floorHelperChecking = false;
  displayFloorHelperStatus(helper);
}
function displayFloorHelperStatus(helper) {
  const status = $('#floorHelperStatus');
  if (!status) return;
  const info = floorHelperStatusInfo(helper);
  floorHelperSummary = info.text;
  status.innerHTML = floorHelperStatusHtml(info);
  status.title = info.hint;
  status.className = `floor-helper-status ${info.state}`;
}

function showFloor() {
  refreshFloorHelperStatus();
  $('#floorName').value = floor.name;
  $('#floorStaff').value = floor.staff;
  renderFloorList();
  renderFloorPricer();
  renderFulcrum();
  loadFloorSessions();
  $('#floorScan').focus();
}

/* ---------------------------------------------------------------- search */

function closeFloorResults() {
  floorSearch.seq += 1;
  Object.assign(floorSearch, { results: null, loading: false, error: null, variantProduct: null, note: '' });
  renderFloorResults();
}

// PriceCharting #2490 omits the printed suffix. Scope each reviewed name
// to its US game and platform. EX is significant on unrelated releases.
const FLOOR_GBA_RELEASES = [
  { guide:'River City Ransom', retail:'River City Ransom EX',
    stock:'https://www.gamestop.com/video-games/retro-gaming/products/river-city-ransom-ex---game-boy-advance/123264.html' }
];
function floorGbaRelease(product) {
  if (!/^(?:game ?boy advance|gba)$/i.test(product?.['console-name'])) return null;
  return FLOOR_GBA_RELEASES.find(r => r.guide.toLowerCase() === product['product-name']?.toLowerCase()) || null;
}
function floorReviewGame(product) {
  return floorGbaRelease(product)?.retail || product['product-name'];
}
function floorPrintedProduct(title, product) {
  const release = floorGbaRelease(product);
  return release && hasPhrase(norm(title), release.retail) ? { ...product, 'product-name':release.retail } : product;
}
function floorGuideQuery(q) {
  const title = norm(q).replace(/^(?:nintendo )?(?:gba|game ?boy advance) /,'')
    .replace(/ (?:nintendo )?(?:gba|game ?boy advance)$/,'');
  const release = FLOOR_GBA_RELEASES.find(r => norm(r.retail) === title);
  return release ? release.guide + ' GBA' : q;
}
async function runFloorSearch(q) {
  const seq = ++floorSearch.seq;
  Object.assign(floorSearch, { q, results: null, loading: true, error: null, variantProduct: null, note: '' });
  renderFloorResults();
  try {
    const results = await PC.search(floorGuideQuery(q));
    if (seq !== floorSearch.seq) return;
    floorSearch.results = results;
  } catch (err) {
    if (seq !== floorSearch.seq) return;
    floorSearch.error = err.message;
  }
  floorSearch.loading = false;
  renderFloorResults();
}

async function floorScanUpc(upc) {
  closeFloorResults();
  const seq = floorSearch.seq;
  releaseFloorCard();
  renderFloorPricer();
  floorSearch.loading = true;
  renderFloorResults();
  try {
    const product = await PC.byUpc(upc);
    if (seq !== floorSearch.seq) return;
    pickFloorGame(product); // Related sold evidence and the standard-game floor load automatically.
  } catch (err) {
    if (seq !== floorSearch.seq) return;
    closeFloorResults();
    toast(err.message, 'error');
  }
}

// UPCs can point at a sparse edition entry. Discover sibling entries while
// preserving title/condition checks and a separate standard-game baseline.
const floorVariantName = (product) => String(product?.['product-name'] || '').replace(/\[[^\]]*\]|\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
const NINTENDO_SELECTS_EDITION = /\bnintendo selects\b/i;
const FLOOR_BUDGET_REPRINT_LABEL = String.raw`(?:(?:greatest|playstation|platinum) hits|platinum[ -]*family[ -]*hits|player['’]?s choice|nintendo selects|sega all[ -]?stars)`;
function floorBudgetReprint(product) {
  const labels = String(product?.['product-name'] || '').match(/\[[^\]]*\]|\([^)]*\)/g) || [];
  return labels.length > 0 && labels.every(label => new RegExp(`^${FLOOR_BUDGET_REPRINT_LABEL}$`, 'i').test(label.slice(1, -1).trim()))
    && !EDITION_RES.some(re => re.test(floorVariantName(product)));
}
const floorGamePlatform = (product) => norm(product?.['console-name']).replace(/^(?:pal|jp|asian english|asian|korean) /, '');
// Physical Xbox 360 discs reissued in Xbox One / Xbox 360 packaging. This is
// deliberately NOT the full backwards-compatibility list. See the sourced
// catalog in XBOX-360-REISSUES.md. Edition/region/condition checks still apply.
const FLOOR_XBOX_360_REISSUES = [
  "Assassin's Creed Rogue", 'Bioshock Infinite', 'Borderlands Game of the Year Edition',
  'Bully Scholarship Edition', 'Call of Duty Advanced Warfare', 'Call of Duty Black Ops',
  'Call of Duty Black Ops II', 'Call of Duty Ghosts', 'Call of Duty World at War',
  'Call of Duty 4 Modern Warfare', 'Call of Duty Black Ops Combo Pack',
  'Crysis 3', 'Dead Space 3', 'Doom 3 BFG Edition',
  'Elder Scrolls IV Oblivion Game of the Year Edition', 'Fallout New Vegas Ultimate Edition',
  'Fallout 3 Game of the Year Edition', 'Fight Night Champion', 'Grand Theft Auto IV',
  'Grand Theft Auto IV & Episodes from Liberty City', 'Grand Theft Auto Episodes from Liberty City',
  'Grand Theft Auto San Andreas', 'Injustice Gods Among Us Ultimate Edition',
  'Kingdoms of Amalur Reckoning', 'LEGO Batman The Videogame',
  'Midnight Club Los Angeles Complete Edition', 'MX vs ATV Reflex', 'Rayman Legends',
  'Rayman Origins', 'Red Dead Redemption Game of the Year Edition', 'Red Dead Redemption Undead Nightmare',
  "Sid Meier's Civilization Revolution", 'Skate 3', 'Sonic & All-Stars Racing Transformed',
  'Call of Duty Modern Warfare Trilogy', "Mirror's Edge", 'Rage',
];
function floorXboxReissueKey(name) {
  return floorTitleWords(String(name || '').replace(/\bGOTY\b/gi, 'Game of the Year')
    .replace(/\bgreatest hits\b/gi, '') // Only the platform key; edition matching retains this label.
    .replace(/\bBlack Ops (?:1|I)\b/gi, 'Black Ops')
    .replace(/^Sid Meier['’]?s?\s+/i, '')
    .replace(/\[(?:Greatest Hits|Xbox 360|Xbox One(?:\s*[/|&]\s*Xbox 360)?|Backwards? Compatible)\]/gi, ''))
    .filter(w => !['edition', 'the', 'videogame'].includes(w)).join(' ');
}
const floorXboxReissueCatalog = new Map();
function floorXbox360Reissue(product) {
  const system = floorGamePlatform(product);
  if (!/^(?:xbox one|xbox 360|xbox one xbox 360|xbox one and xbox 360)$/.test(system)
    || floorIsHardware(product) || floorToyFamily(product)) return false;
  const key = floorXboxReissueKey(product['product-name']);
  if (!floorXboxReissueCatalog.size) {
    const ambiguous = new Set(['Borderlands Game of the Year Edition', 'Call of Duty Advanced Warfare',
      'Call of Duty Ghosts', 'Rayman Legends'].map(floorXboxReissueKey));
    for (const name of FLOOR_XBOX_360_REISSUES) {
      const release = floorXboxReissueKey(name);
      floorXboxReissueCatalog.set(release, { ambiguous: ambiguous.has(release) });
    }
  }
  const release = floorXboxReissueCatalog.get(key);
  if (!release) return false;
  // These titles ALSO have a distinct native Xbox One version with the same
  // name. Only explicit 360 catalog identity may enable the exception.
  return !release.ambiguous || /\bxbox 360\b/.test(system)
    || /\[(?:Xbox One\s*[/|&]\s*)?Xbox 360\]/i.test(product['product-name']);
}
function floorXboxReissuePlatformMatch(candidate, product) {
  if (!floorXbox360Reissue(product)) return false;
  const evidence = [candidate.title, ...(candidate.platforms || [])].map(norm).join(' ');
  // Require the actual disc platform. "Xbox One compatible" alone must never
  // turn an ambiguous native release into a 360 disc.
  return /\b(?:xbox ?360|xb360|x360)\b/.test(evidence);
}
const floorMarketSearchPlatform = product => floorXbox360Reissue(product)
  ? String(product['console-name']).replace(/xbox one(?:\s*(?:[/|&]|and)?\s*xbox 360)?/i, 'Xbox 360')
  : product['console-name'];
// Only explicitly cataloged two-game editions have a pair to search for.
// A conjunction alone may just be part of an individual game's name.
function floorGamePair(product) {
  const label = String(product?.['product-name'] || '').match(/[\[(]\s*(dual|double|twin)[ -]+pack\s*[\])]/i);
  if (!label || floorToyFamily(product) || floorIsHardware(product)) return null;
  const name = floorVariantName(product);
  const games = name.split(/[+&/]/.test(name) ? /[+&/]/ : /\band\b/i).map(s => s.trim());
  if (games.length !== 2 || games.some(s => !floorTitleWords(s).length)) return null;
  return { games, kind:label[1].toLowerCase() };
}
function floorStandardGame(product) {
  if (floorToyFamily(product) || floorIsHardware(product) || rhythmKind(product['product-name']) === 'bundle') return null;
  // Budget reprints and retail pairs use their own version at every price.
  // Never inherit a standard-release floor or Amazon fallback.
  if (floorBudgetReprint(product) || floorGamePair(product)) return null;
  // PS1/PS2 black-label and reprint editions have independent markets. Do not
  // borrow a standard edition's sales, Amazon fallback or minimum price.
  if (/^(?:playstation(?: [12])?|ps[12]|psx)$/.test(floorGamePlatform(product))) return null;
  if (NINTENDO_SELECTS_EDITION.test(norm(product['product-name']))) return null;
  const name = floorVariantName(product);
  if (!name || name === product['product-name']) return null;
  return { id: `standard:${product.id}`, 'product-name': name, 'console-name': product['console-name'], upc: product.upc || '' };
}
function floorVariantCandidates(product, results, allRegions = false) {
  const identity = (p) => floorTitleWords(floorVariantName(p)).join(' ');
  const platformKey = (p) => allRegions ? floorGamePlatform(p) : norm(p['console-name']);
  const name = identity(product), platform = platformKey(product);
  const seen = new Set();
  return [product, ...results].filter(p => {
    const id = String(p?.id || '');
    if (!id || seen.has(id) || !name || identity(p) !== name || platformKey(p) !== platform) return false;
    seen.add(id);
    return true;
  });
}
async function runFloorVariants(product, pickSingle = false) {
  const seq = ++floorSearch.seq;
  const q = `${floorVariantName(product)} ${product['console-name']}`;
  Object.assign(floorSearch, { q, results: null, loading: true, error: null, variantProduct: product, note: '' });
  renderFloorResults();
  try {
    const found = await PC.search(q);
    if (seq !== floorSearch.seq) return;
    const results = floorVariantCandidates(product, found)
      .map(p => floorWithCatalogEvidence(p, found));
    if (pickSingle && results.length === 1) { pickFloorGame(results[0]); return; }
    floorSearch.results = results;
  } catch (err) {
    if (seq !== floorSearch.seq) return;
    floorSearch.results = [product];
    floorSearch.note = 'Other editions could not be checked. Only the original match is shown; retry or search by title.';
  }
  floorSearch.loading = false;
  renderFloorResults();
}

function renderFloorResults() {
  const el = $('#floorResults');
  let html = '';
  if (floorSearch.loading) html = '<div class="results-note"><span class="spinner"></span>Searching PriceCharting…</div>';
  else if (floorSearch.error) html = `<div class="results-note error">${esc(floorSearch.error)}</div>`;
  else if (floorSearch.results) {
    html = floorSearch.variantProduct
      ? '<div class="results-group">Choose your edition <span>same game and platform · prices stay separate</span></div>'
      : '<div class="results-group">PriceCharting <span>click a game to price it</span></div>';
    if (floorSearch.note) html += `<div class="results-note">${esc(floorSearch.note)} <button type="button" class="link" data-floor-variants-retry>Retry</button></div>`;
    if (!floorSearch.results.length) html += '<div class="results-note">No matches. Try fewer words.</div>';
    floorSearch.results.forEach((p, i) => {
      html += `<div class="result" data-i="${i}"><div class="r-main"><div class="r-name">${esc(p['product-name'])}${rhythmTag(p['product-name'])}</div>
        <div class="sub">${esc(p['console-name'])}${floorSearch.variantProduct && String(p.id) === String(floorSearch.variantProduct.id) ? ' · Original match' : ''}</div></div>
        <div class="r-offer muted">${floorSearch.variantProduct ? 'PC average · ' : ''}CIB ${money(Number(p['cib-price']) || null)}</div></div>`;
    });
  }
  el.innerHTML = html;
  el.hidden = !html;
}

/* ---------------------------------------------------------------- pricing one game */

function pickFloorGame(product) {
  // The selected search results can already identify a different game on
  // this system. Keep only the competing names, never its prices. A quick
  // lookup should not need a second catalog request to use that evidence.
  product = floorWithCatalogEvidence(product, floorSearch.results?.includes(product) ? floorSearch.results : []);
  $('#floorScan').value = '';
  closeFloorResults();
  releaseFloorCard();
  floorCur = { product, quickPricingEnabled: true, condition: floorToyFamily(product) ? 'loose' : 'cib', manualMissing: false, sales: null, salesError: null, pick: null, typed: null, showAll: false };
  void syncFloorAiOnScan(floorCur);
  startFloorResearch();
  renderFloorPricer();
}

// Only ordinary low-value games use the fast path. Evidence-dependent specific
// rules, edition floors and hardware still get their normal research.
function floorQuickPricing(cur) {
  if (!cur?.quickPricingEnabled || cur.researchRequested || cur.recheckQuick?.[cur.condition] === false) return false;
  const p = cur.product;
  if (floorIsHardware(p) || floorToyFamily(p) || floorStandardGame(p)
    || floorSwitchGsBasis({ ...cur, typed: null })
    || floorPricingRule(p['product-name'], p['console-name']) || rhythmKind(p['product-name'])
    || floorRecentSwitch({ ...cur, typed: null })) return false;
  const value = Number(p[PC_FIELDS.market[cur.condition]]);
  if (!(value > 0 && value < FLOOR_QUICK_CUTOFF)) return false;
  // Sealed inventory retains its CIB floor, even if CIB needs full research.
  if (cur.condition === 'new') return floorQuickPricing({ ...cur, condition: 'cib' });
  return true;
}

// A scan may need many pages, original listings and photo checks. Never
// expire it by total elapsed time. Real work (not a redraw) resets this
// last-resort stall detector for the selected condition and its CIB floor.
const FLOOR_MARKET_IDLE_MS = 60000;
function floorMarketWindow(cur, retry = false) {
  if (!retry && cur.marketWindow && cur.marketWindow.condition === cur.condition) return cur.marketWindow;
  cur.marketWindow?.ebayController?.abort();
  const win = cur.marketWindow = { condition: cur.condition, retry,
    ebayController: typeof AbortController === 'function' ? new AbortController() : null,
    controller: typeof AbortController === 'function' ? new AbortController() : null };
  if (typeof setTimeout === 'function') {
    let timer;
    const stop = () => {
      if (timer != null && typeof clearTimeout === 'function') clearTimeout(timer);
      timer = null;
    };
    win.ebayController?.signal.addEventListener('abort', stop, { once:true });
    win.activity = () => {
      if (cur.marketWindow !== win || win.expired || win.ebayController?.signal.aborted) return;
      stop();
      win.finished = false;
      const scheduled = timer = setTimeout(() => {
        if (scheduled !== timer || floorCur !== cur || cur.marketWindow !== win) return;
        timer = null;
        win.finished = true;
        if (!expireFloorMarket(cur, win)) return;
        // Resume once automatically, retaining completed evidence. A
        // permanently stalled service must not strand a register forever.
        if (!win.retry && cur.typed == null) retryFloorMarket(cur);
        else renderFloorPricer();
      }, FLOOR_MARKET_IDLE_MS);
      timer?.unref?.();
    };
    win.activity();
  }
  return win;
}

function expireFloorMarket(cur, win) {
  if (cur.marketWindow !== win || cur.condition !== win.condition || win.expired || floorQuickPricing(cur)) return false;
  const holders = [cur, cur.cibComparison].filter(Boolean);
  // A CIB title pass may still be pricing the minimum after switching
  // to New. Its completion and deadline must release the same card.
  const scopes = [floorAiScope(cur, false)];
  if (floorNeedsCibFloor(cur)) {
    const comparison = floorCibCur(cur);
    scopes.push(floorAiScope(comparison, floorQuickPricing(comparison)));
  }
  const pending = scopes.filter(scope => cur.aiReviews?.[scope]?.pending);
  const amazon = amazonSet && (!cur.amazon || cur.amazon.loading);
  const stock = cur.gamestopStock?.state === 'loading';
  if (!amazon && !stock && !pending.length && !holders.some(c => c.directEbay?.loading || c.targetedEbay?.running)) return false;
  win.expired = true;
  win.controller?.abort();
  win.ebayController?.abort();
  if (amazon) {
    cur.amazonLoadId = (cur.amazonLoadId || 0) + 1;
    // Each condition/edition has an independent search. Only whole,
    // fully checked searches may survive a slower comparison's deadline.
    const done = cur.amazon?.completed || {};
    const missed = { error: 'Amazon time limit reached. No incomplete offer used.' };
    const base = floorStandardGame(cur.product);
    cur.amazon = { ...(done.own || missed), timedOut: true };
    if (base) cur.amazon.standard = done.standard || { ...missed };
    if (floorNeedsCibFloor(cur)) {
      cur.amazon.cibComparison = { ...(done.cib || missed) };
      if (base) cur.amazon.cibComparison.standard = done.standardCib || { ...missed };
    }
  }
  if (stock) cur.gamestopStock = { state: 'unknown', timedOut: true };
  for (const key of pending) cur.aiReviews[key] = { ...cur.aiReviews[key], pending: false, failed: true, timedOut: true };
  for (const c of holders) {
    // Replace in-flight objects so late helper replies cannot revise the card.
    const search = c.directEbay;
    if (search?.loading) {
      let page = search.result || search.lastPage;
      if (!page && restoreFloorSearch(search, c, {})) page = search.result;
      // A completed secondary search may already contain the verified
      // price (including shipping) when a different request runs out of time.
      c.directEbay = { condition: c.condition, loading: false, timedOut: true, prefix: search.prefix,
        evidenceKey: search.evidenceKey, openedAt: search.openedAt,
        ...(search.standard?.result ? { standard: { result: search.standard.result } } : {}),
        ...(search.shortSearch?.sales ? { shortSearch: { ...search.shortSearch, pending: false } } : {}),
        result: { state: 'ready', sales: [], ...page, partial: true, stoppedAtMatch: false,
          issues: [...(page?.issues || []), { code: 'timeout' }] } };
    }
    if (c.targetedEbay?.running) {
      c.targetedEbay = { running: false, timedOut: true };
      for (const holder of [c, c.standardGame]) {
        for (const [key, value] of Object.entries(holder?.ebayChecks?.results || {}))
          if (value.state === 'pending') delete holder.ebayChecks.results[key];
      }
    }
  }
  return true;
}

// New pricing has an independent CIB minimum. An error on just that
// comparison must be recoverable without discarding the New checks.
function floorCibEbayFailure(cur) {
  if (!floorNeedsCibFloor(cur) || floorQuickPricing(cur)) return null;
  const c = cur.cibComparison, search = c?.directEbay, checks = c?.targetedEbay;
  if (!c || search?.loading || checks?.running) return null;
  const retrySearch = !!(search?.result?.interruptedAt || search?.standard?.result?.interruptedAt
    || search?.result && search.result.state !== 'ready' && !search.result.sales?.length);
  const retryItems = !!(checks?.serviceError || checks?.unavailable);
  return retrySearch || retryItems ? { retrySearch, retryItems } : null;
}
function resetFailedCibEbay(cur) {
  const failed = floorCibEbayFailure(cur);
  if (failed?.retrySearch) prepareFloorSearchRetry(cur.cibComparison);
  if (failed?.retryItems) cur.cibComparison.targetedEbay = null;
}
// Keep a ranked prefix on this card only. The shared cache can be
// unavailable at the same time as eBay. Never advance past a failed page.
// A manual refresh can fail before its first usable page. Keep the last
// successful search on this card only, including shorter-query conflicts,
// without treating it as fresh coverage or writing it back to shared storage.
function floorSearchEvidenceKey(cur) {
  const p = cur.product;
  return JSON.stringify([String(p.id),p['product-name'],p['console-name'],cur.condition,floorEbaySearchQuery(p)]);
}
function floorRecentSearch(search, cur) {
  const elapsed = Date.now() - search?.openedAt;
  return elapsed >= 0 && elapsed < 300000 && search.evidenceKey === floorSearchEvidenceKey(cur)
    && search.result?.state === 'ready' && (search.result.sales?.length || search.shortSearch?.sales?.length);
}
function restoreFloorSearch(state, cur, failure) {
  const prior = state.backup;
  delete state.backup;
  if (!floorRecentSearch(prior, cur)) return false;
  const result = prior.result;
  const issues = (result.issues || []).filter(i => i.code !== 'previous-results');
  for (const issue of failure.issues || []) {
    if (!issues.some(i => i.code === issue.code && i.page === issue.page)) issues.push(issue);
  }
  Object.assign(state, { openedAt:prior.openedAt, shortSearch:prior.shortSearch, standard:prior.standard,
    result:{ ...result, stoppedAtMatch:false, partial:true, interruptedAt:1,
      issues:[...issues,{code:'previous-results'}] } });
  return true;
}
function prepareFloorSearchRetry(cur) {
  // Staff explicitly requested fresh evidence, even within the same window.
  floorComparisonPages.delete(cur.marketWindow);
  floorComparisonItems.delete(cur.marketWindow);
  const search = cur.directEbay;
  const interrupted = search?.result?.interruptedAt || search?.standard?.result?.interruptedAt || search?.timedOut;
  const resume = interrupted && search.condition === cur.condition && search.prefix;
  const keep = !resume && floorRecentSearch(search, cur);
  cur.forceRankedEbaySearch = !interrupted || !!keep;
  cur.directEbay = resume || keep ? { ...search, retryInterrupted:true } : null;
}
function retryFloorMarket(cur) {
  resetFailedCibEbay(cur);
  floorMarketWindow(cur, true);
  const scope = floorAiScope(cur, false);
  if (cur.aiReviews?.[scope]?.timedOut) delete cur.aiReviews[scope];
  if (floorNeedsCibFloor(cur)) {
    const comparison = floorCibCur(cur), key = floorAiScope(comparison, floorQuickPricing(comparison));
    if (cur.aiReviews?.[key]?.timedOut) {
      delete cur.aiReviews[key];
      void runFloorAi(comparison, cur);
    }
  }
  for (const c of [cur, cur.cibComparison].filter(Boolean)) {
    if (c.directEbay?.timedOut) prepareFloorSearchRetry(c);
    if (c.targetedEbay?.timedOut) c.targetedEbay = null;
  }
  if (cur.gamestopStock?.timedOut) void loadFloorGameStopStock(cur);
  if (cur.amazon?.timedOut) void loadFloorAmazon();
  renderFloorPricer();
}

function ensureFloorQuickSales(cur) {
  if (cur.quickSales) return;
  cur.quickSales = { loading: true };
  void fetchFloorQuickSales(cur.product).then(data => {
    cur.quickSales = data;
    if (floorCur === cur) renderFloorPricer();
  });
}
function startFloorResearch() {
  const cur = floorCur;
  if (!cur) return;
  if (floorQuickPricing(cur)) return ensureFloorQuickSales(cur);
  floorMarketWindow(cur);
  const product = cur.product;
  if (!cur.salesRequested) { cur.salesRequested = true; void loadFloorSales(product); }
  if (cur.gamestopUrl && !cur.gamestopStock) void loadFloorGameStopStock(cur);
  const sellKeys = Object.values(PC_FIELDS['retail-sell']);
  const needsFull = !('gamestop-price' in product) || (amazonSet && !product.upc)
    || (/^nintendo switch(?: 2)?$/i.test(product['console-name'] || '') && !product['release-date']);
  if (cur.fullLoading) return;
  if (needsFull && tokenSet && !cur.fullRequested) {
    cur.fullRequested = true;
    cur.fullLoading = true;
    renderFloorPricer();
    PC.byId(product.id).then((full) => {
      if (floorCur !== cur) return;
      if (!full?.id) throw new Error('PriceCharting returned no full product.');
      product['gamestop-price'] = full['gamestop-price'];
      for (const k of [...sellKeys, ...Object.values(PC_FIELDS.market)]) if (k in full) product[k] = full[k];
      product.upc = product.upc || full.upc || '';
      if (full['release-date']) product['release-date'] = full['release-date'];
      floorCur.fullLoading = false;
      renderFloorPricer();
      loadFloorAmazon();
    }).catch(() => { if (floorCur === cur) { cur.fullLoading = false; cur.fullError = true; renderFloorPricer(); loadFloorAmazon(); } });
  } else if (!cur.amazon) {
    void loadFloorAmazon();
  }
}

const AMAZON_RENEWED_RE = /\b(?:renewed|refurbished)\b/i;

// Amazon's offers, loaded for every product. Only the lowest matching offer is a price reference.
async function loadFloorAmazon() {
  const cur = floorCur;
  if (!cur || !amazonSet || floorQuickPricing(cur)) return;
  const win = floorMarketWindow(cur);
  if (win.expired) return;
  const condition = cur.condition, loadId = (cur.amazonLoadId || 0) + 1;
  cur.amazonLoadId = loadId;
  cur.amazonCatalogAtStart = floorAmazonCatalogEvidence(cur.product, condition);
  const completed = {};
  cur.amazon = { loading: true, completed }; renderFloorPricer();
  const cancelled = () => floorCur !== cur || cur.condition !== condition || cur.amazonLoadId !== loadId || floorQuickPricing(cur);
  try {
    const request = createAmazonBatchRequest((route, options) => {
      if (cancelled() || win.expired) throw new Error('Amazon check stopped.');
      win.activity?.();
      const timeout = options.signal || AbortSignal.timeout(30000);
      const signal = win.controller && typeof AbortSignal.any === 'function'
        ? AbortSignal.any([win.controller.signal, timeout]) : timeout;
      return api(route, { ...options, signal });
    });
    const d = await fetchFloorAmazonRetry(cur.product, condition, { request, cancelled, onComplete: (part, result) => {
      if (!cancelled() && !win.expired) completed[part] = result;
    }, onRetry: () => {
      if (!cancelled()) { cur.amazon = { loading: true, retrying: true, completed }; renderFloorPricer(); }
    } });
    if (floorCur === cur && cur.condition === condition && cur.amazonLoadId === loadId) cur.amazon = d;
  } catch (err) {
    if (floorCur === cur && cur.condition === condition && cur.amazonLoadId === loadId) cur.amazon = { error: err.message };
  }
  if (!cancelled()) refreshFloorAmazonCase(cur);
  if (floorCur === cur) renderFloorPricer();
}

// Sibling discovery and Amazon run independently. A later catalog result
// can distinguish a competing game or case format from an earlier winner.
// Recompare only if that evidence actually disqualifies the selected offer.
function floorAmazonCatalogEvidence(product, condition) {
  return {
    hasLongBoxEdition:condition !== 'loose' && !!product.hasLongBoxEdition,
    otherCatalogTitles:[...new Set(product.otherCatalogTitles || [])].sort(),
    discContents:product.discContents || null
  };
}
function refreshFloorAmazonCase(cur) {
  if (cur !== floorCur || !amazonSet || !cur.amazonCatalogAtStart || cur.amazon?.loading
    || cur.marketWindow?.expired || cur.marketWindow?.finished || floorQuickPricing(cur)) return;
  const before = { ...cur.product, ...cur.amazonCatalogAtStart };
  const lostMatch = (amazon, condition) => amazon?.found
    && !floorAmazonMismatch({ product:before, condition, amazon })
    && floorAmazonMismatch({ product:cur.product, condition, amazon });
  if (lostMatch(cur.amazon, cur.condition) || lostMatch(cur.amazon?.cibComparison, 'cib')) void loadFloorAmazon();
}

// Live lookups get one recovery pass. Successful catalog pages/offer members
// remain cached; a new fetch memo retries only missing work. Audits stay explicit.
async function fetchFloorAmazonRetry(product, condition, {
  request = floorAmazonRequest, cancelled = () => false, onRetry = () => {}, onComplete,
  pause = () => new Promise(resolve => setTimeout(resolve, 1000)),
} = {}) {
  const failed = value => !!(value?.error || value?.incomplete || value?.identityUnavailable && !value.apiLimit || value?.standard && failed(value.standard)
    || value?.cibComparison && failed(value.cibComparison));
  // The normal recovery pass also covers a failed identity request. Reuse
  // completed decisions for this scan, including explicit mismatches. A real
  // inconclusive review is not a transport failure and must stay inconclusive.
  const reviewed = new Map();
  const resume = async (route, params, hasCover) => {
    if (route !== 'floor/ai-amazon') return request(route, params);
    const key = JSON.stringify([params.game, params.platform, params.asin]);
    const prior = reviewed.get(key);
    // One retry can recover a catalog page containing the first photos.
    // Keep image decisions and explicit conflicts. Only a text-only pass
    // with genuinely new evidence can benefit from a second assessment.
    if (prior && !(hasCover && prior.hasCover === false
      && prior.verdict.source !== 'image' && prior.verdict.decision !== 'mismatch')) return prior.verdict;
    const verdict = await request(route, params);
    if (['match', 'mismatch', 'unclear'].includes(verdict?.decision)) reviewed.set(key, { verdict, hasCover });
    return verdict;
  };
  const sequence = ++floorAmazonSequence;
  const attempt = () => fetchFloorAmazon(product, condition, resume, onComplete, sequence).catch(err => ({ error: err.message }));
  const first = await attempt();
  if (cancelled() || !failed(first)) return first;
  onRetry();
  await pause(); // Brief backoff; server-wide rate limits/cooldowns still apply.
  if (cancelled()) return first;
  const second = await attempt();
  if (cancelled()) return first;
  const retain = (before, after) => {
    if (!after) return before;
    // A transport failure cannot erase already verified, partial offer details.
    const value = after.error && before && !before.error
      ? { ...before, incomplete: true, searchError: after.error } : after;
    return failed(value) ? { ...value, retryAttempted: true,
      matchNotes: [...(value.matchNotes || []), value.identityUnavailable && !value.incomplete
        ? 'Amazon identity review remained unavailable for some listings after one retry. Only verified matches were considered.'
        : 'Amazon was retried once automatically; this check still needs review. Partial offers remain reference-only.'] } : value;
  };
  const result = retain(first, second);
  if (first.standard || second.standard) result.standard = retain(first.standard, second.standard);
  if (first.cibComparison || second.cibComparison) {
    result.cibComparison = retain(first.cibComparison, second.cibComparison);
    if (first.cibComparison?.standard || second.cibComparison?.standard) {
      result.cibComparison.standard = retain(first.cibComparison?.standard, second.cibComparison?.standard);
    }
  }
  return result;
}

// Always compare barcode and title searches. A priced barcode match must not
// hide a cheaper matching listing. Standard-game evidence is priced separately.
// Coalesce simultaneous offer reads into batches without changing their results.
// One batch HTTP request at a time per page; server queues/cache are shared by staff.
function createAmazonBatchRequest(send = (route, options) => api(route, options)) {
  const pending = new Map();
  let timer = null, running = false;
  async function flush() {
    timer = null;
    if (running) return;
    running = true;
    try {
      while (pending.size) {
        const group = [...pending.values()].slice(0, 20);
        try {
          const response = await send('amazon/offers-batch', { method: 'POST', body: { requests: group.map(r => r.params) } });
          for (const row of group) {
            const member = response?.results?.[row.key];
            if (member?.data) row.resolve(member.data);
            else row.reject(Object.assign(new Error(member?.error || 'Amazon omitted an offer check; search incomplete.'), { status: member?.status || 502 }));
          }
        } catch (error) {
          // Deployment overlap/older local servers retain the existing endpoint.
          if ([404, 405].includes(error.status)) {
            for (const row of group) {
              try { row.resolve(await send('amazon/offers', { params: row.params })); }
              catch (e) { row.reject(e); }
            }
          } else for (const row of group) row.reject(error);
        } finally { for (const row of group) pending.delete(row.key); }
        await new Promise(resolve => setTimeout(resolve, 0));
      }
    } finally { running = false; }
  }
  return (route, params) => {
    if (route === 'floor/ai-amazon') return send(route, { method: 'POST', body: params, signal: AbortSignal.timeout(25000) });
    if (route === 'amazon/catalog' && params.q) return send(route, { params: { ...params, cachedPages: 1 } });
    if (route !== 'amazon/offers' || !params.asin) return send(route, { params });
    const key = `${params.asin}:${params.cond}`;
    if (!pending.has(key)) {
      let resolve, reject;
      const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
      pending.set(key, { key, params: { asin: params.asin, cond: params.cond }, promise, resolve, reject });
    }
    if (!running && timer === null) timer = setTimeout(flush, 0);
    return pending.get(key).promise;
  };
}
const floorAmazonRequest = createAmazonBatchRequest();
async function fetchFloorAmazon(product, condition, request = floorAmazonRequest, onComplete, sequence = ++floorAmazonSequence) {
  const memo = new Map();
  const shared = (route, params, hasCover) => {
    const key = JSON.stringify([route, params]);
    if (!memo.has(key)) memo.set(key, Promise.resolve().then(() => request(route, params, hasCover)));
    return memo.get(key);
  };
  const base = floorStandardGame(product);
  // Independent identities can search together; shared requests still run once.
  // The server serializes and paces uncached Amazon calls across all devices.
  const compareCib = floorNeedsCibFloor({ product, condition });
  const read = async (part, item, grade) => {
    const result = await fetchFloorAmazonSingle(item, grade, shared, sequence).catch(err => ({ error: err.message }));
    if (!result.error && !result.incomplete && !result.identityUnavailable) onComplete?.(part, result);
    else if (!result.error && result.found && result.amazonIdentity?.decision === 'match'
      && !floorAmazonMismatch({ product:item, condition:grade, amazon:result })) {
      // Another ASIN or a failed page may still be retrying at expiry.
      // A checked offer can be shown for reference, never as a completed
      // comparison or proof of the lowest price while that search is pending.
      onComplete?.(part, { ...result, incomplete:true, searchError:result.searchError ||
        'Some Amazon listings could not be verified before the deadline.' });
    }
    return result;
  };
  const [primary, standard, cib, standardCib] = await Promise.all([
    read('own', product, condition),
    base ? read('standard', base, condition) : null,
    compareCib ? read('cib', product, 'cib') : null,
    compareCib && base ? read('standardCib', base, 'cib') : null,
  ]);
  // The cache belongs to a single search, never to its comparisons.
  const own = { ...primary };
  if (compareCib) own.cibComparison = base ? { ...cib, standard: standardCib } : cib;
  // An error on the New lookup must not erase the CIB comparison.
  if (!base) { if (own.error && !compareCib) throw Error(own.error); return own; }
  return { ...own, standard, matchNotes: [...(own.matchNotes || []), ...(standard.error ? [`Standard-game Amazon check unavailable: ${standard.error}`] : [])] };
}
// Two barcodes or product IDs can independently find the same ASIN.
// Only a completed search can invalidate an older answer. An unfinished
// search can lose its saved responses, never displace completed evidence.
function reconcileFloorAmazonCache(key, entry, evidence, progress, complete) {
  if (floorAmazonCache.get(key) !== entry) return;
  if (floorAmazonProgress.get(key) !== progress) {
    floorAmazonCache.delete(key);
    return;
  }
  if (complete) floorAmazonProgress.delete(key);
  else floorAmazonCache.delete(key);
  if (!evidence.size) return;
  const target = complete ? floorAmazonCache : floorAmazonProgress;
  (complete ? entry : progress).evidence = evidence;
  const differs = other => {
    if (!other.evidence || other.scope !== entry.scope) return false;
    for (const [id, value] of evidence)
      if (other.evidence.has(id) && other.evidence.get(id) !== value) return true;
    return false;
  };
  // Keep the original lookup order across automatic retries. A resumed
  // search may be reusing older catalog pages and offers.
  for (const [otherKey, other] of floorAmazonCache) {
    if (other === entry || !differs(other)) continue;
    if (other.sequence > entry.sequence) {
      target.delete(key);
      return;
    }
    if (complete) floorAmazonCache.delete(otherKey);
  }
  // Two interrupted lookups can each have a successful but contradictory
  // response for one item. Drop only the older partial evidence. Never
  // let an incomplete lookup evict a completed reference.
  for (const [otherKey, other] of floorAmazonProgress) {
    if (other === progress || !differs(other)) continue;
    if (other.sequence < entry.sequence) floorAmazonProgress.delete(otherKey);
    else if (!complete && other.sequence > entry.sequence) floorAmazonProgress.delete(key);
  }
}
async function fetchFloorAmazonSingle(product, condition, request, sequence = ++floorAmazonSequence) {
  const upcs = floorCatalogBarcodes(product), cond = amazonCond(condition);
  const asinHint = floorCatalogAsin(product);
  const reviewAmazon = floorAiSet && !floorToyFamily(product) && !floorIsHardware(product);
  const key = JSON.stringify([product.id, product['product-name'], product['console-name'], upcs, asinHint, condition, reviewAmazon,
    floorAmazonCatalogEvidence(product, condition)]);
  const cached = floorAmazonCache.get(key);
  if (cached && Date.now() - cached.started >= FLOOR_AMAZON_TTL) floorAmazonCache.delete(key);
  if (!floorAmazonCache.has(key)) {
    const scope = JSON.stringify([product['product-name'], product['console-name'], condition, reviewAmazon]);
    const evidence = new Map();
    let progress = floorAmazonProgress.get(key);
    if (!progress || Date.now() - progress.started > 3600000) {
      progress = { started: Date.now(), responses: new Map(), rejections: new Map(), scope, sequence };
      floorAmazonProgress.set(key, progress);
    }
    const pending = (async () => {
      const rejected = [], seen = new Set(), verified = [], deferredRenewed = new Map(), regularCandidates = new Map(), offerChecks = [];
      let searched = false, searchError = null, renewedChecked = false;
      const referenceErrors = {};
      const identityReviews = new Map(), untitled = new Map();
      const observations = new Map(), conflicts = new Map(), catalogCovers = new Map();
      // A shared catalog title can rule out New without disqualifying Used.
      // Keep that restriction even if the offer or a later page omits it.
      const usedOnly = new Set();
      const compareNew = (asin, renewed) => cond === 'used' && !renewed && !usedOnly.has(asin);
      let finishCatalog;
      const catalogReady = new Promise(resolve => { finishCatalog = resolve; });
      let identityUnavailable = false, apiLimit = null;
      // An empty platform field or "No Operating System" can go to image
      // review. A named conflicting console still fails the catalog check.
      function previewIssue(item, targetCondition, fallback) {
        if (reviewAmazon && floorAmazonNeutralPlatform(item))
          return floorAmazonCandidateMismatch({ ...item, platforms:[] }, product, targetCondition, false, true);
        return floorAmazonCandidateMismatch(item, product, targetCondition, fallback, reviewAmazon);
      }
      // Offer requests overlap later catalog pages. A new contradiction
      // must invalidate every reference from that ASIN, including offers
      // that already passed image review. Sparse fields alone prove nothing.
      const identityFields = item => JSON.stringify([item.title, item.platforms, item.regionDetails, item.publishers, item.barcodes]);
      function observe(item, barcode = false) {
        const asin = item?.asin;
        if (!/^[A-Z0-9]{10}$/.test(asin) || conflicts.has(asin)) return;
        if (cond === 'used' && floorAmazonTitleCondition(item.title, product)) usedOnly.add(asin);
        // A second page may add a cover to an otherwise identical record.
        // Never pass client images to the review endpoint. It obtains them
        // independently from the same US ASIN.
        if (Array.isArray(item.photos) && String(item.title || '').trim() && !catalogCovers.get(asin))
          catalogCovers.set(asin, item.photos.length > 0);
        const first = observations.get(asin);
        if (!first) { observations.set(asin, { item, barcode }); return; }
        const prior = first.item;
        if (prior === item || identityFields(prior) === identityFields(item)) return;
        const named = x => !!String(x.title || '').trim();
        if (!named(prior) && !named(item)) return;
        const title = named(prior) ? prior.title : item.title;
        const renewed = AMAZON_RENEWED_RE.test(title);
        const issue = x => {
          const evidence = { ...x, title:named(x) ? x.title : title,
            renewedFallback:renewed, newReference:compareNew(asin, renewed) };
          const mismatch = previewIssue(evidence, condition, false);
          // An uncertain subtitle cannot overrule a verified barcode. Still
          // test that record's platform, description and manufacturer.
          return first.barcode && barcode && mismatch && mismatch.includes('unconfirmed title') && FLOOR_AI_AMBIGUOUS.has(mismatch)
            ? previewIssue({ ...evidence, title }, condition, false) : mismatch;
        };
        const reason = named(item) && AMAZON_RENEWED_RE.test(item.title) !== renewed
          ? 'Conflicting regular and Renewed catalog entries' : issue(prior) || issue(item);
        if (reason) conflicts.set(asin, reason);
        if (!named(prior)) observations.set(asin,{ item, barcode });
      }
      function observeOffer(data, asin) {
        if (!data.found || data.asin !== asin) return;
        observe(data);
        // A cached offer can predate an independent US catalog lookup.
        // New evidence may veto the old offer, never qualify it by itself.
        if (data.catalogEvidence?.asin === asin) observe(data.catalogEvidence);
      }
      async function reviewedOffer(offer, targetCondition, fallback) {
        if (offer.catalogEvidence?.asin === offer.asin && conflicts.has(offer.asin)) {
          const reason = conflicts.get(offer.asin);
          if (!rejected.some(row => row.asin === offer.asin && row.reason === reason))
            rejected.push({ asin:offer.asin, title:offer.title, reason });
          return null;
        }
        if (!reviewAmazon) {
          const reason = floorAmazonMismatch({ product, condition:targetCondition, amazon:offer });
          if (!reason) return offer;
          if (!rejected.some(row => row.asin === offer.asin && row.reason === reason))
            rejected.push({ asin:offer.asin, title:offer.title, reason });
          return null;
        }
        // A product can supply Used, New, MSRP and publisher evidence. Check its
        // identity once, before any of those references can win.
        // A sparse barcode record can win the race with a keyword page
        // that has the cover. Offer reads still overlap catalog discovery.
        // Only delay an identity call when the photos are explicitly empty.
        if (catalogCovers.get(offer.asin) === false) await catalogReady;
        if (!identityReviews.has(offer.asin)) {
          // Reopening a cancelled search reuses its catalog and offer data.
          // Retain an explicit identity conflict with that same progress.
          // A missing or inconclusive review must still be able to recover.
          identityReviews.set(offer.asin, progress.rejections.get(offer.asin) || request('floor/ai-amazon', {
            game: floorReviewGame(product), platform: product['console-name'], asin: offer.asin,
          }, catalogCovers.get(offer.asin)).catch(err => ({ decision: 'unavailable', apiLimit:floorAiBudgetError(err) })));
        }
        const response = await identityReviews.get(offer.asin);
        if (response?.decision === 'mismatch') progress.rejections.set(offer.asin, response);
        if (response?.apiLimit) apiLimit = response.apiLimit;
        const review = ['match', 'mismatch', 'unclear'].includes(response?.decision) ? response : { decision: 'unavailable' };
        if (review.decision === 'unavailable') identityUnavailable = true;
        const checked = { ...offer, amazonIdentity:review };
        const reason = review.decision === 'match' ? floorAmazonMismatch({ product, condition:targetCondition, amazon:checked })
          || (fallback && !floorAmazonPlatformConfirmed(checked, product) ? 'Amazon platform unconfirmed' : '')
          : review.evidence || (review.decision === 'unavailable' ? 'Amazon identity check unavailable' : 'Amazon game or edition unconfirmed');
        if (reason) {
          if (!rejected.some(row => row.asin === offer.asin && row.aiIdentity))
            rejected.push({ asin:offer.asin, title:offer.title, aiIdentity:true, aiDecision:review.decision,
              reason:review.source === 'none' ? reason : `AI · ${review.source || 'catalog'}: ${reason}` });
          return null;
        }
        return checked;
      }
      const requestKey = (route, params) => JSON.stringify([route, params]);
      async function resumeRequest(route, params) {
        const k = requestKey(route, params);
        if (progress.responses.has(k)) return progress.responses.get(k);
        // Retain every successful page/member; server pacing still applies.
        const result = await request(route, params);
        if (route === 'amazon/catalog' && params.q && Array.isArray(result.cachedPages)) {
          for (const {token, page} of result.cachedPages) {
            if (token && Array.isArray(page?.candidates))
              progress.responses.set(requestKey(route, { ...params, pageToken:token }), page);
          }
        }
        progress.responses.set(k, result);
        return result;
      }
      async function catalog(params, renewed = false, firstPage = null) {
        let pageToken;
        const tokens = new Set();
        for (let page = 0; page < 50; page++) {
          const data = page === 0 && firstPage ? await firstPage
            : await resumeRequest('amazon/catalog', { ...params, ...(pageToken ? { pageToken } : {}) });
          // Never let a stale catalog link introduce an unrelated product.
          if (params.asin && (data.candidates?.length !== 1 || data.candidates[0]?.asin !== params.asin || data.more)) {
            referenceErrors.asin = 'The PriceCharting Amazon link did not return the expected product. Other searches continued.';
            return;
          }
          // Identity decisions stay in catalog order (barcodes before title queries).
          // Offer I/O runs alongside subsequent catalog pages on its independent queue.
          for (const c of data.candidates || []) observe(c, !!params.upc);
          const work = check(renewed ? { ...data, candidates: [...deferredRenewed.values(), ...(data.candidates || [])] } : data, !params.upc, renewed, !!params.asin);
          work.catch(() => {}); // Collected below; never an unhandled rejection while pages load.
          offerChecks.push(work);
          if (!data.more) return;
          if (!data.nextToken || tokens.has(data.nextToken)) {
            // Refetch this broken page on Retry instead of replaying a bad token forever.
            progress.responses.delete(requestKey('amazon/catalog', { ...params, ...(pageToken ? { pageToken } : {}) }));
            throw Error('Amazon did not provide a usable next-page token; search incomplete. Retry Amazon.');
          }
          tokens.add(data.nextToken);
          pageToken = data.nextToken;
        }
        throw Error('Amazon search exceeds 50 pages; narrow the title or review remaining listings manually.');
      }
      async function check(catalog, fallback, renewedFallback = false, direct = false) {
        const matchMethod = direct ? 'PriceCharting ASIN' : fallback ? 'title/platform search' : 'barcode';
        const candidates = (catalog.candidates || []).filter((c) => /^[A-Z0-9]{10}$/.test(c.asin) && !seen.has(c.asin));
        const matching = candidates.filter((c) => {
          if (seen.has(c.asin)) return false;
          // Barcode and keyword pages can return different amounts of
          // evidence. A missing title is not an identity decision.
          if (!String(c.title || '').trim()) {
            if (!untitled.has(c.asin)) untitled.set(c.asin, []);
            untitled.get(c.asin).push(c);
            return false;
          }
          if (!renewedFallback && AMAZON_RENEWED_RE.test(c.title)) {
            deferredRenewed.set(c.asin, c);
            return false;
          }
          if (renewedFallback && !AMAZON_RENEWED_RE.test(c.title)) return false;
          seen.add(c.asin);
          const flags = { renewedFallback, newReference: compareNew(c.asin, renewedFallback) };
          let reason = previewIssue({ ...c, ...flags }, condition, fallback);
          // Earlier fields may disqualify this ASIN, never establish a
          // match. The complete record has to pass independently above.
          for (const partial of untitled.get(c.asin) || []) {
            if (reason) break;
            reason = previewIssue({ ...partial, ...flags, title:c.title }, condition, false);
          }
          untitled.delete(c.asin);
          if (reason) rejected.push({ asin: c.asin, title: c.title, reason });
          if (!reason && !renewedFallback) regularCandidates.set(c.asin, { ...c, matchMethod });
          return !reason;
        });
        const tasks = matching.flatMap(c => {
          const grades = renewedFallback || compareNew(c.asin, renewedFallback) ? ['used', 'new'] : [cond];
          return grades.map(offerCond => ({ c, offerCond }));
        });
        const results = await Promise.allSettled(tasks.map(async ({ c, offerCond }) => {
          // A renewed ASIN may carry New offers; that is still a renewed item,
          // never evidence for the original game's sealed condition.
            const data = await resumeRequest('amazon/offers', { asin: c.asin, cond: offerCond });
            observeOffer(data, c.asin);
            const offer = { ...data, renewedFallback,
              displayOnly: false,
              newReference: cond === 'used' && !renewedFallback && offerCond === 'new' };
            const reason = offer.asin !== c.asin ? 'Amazon returned a different catalog item'
              : renewedFallback && !AMAZON_RENEWED_RE.test(offer.title) ? 'Renewed identity changed during offer lookup'
              : previewIssue(offer, condition, fallback);
            if (reason) { rejected.push({ asin: c.asin, title: offer.title, reason }); return; }
            if (offer.found) {
              const checked = await reviewedOffer(offer, condition, fallback);
              if (checked) verified.push({ ...checked, offerCondition: offerCond, matchMethod });
            }
        }));
        const failure = results.find(r => r.status === 'rejected');
        if (failure) throw failure.reason;
      }
      async function finishOffers() {
        const results = await Promise.allSettled(offerChecks);
        const failure = results.find(r => r.status === 'rejected');
        if (failure) throw failure.reason;
      }
      const priced = () => {
        // Apply late conflicts before deciding whether fallback searches
        // are needed and before assembling prices, publishers and MSRP.
        for (let i = verified.length - 1; i >= 0; i--) {
          const { asin, title } = verified[i], reason = conflicts.get(asin);
          if (!reason && verified[i].newReference && usedOnly.has(asin)) {
            verified.splice(i, 1);
            continue;
          }
          if (!reason) continue;
          verified.splice(i, 1);
          if (!rejected.some(r => r.asin === asin && r.reason === reason)) rejected.push({ asin, title, reason });
        }
        // Choose a grade across ALL verified ASINs before comparing prices.
        // A cheap Good offer on one listing cannot displace Very Good elsewhere.
        for (const renewed of [false, true]) {
          const used = verified.filter(a => !!a.renewedFallback === renewed && a.offerCondition === 'used');
          const tier = Math.min(...used.map(a => floorAmazonUsedTier({ product, condition: condition === 'new' ? 'cib' : condition, amazon: a })));
          used.forEach(a => { a.usedGradeTier = tier; });
        }
        return verified.filter(a => !a.displayOnly && floorAmazonLowest({ product, condition, amazon: a }) > 0);
      };
      try {
        const searchPlatforms = [...new Set([product['console-name'], floorMarketSearchPlatform(product)])];
        const queries = [...new Set([product['product-name'], floorReviewGame(product), floorToyFamily(product) ? product['product-name'] : floorVariantName(product)]
          .flatMap(name => searchPlatforms.map(platform => `${name.replace(/[\[\]]/g, ' ')} ${platform}`.replace(/\s+/g, ' ').trim())))];
        if (floorNetworkAdapterProduct(product)) queries.push(floorEbaySearchQuery(product));
        // Fetch independent first pages two at a time, but apply matching in
        // the original barcode/title order. All queries and page tokens still
        // get checked; server-wide pacing/cooldowns remain authoritative.
        const firstPages = [...upcs.map(upc => ({ upc })), ...(asinHint ? [{ asin:asinHint }] : []), ...queries.map(q => ({ q }))].map(params => {
          let resolve, reject;
          const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
          promise.catch(() => {});
          return { params, promise, resolve, reject };
        });
        let cursor = 0;
        const prefetch = Array.from({ length: Math.min(2, firstPages.length) }, async () => {
          while (cursor < firstPages.length) {
            const page = firstPages[cursor++];
            try { page.resolve(await resumeRequest('amazon/catalog', page.params)); }
            catch (err) { page.reject(err); }
          }
        });
        // Do not let a broad, slow title query starve the other spellings.
        // Keep barcode priority, process independent keyword searches two at
        // a time, and finish all scheduled reads before grading the offers.
        // A failed barcode or spelling must not discard successful
        // searches already in flight. Keep the first failure for the
        // bounded retry and never price from partial coverage.
        let firstFailure;
        const readPage = async page => {
          try { await catalog(page.params, false, page.promise); }
          catch (err) { firstFailure ||= err || Error('Amazon search incomplete.'); }
        };
        try {
          const titlePages = firstPages.filter(page => page.params.q);
          for (const page of firstPages.filter(page => page.params.upc)) await readPage(page);
          // A stale or unavailable optional link must not disable the normal searches.
          for (const page of firstPages.filter(page => page.params.asin)) {
            try { await catalog(page.params, false, page.promise); }
            catch (_) { referenceErrors.asin = 'PriceCharting Amazon link unavailable. Used barcode and title searches.'; }
          }
          searched = !!titlePages.length;
          for (let i = 0; i < titlePages.length; i += 2)
            await Promise.all(titlePages.slice(i, i + 2).map(readPage));
        } finally {
          await Promise.allSettled(prefetch);
          finishCatalog();
        }
        if (firstFailure) throw firstFailure;
        await finishOffers();
        // Try the catalog spelling without a repeated system name only
        // after a complete search failed to find a usable regular offer.
        if (reviewAmazon) {
          const short = floorMarioAdvanceName(product) || floorAmazonPortName(product)?.base;
          const query = short && short + ' ' + floorMarketSearchPlatform(product);
          if (query && !queries.includes(query) && !priced().length) {
            await catalog({ q:query });
            await finishOffers();
          }
        }
        // A bare PlayStation search can return later generations. Retry
        // without requiring packaging words in the catalog title. A New
        // reference alone cannot close the search for pre-owned copies.
        const missingPs1Offer = () => reviewAmazon && floorPs1Game(product)
          && !priced().some(a => condition === 'new' || !a.newReference);
        if (missingPs1Offer()) {
          const alias = product['product-name'].replace(/[\[\]]/g, ' ').replace(/\s+/g, ' ').trim() + ' PS1';
          if (!queries.includes(alias) && alias.length <= 240) {
            await catalog({ q:alias });
            await finishOffers();
          }
        }
        if (condition !== 'loose' && missingPs1Offer()) {
          const packaging = FLOOR_LONG_BOX.test(product['product-name']) ? 'long box' : 'jewel case';
          await catalog({ q:`${floorVariantName(product)} PS1 ${packaging}` });
          await finishOffers();
        }
        const regularPrices = priced();
        // A regular New offer is a reason to compare refurbished copies for CIB,
        // even when the regular catalog already has a price.
        if (condition !== 'new' && (!regularPrices.length || condition === 'cib' && regularPrices.some(a => a.newReference))) {
          renewedChecked = true;
          const renewals = await Promise.allSettled(searchPlatforms.map(platform =>
            catalog({ q: (product['product-name'] + ' ' + platform + ' renewed').trim() }, true)));
          const failedRenewal = renewals.find(r => r.status === 'rejected');
          if (failedRenewal) throw failedRenewal.reason;
          await finishOffers();
        }
      } catch (err) { await Promise.allSettled(offerChecks); searchError = err.message; }
      // Read Used on every verified regular catalog item, including items with
      // no New offers. Like New may price New ONLY after the full New search
      // completes empty; failed New checks never count as absence.
      if (cond === 'new' && !searchError) {
        await Promise.all([...regularCandidates.values()].map(async item => {
          try {
            const used = await resumeRequest('amazon/offers', { asin: item.asin, cond: 'used' });
            observeOffer(used, item.asin);
            if (used.asin === item.asin && used.found && !previewIssue(used, 'cib', item.matchMethod !== 'barcode')) {
              const checked = await reviewedOffer(used, 'cib', item.matchMethod !== 'barcode');
              if (checked) verified.push({ ...checked, offerCondition: 'used', displayOnly: true, matchMethod: item.matchMethod });
            }
          } catch (err) { referenceErrors.used = err.message; }
        }));
        if (!priced().length) {
          if (referenceErrors.used) searchError = referenceErrors.used;
          else verified.filter(a => a.offerCondition === 'used' && !a.renewedFallback).forEach(a => {
            a.newLikeNewFallback = !!a.offers?.some(o => floorAmazonSub(o) === 'like_new' && Number.isFinite(Number(o.price)) && Number(o.price) > 0);
            a.displayOnly = !a.newLikeNewFallback;
          });
        }
      }
      for (const asin of untitled.keys()) rejected.push({ asin, title:'', reason:'Missing listing title; match needs review' });
      const choices = priced().sort((a, b) => floorAmazonLowest({ product, condition, amazon: a }) - floorAmazonLowest({ product, condition, amazon: b })
        || Number(!!a.newReference) - Number(!!b.newReference) || a.asin.localeCompare(b.asin));
      // Pre-owned compares Used/New; New prefers New, then explicitly labeled Like New.
      const regular = choices.find(a => !a.renewedFallback);
      let selected = choices[0] || verified.find(a => !a.newReference && !a.displayOnly) || null;
      if (condition === 'cib' && selected?.renewedFallback && regular) {
        const renewed = { product, condition, amazon: selected };
        if (floorRenewedReferenceOnly(renewed) || floorAmazonLowest(renewed) >= floorAmazonLowest({ ...renewed, amazon: regular })) selected = regular;
      }
      const matchNotes = [];
      if (referenceErrors.asin) matchNotes.push(referenceErrors.asin);
      for (const row of rejected.filter(row => row.aiIdentity)) matchNotes.push(`Excluded ${row.title} (${row.asin}): ${row.reason}`);
      if (verified.some(item => floorAmazonPrintBonus(item, product)))
        matchNotes.push('Amazon Exclusive printed bonus identified in the catalog. Compared the regular game and kept the original listing title.');
      if (selected?.amazonIdentity) {
        const verdict = selected.amazonIdentity;
        matchNotes.push(verdict.decision === 'match' ? `AI matched ${selected.asin} by ${verdict.source}: ${verdict.evidence}`
          : `AI catalog check ${verdict.decision === 'unavailable' ? 'unavailable' : 'inconclusive'} for ${selected.asin}; store catalog matching applied`);
      }
      if (floorXbox360Reissue(product)) matchNotes.push('Xbox One-boxed Xbox 360 reissue: also checked Xbox 360 listings for this release. Edition, region and condition checks still apply.');
      const conditionFallback = selected && floorAmazonConditionFallback({ product, condition, amazon: selected });
      if (conditionFallback) matchNotes.push(`${conditionFallback}; preferred Amazon grades were unavailable. Listing identity checks and pricing premiums still apply`);
      if (!floorIsHardware(product) && !floorToyFamily(product) && condition !== 'new') matchNotes.push(condition === 'loose'
        ? 'Loose games: lowest matching regular offer across every Used grade and New, including shipping. No preference for Good over Acceptable or CIB grades'
        : 'CIB Used offers: lowest Very Good or Like New (Mint); if neither is available across matching listings, fall back to Good, then Acceptable');
      if (searchError) matchNotes.push(`Amazon search incomplete: ${searchError} Offers found so far are reference-only until the search finishes`);
      if (!choices.length && !searchError) matchNotes.push('No eligible offer for this condition; no Amazon price used.');
      if (rejected.length) {
        const reasons = [...new Set(rejected.filter(row => !row.aiIdentity).map(row => row.reason))];
        for (const reason of reasons.slice(0, 4)) {
          const count = new Set(rejected.filter(row => row.reason === reason).map(row => row.asin)).size;
          matchNotes.push(`${reason} (${count} listing${count === 1 ? '' : 's'})`);
        }
      }
      if (searched) matchNotes.push(selected ? `Amazon listing verified by ${selected.matchMethod}; ${searchError ? 'search not finished' : 'compared barcode and title/platform searches'}` : searchError ? 'No verified Amazon match found yet; search not finished' : 'No verified Amazon listing found in the completed searches');
      const listingCount = new Set(choices.map((a) => a.asin)).size;
      if (listingCount > 1) matchNotes.push(`Compared ${listingCount} verified Amazon listings; compared the lowest matching offers by condition${searchError ? ' found so far' : ''}`);
      if (selected?.renewedFallback && !searchError) matchNotes.push(regular
        ? 'CIB uses the lower verified Amazon Renewed offer, including shipping.'
        : 'Renewed fallback: no usable regular Used or New Amazon offer found. Renewed is used/refurbished evidence, never factory-new evidence');
      matchNotes.push(condition === 'new' ? 'New inventory uses New offers first. If none are available, Like New (Mint) is the only lower-grade fallback; Renewed and other Used grades cannot supply this Amazon reference.' : 'Pre-owned inventory compares Used and New only when eligible Used exists. New alone is reference-only; use the other pricing sources. Used grades still follow the selected condition.');
      const references = {};
      for (const kind of ['used', 'new', 'renewed']) {
        const matches = verified.filter(a => kind === 'renewed' ? a.renewedFallback : !a.renewedFallback && a.offerCondition === kind);
        const value = a => floorAmazonLowest({ product, condition: kind === 'new' || a.newLikeNewFallback ? 'new' : condition === 'new' ? 'cib' : condition, amazon: { ...a, displayOnly: false } });
        references[kind] = matches.filter(a => value(a) > 0).sort((a,b) => value(a) - value(b) || a.asin.localeCompare(b.asin))[0] || matches[0] || null;
      }
      if (condition === 'new' && selected?.newLikeNewFallback) references.used = selected;
      const msrpCandidates = verified.filter(a => !a.renewedFallback && !AMAZON_RENEWED_RE.test(a.title || '')
        && a.msrpSource === 'amazon-list-price' && Number.isSafeInteger(a.msrp) && a.msrp > 500)
        .map(a => ({ asin: a.asin, title: a.title, platforms: a.platforms, regionDetails: a.regionDetails, amazonIdentity: a.amazonIdentity, msrp: a.msrp, msrpSource: a.msrpSource, url: a.url }));
      const publisherCandidates = verified.filter(a => !a.renewedFallback && !AMAZON_RENEWED_RE.test(a.title || ''))
        .map(a => ({ asin: a.asin, title: a.title, platforms: a.platforms, regionDetails: a.regionDetails, amazonIdentity: a.amazonIdentity, publishers: a.publishers, publisherSource: a.publisherSource }));
      // Compare only conclusive observations. An omitted ASIN, missing
      // metadata or an unclear image is not evidence of a changed offer.
      const accepted = new Set(verified.map(a => a.asin));
      for (const row of rejected) {
        if (!row.asin || !row.title || accepted.has(row.asin)) continue;
        const seenItem = observations.get(row.asin)?.item;
        const wrongSystem = Array.isArray(seenItem?.platforms)
          && seenItem.platforms.some(label => FLOOR_PLATFORMS.some(re => re.test(floorAmazonPlatformLabel(label))))
          && !floorAmazonPlatformConfirmed({ ...seenItem, title:'' }, product);
        if (row.aiIdentity ? row.aiDecision !== 'mismatch'
          : !wrongSystem && /unconfirmed|does not confirm|missing listing title/i.test(row.reason)) continue;
        evidence.set(row.asin, false);
      }
      for (const a of verified) {
        evidence.set(a.asin, true);
        const amounts = (a.offers || []).map(o => [floorAmazonSub(o), Number(o.price)]).sort();
        evidence.set(a.asin + '/' + a.offerCondition,
          JSON.stringify([!!a.renewedFallback, amounts, amounts.length ? null : a.lowest, a.msrp]));
      }
      if (searchError && !selected) throw Error(searchError);
      return { ...(selected || { found: false }), catalogCount:observations.size, rejected, matchNotes, searched, references, referenceErrors, renewedChecked, identityUnavailable, ...(apiLimit ? {apiLimit} : {}),
        msrpCandidates, publisherCandidates, ...(searchError ? { incomplete: true, searchError } : {}) };
    })();
    const entry = { pending, started: Date.now(), scope, sequence:progress.sequence };
    floorAmazonCache.set(key, entry);
    const finish = complete => reconcileFloorAmazonCache(key, entry, evidence, progress, complete);
    pending.then(result => finish(!result.incomplete && !result.identityUnavailable), () => finish(false));
  }
  return floorAmazonCache.get(key).pending;
}

function floorAmazonCandidateMismatch(candidate, product, condition, requirePlatform, pendingCover = false) {
  const mismatch = floorAmazonMismatch({ product, condition, pendingCover, amazon: { ...candidate, found: true } }, true);
  if (mismatch) return mismatch;
  if (requirePlatform && !floorAmazonPlatformConfirmed(candidate, product)) return 'Search result does not confirm the selected platform';
  return null;
}

// Games recover matching sales from sibling entries and independently compute
// the standard edition's evidence. Other special editions never become a floor.
async function fetchFloorGameSales(product, request) {
  const conditions = ['loose', 'cib', 'new'];
  const emptySales = () => Object.fromEntries(conditions.map(c => [c, []]));
  const sales = emptySales(), baseSales = emptySales(), errors = [], sources = [];
  const seen = new Map(), baseSeen = new Map();
  const { today } = floorSaleAgeWindow();
  // Retain catalog order. A broken date must not reserve the listing's
  // slot ahead of another source with a usable date for that same ID.
  const include = (list, positions, row, own, target, page, condition) => {
    const key = condition + '|' + floorSaleKey(row);
    const index = positions.get(key);
    if (index !== undefined && (!floorSaleDateProblem(list[index].date, today)
      || !row.date || floorSaleDateProblem(row.date, today))) return;
    if (!own && !accepts(row, condition, target, page)) return;
    const slot = index ?? list.length;
    positions.set(key, slot);
    list[slot] = { ...row, recovered: !own };
  };
  let pages = [product], standard = floorStandardGame(product), gamestopUrl = null, standardUrl = null;
  try {
    // Discover competing original/remake releases without pooling their sales.
    const gameName = floorVariantName(product);
    const stem = gameName.replace(/\s+remake$/i, '');
    const found = await request('pc/products', { q: stem + ' ' + floorGamePlatform(product) });
    const enriched = floorWithCatalogEvidence(product, found.products || []);
    if (enriched !== product) product.otherCatalogTitles = enriched.otherCatalogTitles;
    const counterpart = gameName === stem ? stem + ' Remake' : stem;
    if ((found.products || []).some(p => String(p.id) !== String(product.id)
      && norm(p['console-name']) === norm(product['console-name'])
      && norm(floorVariantName(p)) === norm(counterpart))) product.hasRemakeSibling = true;
    const candidates = floorVariantCandidates(product, found.products || [], true)
      .filter(p => /^\d+$/.test(String(p.id)));
    if (floorPs1Game(product) && candidates.some(p => FLOOR_LONG_BOX.test(p['product-name'])
      && norm(p['console-name']) === norm(product['console-name']))) product.hasLongBoxEdition = true;
    const base = standard && candidates.find(p => norm(p['console-name']) === norm(product['console-name'])
      && floorTitleWords(p['product-name']).join(' ') === floorTitleWords(standard['product-name']).join(' '));
    if (base) {
      standard = base;
      try {
        const full = await request('pc/product', { id: base.id });
        if (String(full?.id) !== String(base.id)) throw Error('Product identity was not confirmed');
        standard = { ...base, ...full };
      } catch (err) { errors.push(`Standard-game details unavailable: ${err.message}`); }
    }
    // Keep the standard entry in the bounded batch, even if the search ranks it late.
    const related = [base, ...candidates].filter(p => p && String(p.id) !== String(product.id));
    const unique = [...new Map(related.map(p => [String(p.id), p])).values()];
    if (unique.length > 16) errors.push('More than sixteen related game entries found; additional pages need manual review');
    pages.push(...unique.slice(0, 16));
  } catch (err) { errors.push(`Related-entry search unavailable: ${err.message}`); }
  const pageData = new Array(pages.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(3, pages.length) }, async () => {
    while (next < pages.length) {
      const i = next++, page = pages[i];
      try { pageData[i] = await request('pc/sales', { id: page.id }); }
      catch (err) { errors.push(`${page['product-name']}: ${err.message}`); }
    }
  }));
  const accepts = (sale, condition, target, page) => {
    if (floorSaleListingMismatch({ ...sale, sourcePcName: page['product-name'], sourcePcConsole: page['console-name'] }, target) || floorOdd(sale, condition, rhythmKind(target['product-name']), target)) return false;
    if (!floorAmazonPlatformConfirmed({ title: sale.title }, target)) return false;
    // A sale recovered from another region must positively identify our region.
    if (norm(page['console-name']) !== norm(target['console-name'])) {
      const wanted = FLOOR_REGIONS.filter(([, re]) => re.test(norm(target['console-name'])));
      const regions = wanted.length ? wanted : FLOOR_REGIONS.filter(([name]) => name === 'North America');
      if (!regions.some(([, re]) => re.test(norm(sale.title)))) return false;
    }
    return condition !== 'new' || /\b(?:new|sealed|bnib|nib|unopened)\b/i.test(sale.title)
      && !/\b(?:used|opened|unsealed|like new)\b/i.test(sale.title);
  };
  for (let i = 0; i < pages.length; i++) {
    const page = pages[i], data = pageData[i];
    if (!data) continue;
    const own = String(page.id) === String(product.id), baseOwn = standard && String(page.id) === String(standard.id);
    if (own) {
      gamestopUrl = floorStockLink(product, data.gamestopUrl);
      product.catalogBarcodes = data.barcodes || [];
      product.catalogAsin = data.asin;
      product.discContents = data.discContents || null;
    }
    if (baseOwn) standardUrl = data.gamestopUrl || null;
    sources.push({ id: String(page.id), name: page['product-name'] });
    for (const condition of conditions) for (const sale of data.sales?.[condition] || []) {
      const row = { ...sale, sourceCondition: condition, sourcePcId: String(page.id), sourcePcName: page['product-name'], sourcePcConsole: page['console-name'] };
      include(sales[condition], seen, row, own, product, page, condition);
      if (standard) include(baseSales[condition], baseSeen, row, baseOwn, standard, page, condition);
    }
  }
  const recovered = conditions.reduce((n, c) => n + sales[c].filter(s => s.recovered).length, 0);
  const salesNotes = [`Checked ${sources.length} related game entries; recovered ${recovered} matching sales. Editions must match the title; a matching catalog region fills omitted region wording, never explicit conflicts; duplicate sales count once`];
  const salesError = errors.length ? errors.join('; ') : null;
  if (salesError) salesNotes.push(`Sold-evidence check incomplete: ${salesError}`);
  const standardGame = standard ? { product: standard, sales: baseSales, salesError, gamestopUrl: standardUrl,
    gamestopStock: await fetchFloorGameStopStock(standard, standardUrl, request) } : null;
  return { sales, salesNotes, salesSources: sources, salesError, gamestopUrl, standardGame };
}

// Related catalog pages often contain misplaced Skylander variants. Never use
// their averages; verify every recovered title. Opened/CIB figures count as loose.
async function fetchFloorProductSales(product, request = pcReadRequest) {
  if (!floorToyFamily(product) && !floorIsHardware(product)) return fetchFloorGameSales(product, request);
  const conditions = ['loose', 'cib', 'new'];
  const sales = Object.fromEntries(conditions.map((c) => [c, []]));
  const salesNotes = [], errors = [], sources = [], seen = new Set();
  let gamestopUrl = null;
  const sky = floorToyFamily(product) === 'skylanders';
  let pages = [product];
  if (sky) {
    try {
      const character = floorSkyCharacter(product);
      if (!character) throw new Error('Character name could not be confirmed');
      const found = await request('pc/products', { q: `${character} Skylanders` });
      const related = [...new Map((found.products || []).filter((p) => /^\d+$/.test(String(p.id))
        && String(p.id) !== String(product.id) && floorToyFamily(p) === 'skylanders'
        && floorSkyCharacter(p) === character).map((p) => [String(p.id), p])).values()]
        .sort((a, b) => floorSkyVariants(a['product-name']).length - floorSkyVariants(b['product-name']).length);
      if (related.length > 16) errors.push('More than sixteen related entries found; additional pages need manual review');
      pages.push(...related.slice(0, 16));
    } catch (err) { errors.push(`Related-entry search unavailable: ${err.message}`); }
  }
  const pageData = new Array(pages.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(3, pages.length) }, async () => {
    while (next < pages.length) {
      const i = next++, page = pages[i];
      try { pageData[i] = await request('pc/sales', { id: page.id }); }
      catch (err) { errors.push(`${page['product-name']}: ${err.message}`); }
    }
  }));
  // Merge in catalog order regardless of response timing so duplicate ownership
  // and source-condition handling remain stable.
  for (let i = 0; i < pages.length; i++) {
    const page = pages[i], data = pageData[i];
    if (!data) continue;
    try {
      // Related Skylander entries can contribute sales, never another variant's store link.
      if (String(page.id) === String(product.id)) gamestopUrl = floorStockLink(product, data?.gamestopUrl);
      sources.push({ id: String(page.id), name: page['product-name'] });
      for (const condition of conditions) {
        for (const sale of data?.sales?.[condition] || []) {
          const related = String(page.id) !== String(product.id);
          const targetCondition = floorToyFamily(product) ? floorFigureSaleCondition(sale, condition) : condition;
          if (related && (floorListingMismatch(sale.title, product) || floorOdd(sale, targetCondition, null, product)
            || (targetCondition === 'new' && (!FLOOR_FIGURE_SEALED.test(sale.title) && !/\bnew\b/i.test(sale.title)
              || /\b(?:used|opened|unsealed|like new)\b/i.test(sale.title))))) continue;
          const key = `${targetCondition}|${floorSaleKey(sale)}`;
          if (seen.has(key)) continue;
          seen.add(key);
          sales[targetCondition].push({ ...sale, sourceCondition: condition, sourcePcId: String(page.id), sourcePcName: page['product-name'], sourcePcConsole: page['console-name'], recovered: related });
        }
      }
    } catch (err) { errors.push(`${page['product-name']}: ${err.message}`); }
  }
  if (sky) {
    const recovered = conditions.reduce((n, c) => n + sales[c].filter((s) => s.recovered).length, 0);
    salesNotes.push(`Checked ${sources.length} Skylanders catalog entries; recovered ${recovered} title-verified sales from related entries. Opened/CIB figures count as loose; sealed kept separate; duplicate listings counted once`);
  }
  const salesError = errors.length ? errors.join('; ') : null;
  if (salesError) salesNotes.push(`Sold-evidence check incomplete: ${salesError}`);
  return { sales, salesNotes, salesSources: sources, salesError, gamestopUrl };
}

// An exact catalog ID is a discovery hint only. Keep every normal identity check.
function floorCatalogAsin(product) {
  for (const value of [product?.asin, product?.catalogAsin]) {
    if (typeof value === 'string' && /^[A-Z0-9]{10}$/.test(value.trim())) return value.trim();
  }
  return '';
}
function floorCatalogBarcodes(product) {
  return [...new Set([product?.upc, product?.ean, ...(product?.catalogBarcodes || [])]
    .flatMap(value => String(value || '').split(/[,\s]+/)).filter(value => /^\d{8,14}$/.test(value)))];
}

async function loadFloorSales(product) {
  const cur = floorCur;
  const id = String(product.id);
  if (!/^\d+$/.test(id)) { // demo products have no PriceCharting page
    floorCur.salesError = 'Demo mode: no recent sales until a PriceCharting token is added.';
    renderFloorPricer();
    return;
  }
  cur.salesLoading = true;
  const request = (route, params) => {
    if (floorCur !== cur) return Promise.reject(new Error('Lookup replaced'));
    return pcReadRequest(route, params);
  };
  // Start the selected page before sibling discovery. The completed lookup reuses
  // this same request; stock checking and sales review can begin immediately.
  const primary = request('pc/sales', { id }).then(data => {
    if (floorCur !== cur) return;
    const previousCodes = floorCatalogBarcodes(product).join(',');
    const previousAsin = floorCatalogAsin(product);
    product.catalogAsin = data.asin;
    product.catalogBarcodes = data.barcodes || [];
    product.discContents = data.discContents || null;
    if (amazonSet && !cur.fullLoading && (previousCodes !== floorCatalogBarcodes(product).join(',')
      || previousAsin !== floorCatalogAsin(product))) loadFloorAmazon();
    cur.sales = data.sales;
    cur.gamestopUrl = floorStockLink(product, data.gamestopUrl);
    loadFloorGameStopStock(cur);
    renderFloorPricer();
  }).catch(() => {}); // The full lookup below records/retries primary failures.
  try {
    const sold = await fetchFloorProductSales(product, request);
    await primary;
    if (floorCur === cur) {
      const selected = cur.pick == null ? null : floorSales(cur).find(s => s.i === cur.pick);
      const oldUrl = cur.gamestopUrl;
      Object.assign(cur, sold, { salesLoading: false });
      // Additional pages can change row positions, especially normalized figures.
      if (selected) cur.pick = floorSales(cur).find(s => floorSaleKey(s) === floorSaleKey(selected))?.i ?? null;
      if (cur.gamestopUrl !== oldUrl || !cur.gamestopStock) loadFloorGameStopStock(cur);
    }
  } catch (err) {
    if (floorCur === cur) { cur.salesError = err.message; cur.salesLoading = false; }
  }
  if (floorCur === cur) {
    refreshFloorAmazonCase(cur);
    renderFloorPricer();
  }
}

const FLOOR_EBAY_LABELS = { search: 'Sold shown in search — item not checked', sold: 'Sold price verified', 'multi-sold': 'Sold search + units sold — review price', ended: 'Ended — not a confirmed sale', offer: 'Accepted offer — price hidden',
  changed: 'Sale details changed - previous check no longer applies', price: 'Sale price differs — review', mismatch: 'eBay item does not match', location: 'Seller outside North America', 'photo-unclear': 'Edition unconfirmed from photos · review', 'photo-deferred': 'Photo review unavailable · API billing', 'service-error': 'eBay unavailable — unverified', timeout: 'Time limit reached — unverified', unknown: 'Unverified — review manually', pending: 'Checking sale…', historical: 'Historical evidence — not verified' };
function floorOutsideEbayWindow(sale, now = Date.now()) {
  const date = sale?.date;
  return /^\d{4}-\d{2}-\d{2}$/.test(date || '') && Number.isFinite(Date.parse(date))
    && new Date(date).toISOString().slice(0, 10) === date
    && date < new Date(now - 90 * 864e5).toISOString().slice(0, 10);
}
const floorEbayExcluded = (verification) => ['ended', 'offer', 'price', 'changed', 'mismatch', 'location', 'photo-unclear', 'photo-deferred'].includes(verification?.state) || !!verification?.skipped;
function floorEbaySystem(product) {
  // eBay may drop the number from "Xbox 360" and fill the ranked page with
  // Xbox One games. Keep the generation as the search term; verify it again
  // on each sale. Hardware still needs the full system name.
  if (/^xbox 360$/i.test(product['console-name']) && !floorIsHardware(product) && !floorToyFamily(product)) return '360';
  return String(product['console-name'] || '').replace(/playstation\s*([1-5])/i, 'PS$1')
    .replace(/^playstation$/i, 'PS1').replace(/playstation vita/i, 'PS Vita')
    .replace(/game\s*boy advance/i, 'GBA').replace(/super nintendo/i, 'SNES')
    .replace(/nintendo entertainment system/i, 'NES').trim();
}
function floorEbaySearchQuery(product) {
  if (floorNetworkAdapterProduct(product)) return 'Xbox 360 Wireless Network Adapter';
  // Sellers identify this package by its pendant/box rather than the catalog's
  // Collector's label. Search broadly, then require that evidence in matching.
  if (floorLunarCollectorProduct(product)) return 'Lunar 2 Eternal Blue PS1';
  // Discovery can omit catalog edition labels and subtitles; matching still
  // uses the full selected product and all normal evidence checks.
  const system = floorEbaySystem(product);
  let title = product['product-name'] || '';
  if (!floorIsHardware(product) && !floorToyFamily(product)) {
    title = floorVariantName(product);
    // The numbered GBA series is more selective than the port's original name.
    const numbered = floorMarioAdvanceName(product);
    if (numbered) title = numbered;
    const pair = floorGamePair(product);
    if (pair) {
      const stems = pair.games.map(game => game.split(/:\s*|\s+[–—]\s+/)[0].trim());
      title = (norm(stems[0]) === norm(stems[1]) ? pair.games : stems).join(' ');
    } else if (floorScarfaceXboxProduct(product)) title = 'Scarface';
    else {
      // A multiword or numbered main title remains a useful query. Preserve
      // short franchise-only prefixes such as "Halo: Reach" or "F1: 2026".
      const main = title.split(/:\s*|\s+[–—]\s+/)[0].trim();
      // Long subtitles: keep the franchise and a distinctive final word
      // rather than requiring every intervening word. Never lose a number.
      const anchor = title.match(/\b([a-z]{5,})$/i)?.[1];
      if (main !== title && floorTitleWords(main).length === 1 && floorTitleWords(title).length >= 5
        && anchor && !/^(?:edition|series|collection|season|trilogy|bundle|complete|remastered|deluxe|special|games)$/i.test(anchor)
        && !floorTitleWords(title.slice(main.length)).some(w => /\d/.test(w))) {
        title = main + ' ' + anchor;
      } else if (main !== title && floorTitleWords(main).length >= 2) {
        // A named edition supplies a more selective query than a franchise alone.
        // Keep the game subtitle and distinctive edition words, e.g. Force Unleashed Sith.
        const label = String(product['product-name']).match(/\[([^\]]+?)\s+edition\]/i)?.[1] || '';
        const edition = label.replace(/\b(?:ultimate|limited|special|deluxe|collector['’]?s?|standard|game of the year|complete|anniversary|definitive|premium|legendary|signature|gold)\b/gi, ' ').trim();
        const subtitle = title.slice(main.length).replace(/^\s*[:–—]\s*/, '');
        title = edition && floorTitleWords(subtitle).length ? subtitle + ' ' + edition : main;
      }
    }
    title = title.replace(/^the\s+/i, '');
    // Some catalog names already end in "for <system>". Keep one system
    // in discovery without changing the name used for release matching.
    const platform = title.match(/^(.+)\s+for\s+(.+)$/i);
    if (platform && [norm(system), norm(product['console-name'])].includes(norm(platform[2])))
      title = platform[1];
  }
  return `${title} ${system}`.replace(/[\[\]():]/g, ' ')
    .replace(/\bedition\b/gi, '').replace(/\s+/g, ' ').trim().slice(0, 180);
}
function floorEbayUsedCondition(value) {
  // Refurbished grades describe used merchandise, not factory-sealed stock.
  // Packaging still comes from the listing title and existing condition checks.
  const grade = String(value || '').trim().replace(/[\u2010-\u2015]/g, '-').replace(/\s+/g, ' ');
  return /^(?:Pre-Owned|Used|Like New|Very Good|Good|Acceptable|New \(Other\)|Open box|Refurbished|(?:Certified|Excellent|Very Good|Good|Seller|Manufacturer)(?:\s*-\s*|\s+)Refurbished)$/i.test(grade);
}
function floorDirectCondition(sale, product) {
  const grade = sale.conditionText || '', title = sale.title || '';
  if (/^(?:Brand New|New)$/i.test(grade)) return 'new';
  if (!floorEbayUsedCondition(grade)) return null;
  if (floorToyFamily(product)) return floorFigureSaleCondition(sale, 'loose');
  if (floorIsHardware(product) ? /\b(?:loose|(?:disc|disk|cart|cartridge) only|no (?:case|box|manual))\b/i.test(title)
    : !floorLooseConditionMismatch(title, 'loose', product)) return 'loose';
  if (/\b(?:cib|complete|steel[ -]?book|with (?:case|box|manual)|w\/\s*(?:case|box|manual)|game and case|disc\s*\+\s*case)\b/i.test(title)) return 'cib';
  // A generic Pre-Owned/New (Other) label does not establish included packaging.
  return floorIsHardware(product) ? 'loose' : null;
}
// The same item can appear in ranked, short and partial reads. A
// hidden accepted offer must stay hidden. Only fill gaps when both
// cards describe the same transaction, never another sale of that ID.
function floorSameSearchTransaction(a, b) {
  return a.id === b.id && a.price === b.price && a.date === b.date
    && a.conditionText === b.conditionText && a.title === b.title;
}
function floorMergeCurrentEvidence(prior, card) {
  if (prior.state !== 'sold' || !floorSameSearchTransaction(prior, card)) return prior;
  if (card.state === 'offer') return { ...prior, state:'offer' };
  if (card.state !== 'sold') return prior;
  const origin = floorSaleLocation(prior), additional = floorSaleLocation(card);
  // Two current reads can disagree. Do not mix charges between sellers.
  // Keep explicit overseas evidence in either order. A verified original
  // can still establish the actual origin, and imports keep their own rule.
  if (origin !== 'unknown' && additional !== 'unknown' && floorOriginCountry(prior) !== floorOriginCountry(card))
    return additional === 'outside-north-america' && origin !== additional ? card : prior;
  const delivery = prior.shipping == null && Number.isSafeInteger(card.shipping) && card.shipping >= 0;
  const location = origin === 'unknown' && card.locationSource === 'ebay-located-in' && additional !== 'unknown';
  if (!delivery && !location) return prior;
  return { ...prior,
    ...(delivery ? { shipping: card.shipping } : {}),
    ...(location ? { sellerCountry: card.sellerCountry, locationSource: card.locationSource } : {}) };
}
function addFloorSearchCard(rows, card) {
  const prior = rows.get(card.id);
  rows.set(card.id, !prior || card.state === 'offer' ? card : floorMergeCurrentEvidence(prior, card));
}
// A successful retry can still omit delivery or a struck price on a card
// that was readable before. Only use overlapping, unchanged transactions.
// A new complete page defines membership, and explicit new charges win.
function floorReconcileSearchRead(latest, earlier, retry) {
  for (const old of earlier) {
    const card = latest.get(old.id);
    if (card?.state !== 'sold' || !floorSameSearchTransaction(old, card)) continue;
    if (old.state === 'offer') latest.set(old.id, { ...card, state:'offer' });
    // Never fill shipping/location from a stale shared snapshot.
    else if (retry) addFloorSearchCard(latest, old);
  }
}
// Shorter queries can reveal an accepted offer or foreign origin for
// a ranked item. Only overlapping IDs affect how far the ranked scan
// must go. Short-only matches cannot attest to ranked-page coverage.
function floorRankedEvidence(result, shortSearch) {
  if (!shortSearch?.sales?.length) return { result };
  const ids = new Set(result.sales.map(s => s.id));
  return { result, shortSearch: { sales: shortSearch.sales.filter(s => ids.has(s.id)) } };
}
// The other page can finish while the original or its photos are in
// flight. A search row uses item price, a displayed row includes postage.
function floorNewOfferEvidence(cur, sale) {
  if (!sale.directEbay || !sale.id || !sale.date || !sale.title || !(sale.itemPrice > 0)) return false;
  const raw = { ...sale, price:sale.itemPrice };
  for (const page of [cur.directEbay, cur.directEbay?.standard]) {
    if (page?.result?.state !== 'ready') continue;
    for (const rows of [page.result.sales, page.shortSearch?.sales]) {
      if (rows?.some(row => row.state === 'offer' && floorSameSearchTransaction(row, raw))) return true;
    }
  }
  return false;
}

// A variant and its standard game have separate searches. Only a hidden
// accepted price for the same transaction travels between them. Never
// import a second sale, its shipping, seller, grade, or approval.
function floorComparisonOffers(search) {
  const marks = new Map();
  if (search?.result?.state !== 'ready') return marks;
  for (const sales of [search.result.sales, search.shortSearch?.sales]) {
    for (const row of sales || []) {
      if (row.state !== 'offer' || !row.id || !row.date || !row.title || !(row.price > 0)) continue;
      if (!marks.has(row.id)) marks.set(row.id, []);
      marks.get(row.id).push(row);
    }
  }
  return marks;
}
function floorComparisonEvidence(search, other) {
  if (!other || search?.result?.state !== 'ready') return search;
  const marks = floorComparisonOffers(other);
  if (!marks.size) return search;
  const protect = part => part?.sales ? { ...part, sales: floorProtectOffers(part.sales, marks) } : part;
  return { ...search, result: protect(search.result), shortSearch: protect(search.shortSearch) };
}

// Per-query negative evidence only. Keep the current title, amount, date,
// delivery and seller. Never copy a cached sale into new search results.
function floorOfferMemory(previous){
 const offers=new Map();
 const take=rows=>{
  if(!Array.isArray(rows))return;
  for(const r of rows){
   if(r?.state!=='offer'||!r.id||!r.date||!Number.isSafeInteger(r.price)||!r.title)continue;
   const group=offers.get(r.id)||[];
   if(!group.some(x=>floorSameSearchTransaction(r,x))){
     group.push({id:r.id,date:r.date,title:r.title,conditionText:r.conditionText,price:r.price});
     offers.set(r.id,group);
   }
  }
 };
 if(previous)for(const vals of previous.values())take(vals);
 const snapshot=value=>{
   const e=value?.entry;
   if(!Number.isSafeInteger(e?.checkedAt)||e.checkedAt<=0||e.checkedAt>value.now
       ||!Array.isArray(e.sales)||e.sales.length>FLOOR_EBAY_CACHE_MAX_ROWS)return;
   take(e.sales);
 };
 const protect=rows=>floorProtectOffers(rows,offers);
 return {take,snapshot,protect};
}

// Independent client bounds for cached responses. A local check can only
// shorten the server's freshness flag. Never start an expiry window at read time.
function floorReadSnapshot(value,progress,review){
 const e=value?.entry,now=value?.now;
 if(e==null)return value;
 if(!Number.isSafeInteger(now)||now<=0||now>8640000000000
  ||!Number.isSafeInteger(e.checkedAt)||e.checkedAt<=0||e.checkedAt>now
  ||(e.fullAt!==undefined&&(!Number.isSafeInteger(e.fullAt)||e.fullAt<=0||e.fullAt>e.checkedAt))
  ||!Array.isArray(e.sales)||e.sales.length>FLOOR_EBAY_CACHE_MAX_ROWS
  ||typeof e.more!=='boolean')return null;
 const age=now-e.checkedAt;
 if(progress){
  const page=n=>Number.isInteger(n)&&n>=1&&n<=e.pages;
  if(e.fullAt!==e.checkedAt||!e.more||e.coverageId!=null||!e.sales.length||!Number.isInteger(e.pages)||e.pages<1||e.pages>=50
    ||!Array.isArray(e.issues)||e.issues.length>150||!e.issues.every(w=>page(w?.page)&&['unreadable','unspecified','page-failed','page-unverified','helper'].includes(w.code))
    ||!Array.isArray(e.retriedPages)||e.retriedPages.length>e.pages||!e.retriedPages.every(page))return null;
 }else if(e.pages!==undefined||e.more&&!e.coverageId)return null;
 const seen=new Set(),today=new Date(now*1000).toISOString().slice(0,10);
 let anchor;
 for(const s of e.sales){
  if(!s||typeof s.id!=='string'||!/^\d{9,15}$/.test(s.id)||seen.has(s.id)
   ||typeof s.url!=='string'||!/^https:\/\/(?:www\.)?ebay\.com\/itm\//.test(s.url)||floorSaleKey(s)!==s.id
   ||typeof s.title!=='string'||!s.title.trim()||s.title.length>1800
   ||typeof s.date!=='string'||floorSaleDateProblem(s.date,today)
   ||!Number.isSafeInteger(s.price)||s.price<=0||s.price>=100000000
   ||s.shipping!=null&&(!Number.isSafeInteger(s.shipping)||s.shipping<0||!Number.isSafeInteger(s.price+s.shipping))
   ||s.conditionText!=null&&typeof s.conditionText!=='string'
   ||s.sellerCountry!=null&&typeof s.sellerCountry!=='string'
   ||!['sold','offer'].includes(s.state))return null;
  seen.add(s.id);
  if(s.id===e.coverageId)anchor=s;
 }
 const long=!progress&&!review&&age<86400&&anchor?.state==='sold'&&anchor.shipping!=null&&!!anchor.sellerCountry?.trim();
 return {...value,fresh:value.fresh===true&&(age<300||!!long)};
}

// A local retry can omit a row before the next query rediscovers it.
// Do not add omitted items to active sales or extend negative evidence on inference.
const floorOfferCards = new WeakMap();
function floorOpenOffers(cur, product, prior) {
 const scope=JSON.stringify([floorSearchEvidenceKey(cur),product.id,product['product-name'],product['console-name'],floorEbaySearchQuery(product)]);
 let slot=floorOfferCards.get(cur);
 const own=product===cur.product;
 const name=own?'primary':'comparison';
 if(!slot){slot={};floorOfferCards.set(cur,slot);}
 const previous=slot[name]?.scope===scope?slot[name]:null;
 const log=slot[name]={scope,rows:new Map()};
 const start=Date.now();
 const active=t=>Number.isSafeInteger(t)&&start>=t&&start-t<300000;
 if(previous)for(const [k,v] of previous.rows)if(active(v.at))log.rows.set(k,v);
 const local=floorOfferMemory(previous?null:prior);
 local.take([...log.rows.values()].map(v=>v.row));
 const take=(rows,at=Date.now())=>{
   local.take(rows);
   if(!Array.isArray(rows)||!Number.isSafeInteger(at)||at>Date.now()||Date.now()-at>=300000)return;
   for(const s of rows){
     if(s?.state!=='offer'||!s.id||!s.title||!s.date||!Number.isSafeInteger(s.price))continue;
     const {id,date,price,title,conditionText}=s;
     const k=JSON.stringify([id,date,price,title,conditionText]);
     if(log.rows.get(k)?.at>=at)continue;
     log.rows.set(k,{row:{id,date,price,title,conditionText,state:'offer'},at});
     if(log.rows.size>FLOOR_EBAY_CACHE_MAX_ROWS)log.rows.delete(log.rows.keys().next().value);
   }
 };
 const snapshot=value=>{
   const e=value?.entry;
   if(!Number.isSafeInteger(e?.checkedAt)||e.checkedAt<=0||e.checkedAt>value.now
        ||!Array.isArray(e.sales)||e.sales.length>FLOOR_EBAY_CACHE_MAX_ROWS)return;
   // The host, not the client wall clock, supplies the age.
   take(e.sales,Date.now()-(value.now-e.checkedAt)*1000);
 };
 const page=value=>{
   const rows=floorEbayPageSales(value);
   take(rows,Number.isSafeInteger(value.checkedAt)?value.checkedAt*1000:Date.now());
   return local.protect(rows);
 };
 return {take,snapshot,page,protect:local.protect};
}

const floorWaitingWrites=new WeakMap();
const floorPendingHistory=c=>c.fullLoading||c.salesLoading||(!c.sales&&!c.salesError);
async function floorReleaseWrites(cur,state,cancelled){
 const slot=floorWaitingWrites.get(state);
 if(!slot)return;
 floorWaitingWrites.delete(state);
 const elapsed=Date.now()-slot.at;
 if(cancelled()||elapsed<0||elapsed>=300000||state!==cur.directEbay||
    cur.marketWindow?.expired||cur.typed!=null||cur.pick!=null||floorQuickPricing(cur)||
    slot.key!==floorSearchEvidenceKey(cur))return;
 await Promise.all(slot.jobs.map(commit=>commit()));
}

function floorMergedSales(cur, pool) {
  const compared = floorComparisonEvidence(cur.directEbay, cur.directEbay?.standard);
  const result = compared?.result;
  if (result?.state !== 'ready') return pool;
  const extra = compared.shortSearch?.sales || [];
  if (!result.sales?.length && !extra.length) return pool;
  const merged = new Map(pool.map(s => [floorSaleKey(s), s]));
  // Primary evidence wins duplicates, and a hidden accepted offer always stays hidden.
  const direct = new Map();
  for (const s of [...result.sales, ...extra]) addFloorSearchCard(direct, s);
  for (const s of direct.values()) {
    const previous = merged.get(s.id);
    let condition = floorDirectCondition(s, cur.product);
    // A generic used hardware title is not evidence that its original box is
    // missing. Retain the same listing's known CIB category rather than moving
    // it into Loose just because the direct-search title omits packaging.
    if (condition === 'loose' && floorIsHardware(cur.product)
      && !/\b(?:loose|console only|system only|(?:disc|disk|cart|cartridge) only|no (?:case|box|manual))\b/i.test(s.title || '')
      && (cur.sales?.cib || []).some(row => floorSaleKey(row) === s.id)) condition = 'cib';
    // CIB can use a higher-priced used copy even when loose or packaging is
    // unspecified. This never admits sealed, broken, accessory-only or wrong-game evidence.
    const cibUsedEvidence = cur.condition === 'cib' && !floorToyFamily(cur.product) && !floorIsHardware(cur.product)
      && floorEbayUsedCondition(s.conditionText) && condition !== 'new';
    // CIB retains its higher-used-sale policy. A PC Loose category cannot
    // establish missing packaging when the actual listing title is ambiguous.
    if (!condition && previous && cur.condition === 'cib' && floorEbayUsedCondition(s.conditionText)
      && !floorSaleListingMismatch(previous, cur.product) && !floorOdd(previous, cur.condition, rhythmKind(cur.product['product-name']), cur.product)) condition = cur.condition;
    merged.delete(s.id); // The same eBay listing must not count twice or in the wrong condition.
    if (condition && condition !== cur.condition && !cibUsedEvidence) continue;
    const shipping = Number.isSafeInteger(s.shipping) && s.shipping >= 0 ? s.shipping : null;
    merged.set(s.id, { ...s, sourcePcId: previous?.sourcePcId, sourcePcName: previous?.sourcePcName, sourcePcConsole: previous?.sourcePcConsole, itemPrice: s.price, shipping, price: s.price + (shipping || 0), directEbay: true, cibUsedEvidence, conditionUnknown: !condition && !cibUsedEvidence,
      searchVerification: { state: s.state === 'sold' ? 'search' : s.state, price: s.price, checkedAt: result.checkedAt, source: 'ebay-search' } });
  }
  return [...merged.values()];
}

const FLOOR_EBAY_CACHE_ROUTE = 'ebay/sales-cache';
// Allow 3.2 seconds for the upstream plus the round trip to the staff website.
const FLOOR_CACHE_READ_MS = 4000;
const FLOOR_EBAY_PROGRESS_ROUTE = 'ebay/search-progress';
const FLOOR_EBAY_CACHE_MAX_ROWS = 1000;
function floorEbayPageReady(value, page) {
  return value?.state === 'ready' && Array.isArray(value.sales) && value.page === page && value.sorted === true;
}
function floorEbayPageSales(value) {
  const { today } = floorSaleAgeWindow();
  return value.sales.slice(0, 240).filter(s => s && /^\d{9,15}$/.test(s.id) && floorSaleKey(s) === s.id
    && /^https:\/\/(?:www\.)?ebay\.com\/itm\//.test(s.url) && typeof s.title === 'string' && s.title.length < 500
    && Number.isSafeInteger(s.price) && s.price > 0 && s.price < 100000000 && ['sold', 'offer'].includes(s.state) && s.date && !floorSaleDateProblem(s.date, today));
}
function floorEbaySearchMatches(sale) {
  return !sale.odd && !sale.outlier && ['search', 'sold', 'multi-sold', 'pending'].includes(sale.verification?.state);
}
function floorRankedMatchRemains(result, rows) {
  const eligible = s => s.directEbay && floorEbaySearchMatches(s);
  if (!result.sharedCache) return rows.some(eligible);
  const anchor = rows.find(s => s.directEbay && s.id === result.coverageId);
  if (anchor && eligible(anchor)) return true;
  // An unreadable item does not invalidate the other cards on the ranked
  // pages. Let the normal planner verify the next contender. Never promote
  // a search card to sold or change the shared snapshot's coverage marker.
  const check = anchor?.verification;
  if (!check?.retryUnreadable || !check.skipped || check.state !== 'unknown'
    || check.price !== anchor.price || anchor.shipping == null || floorSaleLocation(anchor) === 'unknown'
    || rows.some(s => s.ageInfo?.pending || s.historicalInfo?.pending)) return false;
  const next = rows.find(eligible);
  if (!next || next.shipping == null || floorSaleLocation(next) === 'unknown') return false;
  // A recent-first merge can add cheaper cards from beyond the last ranked
  // page. Only an exhausted search or the original ranked rows cover those.
  return !result.more || result.originalRankedRows || next.price >= anchor.price;
}
// New sales can outrank the older page used for coverage. A skipped card
// does not establish removal, and missing postage can hide the true leader.
// Recheck ranked results only when the lost evidence could change the price.
// Never put stale sales or charges back into the new evidence.
function floorRefreshLostLeader(previous, update, driver, evidence) {
  const higher = sale => {
    if (sale.state !== 'sold' || sale.date < update.cutoff
      || sale.price + (sale.shipping ?? 0) <= (driver?.price ?? 0)) return false;
    const read = update.sales.get(sale.id);
    if (!read) return update.skipped;
    return read.state === 'sold' && floorSameSearchTransaction(read, sale)
      && read.shipping == null && sale.shipping > 0;
  };
  const missing = new Set(previous.filter(higher).map(sale => sale.id));
  if (!missing.size) return false;
  const result = {state:'ready', sales:previous};
  return floorSales({...evidence, directEbay:{result}}).some(s =>
    s.directEbay && missing.has(s.id) && floorEbaySearchMatches(s));
}
async function floorEbayRecentSales(helper, query, since, stopped, allowUnreadable, signal, rememberOffers) {
  // Sold cards have day precision. Overlap two days and read through the entire cutoff day.
  const cutoff = new Date((since - 2 * 86400) * 1000).toISOString().slice(0, 10);
  const sales = new Map();
  let lastDate = null, skipped = false;
  const seen = new Set();
  for (let page = 1; page <= 5 && !stopped(); page++) {
    let value;
    try { value = await helper.searchRecent(query, page, signal); } catch (_) { return null; }
    if (value?.state === 'unknown' && value.serviceError === true) return value;
    if (!stopped() && rememberOffers && floorEbayPageReady(value,page) && value.order === 'recent') rememberOffers(floorEbayPageSales(value), Number.isSafeInteger(value.checkedAt)?value.checkedAt*1000:Date.now());
    if (stopped() || !floorEbayPageReady(value, page) || value.order !== 'recent'
      || ((value.partial || value.skipped) && !(allowUnreadable && value.skipped > 0))
      || typeof value.more !== 'boolean') return null;
    skipped ||= value.skipped > 0;
    const rows = floorEbayPageSales(value);
    if (rows.length !== value.sales.length || (!rows.length && (value.more || value.skipped))) return null;
    for (const sale of rows) {
      const date = new Date(sale.date);
      if (!Number.isFinite(+date) || date.toISOString().slice(0, 10) !== sale.date
        || (lastDate && sale.date > lastDate) || seen.has(sale.id)) return null;
      lastDate = sale.date;
      seen.add(sale.id);
      if (sale.date >= cutoff) sales.set(sale.id, sale);
    }
    if (!value.more || lastDate < cutoff) return { cutoff, sales, skipped };
  }
  return null;
}

function floorSearchTitleWords(product) {
  // The pair query already uses both titles. Don't shorten it to one game.
  if (floorGamePair(product)) return [];
  const query = floorEbaySearchQuery(product), suffix = ' ' + floorEbaySystem(product);
  if (!suffix.trim() || !query.endsWith(suffix)) return [];
  return query.slice(0, -suffix.length).split(/\s+/);
}
function floorShortQuery(product, indexes) {
  const words = floorSearchTitleWords(product);
  if (!Array.isArray(indexes) || !indexes.length || indexes.length >= words.length
    || !indexes.every((v,i) => Number.isInteger(v) && v >= 0 && v < words.length && (!i || v > indexes[i-1]))) return '';
  if (words.some((w,i) => (/\d/.test(w) || /^(?:[ivx]+)$/i.test(w)) && !indexes.includes(i))) return '';
  const kept = indexes.map(i => words[i]);
  // "Advance" in Advance Wars is part of the name. A platform synonym
  // cannot be dropped from a short numbered series to leave "Wars 2".
  if (floorGbGame(product) === 'gameboy advance' &&
      words.some((word,i) => /^advance$/i.test(word) && i < words.length - 1 && !indexes.includes(i))) return '';
  // A title word can itself be the console. A platform-only suggestion
  // provides no game evidence and wastes the one supplemental page.
  const system = floorEbaySystem(product);
  const platformWords = new Set(norm(system).split(' '));
  if (!kept.some(w => /\p{L}/u.test(w) && !/^(?:a|an|the|and|or|of|to|for|in|on|is|[ivx]+)$/i.test(w)
    && !platformWords.has(norm(w)))) return '';
  const title = kept.join(' ');
  return (' ' + norm(title) + ' ').includes(' ' + norm(system) + ' ') ? title : title + ' ' + system;
}
function floorHistoryIncomplete(cur) {
  const { result, shortSearch: short } = cur.directEbay || {};
  // Only an issued eBay query can leave a results page unread.
  return !!(cur.salesLoading || cur.salesError || cur.directEbay?.loading
    || result?.more || result?.partial || result && result.state !== 'ready'
    || short?.query && (short.pending || short.failed || short.serviceError || short.partial));
}
function floorRecentMatchingCount(sales) {
  const { cutoff, today } = floorSaleAgeWindow();
  return new Set(sales.filter(s => !s.odd && !s.outlier && s.date >= cutoff && s.date <= today
    && /^\d{4}-\d{2}-\d{2}$/.test(s.date) && Number.isFinite(Date.parse(s.date))
    && new Date(s.date).toISOString().slice(0,10) === s.date).map(floorSaleKey)).size;
}
// A fresh primary page must not expose a crossed-out price when a second
// query loses its offer marker. Keep only the same transaction, never an
// old charge or an unrelated relisting that happens to reuse the item ID.
function floorProtectOffers(cards, offers) {
  if (!offers?.size) return cards;
  return cards.map(card => card.state === 'sold' && offers.get(card.id)?.some(old => floorSameSearchTransaction(old, card))
    ? { ...card, state:'offer' } : card);
}
function floorShortRetryEvidence(backup, cur) {
  if (!backup) return;
  const primary = backup.result.sales || [], short = backup.shortSearch;
  const offered = new Map();
  for (const row of [...primary, ...(short?.sales || [])]) {
    if (row.state !== 'offer') continue;
    if (!offered.has(row.id)) offered.set(row.id, []);
    offered.get(row.id).push(row);
  }
  const primaryIds = new Set(primary.map(row => row.id));
  // Only confirmed, short-only originals are eligible during an outage.
  // Keep the original timestamp so repeated retries cannot extend their life.
  const confirmed = (short?.sales || []).filter(row => {
    const proof = cur.ebayChecks?.results?.[row.id];
    return !primaryIds.has(row.id) && !offered.has(row.id) && row.state === 'sold'
      && proof?.state === 'sold' && proof.price === row.price && proof.saleCard?.direct
      && proof.saleCard.total === row.price + (row.shipping || 0)
      && !floorSaleEvidenceChanged({ ...row, directEbay:true, price:proof.saleCard.total }, proof);
  });
  const unreadable = [...primary, ...(short?.sales || [])].filter(row =>
    row.state === 'sold' && !offered.has(row.id) && cur.ebayChecks?.results?.[row.id]?.retryUnreadable);
  return { offered, confirmed, unreadable, keep:short?.keep, query:short?.query, at:short?.readAt ?? backup.openedAt };
}
// A refreshed card can move between ranked and supplemental results.
// Only schedule a new original read. Never copy a verdict onto the fresh card.
function floorPlanUnreadableRetry(cur, state, row, prior) {
  const verdict = cur.ebayChecks?.results?.[row.id];
  if (row.state === 'sold' && verdict?.retryUnreadable && verdict.skipped && verdict.state === 'unknown'
    && prior?.unreadable?.some(old => floorSameSearchTransaction(old, row)))
    (state.retryOriginals ||= new Map()).set(row.id, verdict);
}
// On an explicit refresh the price can change under the same item ID.
// The previous sold proof no longer qualifies. Let the ordinary planner
// verify one potential price driver again, keeping the old exclusion in
// place unless the fresh original, condition and photo checks succeed.
function floorPlanChangedOriginal(cur, state, row, prior) {
  const proof = cur.ebayChecks?.results?.[row.id], card = proof?.saleCard;
  if (!prior || prior.state !== 'sold' || row.state !== 'sold' || !row.date
    || !card?.direct || proof.price !== prior.price
    || !(proof.state === 'sold' || (proof.state === 'multi-sold' && card.awaitingDelivery && row.price === prior.price))
    || card.date !== row.date || card.title !== row.title || card.conditionText !== row.conditionText
    || !floorSameSearchTransaction(prior, { ...row, price:prior.price })) return;
  if (proof.price !== row.price || (card.awaitingDelivery && row.shipping > 0)
      || ((proof.photoMatched || proof.textSupport)
      && card.total !== row.price + (row.shipping || 0))) {
    (state.retryOriginals ||= new Map()).set(row.id, proof);
  }
}
// A temporary error isn't evidence that the query was too specific.
const floorSearchServiceError = result => result?.issues?.some(issue => issue.code === 'service-error');
const floorMarksBySearch = new WeakMap();
const FLOOR_MGS2_QUERY = 'Metal Gear Solid 2 Sons of Liberty PS2';
function floorPlayStationSearch(product) {
  const query = floorEbaySearchQuery(product);
  if (!/ PS[12]$/.test(query) || !floorSearchTitleWords(product).length) return '';
  // The broad PS2 query is crowded with Substance, The Document and box sets.
  if (query.toLowerCase() === 'metal gear solid 2 ps2')
    return FLOOR_MGS2_QUERY;
  const expanded = query.replace(/ PS([12])$/, ' PlayStation $1');
  return expanded.length <= 180 ? expanded : '';
}
async function floorTryShortSearch(cur, progress, cancelled, helper, request) {
  const state = cur.directEbay;
  if ([state.result, state.standard?.result].some(r => r?.interruptedAt || floorSearchServiceError(r))) return;
  // Unchecked originals are deferred at an API billing limit. Additional
  // search pages cannot qualify them on this scan.
  if (floorPhotoBudgetHit(cur)) return;
  if (!request || !helper?.search || !floorAiGame(cur) || state.loading || state.shortSearch || state.result?.state !== 'ready'
    || cur.fullLoading || cur.salesLoading || (!cur.sales && !cur.salesError)) return;
  const words = floorSearchTitleWords(cur.product);
  const alternate = floorPlayStationSearch(cur.product);
  if (!alternate && words.length < 2) return;
  const sales = floorSales(cur);
  const enough = floorRecentMatchingCount(sales) >= FLOOR_RECENT_SALE_MIN;
  // A catalog sale alone says nothing about coverage of the direct query.
  // An explicit research pass should fill a screen of direct matches if
  // possible. Use one supplemental Chrome page, even with ample catalog data.
  if (enough && (!alternate || floorRecentMatchingCount(sales.filter(s =>
    s.directEbay && floorEbaySearchMatches(s))) >= (cur.researchRequested ? 8 : 1))) return;
  const attempt = state.shortSearch = { pending:true };
  const prior = state.shortRetry;
  delete state.shortRetry;
  const stopped = () => cancelled() || cur.directEbay !== state || cur.condition !== state.condition || !floorAiGame(cur) || floorQuickPricing(cur);
  state.loading = true;
  progress();
  try {
    cur.marketWindow?.activity?.();
    let keep;
    if (!enough && words.length >= 2 && alternate !== FLOOR_MGS2_QUERY) try {
      const proposal = await request('floor/ai-search', { method:'POST', signal:AbortSignal.timeout(15000),
        body:{ game:cur.product['product-name'], platform:cur.product['console-name'], words } });
      keep = proposal?.keep;
    } catch (err) {
      // A transient suggestion failure should not erase a verified sale.
      // Rebuild the same query from current words, then fetch fresh results.
      // Never revive a declined suggestion or bypass an API billing limit.
      const temporary = err?.status >= 500 || (!err?.status && (err?.name === 'TimeoutError'
        || err?.name === 'TypeError' || err?.networkError === true));
      const age = Date.now() - prior?.at;
      if (!temporary || !prior?.confirmed.length || !(age >= 0 && age < 300000)
        || !prior.query || floorShortQuery(cur.product, prior.keep) !== prior.query) throw err;
      keep = prior.keep;
    }
    if (stopped()) return;
    const query = floorShortQuery(cur.product, keep) || alternate;
    if (!query) return;
    if (query !== alternate) attempt.keep = [...keep];
    attempt.query = query;
    const page = await helper.search(query, 1, !!state.refreshPages, cur.marketWindow?.ebayController?.signal);
    if (stopped()) return;
    if (!floorEbayPageReady(page, 1) || (page.order || 'price') !== 'price') {
      attempt.failed = true;
      if (page?.serviceError === true) attempt.serviceError = true;
      return;
    }
    // Use the helper's original read time when its page came from cache.
    attempt.readAt = Number.isSafeInteger(page.checkedAt) && page.checkedAt > 0
      ? Math.min(Date.now(), page.checkedAt * 1000) : Date.now();
    attempt.sales = floorProtectOffers(floorEbayPageSales(page), prior?.offered);
    const offerMarks=floorMarksBySearch.get(state);
    if(offerMarks)attempt.sales=offerMarks.page(page);
    attempt.partial = !!(page.partial || page.skipped || attempt.sales.length !== page.sales.length);
    if (state.refreshPages && prior?.unreadable?.length)
      for (const row of attempt.sales) floorPlanUnreadableRetry(cur, state, row, prior);
    if (state.refreshPages && prior?.query === query && prior.confirmed.length) {
      const earlier = new Map(prior.confirmed.map(row => [row.id, row]));
      const primaryIds = new Set(state.result.sales.map(row => row.id));
      for (const row of attempt.sales) if (!primaryIds.has(row.id))
        floorPlanChangedOriginal(cur, state, row, earlier.get(row.id));
    }
    // Reassess the matched card after merging. A shorter query can
    // supply the missing postage or introduce a higher, incomplete row.
    const driver = floorSales(cur).find(s => s.directEbay && floorEbaySearchMatches(s));
    const primary = state.result;
    if (primary.issues?.some(i => i.code === 'shipping' || i.code === 'location')) {
      const issues = primary.issues.filter(i => i.code !== 'shipping' && i.code !== 'location');
      if (driver && primary.sales.some(s => s.id === driver.id)) {
        if (driver.shipping == null) issues.push({ code:'shipping' });
        if (floorSaleLocation(driver) === 'unknown') issues.push({ code:'location' });
      }
      state.result = { ...primary, issues, partial: !!issues.length };
    }
    if (driver && !primary.sales.some(s => s.id === driver.id)) {
      attempt.missingShipping = driver.shipping == null;
      attempt.missingLocation = floorSaleLocation(driver) === 'unknown';
    }
  } catch (err) { attempt.failed = true; attempt.apiLimit = floorAiBudgetError(err); }
  finally {
    attempt.pending = false;
    if (!stopped() && attempt.query && prior?.query === attempt.query && (attempt.failed || attempt.partial)
      && Date.now() >= prior.at && Date.now() - prior.at < 300000) {
      const currentIds = new Set([...state.result.sales, ...(attempt.sales || [])].map(row => row.id));
      const keep = prior.confirmed.filter(row => !currentIds.has(row.id));
      if (keep.length) {
        attempt.sales = [...(attempt.sales || []), ...keep];
        attempt.readAt = prior.at;
        attempt.retained = true;
      }
    }
    if (stopped()) delete state.shortSearch;
    state.loading = false;
    floorReleaseComparisonOriginals(cur, state, stopped);
    if (cur.directEbay === state && !cancelled()) progress();
  }
}
// New and its independent CIB minimum read identical, unfiltered pages.
// The helper joins simultaneous reads but deliberately doesn't cache eBay
// errors. Staggered reads must also share a single page and its one retry.
// Keep only raw pages for the other condition, never its matching decisions.
const floorComparisonPages = new WeakMap(), floorComparisonItems = new WeakMap();
function floorComparisonRead(cur, cache, parts, fetchRaw, reusable) {
  const win = cur.marketWindow, condition = cur.condition;
  win?.activity?.();
  if (win?.condition !== 'new' || win.finished || win.expired || !['new','cib'].includes(condition)) return fetchRaw();
  let entries = cache.get(win);
  if (!entries) cache.set(win, entries = new Map());
  const key = JSON.stringify([cur.product.id, ...parts]);
  const prior = entries.get(key);
  if (prior && prior.condition !== condition) {
    entries.delete(key);
    return prior.pending;
  }
  const pending = Promise.resolve(fetchRaw());
  entries.set(key, { condition, pending });
  if (entries.size > 10) entries.delete(entries.keys().next().value);
  const discard = () => { if (entries.get(key)?.pending === pending) entries.delete(key); };
  pending.then(value => { if (!reusable(value)) discard(); }, discard);
  return pending;
}
// Keep sold searches independent from original-item and photo checks.
// Check the shared cache before entering this gate. Never cache an outage as a sale.
const floorEbayPauses = new WeakMap();
const floorSearchPauses = new WeakMap();
const FLOOR_EBAY_COOLDOWN_MS = 8000;
// Only the current, untouched lookup can resume after a repeated eBay error.
// Use the existing retry paths so partial pages and verified prices survive.
const floorRecoveryTimers = new WeakMap();
function floorScheduleEbayRecovery(cur, helper = globalThis.window?.P2WEbayHelper, redraw = renderFloorPricer) {
  const win = cur.marketWindow, search = cur.directEbay, items = cur.targetedEbay;
  const searchFailed = () => floorSearchServiceError(search?.result)
    || floorSearchServiceError(search?.standard?.result) || search?.shortSearch?.serviceError;
  const active = () => floorCur === cur && cur.marketWindow === win && win && !win.expired
    && !win.ebayController?.signal.aborted && cur.condition === win.condition
    && cur.typed == null && cur.pick == null && cur.priceDraft == null && !floorQuickPricing(cur)
    && !search?.loading && !items?.running && !cur.ebayChecks?.loading;
  // A parallel check may finish after backoff. An elapsed deadline still
  // identifies a repeated error, whereas a first error has no deadline.
  const deadline = Math.max(searchFailed() ? floorSearchPauses.get(helper)?.until || 0 : 0,
    items?.serviceError ? floorEbayPauses.get(helper)?.until || 0 : 0);
  if (!deadline || !active()) return false;
  const remaining = Math.max(0, deadline - Date.now());
  const prior = floorRecoveryTimers.get(cur);
  if (prior) return prior.pending && prior.win === win;
  const entry = { pending:true, win };
  floorRecoveryTimers.set(cur, entry);
  const timer = setTimeout(() => {
    entry.pending = false;
    if (!active() || cur.directEbay !== search || cur.targetedEbay !== items
      || (searchFailed() && floorEbayCooldown(helper, floorSearchPauses))
      || (items?.serviceError && floorEbayCooldown(helper)) || globalThis.document?.hidden
      || (!searchFailed() && !items?.serviceError)) return;
    if (win.finished) floorMarketWindow(cur, true);
    if (searchFailed()) prepareFloorSearchRetry(cur);
    if (items?.serviceError) {
      floorComparisonItems.delete(win);
      cur.targetedEbay = null;
    }
    redraw();
  }, remaining + 100);
  timer?.unref?.();
  return true;
}
function floorEbayCooldown(helper = globalThis.window?.P2WEbayHelper, pauses = floorEbayPauses) {
  return Math.max(0, (pauses.get(helper)?.until || 0) - Date.now());
}
async function floorPacedEbayRead(helper, signal, request, pauses = floorEbayPauses) {
  let gate;
  while (!signal?.aborted && (gate = pauses.get(helper))) {
    if (floorEbayCooldown(helper, pauses)) {
      return {state:'unknown', serviceError:true, reason:'ebay-service-error', paused:true, sales:[]};
    }
    if (!gate.wait) break;
    await gate.wait;
  }
  if (signal?.aborted) return {state:'unknown', reason:'cancelled'};
  let release;
  if (gate) gate.wait = new Promise(resolve => { release = resolve; });
  try {
    const value = await request();
    if (value?.serviceError || value?.reason === 'ebay-service-error') {
      if (gate) gate.until = Date.now() + FLOOR_EBAY_COOLDOWN_MS;
      else if (!pauses.has(helper)) {
        // Two errors already in flight belong to the same incident.
        const first = {};
        first.wait = delay(3000).then(() => { first.wait = null; });
        pauses.set(helper, first);
      }
    } else if (gate && !signal?.aborted && value && !value.disconnected
        && (value.state === 'ready' || value.id && value.reason !== 'cancelled')) {
      pauses.delete(helper);
    }
    return value;
  } finally {
    if (gate) { gate.wait = null; release(); }
  }
}
function floorComparisonReader(cur, helper) {
  if (!helper?.search) return helper;
  const lookup = { product:cur.product, condition:cur.condition, marketWindow:cur.marketWindow };
  const worldwide = floorAllowsOverseasSellers(cur.product);
  const read = (method, args) => floorComparisonRead(lookup, floorComparisonPages, [method, worldwide, ...args.slice(0, -1)],
    () => floorPacedEbayRead(helper, args.at(-1), () => helper[method](...args, worldwide), floorSearchPauses), value => value?.state === 'ready' || value?.serviceError);
  return {
    search: (query, page, refresh, signal) => read('search', [query, page, refresh, signal]),
    searchRecent: helper.searchRecent && ((query, page, signal) => read('searchRecent', [query, page, signal]))
  };
}
// Catalog rows in two grades can point to one original. Reuse the exact
// URL and attempt only within this scan. Re-evaluate grade, item price,
// photos and description separately. A manual read never uses this map.
let floorItemCacheAvailable = false;
// Keep unreadable originals local to this tab. A failed read is never a sale
// verdict and must not suppress a verified original from another register.
const floorUnreadableItems = new Map();
const FLOOR_UNREADABLE_MS = 5 * 60 * 1000;
function floorUnreadableKey(sale) {
  if (!sale?.date || !sale.url) return null;
  const id = floorSaleKey(sale), price = sale.itemPrice ?? sale.price;
  return /^\d{9,15}$/.test(id) && Number.isSafeInteger(price) && price > 0
    ? JSON.stringify([id, sale.date, price, sale.title, sale.conditionText]) : null;
}
function floorUnreadableOriginal(result) {
  return result?.source === 'browser-helper' && result.state === 'unknown' && !result.id && !result.reason;
}
function floorRememberOriginal(sale, result) {
  const key = floorUnreadableKey(sale);
  if (!key || result?.recentlyUnreadable) return;
  if (result?.id === floorSaleKey(sale)) floorUnreadableItems.delete(key);
  if (!floorUnreadableOriginal(result)) return;
  const now = Date.now();
  const readAt = Number.isSafeInteger(result.checkedAt) ? Math.min(now, result.checkedAt * 1000) : now;
  floorUnreadableItems.set(key, readAt);
  if (floorUnreadableItems.size > 500) floorUnreadableItems.delete(floorUnreadableItems.keys().next().value);
}
function floorItemCacheKey(sale) {
  if (!auth.enabled || !auth.role || !floorItemCacheAvailable || !sale?.date
    || floorSaleDateProblem(sale.date, new Date().toISOString().slice(0, 10))) return null;
  const item = floorOriginalSaleUrl(sale.url)?.match(/^https:\/\/www\.ebay\.com\/itm\/(\d{9,15})\?nordt=true&rt=nc$/)?.[1];
  const price = sale.itemPrice ?? sale.price;
  return item && Number.isSafeInteger(price) && price > 0 && price < 100000000
    ? {item, date:sale.date, price:String(price)} : null;
}
function floorOriginalMatches(item, params, now) {
  return item?.source === 'browser-helper' && item.state === 'sold' && item.id === params.item
    && item.price === Number(params.price) && typeof item.title === 'string' && !!item.title.trim()
    && Number.isSafeInteger(now) && Number.isSafeInteger(item.checkedAt)
    && item.checkedAt <= now && item.checkedAt > now - 86400;
}
async function floorReadOriginal(cur, helper, url, retry, fresh, sale) {
  const signal = cur.marketWindow?.ebayController?.signal;
  const params = floorItemCacheKey(sale);
  const automatic = !fresh && !retry && !cur.forceRankedEbaySearch && !cur.directEbay?.refreshPages;
  if (params && automatic && !signal?.aborted) {
    try {
      const cached = await api('ebay/item-cache', {params, signal:AbortSignal.timeout(FLOOR_CACHE_READ_MS)});
      if (signal?.aborted) return {state:'unknown', reason:'cancelled'};
      if (floorOriginalMatches(cached?.item, params, cached?.now)) return {...cached.item, sharedOriginal:true};
    } catch (_) { /* An unavailable cache cannot establish a sale. */ }
  }
  if (automatic && !signal?.aborted) {
    const key = floorUnreadableKey(sale);
    if (key && floorUnreadableItems.has(key)) {
      const age = Date.now() - floorUnreadableItems.get(key);
      if (age >= 0 && age < FLOOR_UNREADABLE_MS)
        return {source:'browser-helper', state:'unknown', recentlyUnreadable:true};
      floorUnreadableItems.delete(key);
    }
  }
  return floorPacedEbayRead(helper, signal, () => helper.checkTargeted(url, signal, fresh));
}
// Original checks can complete before the second search returns. Defer
// publishing the raw result, never the price calculation, on this scan.
const floorComparisonWrites = new WeakMap();
function floorStageComparisonOriginal(cur, holder, sale, result, verdict) {
  const search = cur.directEbay;
  if (verdict?.state !== 'sold' || !sale.directEbay || !search?.loading) {
    floorSaveOriginal(sale, result, verdict);
    return;
  }
  if (!floorComparisonWrites.has(search)) floorComparisonWrites.set(search, new Map());
  floorComparisonWrites.get(search).set(floorSaleKey(sale), {
    holder, sale, result, verdict, run:cur.targetedEbay, condition:cur.condition
  });
}
function floorReleaseComparisonOriginals(cur, search, stopped) {
  const jobs = floorComparisonWrites.get(search);
  if (!jobs) return;
  floorComparisonWrites.delete(search);
  if (stopped() || cur.directEbay !== search || search.loading || search.timedOut || cur.marketWindow?.expired) return;
  for (const [key,{holder,sale,result,verdict,run,condition}] of jobs) {
    if (cur.targetedEbay !== run || cur.condition !== condition || cur.typed != null
      || (holder !== cur && holder !== cur.standardGame)
      || holder.ebayChecks?.results?.[key] !== verdict) continue;
    if (floorNewOfferEvidence(cur, sale)) {
      delete holder.ebayChecks.results[key];
      run.checked.delete(key);
      continue;
    }
    const directEbay = holder === cur ? search : search.standard;
    const current = floorMergedSales({ ...holder, condition, directEbay }, [])
      .find(s => floorSaleKey(s) === key);
    if (current?.searchVerification?.state !== 'search' || current.itemPrice !== sale.itemPrice
      || current.shipping !== sale.shipping || floorSaleEvidenceChanged(current, verdict)
      || floorSaleLocation(current) !== floorSaleLocation(sale)
      || floorOriginCountry(current) !== floorOriginCountry(sale)) continue;
    floorSaveOriginal(sale, result, verdict);
  }
}

function floorSaveOriginal(sale, result, verdict) {
  const params = floorItemCacheKey(sale);
  if (!params || verdict?.state !== 'sold' || result?.sharedOriginal
    || !floorOriginalMatches(result, params, Math.floor(Date.now() / 1000))) return;
  // Do not wait on storage or forward status prose, AI decisions or staff data.
  const {id, price, title, source, checkedAt, state, conditionText, sellerCountry, locationSource, photos} = result;
  void api('ebay/item-cache', {method:'POST', params, signal:AbortSignal.timeout(4000),
    body:{id, price, title, source, checkedAt, state, conditionText, sellerCountry, locationSource, photos}})
    .catch(() => { /* A competing register may already have saved this listing. */ });
}
function floorComparisonItem(cur, helper, url, retry, fresh = false, sale = null) {
  return floorComparisonRead(cur, floorComparisonItems, [url, retry, fresh, sale?.date, sale?.itemPrice ?? sale?.price],
    () => floorReadOriginal(cur, helper, url, retry, fresh, sale),
    value => value?.reason === 'ebay-service-error' || !!value?.id);
}
async function runFloorEbaySearch(cur, progress = () => {}, cancelled = () => false,
  helper = typeof window !== 'undefined' ? window.P2WEbayHelper : null, cacheRequest = auth.enabled ? api : null, aiRequest = api) {
  if (cur.marketWindow?.expired || floorQuickPricing(cur) || floorSwitchGsBasis(cur) || floorSwitchMsrpBasis(cur)) return; // Quick/fixed prices do not need sold-search tabs.
  const previous = cur.directEbay;
  const resume = (result, evidence) => !floorPhotoBudgetHit(evidence) && result?.state === 'ready' && !floorSearchServiceError(result)
    && (result.stoppedBelow ? floorRankedMinimum(evidence) < result.stoppedBelow : result.stoppedAtMatch)
    && !previous?.shortSearch?.serviceError && (result.more || result.sharedCache)
    && !floorRankedMatchRemains(result, floorSales({ ...evidence, condition: cur.condition,
      directEbay: floorComparisonEvidence(floorRankedEvidence(result, evidence === cur ? previous.shortSearch : null),
        evidence === cur ? previous.standard : previous) }));
  const same = !previous?.retryInterrupted && previous?.condition === cur.condition;
  const resumeOwn = same && !previous.loading && resume(previous.result, cur);
  const resumeStandard = same && !previous.loading && cur.standardGame && resume(previous.standard?.result, cur.standardGame);
  if (cancelled() || cur.typed != null || !/^\d+$/.test(String(cur.product.id))) return;
  // Older helpers can still price items while staff update. Never mix their
  // worldwide page offsets with a filtered search from another register.
  if (helper?.northAmerica === false && !floorAllowsOverseasSellers(cur.product)) cacheRequest = null;
  helper = floorComparisonReader(cur, helper);
  if (same && !resumeOwn && !resumeStandard) {
    await floorTryShortSearch(cur, progress, cancelled, helper, aiRequest);
    if (!previous.loading && !floorPendingHistory(cur)) await floorReleaseWrites(cur, previous, cancelled);
    return;
  }
  const pending = previous?.retryInterrupted && previous.condition === cur.condition ? previous.prefix : null;
  const keyFor = p => JSON.stringify([String(p.id), floorEbaySearchQuery(p), cur.condition]);
  const ownKey = keyFor(cur.product);
  const standard = floorStandardGame(cur.product);
  const age = Date.now() - pending?.page?.rankedStart;
  const retry = age >= 0 && age < 300000 && pending.ownKey === ownKey
    && (pending.key === ownKey || standard && pending.key === keyFor(standard)) ? pending : null;
  if (!helper?.search && retry) {
    delete previous.retryInterrupted;
    return;
  }
  const backup = previous?.retryInterrupted && !pending && floorRecentSearch(previous, cur) ? previous : null;
  if (!helper?.search) {
    const fallback = { condition:cur.condition, loading:false, evidenceKey:floorSearchEvidenceKey(cur), backup };
    if (!restoreFloorSearch(fallback, cur, { issues:[{code:'helper'}] }))
      fallback.result = { state:'unavailable', sales:[], reason:'The helper connection is unavailable. Refresh this page and retry the sold search.' };
    cur.directEbay = fallback;
    return;
  }
  const condition = cur.condition;
  const forceRankedSearch = cur.forceRankedEbaySearch === true;
  delete cur.forceRankedEbaySearch;
  const state = cur.directEbay = { evidenceKey:floorSearchEvidenceKey(cur), openedAt:Date.now(),
    refreshPages:forceRankedSearch || !!retry, shortRetry:floorShortRetryEvidence(backup, cur),
    ...(same ? previous : {}), condition, loading:true, backup };
  if (retry) {
    state.prefix = retry;
    state.lastPage = retry.key === ownKey ? retry.retained || retry.page : retry.primary;
  }
  const stopped = () => cancelled() || cur.directEbay !== state || cur.condition !== condition || cur.typed != null || floorQuickPricing(cur);
  const cacheWrites = [];
  let comparing = false;
  progress();
  const read = async (product, evidence = {}, seed = null) => {
    delete state.resumedPages;
    const query = floorEbaySearchQuery(product);
    // Keep worldwide pages and pagination offsets separate from North America.
    const cacheQuery = floorAllowsOverseasSellers(cur.product) ? query : query + ' [NA]';
    const params = { id: String(product.id), query:cacheQuery, condition };
    const scanKey = product === cur.product ? ownKey : keyFor(product);
    const compared = search => floorComparisonEvidence(search, product === cur.product ? state.standard : state);
    // Keep coverage that depended on an alternate query local to this card.
    const supplemental = product === cur.product && state.shortSearch?.sales?.length ? state.shortSearch : null;
    let rankedStart = seed?.rankedStart ?? Date.now();
    // Brackets are stripped from real search queries. Keep readable rows from a
    // scan with skipped cards isolated from complete evidence, including for older clients.
    const reviewParams = { ...params, query: '[unreadable cards] ' + cacheQuery };
    // Reserve the staff window for the ranked page and original listings.
    // Both snapshots and the offset share one grace period, even if the
    // offset starts later. Leave manual retries and batch reads unchanged.
    const useCache = cacheRequest && /^\d{1,10}$/.test(params.id) && query.length >= 3;
    const lookupWindow = useCache && cur.marketWindow && !cur.marketWindow.retry ? AbortSignal.timeout(FLOOR_CACHE_READ_MS) : null;
    const lookup = async (key, route = FLOOR_EBAY_CACHE_ROUTE) => {
      if (lookupWindow?.aborted) return null;
      try {
        const value = await cacheRequest(route, { params: key, signal: lookupWindow || AbortSignal.timeout(5000) });
        if (lookupWindow?.aborted) return null;
        if (Number.isSafeInteger(value?.now) && value.now > 0) return floorReadSnapshot(value,route===FLOOR_EBAY_PROGRESS_ROUTE,key===reviewParams);
      } catch (_) { /* A cache miss or outage never blocks the ranked search. */ }
      return null;
    };
    // A fast complete snapshot needs no checkpoint. For slow lookups, overlap
    // the independent checkpoint read so a cache outage costs one timeout.
    let checkpointRequest;
    const readCheckpoint = () => checkpointRequest ||= lookup(params, FLOOR_EBAY_PROGRESS_ROUTE);
    const checkpointTimer = useCache ? setTimeout(() => { if (!stopped()) readCheckpoint(); }, 150) : null;
    const [cleanCache, reviewCache] = useCache ? await Promise.all([lookup(params), lookup(reviewParams)]) : [null, null];
    // Older Ubuntu releases only understand searches. Avoid a failing round trip per original.
    if (cleanCache && cacheRequest === api) floorItemCacheAvailable = cleanCache.itemCache === true;
    if (useCache) clearTimeout(checkpointTimer);
    if (stopped()) return;
    if (useCache && (!cleanCache || !reviewCache)) state.cacheNote = 'Shared cache lookup unavailable';
    const offerMarks=floorOpenOffers(cur, product, product === cur.product ? state.shortRetry?.offered : null);
    offerMarks.snapshot(cleanCache); offerMarks.snapshot(reviewCache);
    if(product===cur.product)floorMarksBySearch.set(state,offerMarks);
    const needsReview = !!reviewCache?.entry && (!cleanCache?.entry || reviewCache.entry.checkedAt >= cleanCache.entry.checkedAt);
    const cache = needsReview ? reviewCache : cleanCache;
    let startAt = seed?.searchStartedAt ?? cache?.now ?? reviewCache?.now;
    const save = async (sales, coverageId, more, mode, unreadable = false) => {
      const destination = unreadable ? reviewCache : cleanCache;
      if (standard && product === cur.product && state.standard) {
        const guarded = floorProtectOffers(sales, floorComparisonOffers(state.standard));
        if (guarded.some((row, i) => row !== sales[i] && row.id === coverageId)) {
          if (more || mode !== 'full') return;
          coverageId = null;
        }
        sales = guarded;
      }
      if(product===cur.product && state.shortSearch?.sales?.length){
        const hits=new Map(state.shortSearch.sales.filter(s=>s.state==="offer").map(s=>[s.id,s]));
        if(sales.some(s=>s.state==="sold"&&hits.has(s.id)&&!floorSameSearchTransaction(s,hits.get(s.id))))return;
        if(hits.has(coverageId)){
          if(more||mode!=="full")return;
          // Only an exhausted, newly ranked search can stand without an anchor.
          coverageId=null;
        }
        sales=offerMarks.protect(sales);
      }
      if (supplemental || seed?.localResume || !destination || stopped() || sales.length > FLOOR_EBAY_CACHE_MAX_ROWS || startAt == null) return;
      try {
        await cacheRequest(FLOOR_EBAY_CACHE_ROUTE, { method: 'POST', params: unreadable ? reviewParams : params, signal: AbortSignal.timeout(5000),
          body: { revision: destination.entry?.revision ?? null, startedAt: startAt, mode, sales, coverageId, more } });
      } catch (error) {
        if (error?.status !== 409) state.cacheNote = 'Could not save results to the shared cache';
      }
    };
    // If either lookup failed, we cannot tell which snapshot is newer.
    const entry = cleanCache && reviewCache ? cache?.entry : null;
    let recentOutage, recentCards;
    const url = floorEbaySearchUrl(query, condition, product);
    if (!stopped() && !seed && !forceRankedSearch && Array.isArray(entry?.sales)
      && Number.isSafeInteger(entry.checkedAt) && entry.checkedAt > 0 && entry.checkedAt <= cache.now) {
      let sales = offerMarks.protect(entry.sales);
      let refreshed = null;
      if (!cache.fresh && helper.searchRecent) {
        state.phase = 'recent'; progress();
        const update = await floorEbayRecentSales(helper, query, entry.checkedAt, stopped, needsReview, cur.marketWindow?.ebayController?.signal, offerMarks.take);
        if (update?.serviceError) recentOutage = update;
        else if (update) {
          // Rows missing from the covered date range may have disappeared or changed.
          floorReconcileSearchRead(update.sales, sales, false);
          for(const row of offerMarks.protect([...update.sales.values()]))update.sales.set(row.id,row);
          recentCards = update.sales;
          sales = sales.filter(sale => sale.date < update.cutoff && !update.sales.has(sale.id)).concat([...update.sales.values()]);
          refreshed = update;
        }
      }
      if (!stopped() && (cache.fresh || refreshed) && sales.length <= FLOOR_EBAY_CACHE_MAX_ROWS) {
        const oldest = new Date((cache.now - 90 * 86400) * 1000).toISOString().slice(0, 10);
        sales = sales.filter(sale => sale.date >= oldest);
        const cached = { state: 'ready', sales, more: entry.more, partial: needsReview, issues: needsReview ? [{ code: 'unreadable' }] : [], url, coverageId: entry.coverageId,
          originalRankedRows: !refreshed && entry.fullAt === entry.checkedAt,
          checkedAt: entry.checkedAt, sharedCache: refreshed ? 'refreshed' : 'fresh', stoppedAtMatch: entry.coverageId !== null };
        const candidates = floorSales({ ...evidence, product, condition, directEbay: compared({ result: cached }) });
        const priorAnchor = entry.sales.find(s => s.id === entry.coverageId);
        // A lower delivered price shrinks the ranked range proved by the original search.
        const covered = entry.coverageId === null ? !entry.more
          : candidates.some(s => s.directEbay && s.id === entry.coverageId && floorEbaySearchMatches(s)
            && s.shipping != null && floorSaleLocation(s) !== 'unknown'
            && (!entry.more || s.price >= (priorAnchor?.price ?? Infinity) + (priorAnchor?.shipping ?? 0)));
        const driver = candidates.find(s => s.directEbay && floorEbaySearchMatches(s));
        const pending = candidates.some(s => s.ageInfo?.pending || s.historicalInfo?.pending);
        if (covered && !pending && (!driver || (driver.shipping != null && floorSaleLocation(driver) !== 'unknown'))
          && !(refreshed && floorRefreshLostLeader(entry.sales, refreshed, driver, {...evidence, product, condition}))) {
          if (refreshed) cacheWrites.push(()=>save(sales, entry.coverageId, entry.more, 'recent', needsReview));
          return cached;
        }
      }
    }
    // An interrupted ranked scan has a page offset. A finished shared search
    // can establish coverage, but cannot supply a ranked pagination cursor.
    const checkpoint = useCache ? await readCheckpoint() : null;
    if (stopped()) return;
    const saved = checkpoint?.entry;
    if(checkpoint?.fresh===true)offerMarks.snapshot(checkpoint);
    let progressStartedAt = seed?.progressStartedAt ?? checkpoint?.now;
    if (!seed && !forceRankedSearch && checkpoint?.fresh && saved?.pages >= 1 && saved.pages < 50
      && Array.isArray(saved.sales) && saved.more === true) {
      const age = checkpoint.now - saved.fullAt;
      // Both hosts supply their own clocks. Keep the original scan age when
      // writing completed evidence to the upstream server.
      if (age >= 0 && age < 300 && (!entry || entry.checkedAt <= startAt - age)) {
        seed = { pages: saved.pages, sales: saved.sales, issues: saved.issues, retriedPages: saved.retriedPages,
          partial: saved.issues.length > 0, more: true };
        rankedStart -= age * 1000;
        progressStartedAt = saved.fullAt;
        if (startAt != null) startAt -= age;
        state.resumedPages = saved.pages;
      }
    }
    // A usable completed snapshot or server checkpoint still wins. The
    // fallback has no authoritative server start time, so never publish it.
    if (!seed && !forceRankedSearch && retry?.key === scanKey && !entry && !recentOutage
        && Date.now() >= retry.page.rankedStart && Date.now() - retry.page.rankedStart < 300000) {
      seed = { ...retry.page, localResume: true };
      rankedStart = seed.rankedStart;
      state.resumedPages = seed.pages;
      state.prefix = retry;
      if (product === cur.product) state.lastPage = retry.retained || seed;
    }
    if (seed?.sharedCache) {
      // The original-item check invalidated the match that let the shared search stop.
      if (product === cur.product) state.recheckedSharedMatch = true;
      seed = null;
    }
    state.phase = 'ranked'; state.page = (seed?.pages || 0) + 1;
    if (useCache && !stopped()) progress();
    const rows = new Map(offerMarks.protect(seed?.sales || []).map(s => [s.id, s])); let partial = !!seed?.partial;
    const result = { state: 'ready', sales: [], pages: 0, issues: [], retriedPages: [], url,
      ...seed, rankedStart, searchStartedAt: startAt, progressStartedAt, issues: [...(seed?.issues || [])], retriedPages: [...(seed?.retriedPages || [])] };
    if (state.resumedPages) result.resumedPages = state.resumedPages;
    delete result.stoppedAtMatch;
    delete result.stoppedBelow;
    const snapshot = () => ({ key: scanKey, ownKey, primary: product === cur.product ? null : state.result,
      page: { ...result, issues: [...result.issues], retriedPages: [...result.retriedPages] } });
    const remember = partialPage => {
      if (product === cur.product) state.lastPage = partialPage;
      else state.standard = { result: partialPage };
    };
    const validPage = (value, page) => floorEbayPageReady(value, page) && (value.order ?? 'price') === 'price';
    // Retain current newest-first evidence on the same transaction if the
    // ranked fallback omits the offer marker, postage or seller location.

    const validSales = value => offerMarks.page(value).map(card => {
      const recent = recentCards?.get(card.id);
      return recent ? floorMergeCurrentEvidence(card, recent) : card;
    });
    const unreadable = value => !!value.partial || value.skipped > 0 || validSales(value).length !== value.sales.length;
    for (let page = (seed?.pages || 0) + 1; page <= 50 && !stopped(); page++) {
      let value, recoveredSales;
      // A failed incremental refresh uses the same single delayed retry
      // as a ranked error page. Do not open two more pages after an outage.
      if (recentOutage) { value = recentOutage; recentOutage = null; }
      // Explicit search retries must also bypass the extension's cached
      // success or timeout. Ordinary lookups still share its cached pages.
      else try { value = await helper.search(query, page, !!state.refreshPages, cur.marketWindow?.ebayController?.signal); } catch (_) { value = null; }
      if (stopped()) return result;
      // Retry a dropped handshake once, including on later pages. Never
      // send a fresh-page command to a helper that lacks that capability.
      // One unreadable card on an otherwise useful page is common. Keep
      // the warning and review-only cache, without fetching the whole page
      // twice. Still retry sparse, malformed or entirely mismatched pages.
      const usefulPartial = validPage(value, page) && value.skipped > 0 && value.sales.length >= 10 * value.skipped
        && validSales(value).length === value.sales.length
        && floorSales({ ...evidence, product, condition, directEbay:{ result:{...value, sales:validSales(value)} } })
          .some(s => s.directEbay && floorEbaySearchMatches(s));
      if (!value?.paused && (value?.disconnected || (value?.state !== 'unavailable' && (!validPage(value, page) || unreadable(value) && !usefulPartial)))) {
        const first = value;
        // Protect readable cards even if the staff deadline expires while
        // waiting for the refresh. Keep the cursor BEFORE this partial page.
        if (validPage(first, page) && rows.size <= FLOOR_EBAY_CACHE_MAX_ROWS) {
          const readable = validSales(first);
          if (readable.length && rows.size + readable.length <= FLOOR_EBAY_CACHE_MAX_ROWS) {
            const provisional = new Map(rows);
            for (const sale of readable) addFloorSearchCard(provisional, sale);
            const prefix = snapshot();
            prefix.retained = { ...prefix.page, pages: page, sales: [...provisional.values()],
              checkedAt: first.checkedAt, more: !!first.more, partial: true,
              issues: [...prefix.page.issues, { code:'unreadable', page }] };
            state.prefix = prefix;
            remember(prefix.retained);
          }
        }
        state.retryPage = page; progress();
        if (first?.serviceError || first?.disconnected) await delay(1500);
        if (stopped()) return result;
        try { value = await helper.search(query, page, !first?.disconnected, cur.marketWindow?.ebayController?.signal); } catch (_) { value = null; }
        delete state.retryPage;
        if (stopped()) return result;
        if (value?.helperUpdate || value?.retryUnsupported) result.helperUpdate = true;
        if (value?.retryUnsupported) {
          result.issues.push({ code: 'helper', page }); value = first;
        } else {
          result.retriedPages.push(page);
          if (first?.serviceError && !validPage(value, page) && value?.state !== 'unavailable') value = first;
          if (!validPage(value, page) && validPage(first, page)) {
            // Keep the first readable sales when the fresh page fails, with review.
            result.issues.push({ code: value?.serviceError ? 'service-error' : value?.state === 'unavailable' ? 'helper' : value?.state === 'ready' ? 'page-unverified' : 'page-failed', page });
            value = first;
          } else if (validPage(value, page) && unreadable(value) && validPage(first, page)) {
            // A second partial read may recover additional cards. Prefer its
            // evidence for duplicate IDs; never turn two partial reads into success.
            const recovered = new Map();
            const secondSales = validSales(value);
            for (const sale of secondSales) addFloorSearchCard(recovered, sale);
            for (const sale of validSales(first)) addFloorSearchCard(recovered, sale);
            if (secondSales.length !== value.sales.length) result.issues.push({ code: 'unreadable', page });
            recoveredSales = [...recovered.values()];
            value = { ...value, sales: recoveredSales, partial: true };
          } else if (validPage(value, page) && validPage(first, page)) {
            const recovered = new Map();
            for (const sale of validSales(value)) addFloorSearchCard(recovered, sale);
            floorReconcileSearchRead(recovered, validSales(first), true);
            recoveredSales = [...recovered.values()];
            value = { ...value, sales:recoveredSales };
          }
        }
      }
      if (!validPage(value, page)) {
        if (value?.helperUpdate) result.helperUpdate = true;
        if (!supplemental && !result.localResume && checkpoint && result.pages > 0 && result.more && rows.size > 0 && rows.size <= FLOOR_EBAY_CACHE_MAX_ROWS) {
          // Save only pages actually read. A failed page and its warning belong
          // to this attempt, so the next search retries that page.
          try {
            await cacheRequest(FLOOR_EBAY_PROGRESS_ROUTE, { method: 'POST', params, signal: AbortSignal.timeout(5000),
              body: { mode: 'full', startedAt: progressStartedAt, revision: saved?.revision ?? null, more: true,
                pages: result.pages, sales: result.sales, issues: result.issues.filter(issue => issue.page <= result.pages),
                retriedPages: [...new Set(result.retriedPages.filter(p => p <= result.pages))] } });
            result.savedPages = result.pages;
          } catch (error) {
            if (error?.status !== 409) state.cacheNote = 'Could not save interrupted search progress';
          }
        }
        result.issues.push({ code: value?.serviceError ? 'service-error' : value?.state === 'unavailable' ? 'helper' : value?.state === 'ready' ? 'page-unverified' : 'page-failed', page });
        // Falling back to the previous partial read never advances the
        // cursor, refreshes its age, or converts a failed page into a sale.
        const fallback = result.localResume && retry?.key === scanKey && retry.retained?.pages === page
          ? retry.retained : null;
        if (fallback) result.issues.push({ code:'unreadable', page });
        return { ...result, ...(fallback ? { sales:fallback.sales, pages:page, checkedAt:fallback.checkedAt, more:fallback.more } : {}),
          interruptedAt: page, state: rows.size || fallback ? 'ready' : value?.state || 'unknown', partial: true,
          reason: value?.reason === 'Direct eBay search unavailable. Sign in to eBay in Chrome, then retry.'
            ? 'The helper could not read the sold-results page. Update the helper for a specific failure reason.'
            : value?.reason || 'The next sold-results page could not be verified. Review or retry the search.' };
      }
      const sales = recoveredSales || validSales(value);
      const before = rows.size;
      for (const sale of sales) addFloorSearchCard(rows, sale);
      partial ||= !!value.partial || value.skipped > 0 || sales.length !== value.sales.length;
      // Diagnostics only: retain the existing partial flag and pricing decisions.
      if (value.skipped > 0 || sales.length !== value.sales.length) result.issues.push({ code: 'unreadable', page });
      else if (value.partial) result.issues.push({ code: 'unspecified', page });
      Object.assign(result, { sales: [...rows.values()], pages: page, checkedAt: value.checkedAt, more: !!value.more, partial });
      remember({ ...result });
      // A partial first read can be useful even when the repeat hits the
      // error page. Keep those rows without opening more tabs on this run.
      if (floorSearchServiceError(result))
        return { ...result, interruptedAt: page, partial: true, reason: 'eBay returned an error on retry. Earlier results retained.' };
      // Use the same identity, condition, offer and outlier rules as pricing.
      // Do not stop for a mismatched bundle, hidden offer, or unreadable condition.
      const candidates = floorSales({ ...evidence, product, condition, directEbay: compared(floorRankedEvidence(result, supplemental)) });
      const matched = candidates.find(s => !s.odd && !s.outlier && ['search', 'sold', 'multi-sold'].includes(s.verification?.state));
      // Do not infer a slow seller just because its first, highest-price page
      // has old listings. Continue until recent evidence or pagination resolves it.
      const olderPending = candidates.some(s => s.ageInfo?.pending || s.historicalInfo?.pending);
      if (matched && !olderPending) {
        if (matched.shipping == null) result.issues.push({ code: 'shipping' });
        if (floorSaleLocation(matched) === 'unknown') result.issues.push({ code: 'location' });
        if (matched.directEbay && result.issues.every(issue => issue.code === 'unreadable')) {
          cacheWrites.push(()=>save(result.sales, matched.id, result.more, 'full', partial));
        }
        return { ...result, stoppedAtMatch: true,
        partial: partial || matched.shipping == null || floorSaleLocation(matched) === 'unknown',
        reason: `Stopped on page ${page} at the highest eligible ${GAME_CONDITIONS[condition]} sale found.${partial || matched.shipping == null || floorSaleLocation(matched) === 'unknown' ? ' Some evidence, shipping or seller location needs review.' : ''}` };
      }
      // A complete, descending page can bound the remaining delivered
      // prices. Do not publish this scan-specific stop as shared coverage.
      if (value.more && !partial && !olderPending && evidence === cur && sales.length && !recoveredSales) {
        const minimum = floorRankedMinimum(cur);
        const totals = sales.map(s => Number.isSafeInteger(s.shipping) && s.shipping >= 0 ? s.price + s.shipping : null);
        if (minimum > 0 && totals.every((v, i) => v != null && (!i || v <= totals[i - 1]))
          && totals.at(-1) < minimum && !candidates.some(s => !s.odd && s.price >= minimum)) {
          return { ...result, stoppedBelow:minimum,
            reason:`Stopped on page ${page}. Remaining ranked prices are below ${money(minimum)}.` };
        }
      }
      if (!value.more) {
        if (!olderPending && result.issues.every(issue => issue.code === 'unreadable')) {
          cacheWrites.push(()=>save(result.sales, null, false, 'full', partial));
        }
        return { ...result, reason: `Checked ${page} page${page === 1 ? '' : 's'}; no eligible ${GAME_CONDITIONS[condition]} sale found.` };
      }
      if (rows.size === before) {
        result.issues.push({ code: 'no-progress', page });
        return { ...result, partial: true, reason: 'eBay repeated a page or returned unreadable results. Review the remaining pages manually.' };
      }
      // Only snapshot after we actually decide to continue. Copy warning
      // arrays before a later failed attempt can append its own diagnostics.
      state.prefix = page < 50 && rows.size <= FLOOR_EBAY_CACHE_MAX_ROWS ? snapshot() : null;
      state.page = page + 1; progress();
    }
    result.issues.push({ code: 'limit' });
    return { ...result, partial: true, reason: 'Search stopped at the pagination safety limit or was cancelled. Review remaining results.' };
  };
  try {
    const continuingStandard = retry && retry.key !== ownKey;
    const found = continuingStandard ? retry.primary
      : same && !resumeOwn ? previous.result : await read(cur.product, cur, resumeOwn ? previous.result : null);
    if (stopped()) return;
    const selected = cur.pick == null ? null : floorSales(cur).find(s => s.i === cur.pick);
    state.result = found;
    if (!found.interruptedAt && !continuingStandard) delete state.prefix;
    if (selected) cur.pick = floorSales(cur).find(s => floorSaleKey(s) === floorSaleKey(selected))?.i ?? null;
    if (stopped()) return;
    if (standard && state.result.state === 'ready' && !state.result.interruptedAt
      && !floorSearchServiceError(state.result) && (!same || resumeStandard)) {
      comparing = true;
      if (continuingStandard) state.standard = { result: retry.retained || retry.page };
      const base = await read(standard, cur.standardGame, resumeStandard ? previous.standard.result : null);
      if (!stopped()) {
        state.standard = { result: base };
        if (!base.interruptedAt) delete state.prefix;
      }
    }
  } catch (_) {
    // A failed comparison must not discard the edition's completed search.
    const failed = { state: 'unknown', sales: [], reason: 'Direct eBay search failed. Retry or review eBay manually.' };
    if (comparing) state.standard = { result: failed };
    else state.result = failed;
  }
  finally {
    if (!stopped() && state.backup && state.result?.state !== 'ready' && !state.result?.pages)
      restoreFloorSearch(state, cur, state.result || { issues:[{code:'page-failed'}] });
    // Only an explicit fresh ranked search can revisit an unreadable original.
    // Require the very same sold card. A resumed prefix, cached backup, later
    // relisting or accepted offer cannot authorize an extra original-page read.
    if (!stopped() && forceRankedSearch && state.backup && state.result?.state === 'ready'
      && !state.result.interruptedAt && !floorSearchServiceError(state.result)) {
      const prior = new Map((state.backup.result.sales || []).map(row => [row.id, row]));
      for (const row of state.result.sales) {
        floorPlanChangedOriginal(cur, state, row, prior.get(row.id));
        floorPlanUnreadableRetry(cur, state, row, state.shortRetry);
      }
    }
    delete state.backup;
    state.loading = false;
    if (!stopped()) await floorTryShortSearch(cur, progress, cancelled, helper, aiRequest);
    floorReleaseComparisonOriginals(cur, state, stopped);
    if (!stopped()) progress();
    // Staff and the original-item checker can use the completed evidence while
    // the shared snapshot is saving. Surface any late write failure on this item.
    if (cacheWrites.length) {
      if(!stopped() && aiRequest && helper?.search && floorAiGame(cur) && !state.shortSearch && floorPendingHistory(cur) && (floorSearchTitleWords(cur.product).length>=2 || floorPlayStationSearch(cur.product))){
        floorWaitingWrites.set(state,{at:Date.now(),key:floorSearchEvidenceKey(cur),jobs:cacheWrites});
      }else if(!stopped())await Promise.all(cacheWrites.map(commit=>commit()));
      if (state.cacheNote && !stopped()) progress();
    }
  }
}
// Presentation only. Do not use warning text to admit/exclude a sale or change a price.
function floorSearchWarnings(result, product) {
  if (!result || result.state === 'ready' && !result.partial) return [];
  const labels = {
    unreadable: ['Some results unreadable', 'Open search and check unreadable result cards for a higher matching sale.'],
    shipping: ['Shipping unknown', 'Open the matched sale and check its delivery charge; the total includes only known shipping.'],
    location: ['Seller location unknown', floorAllowsOverseasSellers(product)
      ? 'Seller location was not reported. Matching import copies can use sellers worldwide; check any unknown shipping charge.'
      : 'Open the matched sale and check where the seller is located. Only North American sellers qualify.'],
    'earlier-confirmed': ['Earlier confirmed sales retained', 'The shorter search was incomplete. Earlier verified sales from the last five minutes are still shown.'],
    'previous-results': ['Earlier results retained', 'The refresh did not return a usable page. Earlier results for this game and condition are still shown.'],
    'service-error': ['eBay error page', 'eBay returned a temporary error instead of search results. Retry the search later.'],
    'page-failed': ['Search page unavailable', 'Retry search. If eBay asks you to sign in, do so in Chrome; otherwise check that page manually.'],
    'page-unverified': ['Search page not verified', 'Retry search or open it and confirm the page and highest-price sorting.'],
    'no-progress': ['No new results on next page', 'Open search and review the remaining pages; the helper received duplicate or unreadable results.'],
    timeout: ['Search time limit reached', 'Retry unfinished checks to continue looking for matches.'],
    limit: ['Search page limit reached', 'Review remaining results manually; the search reached its 50-page safety limit.'],
    helper: result.helperUpdate ? ['Helper update needed', 'Update the helper above and refresh this page before retrying.']
      : ['Helper did not respond during search', 'Check the current connection above and retry the sold search.'],
    unspecified: ['Search details need review', 'Open search and review the results. The helper did not report a specific cause; retry to check again.']
  };
  const issues = result.issues?.length ? result.issues : [{ code: result.state === 'unavailable' ? 'helper' : result.state !== 'ready' ? 'page-failed' : 'unspecified' }];
  return Object.entries(labels).flatMap(([code, [label, action]]) => {
    const found = issues.filter(issue => issue.code === code);
    if (!found.length) return [];
    const pages = [...new Set(found.map(issue => issue.page).filter(Number.isInteger))];
    const retried = pages.filter(page => result.retriedPages?.includes(page));
    return [{ label, detail: `${label}${pages.length ? ` (page${pages.length === 1 ? '' : 's'} ${pages.join(', ')})` : ''}. ${retried.length ? `Retried once on page${retried.length === 1 ? '' : 's'} ${retried.join(', ')}. ` : ''}${action}` }];
  });
}
function floorShortSearchIssues(short) {
  if (!short?.query) return null;
  const issues = [];
  if (short.serviceError) issues.push({ code:'service-error' });
  else if (short.failed) issues.push({ code:'page-failed' });
  if (short.partial) issues.push({ code:'unreadable' });
  if (short.retained) issues.push({ code:'earlier-confirmed' });
  if (short.missingShipping) issues.push({ code:'shipping' });
  if (short.missingLocation) issues.push({ code:'location' });
  return issues.length ? { state:'ready', partial:true, issues } : null;
}
function floorSearchReviewWarnings(cur) {
  const shortError = floorShortSearchIssues(cur.directEbay?.shortSearch);
  return [[cur.directEbay?.result, '', cur.product], [cur.directEbay?.standard?.result, 'Standard game: ', cur.standardGame?.product || cur.product],
    [shortError, 'Short search: ', cur.product]]
    .flatMap(([result, prefix, product]) => floorSearchWarnings(result, product).map(w => ({ label: prefix + w.label, detail: prefix + w.detail })));
}
function floorDirectSearchHtml(cur) {
  const s = cur.directEbay;
  if (!s) return '';
  const r = s.result;
  const warnings = s.loading ? [] : floorSearchReviewWarnings(cur);
  const checked = r?.sharedCache === 'fresh' && r.checkedAt ? ' · checked ' + new Date(r.checkedAt * 1000).toLocaleString() : '';
  const source = r?.sharedCache === 'fresh' ? 'Shared eBay cache' + checked : r?.sharedCache === 'refreshed' ? 'Shared eBay cache · recent sales checked'
    : s.recheckedSharedMatch ? 'Direct eBay · rechecked after shared cache match failed verification' : 'Direct eBay';
  const pageNote = r?.savedPages ? ` · saved progress through page ${r.savedPages}`
    : r?.resumedPages ? ` · resumed on page ${r.resumedPages + 1}` : '';
  const note = s.loading ? s.shortSearch?.pending ? 'Checking a shorter eBay search…' : s.retryPage ? `Retrying eBay page ${s.retryPage} once…`
    : s.phase === 'recent' ? 'Checking recently ended eBay listings…'
    : !s.phase && auth.enabled ? 'Checking the shared eBay cache…'
    : s.resumedPages ? `Reused ${s.resumedPages} ranked pages · searching eBay page ${s.page}…`
    : `Searching eBay sold listings${s.page ? ` · page ${s.page}` : ''}…` : r?.state === 'ready'
    ? `${source} · ${r.sales.length} results scanned (includes suggestions)${r.pages ? ` · ${r.pages} page${r.pages === 1 ? '' : 's'}` : ''}${pageNote}${r.stoppedBelow ? ' · remaining prices below ' + money(r.stoppedBelow) : r.stoppedAtMatch ? ' · matching sale found' : ''} · includes known shipping${warnings.length ? ' · ' + warnings.map(w => w.label).join(' · ') : ''}`
    : r?.reason || 'Direct eBay search unavailable';
  const retry = !s.loading && !r?.helperUpdate && (r?.sharedCache || r?.state !== 'ready' || warnings.length);
  const interrupted = r?.interruptedAt || s.standard?.result?.interruptedAt;
  const short = s.shortSearch;
  const retryLabel = r?.sharedCache && !interrupted ? 'Run full search'
    : r?.state === 'ready' && !interrupted && !short?.failed ? 'Search again (optional)' : 'Retry search';
  const extra = short?.query ? ` · Short search <a href="${esc(floorEbaySearchUrl(short.query, cur.condition, cur.product))}" target="_blank" rel="noopener noreferrer">${esc(short.query)} ↗</a>${short.partial ? ' (some results unreadable)' : ''}` : '';
  return `<p class="small-print muted">${esc(note)}${s.cacheNote ? ' · ' + esc(s.cacheNote) : ''}${r?.url ? ` · <a href="${esc(floorEbaySearchUrl(floorEbaySearchQuery(cur.product), cur.condition, cur.product))}" target="_blank" rel="noopener noreferrer">Open search ↗</a>` : ''}${extra}${short?.failed ? ' · Short search unavailable' : ''}${retry || short?.failed ? ` · <button type="button" class="link" data-floor-act="ebay-search">${retryLabel}</button>` : ''}</p>`;
}
// A reusable listing ID is not a transaction ID. Hold on to the card
// actually reviewed, excluding shipping and location which can fill in later.
function floorSaleEvidenceChanged(sale, checked) {
  if (checked.state === 'multi-sold' && (!sale.directEbay || sale.searchVerification?.state !== 'search')) return true;
  const card = checked.saleCard;
  if (!card) return false;
  if (card.awaitingDelivery && sale.price > card.total) return true;
  if ((checked.photoMatched || checked.textSupport || checked.needsComparable)
      && (card.direct !== !!sale.directEbay || card.total !== sale.price)) return true;
  if (card.date && sale.date && card.date !== sale.date) return true;
  // PriceCharting often abbreviates the name or omits the eBay grade.
  return card.direct === !!sale.directEbay && (card.date !== sale.date
    || card.title !== sale.title || card.conditionText !== sale.conditionText);
}
function floorEbayResult(sale, product, result, condition, inspect = false) {
  const id = floorSaleKey(sale);
  if (!result || result.id !== id || !['sold', 'multi-sold', 'ended', 'offer'].includes(result.state)) return { state: 'unknown' };
  // A catalog item can finish before its direct search card arrives. Remember
  // only the original price needed for reconsideration, never a sold verdict.
  const awaitingSearch = !sale.directEbay && Number.isSafeInteger(result.price) && result.price > 0
    ? { awaitingSearchPrice: result.price } : {};
  if (result.state === 'multi-sold') {
    if (!Number.isSafeInteger(result.unitsSold) || result.unitsSold < 1) return { state: 'unknown' };
    if (!sale.directEbay || sale.searchVerification?.state !== 'search') return { state: 'unknown', ...awaitingSearch };
  }
  const reviewedTitle = !!sale.aiTitleMatch && result.title === sale.title;
  if (!result.title || floorSaleListingMismatch(sale, product, result.title, reviewedTitle)) return { state: 'mismatch' };
  if (!floorAllowsOverseasSellers(product) && floorSaleLocation(result) === 'outside-north-america') return { state: 'location', sellerCountry: result.sellerCountry, locationSource: result.locationSource };
  if (result.conditionText) {
    const brandNew = /^(Brand New|New)$/i.test(result.conditionText);
    if (condition === 'new' ? !brandNew : brandNew || !floorEbayUsedCondition(result.conditionText)) return { state: 'mismatch' };
  } else if (condition === 'new' && !SEALED_RE.test(result.title)) return { state: 'unknown' };
  if (condition && (floorOdd({ ...sale, title: result.title }, condition, rhythmKind(product['product-name']), product)
    || floorToyFamily(product) && floorFigureSaleCondition({ title: result.title }, condition) !== condition)) return { state: 'mismatch' };
  const issue = floorLooseConditionMismatch(result.title, condition, product);
  if (issue && !(inspect && issue === 'Loose condition unconfirmed — review')) return { state: 'unknown' };
  if (['sold', 'multi-sold'].includes(result.state) && (!Number.isSafeInteger(result.price) || result.price !== (sale.itemPrice ?? sale.price))) return { state: 'price', ...awaitingSearch };
  return { state: result.state, price: result.price, checkedAt: result.checkedAt,
    ...(['sold', 'multi-sold'].includes(result.state) ? { saleCard: {
      direct: !!sale.directEbay, date: sale.date, title: sale.title, conditionText: sale.conditionText, total: sale.price
    } } : {}),
    ...(result.state === 'multi-sold' ? { unitsSold: result.unitsSold } : {}),
    ...(result.state === 'ended' && result.confirmedUnsold === true ? { confirmedUnsold: true } : {}),
    ...(result.sellerCountry ? { sellerCountry: result.sellerCountry, locationSource: result.locationSource } : {}) };
}
// Unchecked peers cannot vouch for one another during parallel checks.
function floorSaleCouldRaisePrice(cur, target, sale) {
  const rows = floorSales(target).filter(s => !s.odd && !s.outlier && floorSaleKey(s) !== floorSaleKey(sale));
  const confirmed = rows.filter(s => ['sold', 'multi-sold'].includes(s.verification?.state));
  const standard = floorUnverifiedBasis(cur).standardReference;
  const price = sales => {
    let basis = floorOwnBasis(target, sales);
    if (standard) basis = target.product === standard.cur.product ? floorCompareStandard(floorOwnBasis(cur), basis, target)
      : floorCompareStandard(basis, standard, standard.cur);
    return basis.waiting ? null : floorConditionPrice(cur, basis).r?.price;
  };
  const withSale = price([sale, ...confirmed].sort((a, b) => b.price - a.price));
  const withoutSale = price(confirmed);
  if (withSale == null || withoutSale == null || withSale > withoutSale) return true;
  // A lower sale can displace a higher PriceCharting fallback once confirmed.
  return !confirmed.length && rows.some(s => s.price < sale.price && price([s]) < withSale);
}
async function reviewFloorEbaySale(cur, target, sale, result, cancelled = () => false, signal = null) {
  const condition = floorCondition(target.product, target.condition);
  const inspect = sale.inspectCartridge && condition === 'loose';
  const original = floorEbayResult(sale, target.product, result, condition, inspect);
  if (inspect && (original.state !== 'sold' || !floorAiGame(cur) || floorQuickPricing(cur)
      || !floorLoosePhotoTitle(result.title, target.product))) return { state:'unknown' };
  if (!floorAiSet || !cur.quickPricingEnabled || cur.typed != null || floorQuickPricing(cur)
    || floorToyFamily(target.product) || !result) return original;
  const ambiguous = result.state === 'unknown' && !!result.statusText && sale.directEbay && sale.searchVerification?.state === 'search';
  // An unfamiliar banner can be interpreted only after the same ID, item price,
  // title, condition and location pass the ordinary original-page checks.
  const candidate = ambiguous ? floorEbayResult(sale, target.product, { ...result, state: 'sold' }, condition) : original;
  if (!['sold','multi-sold'].includes(candidate.state)) return original;
  // A low original may need no pictures at all until a second search
  // supplies postage. Bind that decision to the delivered total too.
  if (candidate.saleCard?.direct && sale.shipping == null && !floorIsHardware(target.product))
    candidate.saleCard.awaitingDelivery = true;
  const basis = floorBasis(cur);
  const checkDescription = inspect || sale.checkHighPair || !floorShelfSettled(cur, basis);
  const photos = Array.isArray(result.photos) ? result.photos : [];
  const requirePhoto = inspect || sale.checkHighPair || (!floorIsHardware(target.product) && checkDescription && floorSaleCouldRaisePrice(cur, target, sale));
  if (!ambiguous && !photos.length && !checkDescription) return original;
  let photoIssue, detail;
  // Do not start another paid photo request for a discarded scan. A
  // manual check has its own lifetime, even after the staff timer expires.
  const abandoned = () => cancelled() || signal?.aborted;
  for (let attempt = 0; attempt <= Number(requirePhoto); attempt++) {
    if (abandoned()) return { state:'unknown' };
    try {
      const body = { game: floorReviewGame(target.product), platform: floorReviewPlatform(target.product), condition,
        item: result.id, title: result.title, price: result.price, state: result.state, statusText: result.statusText || '', photos, checkDescription, retryPhoto: attempt === 1 };
      cur.marketWindow?.activity?.();
      const timeout = AbortSignal.timeout(25000);
      if (inspect) body.inspectCartridge = true;
      const review = await api('floor/ai-sale', { method:'POST', body,
        signal: signal && typeof AbortSignal.any === 'function' ? AbortSignal.any([signal, timeout]) : timeout });
      if (abandoned()) return { state:'unknown' };
      if (!floorAiSet) return inspect ? { state:'unknown' } : original;
      if (checkDescription && review.descriptionConflict)
        return { ...original, state:'mismatch', aiNote:`AI seller description mismatch · “${review.descriptionConflict}”` };
      const havePhotos = photos.length > 0 || review.photosRead === true;
      if (havePhotos && review.photo === 'mismatch' && review.observation)
        return { ...original, state:'mismatch', aiNote:`AI photo mismatch · ${review.observation}` };
      if (inspect && (!review.looseCartridge || !review.photosRead)) {
        if (review.photosRead) return { state:'unknown' };
        photoIssue = 'no cartridge photos available';
        continue;
      }
      // Only a successful second read with no images can use text.
      // A visual conflict, unclear image, failed API or inferred sale cannot.
      if (requirePhoto && attempt === 1 && !havePhotos && review.photosRead === false
        && review.photo === 'unclear' && review.exactTitle === true && review.saleConfirmed === true
        && original.state === 'sold' && sale.searchVerification?.state !== 'offer'
        && !floorSaleListingMismatch(sale, target.product, result.title)
        && !floorSaleListingMismatch(sale, target.product)
        && floorAmazonPlatformConfirmed({ title: result.title }, target.product)) {
        if (review.descriptionRead === true && review.sellerSupported === true) {
          return { ...original, textSupport: 'seller',
            aiNote:'No original photos \u00b7 AI matched title and seller description \u00b7 review' };
        }
        // Resolve against the final checked rows, independent of pair order.
        return { ...original, state:'photo-unclear', needsComparable:true,
          photoIssue:'no original photos available',
          aiNote:'No original photos or independent confirmation after retry' };
      }
      if (requirePhoto && (!havePhotos || review.photo !== 'consistent' || !review.observation)) {
        photoIssue = havePhotos ? 'photos inconclusive' : 'no original photos available';
        detail = havePhotos && review.observation ? String(review.observation).slice(0, 240) : '';
        continue;
      }
      const value = ambiguous && review.saleConfirmed === true ? candidate : original;
      const notes = [];
      if (inspect) {
        value.looseCartridge = true;
        notes.push('Loose cartridge confirmed in original photos');
      }
      if (checkDescription) notes.push(review.descriptionRead ? 'AI checked seller description' : 'Seller description unavailable');
      if (ambiguous && value === candidate) notes.push(`AI checked eBay status · ${result.statusText}`);
      if (photos.length || requirePhoto) notes.push(review.photo === 'consistent' ? 'AI checked listing photos' : 'Listing photos inconclusive');
      return { ...value, ...(ambiguous && value === candidate ? { inferredStatus:true } : {}), ...(original.state === 'sold' && havePhotos && review.photo === 'consistent'
        && review.observation && checkDescription ? { photoMatched:true } : {}), aiNote: notes.join(' · ') };
    } catch (err) {
      if (abandoned()) return { state:'unknown' };
      const photoLimit = floorAiBudgetError(err);
      if (requirePhoto && attempt === 1 && photoLimit)
        return { ...original, state:'photo-unclear', photoLimit, photoIssue:photoLimit, aiNote:photoLimit + '. Edition unconfirmed.' };
      if (!requirePhoto) return { ...original, aiNote:'AI original-listing check unavailable' };
      photoIssue = err.name === 'TimeoutError' ? 'photo check timed out' : 'photo check unavailable';
      detail = /^AI pricing unavailable \(provider HTTP \d{3}\)\.?$/.test(err.message) ? err.message : '';
    }
  }
  return { ...original, state:'photo-unclear', photoIssue,
    aiNote:'Excluded after one retry · ' + photoIssue + (detail ? ' · ' + detail : '') };
}

async function verifyFloorEbaySale(cur, index, progress = () => {}, cancelled = () => false,
  helper = typeof window !== 'undefined' ? window.P2WEbayHelper : null) {
  if (cur.ebayChecks?.loading) return;
  const sale = floorSales({ ...cur, ebayChecks: null }).find(s => s.i === index && !s.odd && s.url);
  if (!sale) return;
  const key = floorSaleKey(sale), previous = cur.ebayChecks?.results[key];
  const checks = { loading: true, results: { ...cur.ebayChecks?.results }, key, unavailable: false };
  if (!previous) checks.results[key] = { state: 'pending' };
  cur.ebayChecks = checks; progress();
  try {
    if (!helper || !await helper.available()) { checks.unavailable = true; return checks; }
    if (cancelled()) return checks;
    const result = await floorPacedEbayRead(helper, null, () => cancelled() ? null : helper.check(sale.url));
    if (!cancelled()) {
      if (result?.reason === 'ebay-service-error') {
        checks.serviceError = true;
        if (!previous) checks.results[key] = { state: 'service-error', skipped: true };
        return checks;
      }
      const hidden = () => {
        if (cancelled()) return true;
        if (!floorNewOfferEvidence(cur, sale)) return false;
        if (checks.results[key]?.state === 'pending') delete checks.results[key];
        return true;
      };
      if (hidden()) return checks;
      const value = await reviewFloorEbaySale(cur, cur, sale, result, cancelled);
      if (hidden()) return checks;
      if (!cancelled()) {
        floorRememberOriginal(sale, result);
        checks.results[key] = value.state === 'unknown' && previous ? previous : value;
      }
    }
  } catch (_) { checks.unavailable = true; }
  finally {
    if (checks.results[key]?.state === 'pending') checks.results[key] = { state: 'unknown' };
    checks.loading = false; progress();
  }
  return checks;
}
function loadFloorEbayCheck(cur, index) {
  const condition = cur.condition;
  const run = {}; cur.ebayRun = run;
  // A condition switch replaces this run; old results cannot overwrite the new run.
  const task = verifyFloorEbaySale(cur, index, () => {
    if (floorCur === cur && cur.condition === condition && cur.ebayRun === run) renderFloorPricer();
  }, () => floorCur !== cur || cur.condition !== condition || cur.ebayRun !== run);
  return task;
}

// Only the live lookup schedules browser work; pure pricing and bulk audits never do.
function floorEbayDriver(cur, basis = floorUnverifiedBasis(cur)) {
  if (basis.waiting || cur.typed != null) return null;
  let standard = basis.from === 'standard';
  let b = standard ? basis.standardReference : basis;
  let target = standard ? b.cur : cur;
  if (b?.amazonNeedsSaleCheck) return { target, holder: standard ? cur.standardGame : cur, sale: b.sale, risky: true };
  // Even a sale below GameStop can switch a higher Amazon offer to
  // reference-only. Verify the sale that triggers that exception, including
  // on the lower side of a variant comparison, before relying on it.
  const gatesAmazon = (side, item) => side?.expensiveGameBasis && side.sale
    && floorAmazonLowest(item) > basis.basis
    && !floorSales(item).some(s => !s.odd && !s.outlier && ['sold', 'multi-sold'].includes(s.verification?.state));
  if (b?.from !== 'sale' || ['sold', 'multi-sold'].includes(b.sale?.verification?.state)) {
    if (!gatesAmazon(b, target)) {
      const other = standard
        ? floorAmazonLowest(cur) > basis.basis && floorOwnBasis(cur)
        : basis.standardReference;
      const otherTarget = standard ? cur : other?.cur;
      if (gatesAmazon(other, otherTarget)) {
        standard = !standard;
        b = other;
        target = otherTarget;
      } else if (b?.from !== 'sale') return null;
    }
  }
  if (!b?.sale) return null;
  const amz = floorAmazonLowest(target);
  const date = Date.parse(b.sale.date);
  const stale = Number.isFinite(date) && Date.now() - date > 90 * 864e5;
  const gap = amz > 0 && b.sale.price - amz >= 1000 && b.sale.price >= amz * 1.3;
  return { target, holder: standard ? cur.standardGame : cur, sale: b.sale, risky: stale || gap };
}
// Quick mode reads only the selected PriceCharting page, not sibling catalogs,
// Amazon or helper tabs. Keep its snapshot separate from any full research so
// switching conditions or a late response cannot contaminate either lookup.
async function fetchFloorQuickSales(product) {
  try {
    if (!/^\d+$/.test(String(product.id))) throw new Error('Demo mode: PriceCharting sales unavailable.');
    const data = await pcReadRequest('pc/sales', { id: String(product.id) });
    if (!data?.sales || !['loose', 'cib', 'new'].every(c => Array.isArray(data.sales[c]))) {
      throw new Error('PriceCharting sales response incomplete.');
    }
    product.discContents = data.discContents || null;
    return { sales: Object.fromEntries(Object.entries(data.sales).map(([condition, rows]) => [condition,
      rows.map(s => ({ ...s, sourceCondition: condition, sourcePcId: String(product.id),
        sourcePcName: product['product-name'], sourcePcConsole: product['console-name'] }))])) };
  } catch (err) { return { error: err.message }; }
}

// An explicit loose title does not cancel a contradictory original
// description. Ignore hypothetical return-policy text when checking faults.
// A separate sentence can narrow "disc only" to one part of a set.
// Require a contents statement. Instructions to insert a disc or notes
// describing the condition of one disc don't establish missing media.
function floorSingleDiscStatement(sentence, product) {
  if (!/\bdis[ck]\b/i.test(sentence) || floorIsHardware(product) || floorToyFamily(product)) return false;
  const disc = /\b(?:dis[ck] (?:[1-9]|one|two|three|four|five|six)|(?:first|second|third|fourth|fifth|sixth) dis[ck])\b/;
  if (disc.test(norm(product?.['product-name']))) return false;
  const line = norm(sentence).replace(disc, '#');
  if (!line.includes('#')) return false;
  const offered = line.replace(/^(?:this (?:listing |sale )?is (?:for )?|(?:this (?:listing )?)?(?:includes?|comes with) |you (?:will )?(?:receive|get) )/, '');
  return /^(?:(?:only|just) (?:the )?#|(?:the )?# only)(?: of [2-9])?(?: (?:is )?included)?$/.test(offered)
    || /^you (?:will )?only (?:get|receive) (?:the )?#(?: of [2-9])?$/.test(line);
}
function floorQuickLooseConflict(description, product) {
 for(const line of String(description||'').split(/[.!?;\n]+/))if(floorCopyConcern(line,product,true))return 'Seller identifies possible reproduction';
  if (!description) return null;
  const packaging = floorLoosePackagingMismatch(description, 'loose', product);
  if (packaging) return packaging;
  for (const sentence of description.split(/[.!?\n]+/)) {
    const text = norm(sentence);
    if (!text || /\b(?:if|unless|may|might|sometimes|depending|in case|in the event|returns? policy)\b/.test(text)) continue;
    // Compare "only the disc" and "loose cartridge" using the same
    // platform rule as the equivalent "disc only" title.
    const medium = sentence.replace(/\b(?:only (?:the |a )?|loose )((?:game )?(?:dis[ck]s?|umd|cart|cartridge))\b(?=\s*(?:$|[,;]|tested\b|working\b))/gi, '$1 only');
    if (floorSingleDiscStatement(sentence, product) || floorPartialDiscSet(medium, product)) return 'Incomplete game disc set';
    const media = floorGameMediaMismatch(medium, product);
    if (media === 'Missing game media' || media === 'Game media conflicts with the selected platform') return media;
    if (/\b(?:not loose|not (?:the |a )?(?:disc|disk|umd|cart|cartridge) only)\b/.test(text))
      return 'Seller contradicts loose condition';
    if (/^(?:(?:this|it|this (?:game|copy|cart|cartridge|disc|disk)) is )?(?:a |an )?(?:repro|reproduction|counterfeit|bootleg)\b/.test(text))
      return 'Seller identifies a reproduction';
    const subject = text.replace(/^(?:(?:this |the )?(?:game|it|copy|dis[ck]|umd|cart|cartridge) )?(?:(?:is|has) )?/, '');
    if (/^(?:does not|doesn t|doesnt|won t|wont|for parts|parts only|parts (?:(?:or|and) )?repair|not working|non working|unplayable|cracked|skips|freezes|read errors|disc rot|untested|not tested)\b/.test(subject)) {
      const fault = floorGameFaultMismatch(sentence, product);
      if (fault) return fault;
    }
  }
  return null;
}
function floorQuickLooseQuote(description, product, conflict = floorQuickLooseConflict(description, product)) {
  if (!description || conflict
    || floorOdd({title:description}, 'loose', null, product)
    || floorGameFaultMismatch(description, product)
    || /\b(?:if|unless|may|might|sometimes|choose|depending|no (?:game|disc|umd|cartridge) included|not included in (?:this|the) (?:sale|listing)|not loose|not (?:a |the )?(?:disc|disk|umd|cart|cartridge) only|repro(?:duction)?|bundle|lot of|stock phot(?:o|os))\b/i.test(description)) return '';
  // Require a statement about what the buyer receives. Generic mentions of
  // loose games and a missing manual alone do not establish loose condition.
  const media = '(?:game )?(?:discs?|disks?|umd|cart|cartridge)';
  const assertion = new RegExp('^(?:(?:this (?:listing|sale) is for|you (?:will )?(?:get|receive)|includes?|comes with|selling) (?:the |a )?)?(?:' + media + ' only|only (?:the )?' + media + '|(?:a )?loose ' + media + ')(?:[ ,;-]+(?:tested|working|in (?:good|great|excellent) condition))*$','i');
  for (const part of description.split(/[.!?\n]+/)) {
    const quote = part.trim();
    if (assertion.test(quote) || /\b(?:this (?:listing|sale) is for|you (?:will )?(?:get|receive)) (?:only (?:the |a )?(?:disc|disk|umd|cart|cartridge)|(?:the |a )?(?:disc|disk|umd|cart|cartridge) only)\b/i.test(quote)
      || /^(?:no (?:original |retail )?(?:box|case|packaging)(?: (?:and|or) (?:manual|case|box))?|(?:the )?(?:original |retail )?(?:case|box|packaging)(?: and manual)? (?:is |are )?not included)$/i.test(quote)) return quote;
  }
  return '';
}

// An item ID may appear at different amounts or dates. The original
// page is shared, but a price match belongs to just one catalog row.
function floorQuickLooseKey(sale) {
  return JSON.stringify([floorSaleKey(sale),sale.itemPrice ?? sale.price,sale.date,sale.title]);
}
function floorQuickLooseCandidates(cur, checkLeader) {
  if (cur.condition !== 'loose' || !floorQuickPricing(cur) || cur.typed != null) return [];
  const rows = floorQuickSales(cur);
  const best = rows.find(s => !s.odd && !s.outlier);
  return rows.filter(s => ((s.looseCandidate && (!best || s.price > best.price))
    || (checkLeader && s === best && /^\d{9,15}$/.test(floorSaleKey(s))))
    && !cur.quickLooseEvidence?.has(floorQuickLooseKey(s)));
}

// The interactive scan and saved-list recheck use the same bounded, highest-first lookup.
function checkFloorQuickLoose(cur, active = () => true, request = api, helper = null) {
  if (cur.quickLoosePending || cur.quickLooseTimedOut
    || !floorQuickLooseCandidates(cur, !!helper && !cur.quickLooseServiceError).length) return cur.quickLoosePending;
  cur.quickLooseEvidence ||= new Map();
  // All pairs share the former single-description budget. Never restart a
  // timed-out pass on redraw. A new scan gets its own evidence and clock.
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  cur.quickLooseController = controller;
  const signal = controller?.signal ?? AbortSignal.timeout(5500);
  let timedOut = false;
  const timer = controller && setTimeout(() => { timedOut = true; controller.abort(); }, 5500);
  const stopped = new Promise(resolve => signal.addEventListener('abort', () => {
    if (!controller) timedOut = true;
    resolve();
  }, { once:true }));
  const read = fn => Promise.race([stopped, Promise.resolve().then(() => signal.aborted ? undefined : fn())]);
  const originals = new Map();
  const run = async () => {
    while (active() && !signal.aborted) {
      const candidates = floorQuickLooseCandidates(cur, !!helper && !cur.quickLooseServiceError).slice(0, 2);
      if (!candidates.length) break;
      await Promise.all(candidates.map(async sale => {
        const item = floorSaleKey(sale);
        if (!originals.has(item)) {
          originals.set(item, Promise.allSettled([
            read(() => request('floor/loose-description', { params: { item }, signal })),
            read(() => cur.quickLooseServiceError || !helper ? undefined :
              floorPacedEbayRead(helper, signal, () => active() ? helper.checkTargeted(sale.url, signal) : undefined))
          ]));
        }
        const [seller, original] = await originals.get(item);
        if (!active() || (signal.aborted && !timedOut)) return;
        if (original.value?.reason === 'ebay-service-error') cur.quickLooseServiceError = true;
        const description = seller.value?.item === item && typeof seller.value.description === 'string' ? seller.value.description : '';
        const listing = original.value?.id === item ? original.value : null;
        let reason = '', quote = '';
        if (listing?.state === 'ended') reason = 'Original listing ended without a confirmed sale';
        else if (listing?.state === 'offer') reason = 'Accepted offer · final price unavailable';
        else if (listing?.title && floorSaleListingMismatch(sale, cur.product, listing.title)) reason = 'Original listing does not match the selected release';
        // An explicit conflict on the original beats even a clear "disc
        // only" quote. A missing grade or unknown country proves neither.
        else if (listing?.conditionText && !floorEbayUsedCondition(listing.conditionText))
          reason = 'Original item condition is not used game stock';
        else if (listing && !floorAllowsOverseasSellers(cur.product) && floorSaleLocation(listing) === 'outside-north-america')
          reason = 'Original seller outside North America';
        else if (listing?.title && floorOdd({title:listing.title}, 'loose', rhythmKind(cur.product['product-name']), cur.product))
          reason = 'Original item is not comparable loose stock';
        else if (listing?.state === 'sold' && listing.price !== sale.price) reason = 'Original sold price differs from PriceCharting';
        else {
          reason = floorQuickLooseConflict(description, cur.product)
            || floorLoosePackagingMismatch(listing?.title || '', 'loose', cur.product);
          if (description) quote = floorQuickLooseQuote(description, cur.product, reason);
          // A same-item, same-price original title can establish loose
          // condition when the seller adds only neutral testing notes.
          const neutral = !description || /^(?:tested(?: and)? working|tested|working|tested works|tested and works)$/.test(norm(description));
          if (!reason && neutral && listing?.state === 'sold' && listing.title &&
              !floorLooseConditionMismatch(listing.title, 'loose', cur.product) && !floorOdd({title:listing.title}, 'loose', null, cur.product))
            quote = listing.title;
        }
        cur.quickLooseEvidence.set(floorQuickLooseKey(sale), {quote, reject: reason,
          terminal: ['offer','ended'].includes(listing?.state) ? listing.state : null,
          reason: reason || (description
          ? 'Seller description checked · loose condition unconfirmed' : 'Loose condition unconfirmed · seller description unavailable')});
      }));
    }
  };
  cur.quickLoosePending = run().finally(() => {
    clearTimeout(timer);
    if (timedOut && active()) cur.quickLooseTimedOut = true;
    cur.quickLooseController = null;
    cur.quickLoosePending = null;
  });
  return cur.quickLoosePending;
}

// Some catalog New rows explicitly describe a complete, used game with
// sealed inserts. Recheck only those rows against the CIB rules. Keep
// the source bucket and run normal edition, identity and sale checks.
function floorCatalogConditionRows(data, condition, product) {
  const rows = data?.[condition] || [];
  if (condition !== 'cib' || !data?.new?.length || !product || floorIsHardware(product) || floorToyFamily(product)) return rows;
  let result, seen;
  for (const row of data.new) {
    if (!/\b(?:sealed|unopened)\s+(?:ar|promo|bonus|trading|collector)\s+cards?\b/i.test(row.title)
      || !/\b(?:cib|complete\s+(?:in\s+box|(?:&|and)\s+tested))\b/i.test(row.title)
      || /\b(?:not|no|without|missing)\s+(?:a\s+)?(?:cib|complete)\b/i.test(row.title)
      || !row.sourcePcId || String(row.sourcePcId) !== String(product.id)) continue;
    const rhythm = rhythmKind(product['product-name']);
    if (!floorOdd(row, 'new', rhythm, product) || floorOdd(row, 'cib', rhythm, product)
      || floorSaleListingMismatch(row, product)) continue;
    if (!result) {
      result = rows.slice();
      seen = new Set(rows.map(floorSaleKey));
    }
    const key = floorSaleKey(row);
    if (!/^\d{9,15}$/.test(key) || seen.has(key)) continue;
    seen.add(key);
    result.push({ ...row, recovered:true, sourceCondition:'new' });
  }
  return result || rows;
}

function floorQuickSales(cur, previewMatches = false) {
  const { today } = floorSaleAgeWindow();
  const seen = new Set();
  const sales = floorCatalogConditionRows(cur.quickSales?.sales, cur.condition, cur.product).map((s, i) => ({
    title: s.title, url: s.url, date: s.date, price: Number(s.price), i,
    sourcePcConsole: s.sourcePcId && String(s.sourcePcId) === String(cur.product?.id) ? s.sourcePcConsole : '',
  })).filter(s => Number.isFinite(s.price) && s.price > 0);
  const market = Number(cur.product?.[PC_FIELDS.market[cur.condition]]);
  const limit = market > 0 ? market * FLOOR_SALE_PC_LIMIT_RATIO + FLOOR_PRICE_CUTOFF_BUFFER : Infinity;
  for (const sale of sales) {
    const mismatch = floorSaleReleaseMismatch(sale.title, cur.product, sale.sourcePcConsole);
    sale.titlePhoto = floorTitlePhoto(cur, sale, true);
    sale.aiTitleMatch = floorAiTitleMatch(cur, sale, true, mismatch);
    const reconsider = sale.aiTitleMatch || previewMatches && FLOOR_AI_AMBIGUOUS.has(mismatch);
    const looseIssue = floorLooseConditionMismatch(sale.title, cur.condition, cur.product);
    sale.exclusion = floorSaleDateProblem(sale.date, today) || floorGameMediaMismatch(sale.title, cur.product)
      || (reconsider ? floorSaleReleaseMismatch(sale.title, cur.product, sale.sourcePcConsole, true) : mismatch)
      || (looseIssue && looseIssue !== 'Loose condition unconfirmed — review' ? looseIssue : null)
      || (HOME_CONSOLE_RE.test(sale.title) ? 'Console/hardware bundle, not the game' : null)
      || (floorOdd(sale, cur.condition, rhythmKind(cur.product?.['product-name']), cur.product) ? 'Non-comparable item or condition' : null);
    sale.exclusion ||= floorAiMismatch(cur, sale, true);
    const checkedLoose = cur.condition === 'loose' && cur.quickLooseEvidence?.get(floorQuickLooseKey(sale));
    if (checkedLoose?.reject) sale.exclusion ||= checkedLoose.reject;
    if (checkedLoose?.quote) sale.looseQuote = checkedLoose.quote;
    if (!sale.exclusion && looseIssue) {
      const key = floorSaleKey(sale);
      sale.looseCandidate = looseIssue === 'Loose condition unconfirmed — review'
        && !/\bnot loose\b/i.test(sale.title) && sale.price <= limit && /^\d{9,15}$/.test(key);
      const evidence = sale.looseCandidate && checkedLoose;
      sale.looseQuote = evidence?.quote;
      if (!sale.looseQuote) sale.exclusion = evidence?.reason || looseIssue;
    }
    // A duplicate cannot support its own price or create a fourth
    // comparable. One listing can have separate transactions. Check
    // titles and original responses before deciding which copy to use.
    const id = floorSaleKey(sale);
    if (!sale.exclusion && /^\d{9,15}$/.test(id)) {
      const key = JSON.stringify([id, sale.date, sale.price]);
      if (seen.has(key)) sale.exclusion = 'Duplicate eBay sale';
      else seen.add(key);
    }
    sale.odd = !!sale.exclusion;
    if (!sale.odd && sale.price > limit) {
      sale.outlier = { pcMarket: market, pcLimit: limit };
      sale.exclusion = `Above 3× PriceCharting plus $2 (${money(limit)})`;
    }
  }
  sales.sort((a, b) => b.price - a.price);
  const normal = sales.filter(s => !s.odd && !s.outlier);
  if (normal.length >= FLOOR_SALE_OUTLIER_MIN) {
    const [top, next] = normal;
    // A verified transaction still needs independent price support.
    if (top.price > Math.max(next.price * FLOOR_SALE_OUTLIER_RATIO, next.price + FLOOR_SALE_OUTLIER_GAP) + FLOOR_PRICE_CUTOFF_BUFFER) {
      top.outlier = { nextPrice: next.price, lowerCount: normal.length - 1 };
      top.exclusion = `Isolated high sale · reference only · next comparable ${money(next.price)}`;
    }
  }
  return sales;
}
function floorQuickBasis(cur, projectedSales) {
  const checks = ['Quick pricing: highest matching PriceCharting sale after title, condition and price-outlier checks. Ambiguous loose listings are checked for packaging evidence. Transaction prices are from PriceCharting. Amazon and direct eBay searches are skipped. Use Research this item for full checks.'];
  if (cur.typed != null) return { basis: cur.typed, from: 'typed', quick: true, checks };
  if (!cur.quickSales || cur.quickSales.loading) return { basis: null, quick: true, waiting: true, checks };
  if (cur.condition === 'loose' && cur.quickLoosePending) return { basis: null, quick: true, waiting: true, checkingLoose: true, checks };
  if (cur.condition === 'loose' && cur.quickLooseServiceError) checks.push('eBay returned an error page. Further original item checks stopped. No sale inferred from the error.');
  if (cur.condition === 'loose' && cur.quickLooseTimedOut) checks.push('Loose listing check timed out. Unconfirmed packaging remains excluded.');
  const sales = projectedSales ?? floorQuickSales(cur);
  const sale = sales.find(s => !s.odd && !s.outlier);
  const excluded = sales.filter(s => s.odd || s.outlier).length;
  if (excluded) checks.push(`${excluded} PriceCharting sale${excluded === 1 ? '' : 's'} excluded from quick pricing; reasons are shown in the sales list.`);
  if (sale) return { basis: sale.price, from: 'pcsale', sale, quick: true, checks };
  checks.push(cur.quickSales.error ? `PriceCharting sales check failed: ${cur.quickSales.error}. Using the condition average as fallback; research before labeling.`
    : 'No matching PriceCharting sale passed the quick checks. Using the condition average as fallback.');
  return { basis: Number(cur.product[PC_FIELDS.market[cur.condition]]), from: 'pricecharting', quick: true,
    quickFallback: true, checks };
}
// A confirmed top sale can still depend on a second, unchecked listing to
// clear the isolated-sale test. Explain that dependency without fetching it.
// Evaluate only the one runner-up whose removal would reopen the gap.
function floorPriceGapSupport(cur, b, ownRows, standardRows) {
  if (cur.typed != null || cur.pick != null || b.waiting || b.need || cur.condition === 'new'
    || cur.targetedEbay?.running || cur.ebayChecks?.loading) return null;
  const standard = b.from === 'standard';
  const target = standard ? b.standardReference?.cur : cur;
  const basis = standard ? b.standardReference : b;
  const rows = standard ? standardRows : ownRows;
  if (!target || basis.sale?.verification?.state !== 'sold' || !['sale','amazon'].includes(basis.from)
    || rows.length <= FLOOR_SALE_OUTLIER_MIN || floorToyFamily(target.product)
    || floorIsHardware(target.product) || floorPricingRule(target.product['product-name'],target.product['console-name'])) return null;
  const normal = rows.filter(s => !s.odd && !s.outlier && s.price > 0);
  const [top, peer, third] = normal;
  if (normal.length <= FLOOR_SALE_OUTLIER_MIN || floorSaleKey(top) !== floorSaleKey(basis.sale)
    || !peer.directEbay || !peer.url || !['search','unknown'].includes(peer.verification?.state)
    || top.price <= Math.max(third.price * FLOOR_SALE_OUTLIER_RATIO, third.price + FLOOR_SALE_OUTLIER_GAP) + FLOOR_PRICE_CUTOFF_BUFFER) return null;
  const key = floorSaleKey(peer);
  const checks = { ...target.ebayChecks, results: { ...target.ebayChecks?.results, [key]: {state:'ended',confirmedUnsold:true} } };
  const shadow = standard ? { ...cur, standardGame: { ...cur.standardGame, ebayChecks: checks } } : { ...cur, ebayChecks: checks };
  const amount = floorConditionPrice(cur, b).r?.price;
  const other = floorConditionPrice(shadow, floorUnverifiedBasis(shadow)).r?.price;
  if (!amount || !other || amount === other) return null;
  const label = (standard ? 'Standard game ' : '') + money(peer.price) + (peer.date ? ' on '+peer.date : '');
  const status = peer.verification.state === 'unknown' ? 'could not be verified' : 'has not been checked';
  return { price:peer.price, key, note:label + ' ' + status + '. It closes the price gap below the verified ' + money(top.price)
    + ' sale. Check the supporting listing before labeling.' };
}

function floorBasis(cur = floorCur, display = null) {
  if (floorQuickPricing(cur)) return floorQuickBasis(cur);
  const inspected = [];
  const b = floorUnverifiedBasis(cur, inspected), driver = floorEbayDriver(cur, b);
  if (b.from === 'msrp' || b.from === 'switchgs') return b;
  const state = cur.targetedEbay;
  const historical = !!(driver?.sale.historicalInfo?.retained);
  const multiSold = driver?.sale.verification?.state === 'multi-sold';
  const checking = !!(state?.running && (state.checkingHigh || driver && !['sold', 'multi-sold'].includes(driver.sale.verification?.state)));
  if (display) {
    display.own = inspected[0];
    display.standard = inspected[1];
  }
  const [ownRows = [], standardRows = []] = inspected;
  const checkedSales = inspected.flat();
  const photoHolds = checkedSales.filter(s => s.verification?.state === 'photo-unclear');
  const textSupport = driver?.sale.verification?.textSupport;
  const evidenceWarning = driver?.sale.pcMultiUnits ? 'Above PriceCharting · verified sale plus multi-quantity listing (' + driver.sale.pcMultiUnits + ' sold)'
    : driver?.sale.pcSupport === 2 ? 'Above PriceCharting · only two verified eBay sales'
    : textSupport ? 'No original photos \u00b7 ' + (textSupport === 'seller' ? 'seller description matched' : 'comparable sale matched')
    : '';
  const photoReview = photoHolds.length > 0 || !!evidenceWarning;
  const topHold = photoHolds.reduce((top, sale) => !top || top.price < sale.price ? sale : top, null);
  const photoWarning = topHold && (!b.basis || topHold.price > b.basis)
    ? money(topHold.price) + ' excluded · ' + (topHold.verification.photoIssue || 'photos inconclusive') : '';
  const skipped = checkedSales.find(s => s.verification?.skipped && (!b.basis || s.price >= b.basis));
  // Show why a previously confirmed lower sale can still set the basis
  // during an outage. Do not turn the skipped amount or guide into a floor.
  const interrupted = state?.serviceError && checkedSales.reduce((best, sale) =>
    sale.verification?.state === 'service-error' && sale.price > (best?.price || b.basis || 0) ? sale : best, null);
  const itemWarning = interrupted ? 'eBay error page \u00b7 ' + money(interrupted.price) + ' unverified'
    : state?.serviceError ? 'eBay error page · sale checks incomplete' : state?.unavailable && driver && !['sold','multi-sold'].includes(driver.sale.verification?.state)
    ? 'Helper disconnected · ' + money(driver.sale.price) + ' unverified'
    : skipped && skipped.price > b.basis ? money(skipped.price) + (skipped.verification.recentlyUnreadable
      ? ' skipped · item page unreadable in the last 5 minutes' : ' skipped · item page unverified') : '';
  const exhausted = state?.attempts > 0 && !driver && (b.from === 'pricecharting' || b.need);
  if (cur.typed != null) return b;
  const searchReview = cur.directEbay && !cur.directEbay.loading && (!!floorShortSearchIssues(cur.directEbay.shortSearch)
    || [cur.directEbay.result, cur.directEbay.standard?.result].filter(Boolean).some(r => r.state !== 'ready' || r.partial));
  const review = !!state?.serviceError || multiSold || historical || searchReview || photoReview || !!skipped || exhausted || !!(driver && driver.sale.verification?.state !== 'sold' && (driver.risky || state));
  const gapSupport = !checking && floorPriceGapSupport(cur, b, ownRows, standardRows);
  if (gapSupport) {
    b.checks = [...b.checks, gapSupport.note];
    b.gapSupport = gapSupport;
    if (!review) return { ...b, ebayReview: true, photoWarning: money(gapSupport.price) + ' supporting sale unverified' };
  }
  if (!review && !checking && driver?.sale.directEbay && driver.sale.verification?.state === 'unknown') {
    return { ...b, ebayReview:true, photoWarning: money(driver.sale.price) + ' sale unverified',
      checks: [...b.checks, 'The original sale could not be confirmed. The search amount is provisional. Check the listing before labeling.'] };
  }
  if (!review && !checking) return b;
  const message = checking ? `Checking eBay sales (${state.attempts} checked or in progress); historical references do not stop checks of the next eligible sales.`
    : state?.serviceError ? 'eBay returned its temporary error page. Unchecked listings are not confirmed sold or ended. Retry sale checks later.'
    : evidenceWarning ? evidenceWarning + '. Review the selected eBay sale before labeling.'
    : topHold?.verification.photoLimit ? 'The API billing limit blocked photo review. The tool could not confirm this sale. Only completed checks can support a higher price.'
    : photoReview ? 'A higher eBay sale was set aside after two photo checks. Review its pictured edition in the excluded listings.'
    : multiSold ? 'Review multi-quantity eBay evidence: Sold appears in search and the original item shows units sold at the same displayed price. Individual transaction prices are not confirmed.'
    : searchReview ? floorSearchReviewWarnings(cur).map(w => w.detail).join(' ')
    : historical ? 'Historical PriceCharting sale retained. Its date is highlighted; current eBay sold status is unavailable. Review the evidence or Product Research before labeling.'
    : 'Price needs review: some eBay evidence could not be verified. Recent unreadable checked listings are skipped, not treated as sold. Review the marked listings or Product Research before labeling.';
  const checks = [...b.checks, message];
  if (interrupted && b.from === 'sale' && b.sale?.verification?.state === 'sold' && b.basis === b.sale.price) {
    const guide = Number(cur.product?.[PC_FIELDS.market[cur.condition]]);
    checks.push('The confirmed ' + money(b.basis) + ' sale sets the basis. Higher listings up to '
      + money(interrupted.price) + ' could not be verified.' + (guide > b.basis ? ' The ' + money(guide) + ' PriceCharting guide is a fallback when no sale qualifies.' : ''));
  }
  return { ...b, ebayReview: review, photoWarning: photoWarning || itemWarning || evidenceWarning, multiSoldReview: multiSold, searchReview, ebayChecking: checking, checks: [...checks, ...(state?.unavailable ? ['Automatic eBay verification was unavailable. Check the helper status above and retry sale checks.'] : [])] };
}
// A catalog check can finish before the direct card arrives, or a second
// search can fill in postage. Reconsider the current merged card even when
// neither search saw a previous direct row. Never transfer the old verdict.
function floorChangedCards(item, direct, planned, retried) {
  const proofs = planned.ebayChecks.results;
  const changed = new Map();
  if (!direct?.result || !Object.values(proofs).some(p => p?.saleCard)) return changed;
  for (const row of floorMergedSales({ ...item, directEbay:direct }, [])) {
    const key = floorSaleKey(row), proof = proofs[key], card = proof?.saleCard;
    if (!card || retried?.has(key) || row.id !== key || row.searchVerification?.state !== 'search'
      || row.shipping == null || proof.price !== row.itemPrice || !row.date || row.date !== card.date
      || (proof.state !== 'sold' && !(proof.state === 'multi-sold' && card.awaitingDelivery))
      || (card.direct && (row.title !== card.title || row.conditionText !== card.conditionText))
      || !floorSaleEvidenceChanged(row, proof)) continue;
    changed.set(key, proof);
    delete proofs[key]; // planning copy only, still subject to all ordinary filters
  }
  return changed;
}
// Predict only the next possible driver if the current one is rejected. All
// hypothetical exclusions stay in a copy, never in the actual pricing evidence.
function floorLoosePhotoTitle(title, product) {
  return floorCartridgeGame(product) && floorAmazonPlatformConfirmed({title}, product)
    && !/\b(?:not loose|partial seal|sealed|box(?:ed)?|case|manual|inserts?|complete|cib|packaging|lot|bundle|repro(?:duction)?)\b/i.test(title)
    && !floorOdd({title}, 'loose', rhythmKind(product['product-name']), product);
}
// Only inspect price-changing direct sales. A missing packaging keyword is
// never evidence by itself, and unchecked candidates never enter the basis.
function floorLoosePhotoCandidate(cur) {
  if (cur.condition !== 'loose' || !floorAiGame(cur) || floorQuickPricing(cur)
    || !floorCartridgeGame(cur.product) || cur.directEbay?.loading || cur.salesLoading
    || cur.directEbay?.result?.state !== 'ready' || floorPhotoBudgetHit(cur)
    || (cur.targetedEbay?.cartridgeChecks || 0) >= 4) return null;
  const rows = floorSales(cur);
  const best = floorAutoSale(rows).sale?.price || 0;
  const minimum = floorResearchMinimum(cur, rows);
  const { cutoff } = floorSaleAgeWindow();
  const guide = Number(cur.product['loose-price']);
  const cap = guide > 0 && !floorPricingRule(cur.product['product-name'],cur.product['console-name'])
    ? guide * FLOOR_SALE_PC_LIMIT_RATIO + FLOOR_PRICE_CUTOFF_BUFFER : Infinity;
  for (const sale of rows) {
    const key = floorSaleKey(sale);
    if (sale.mismatch !== 'Loose condition unconfirmed — review' || !sale.directEbay
      || !sale.url || sale.searchVerification?.state !== 'search' || sale.shipping == null
      || !sale.date || sale.date < cutoff || sale.price <= best || sale.price < minimum || sale.price > cap
      || cur.ebayChecks?.results?.[key] || !/^(?:pre-owned|used|very good|good|acceptable)$/i.test(sale.conditionText)
      || (!floorAllowsOverseasSellers(cur.product) && floorSaleLocation(sale) === 'outside-north-america')
      || !floorLoosePhotoTitle(sale.title, cur.product) || floorAiMismatch(cur, sale, false)) continue;
    const candidate = {...sale, odd:false, mismatch:null, inspectCartridge:true, verification:sale.searchVerification};
    if (floorSaleCouldRaisePrice(cur, cur, candidate)) return {target:cur, holder:cur, key, sale:candidate};
  }
  return null;
}
// The helper supplies listing IDs and locations, not seller account IDs.
// Treat repeated listing details as one source for the high-price exception.
// Country-only locations are shared across much of the entire search.
function floorHighSourceKeys(row) {
  const title = norm(row.title);
  const place = String(row.sellerCountry || '').split(',').map(norm).filter(Boolean);
  const location = place.length >= 3 ? place.join(',') : '';
  const amounts = new Set([row.price, row.itemPrice ?? row.price]);
  const keys = [];
  for (const amount of amounts) {
    if (title) keys.push(JSON.stringify(['title', title, amount]));
    if (location) keys.push(JSON.stringify(['place', location, amount]));
  }
  if (title && location) keys.push(JSON.stringify(['both', title, location]));
  return keys;
}
// Rows are sorted by delivered price. Anchor each group at its highest
// sale so overlapping pairs cannot chain into a wider three-sale group.
function floorHighPeers(cur, rows, high, cutoff, today, planning = false) {
  const peers = new Map();
  for (const row of rows) {
    if (row.price * 5 < high.price * 4) break;
    const id = floorSaleKey(row), v = row.verification;
    if (row.odd || row.mismatch || row.price > high.price || !/^\d{9,15}$/.test(id)
      || !(row.date >= cutoff && row.date <= today) || row.searchVerification?.state === 'offer'
      || row.directEbay && row.shipping == null || row.historicalCandidate) continue;
    if (cur.condition === 'cib' && row.cibUsedEvidence && floorExplicitLooseMedia(row.title, cur.product)) continue;
    const multi = v?.state === 'multi-sold' && Number.isSafeInteger(v.unitsSold) && v.unitsSold >= 5;
    const eligible = (v?.state === 'sold' || multi) && !v.textSupport && !v.needsComparable && !v.inferredStatus
      && v.price === (row.itemPrice ?? row.price) && !floorSaleEvidenceChanged(row, v);
    if (eligible || planning && (!v || v.state === 'search')) peers.set(id, row);
  }
  // Prefer a confirmed transaction to a quantity count or an unchecked
  // repeat. Apply the same grouping before scheduling extra original reads.
  const sources = new Set(), independent = [];
  const rank = row => row.verification?.state === 'sold' ? 0 : row.verification?.state === 'multi-sold' ? 1 : 2;
  for (const row of [...peers.values()].sort((a,b) => rank(a) - rank(b))) {
    const keys = floorHighSourceKeys(row);
    if (keys.some(key => sources.has(key))) continue;
    keys.forEach(key => sources.add(key));
    independent.push(row);
  }
  return independent;
}
function floorHighCandidate(cur) {
  if (cur.pick != null || cur.typed != null || (cur.targetedEbay?.highChecks || 0) >= 4) return null;
  const { cutoff, today } = floorSaleAgeWindow();
  for (const holder of [cur, cur.standardGame]) {
    if (!holder) continue;
    const target = holder === cur ? cur : {...holder, condition:cur.condition};
    const rows = floorSales(target);
    for (const high of rows) {
      if (!high.outlier?.pcMarket && !high.pcSupport) continue;
      if (high.pcSupport >= 3 || high.price < floorResearchMinimum(target, rows)) break;
      if (high.pcMultiUnits && high.verification.state === 'multi-sold') break;
      const peers = floorHighPeers(target, rows, high, cutoff, today, true);
      if (peers.length < 2 || !peers.includes(high)) continue;
      const sale = peers.find(s => !holder.ebayChecks?.results?.[floorSaleKey(s)]);
      if (sale) return {target, holder, key:floorSaleKey(sale), sale:{...sale, checkHighPair:true}};
    }
  }
  return null;
}
function floorEbayCandidates(cur, limit, early = false) {
  const high = limit > 0 && floorHighCandidate(cur);
  if (high) return [high];
  const copy = value => ({ ...value, ebayChecks: { ...value.ebayChecks, results: { ...value.ebayChecks?.results } } });
  const shadow = copy(cur);
  if (cur.standardGame) shadow.standardGame = copy(cur.standardGame);
  // Reconsider one price driver at a time on explicit refresh. The
  // exclusion remains on the real card until a new check actually starts.
  const retry = cur.directEbay?.retryOriginals;
  for (const [key, verdict] of retry || []) {
    if (shadow.ebayChecks.results[key] === verdict) delete shadow.ebayChecks.results[key];
  }
  const retried = cur.targetedEbay?.recheckedCards;
  const changed = floorChangedCards(cur, cur.directEbay, shadow, retried);
  const standardChanged = shadow.standardGame && floorChangedCards(
    { ...cur.standardGame, condition:cur.condition }, cur.directEbay?.standard, shadow.standardGame, retried);
  // Plan from available evidence while stock/Amazon/siblings load.
  // These provisional changes never publish a price or alter real source status.
  const initial = early ? floorUnverifiedBasis(cur) : null;
  let first = initial && !initial.waiting && !cur.standardGame && !initial.standardReference && !retry?.size && !changed.size ? initial : undefined;
  if (initial?.waiting) {
    shadow.salesLoading = false; shadow.fullLoading = false;
    if (shadow.directEbay?.loading) shadow.directEbay = { ...shadow.directEbay, loading: false };
    if (!shadow.amazon || shadow.amazon.loading) shadow.amazon = { found: false };
    // Defer lower originals until the stock response. A higher sale can
    // still overlap the lookup. Completion re-plans even if no job started.
    if (shadow.gamestopStock?.state === 'loading') shadow.gamestopStock = { state: 'unknown' };
  }
  const candidates = [], keys = new Set();
  while (candidates.length < limit) {
    const driver = floorEbayDriver(shadow, first);
    first = undefined;
    if (!driver || ['sold', 'multi-sold', 'pending'].includes(driver.sale.verification?.state)) break;
    const key = floorSaleKey(driver.sale);
    if (keys.has(key)) break;
    keys.add(key);
    // Plan past each candidate without mutating real evidence. Historical dates
    // do not prove the original page is unavailable: check it once as well.
    const checked = driver.holder.ebayChecks.results[key];
    driver.holder.ebayChecks.results[key] = { state: 'ended', confirmedUnsold: true };
    // Unreadable archives can remain historical references under the slow-sale
    // policy, but must not be retried on every render or block later candidates.
    if (driver.sale.verification?.state === 'historical' && checked?.state === 'unknown') continue;
    const stale = (driver.holder === shadow ? changed : standardChanged)?.get(key);
    if (stale) {
      if (!candidates.length) candidates.push({ ...driver, holder:driver.holder === shadow ? cur : cur.standardGame,
        key, prior:stale, changedCard:true });
      break;
    }
    if (driver.holder === shadow && retry?.has(key) && retry.get(key) === cur.ebayChecks?.results?.[key]) {
      if (!candidates.length) candidates.push({ ...driver, holder:cur, key, prior:retry.get(key) });
      break;
    }
    candidates.push({ ...driver, holder: driver.holder === shadow ? cur : cur.standardGame, key });
  }
  if (!candidates.length && limit > 0) {
    const loose = floorLoosePhotoCandidate(cur);
    if (loose) candidates.push(loose);
  }
  return candidates;
}
async function runFloorTargetedEbay(cur, progress = () => {}, cancelled = () => false,
  helper = typeof window !== 'undefined' ? window.P2WEbayHelper : null) {
  if (cur.marketWindow?.expired || floorQuickPricing(cur) || floorSwitchGsBasis(cur)) return;
  if (cur.targetedEbay?.running || cur.ebayChecks?.loading || cancelled() || cur.typed != null) return;
  const previous = cur.targetedEbay;
  // A search that returned actual rows proves the bridge can respond. Recover
  // once from a missed initial capability ping instead of latching off forever.
  // A partial/failed later page must not block checking rows already received.
  const recover = previous?.unavailable && !previous.recoveryAttempted
    && cur.directEbay?.result?.state === 'ready' && (cur.directEbay.result.sales?.length || cur.directEbay.shortSearch?.sales?.length)
    && helper?.targetedAvailable;
  if (previous?.serviceError || (previous?.unavailable && !recover)) return;
  // Reserve one slot for GameStop initially. Amazon/catalog work can keep loading
  // alongside the checks; each new source render re-evaluates the actual driver.
  const ready = () => cur.gamestopStock?.state !== 'loading';
  const next = () => {
    if (cur.targetedEbay?.attempts && !ready()) return [];
    return floorEbayCandidates(cur, cur.targetedEbay?.attempts ? 2 : 1, true);
  };
  if (!next().length) return;
  const state = cur.targetedEbay = previous || { attempts: 0, checked: new Map() };
  state.running = true;
  cur.marketWindow?.activity?.();
  if (recover) { state.recoveryAttempted = true; state.unavailable = false; }
  const stopped = () => cancelled() || cur.targetedEbay !== state || floorQuickPricing(cur);
  progress();
  try {
    if (recover) { await delay(250); if (stopped()) return; }
    if (!helper?.targetedAvailable || !await helper.targetedAvailable()) { state.unavailable = true; return; }
    while (!stopped()) {
      if (state.attempts && !ready()) break; // A later source-completion render resumes this run.
      const candidates = next();
      if (!candidates.length) break;
      state.attempts += candidates.length;
      state.checkingHigh = !!candidates[0].sale.checkHighPair;
      if (state.checkingHigh) state.highChecks = (state.highChecks || 0) + 1;
      if (candidates[0].sale.inspectCartridge) state.cartridgeChecks = (state.cartridgeChecks || 0) + 1;
      for (const { holder, key, prior, changedCard } of candidates) {
        if (changedCard) {
          (state.recheckedCards ||= new Set()).add(key);
          state.checked.delete(key);
        } else if (prior) {
          const search = cur.directEbay;
          // If two verified amounts changed, allow one runner-up only
          // when it can still set the price after the first recheck.
          // An unreadable original still gets just one fresh attempt.
          if (['sold','multi-sold'].includes(prior.state) && !search.retriedChangedPrice) {
            search.retriedChangedPrice = true;
            for (const [id, proof] of search.retryOriginals)
              if (id === key || !['sold','multi-sold'].includes(proof.state)) search.retryOriginals.delete(id);
          } else delete search.retryOriginals;
          state.checked.delete(key);
        }
        holder.ebayChecks = { ...holder.ebayChecks, results: { ...holder.ebayChecks?.results, [key]: { state: 'pending' } } };
      }
      progress();
      await Promise.allSettled(candidates.map(async ({ target, holder, sale, key, prior }) => {
        let value;
        // A source can finish while the helper is reading this item. Keep
        // the raw response for a later re-plan, never a half-reviewed sale.
        const superseded = () => holder === cur && !prior && !sale.checkHighPair
          && (sale.price < floorGs(cur.product) || sale.price < floorAmazonLowest(cur))
          && sale.price < floorResearchMinimum(cur, cur.amazon?.found && !floorGsFor(cur) ? floorSales(cur) : null);
        try {
          if (!state.checked.has(key)) {
            // Same eBay item can appear under both the variant and standard page.
            state.checked.set(key, sale.url ? Promise.resolve().then(() => floorComparisonItem(cur, helper, sale.url, false, !!prior, sale)).catch(() => null) : Promise.resolve(null));
          }
          let result = await state.checked.get(key);
          if (stopped()) return;
          if (superseded()) { delete holder.ebayChecks.results[key]; return; }
          // One delayed retry per lookup, shared across sale pairs. A repeated
          // service failure is a source outage, not evidence against the game.
          if (result?.reason === 'ebay-service-error' && !result.paused && !state.serviceRetried) {
            state.serviceRetried = true;
            await delay(1500);
            if (stopped()) return;
            if (superseded()) { delete holder.ebayChecks.results[key]; state.checked.delete(key); return; }
            state.checked.set(key, Promise.resolve().then(() => floorComparisonItem(cur, helper, sale.url, true))
              .catch(() => ({ state:'unknown', reason:'ebay-service-error' })));
            result = await state.checked.get(key);
            if (stopped()) return;
            // An error-page retry has to reach the same original. A
            // bridge failure, timeout or another item's reply cannot clear
            // the outage or schedule another automatic recovery request.
            const missingHelper = result?.reason === 'helper-disconnected' || result?.reason === 'helper-update-required';
            if (missingHelper) state.unavailable = true;
            if (!result || result.id !== key || missingHelper)
              result = { state:'unknown', reason:'ebay-service-error' };
          }
          if (result?.reason === 'ebay-service-error') {
            state.checked.delete(key);
            delete holder.ebayChecks.results[key];
            state.serviceError = true;
            return;
          }
          if (result?.reason === 'helper-disconnected' || result?.reason === 'helper-update-required') {
            // Leave this candidate available for the bounded recovery pass.
            // Do not reuse a failed connection as a cached item verdict.
            state.checked.delete(key);
            delete holder.ebayChecks.results[key];
            state.unavailable = true;
            return;
          }
          const hidden = () => {
            if (stopped()) return true;
            if (!floorNewOfferEvidence(cur, sale)) return false;
            // Leave the offer on its exact search transaction. Never store
            // a permanent negative verdict indexed only by a reusable ID.
            state.checked.delete(key);
            if (holder.ebayChecks.results[key]?.state === 'pending') delete holder.ebayChecks.results[key];
            return true;
          };
          if (hidden()) return;
          value = await reviewFloorEbaySale(cur, target, sale, result, () => stopped() || superseded(), cur.marketWindow?.ebayController?.signal);
          if (hidden()) return;
          if (!stopped() && !superseded()) {
            floorRememberOriginal(sale, result);
            floorStageComparisonOriginal(cur, holder, sale, result, value);
          }
          if (!stopped() && value.state === 'unknown' && superseded()) { delete holder.ebayChecks.results[key]; return; }
          if (floorUnreadableOriginal(result))
            value = { ...value, retryUnreadable:true, recentlyUnreadable:!!result.recentlyUnreadable };
        } catch (_) { value = { state: 'unknown' }; }
        finally {
          if (prior && cur.targetedEbay === state && (!value || stopped())
            && (!holder.ebayChecks.results[key] || holder.ebayChecks.results[key].state === 'pending'))
            holder.ebayChecks.results[key] = prior;
        }
        if (stopped()) return;
        // Unknown is not proof of an ended sale. Keep its honest label and review
        // note, but do not let it block the search or set the automatic baseline.
        holder.ebayChecks.results[key] = value.state === 'unknown' ? { ...value, price: sale.price, skipped: true } : value;
        progress();
      }));
      if (state.unavailable || state.serviceError) break;
      // Re-plan after every pair. Verified drivers and other market sources stop
      // the search; excluded IDs cannot be scheduled again on subsequent renders.
      // Cached helper results can resolve immediately. Give clicks, scrolling and
      // painting a turn instead of draining every sale in one microtask chain.
      await delay(0);
    }
  } catch (_) { state.unavailable = true; } finally {
    state.running = false;
    // Typing a price cancels scheduling; returning to automatic must not leave
    // abandoned pending rows blocking the next run. Condition changes own new state.
    if (stopped() && cur.targetedEbay === state) {
      for (const holder of [cur, cur.standardGame]) {
        for (const [key, value] of Object.entries(holder?.ebayChecks?.results || {})) {
          if (value.state === 'pending') delete holder.ebayChecks.results[key];
        }
      }
    }
    if (!stopped()) progress();
  }
}

// Reviewed US product links missing from PriceCharting. Verify stock and
// title as usual. A link alone never supplies a price or minimum.
function floorStockLink(product, url) {
  if (url) return url;
  const release = floorGbaRelease(product);
  if (release) return release.stock;
  if (norm(product['console-name']) === 'gameboy advance'
      && /^yoshi['’]s island: super mario advance 3$/i.test(product['product-name']))
    return 'https://www.gamestop.com/video-games/retro-gaming/products/yoshis-island-super-mario-advance-3---game-boy-advance/122885.html';
  return null;
}
async function fetchFloorGameStopStock(product, url, request = (route, params) => api(route, { params })) {
  if (!url) return { state: 'unknown' };
  try {
    const browserStock = typeof window !== 'undefined' && window.P2WGameStopHelper ? await window.P2WGameStopHelper.check(url) : null;
    let stock = browserStock;
    if (!['in', 'out'].includes(stock?.state)) {
      const serverStock = await request('gamestop/stock', { url });
      stock = ['in', 'out'].includes(serverStock?.state) ? serverStock : browserStock || serverStock;
    }
    return ['in', 'out'].includes(stock?.state) && (!stock.title || floorListingMismatch(stock.title, product))
      ? { state: 'unknown', title: stock.title, mismatch: !!stock.title, reason: 'GameStop product title did not match. Open the listing to verify.' } : stock;
  } catch (_) { return { state: 'unknown' }; }
}

async function loadFloorGameStopStock(cur) {
  if (floorQuickPricing(cur) && !floorLooseSwitch(cur)) return;
  if (!cur.gamestopUrl) return;
  if (cur.marketWindow?.expired && !floorQuickPricing(cur)) return;
  cur.marketWindow?.activity?.();
  const loading = cur.gamestopStock = { state: 'loading' };
  const stock = await fetchFloorGameStopStock(cur.product, cur.gamestopUrl, (route, params) => {
    if (cur.gamestopStock !== loading || floorCur !== cur) return null;
    cur.marketWindow?.activity?.();
    return api(route, { params, signal:AbortSignal.timeout(25000) });
  });
  if (cur.gamestopStock !== loading) return;
  cur.gamestopStock = stock;
  if (floorCur === cur) renderFloorPricer();
}

function floorGameStopStock(cur) {
  const stock = cur.gamestopStock || {};
  const labels = { in: 'In stock online', out: 'Out of stock online', loading: 'Checking stock…' };
  const label = labels[stock.state] || 'Check stock';
  const checked = stock.checkedAt ? ` Checked ${new Date(stock.checkedAt * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.` : '';
  const title = (stock.reason || 'Open the matching GameStop listing to check pre-owned online stock. Local store stock may differ.') + checked;
  return `<span class="floor-gs-stock" title="${esc(title)}">· ${esc(label)}</span>`;
}

// The condition's sales, highest first, each with its index into that list.
function floorSales(cur = floorCur, previewMatches = false) {
  cur = floorConditionCur(cur);
  const name = cur.product?.['product-name'] || '';
  const rhythm = rhythmKind(name);
  const cap = rhythmDiscSaleCap(cur);
  const pool = floorToyFamily(cur.product) ? Object.entries(cur.sales || {}).flatMap(([condition, rows]) =>
    rows.filter((s) => floorFigureSaleCondition(s, condition) === cur.condition)) : floorCatalogConditionRows(cur.sales, cur.condition, cur.product);
  const unique = floorMergedSales(cur, floorToyFamily(cur.product) ? [...new Map(pool.map((s) => [floorSaleKey(s), s])).values()] : pool);
  const photoLimit = floorPhotoBudgetHit(cur);
  const { today, cutoff } = floorSaleAgeWindow();
  const sales = unique.map((s, i) => {
    const titleIssue = floorSaleListingMismatch(s, cur.product);
    const proof = cur.ebayChecks?.results?.[floorSaleKey(s)];
    const looseIssue = floorLooseConditionMismatch(s.title, cur.condition, cur.product);
    const loosePhoto = looseIssue === 'Loose condition unconfirmed — review' && proof?.looseCartridge
      && proof.photoMatched && proof.state === 'sold' && proof.saleCard?.direct && s.directEbay
      && s.searchVerification?.state === 'search' && proof.price === s.itemPrice
      && !floorSaleEvidenceChanged(s, proof) && floorLoosePhotoTitle(s.title, cur.product);
    const aiTitleMatch = floorAiTitleMatch(cur, s, false, titleIssue);
    const reconsider = aiTitleMatch || previewMatches && FLOOR_AI_AMBIGUOUS.has(titleIssue);
    let mismatch = floorSaleDateProblem(s.date, today)
      || (reconsider ? floorSaleListingMismatch(s, cur.product, s.title, true) : titleIssue) || (!loosePhoto && looseIssue)
      || (s.conditionUnknown && !loosePhoto ? 'Packaging/condition unconfirmed — review' : null) || floorAiMismatch(cur, s, false);
    const odd = !mismatch && floorOdd(s, cur.condition, rhythm, cur.product);
    // Explain conflicting evidence without treating a used search grade
    // as proof that an advertised new copy is open.
    if (odd && s.directEbay && cur.condition !== 'new' && floorEbayUsedCondition(s.conditionText)
      && !floorToyFamily(cur.product) && !floorIsHardware(cur.product)
      && !/\bnew\b/i.test(cur.product['product-name']) && /^new\b/i.test(s.title.trim())
      && !floorOdd({...s,title:s.title.trim().replace(/^new\b/i,'').trim()},cur.condition,rhythm,cur.product))
      mismatch = 'Condition conflict — listed as used but advertised as new';
    const invalid = !!mismatch || odd || s.price > cap
      || (!floorConsoleProduct(cur.product) && HOME_CONSOLE_RE.test(s.title));
    let checked = cur.ebayChecks?.results[floorSaleKey(s)];
    // Research must not revive the same ended or hidden-price transaction
    // after an unavailable reread. A quick check never confirms a full sale.
    const terminal = cur.condition === 'loose' && cur.quickLooseEvidence?.get(floorQuickLooseKey(s))?.terminal;
    if (terminal) checked = { state: terminal };
    // A saved pre-policy location rejection needs a fresh sold/price check,
    // not automatic promotion to a verified sale.
    if (checked?.state === 'location' && floorAllowsOverseasSellers(cur.product)) checked = { ...checked, state: 'unknown' };
    // A direct card can replace a catalog row while the item check is in
    // flight. Only reconsider known price/count gaps with a matching sold
    // card. Run the normal checks again using the saved original response.
    if (s.directEbay && s.searchVerification?.state === 'search'
      && Number.isSafeInteger(checked?.awaitingSearchPrice) && checked.awaitingSearchPrice === s.itemPrice) checked = null;
    // A verified ID cannot verify another price. A hidden offer in either
    // source remains hidden. Shipping alone does not change the item price.
    let verification = !invalid ? checked || s.searchVerification : null;
    if (!invalid && s.searchVerification?.state === 'offer' && !floorEbayExcluded(checked)) verification = s.searchVerification;
    else if (!invalid && ['sold','multi-sold'].includes(checked?.state)) {
      // A different sale must not inherit the previous location or AI note.
      if (Number.isSafeInteger(checked.price) && checked.price !== (s.itemPrice ?? s.price)) checked = { state:'price' };
      else if (floorSaleEvidenceChanged(s, checked)) checked = { state: 'changed' };
      verification = checked;
    }
    if (!invalid && photoLimit && (!checked || checked.state === 'unknown')) verification = { state:'photo-deferred' };
    // A timed-out item check must not promote the next unchecked search
    // card. Keep confirmed sales and their ordinary review/price rules.
    if (!invalid && (cur.targetedEbay?.serviceError || cur.targetedEbay?.timedOut || cur.directEbay?.timedOut)
      && (!verification || ['search', 'unknown', 'pending'].includes(verification.state)))
      verification = { state: cur.targetedEbay?.serviceError ? 'service-error' : 'timeout', skipped: true };
    // Age cannot override an observed Ended result. Only untested/unreadable
    // history can remain a provisional reference; pending checks retain their
    // state so concurrent renders cannot schedule the same listing twice.
    const historicalCandidate = !invalid && !s.directEbay && floorOutsideEbayWindow(s)
      && !verification?.confirmedUnsold && (!verification || verification.state === 'unknown');
    if (historicalCandidate) verification = { state: 'historical', previousState: verification?.state, previouslyExcluded: floorEbayExcluded(verification) };
    // "Not specified" on the original must not erase an explicit location
    // from search. Only an identified original location can override it.
    const origin = checked?.locationSource === 'ebay-located-in' && floorSaleLocation(checked) !== 'unknown';
    return { ...s, ...(origin ? { sellerCountry: checked.sellerCountry, locationSource: checked.locationSource } : {}),
      i, mismatch, aiTitleMatch, titlePhoto:floorTitlePhoto(cur, s, false), verification, historicalCandidate,
      unrelatedSuggestion: !!s.directEbay && mismatch === titleIssue && floorUnrelatedSuggestion(s.title, cur.product, mismatch),
      odd: invalid || floorEbayExcluded(verification) };
  }).sort((a, b) => b.price - a.price);
  // Keep price plus shipping, including Canadian postage; filter explicit
  // overseas origin instead of using the delivery amount as a proxy.
  for (const sale of sales) {
    if (!floorAllowsOverseasSellers(cur.product) && !sale.odd && floorSaleLocation(sale) === 'outside-north-america') {
      sale.exclusion = 'Seller outside North America'; sale.odd = true;
    }
  }
  // Text alone needs a second original transaction for this same product
  // and condition. Never chain text fallbacks, use unchecked cards, or
  // transfer proof to a changed item price. Compare totals with known shipping.
  const pcMarket = Number(cur.product?.[PC_FIELDS.market[cur.condition]]);
  const specificPricing = !!floorPricingRule(name, cur.product?.['console-name']);
  const pcLimit = !specificPricing && !floorToyFamily(cur.product) && Number.isFinite(pcMarket) && pcMarket > 0
    ? pcMarket * FLOOR_SALE_PC_LIMIT_RATIO + FLOOR_PRICE_CUTOFF_BUFFER : Infinity;
  for (const row of sales) {
    const v = row.verification;
    if (!v?.needsComparable || v.state !== 'photo-unclear' || row.mismatch
      || v.price !== (row.itemPrice ?? row.price) || floorSaleEvidenceChanged(row, v)
      || row.searchVerification?.state === 'offer' || !(row.date >= cutoff && row.date <= today)
      || (!floorAllowsOverseasSellers(cur.product) && floorSaleLocation(row) === 'outside-north-america')) continue;
    // Compare to the higher delivered amount, so the threshold is symmetric.
    const peer = sales.find(other => !other.odd && other.price <= pcLimit && other.verification?.state === 'sold'
      && !other.verification.textSupport && other.verification.price === (other.itemPrice ?? other.price)
      && other.date >= cutoff && other.date <= today && floorSaleKey(other) !== floorSaleKey(row)
      && Math.min(other.price, row.price) * 5 >= Math.max(other.price, row.price) * 4);
    if (peer) {
      row.odd = false;
      row.verification = { ...v, state:'sold', textSupport:'sale',
        aiNote:'No original photos \u00b7 AI matched title, corroborated by ' + money(peer.price) + ' verified sale \u00b7 review' };
    }
  }
  // This reference guard does not require a large sample. Use the selected
  // product/condition's market value, never retail estimates or another edition.
  // Specific configured rules (including explicit 0% exceptions) outrank
  // generic price-only exclusions. Invalid listing evidence still stays out.
  // Toys-to-life retain their specific common-average / uncommon-high-sale policy.
  if (Number.isFinite(pcLimit)) {
    const sourceCounts = new Map();
    for (const row of sales) {
      if (row.odd || row.price <= pcLimit) continue;
      for (const key of floorHighSourceKeys(row)) sourceCounts.set(key, (sourceCounts.get(key) || 0) + 1);
    }
    for (const sale of sales) {
      if (!sale.odd && Number.isFinite(sale.price) && sale.price > pcLimit) {
        sale.repeatedHigh = floorHighSourceKeys(sale).some(key => sourceCounts.get(key) > 1);
        const peers = floorHighPeers(cur, sales, sale, cutoff, today);
        const confirmed = peers.filter(p => p.verification.state === 'sold');
        if (confirmed.length && peers.length >= 2 && peers.includes(sale)) {
          const multi = peers.find(p => p.verification.state === 'multi-sold');
          for (const peer of peers) {
            if (peer.price <= pcLimit) continue;
            // A quantity count is one supporting listing, never multiple
            // verified prices. Prefer independent originals when available.
            if (peer.verification.state === 'sold' && confirmed.length >= 2) {
              peer.pcSupport = Math.max(peer.pcSupport || 0, confirmed.length);
              delete peer.pcMultiUnits;
            } else if (!peer.pcSupport) {
              peer.pcSupport = 2;
              peer.pcMultiUnits = (peer.verification.state === 'multi-sold' ? peer : multi).verification.unitsSold;
            }
            delete peer.outlier;
          }
        } else if (!sale.pcSupport) sale.outlier = { pcMarket, pcLimit };
      }
    }
  }
  const dated = sales.filter(s => !s.odd && !s.outlier && s.date);
  // Count PriceCharting's dated matching history without claiming eBay verified it.
  const recentCount = new Set(dated.filter(s => s.date >= cutoff && s.date <= today).map(floorSaleKey)).size;
  const sparse = recentCount < FLOOR_RECENT_SALE_MIN;
  const searchUnfinished = floorHistoryIncomplete(cur);
  for (const sale of sales.filter(s => s.historicalCandidate && !s.odd && !s.outlier)) {
    const needsSlowException = sale.date < cutoff || sale.verification.previouslyExcluded;
    sale.historicalInfo = { retained: !needsSlowException || sparse && !searchUnfinished,
      pending: needsSlowException && sparse && searchUnfinished, recentCount, slowSeller: needsSlowException };
    if (sale.date < cutoff) sale.ageInfo = { old: true, ...sale.historicalInfo };
    if (!sale.historicalInfo.retained) {
      sale.odd = true;
      sale.exclusion = sale.date < cutoff
        ? (sale.historicalInfo.pending ? 'Older than six months — recent-sales check incomplete' : 'Older than six months')
        : (sale.historicalInfo.pending ? 'Historical sale — recent-sales check incomplete' : 'Historical sale — enough recent evidence');
    }
  }
  for (const sale of dated.filter(s => !s.odd && s.date < cutoff)) {
    const pending = sparse && searchUnfinished;
    sale.ageInfo = { old: true, recentCount, retained: sparse && !pending, pending };
    if (!sale.ageInfo.retained) {
      sale.exclusion = pending ? 'Older than six months — recent-sales check incomplete' : 'Older than six months';
      sale.odd = true;
    }
  }
  const normal = sales.filter((s) => !s.odd && !s.outlier && Number.isFinite(s.price) && s.price > 0);
  const relaxedToys = ['skylanders', 'infinity'].includes(floorToyFamily(cur.product));
  if (!specificPricing && normal.length >= FLOOR_SALE_OUTLIER_MIN) {
    const [top, next] = normal;
    const ratio = relaxedToys ? FLOOR_TOY_OUTLIER_RATIO : FLOOR_SALE_OUTLIER_RATIO;
    const gap = relaxedToys ? FLOOR_TOY_OUTLIER_GAP : FLOOR_SALE_OUTLIER_GAP;
    const isolatedGap = relaxedToys ? top.price >= next.price * ratio && top.price - next.price >= gap
      : top.price > Math.max(next.price * ratio, next.price + gap) + FLOOR_PRICE_CUTOFF_BUFFER;
    if (isolatedGap) {
      top.outlier = { nextPrice: next.price, lowerCount: normal.length - 1 };
    }
    // One fixed median of the eligible, selected-condition sample: never
    // repeatedly remove high prices and recalculate against a cheaper sample.
    const middle = Math.floor(normal.length / 2);
    const median = normal.length % 2 ? normal[middle].price
      : (normal[middle - 1].price + normal[middle].price) / 2;
    for (let count = Math.min(FLOOR_SALE_CLUSTER_MAX, Math.floor((normal.length - 1) / 2)); count >= 2; count--) {
      if (normal.length - count < 3) continue;
      const lowest = normal[count - 1].price, below = normal[count].price;
      const threshold = Math.max(median * FLOOR_SALE_CLUSTER_MEDIAN_RATIO, below * ratio, below + gap);
      if (relaxedToys ? lowest < threshold : lowest <= threshold + FLOOR_PRICE_CUTOFF_BUFFER) continue;
      for (const sale of normal.slice(0, count)) {
        if (sale.pcSupport) continue;
        sale.outlier = { nextPrice: below, lowerCount: normal.length - count, median, groupCount: count };
      }
      break;
    }
  }
  // Evidence from this listing can confirm the sale, but only another
  // eligible transaction can close the price gap on the next calculation.
  return sales;
}

// A sale of another edition filed under this game: PriceCharting lists those separately, but sellers' sales land on
// the plain game too (The Last Guardian, PS4, CIB, Oct 2026: its top two sales were the Steelbook Edition at
// $40 / $39.60; the game sells for ~$20). Odd when the title names an edition that this product's name doesn't.
const EDITION_RES = [/\bsteel[ -]?book\b/i, /(?<!\bnot )\b(goty|goy|g\.o\.t\.y\.?|game of (?:the )?year)\b/i, /\bcollector'?s\b/i, /\blimited edition\b/i,
  /\bdeluxe\b/i, /\bpremium( online)? edition\b/i, /\bspecial edition\b/i, /\blaunch edition\b/i, /\bday one\b/i, /\bgold edition\b/i,
  /\bultimate edition\b/i, /\blegendary edition\b/i, /\banniversary edition\b/i, /\bsignature edition\b/i, /\bcomplete edition\b/i,
  /\bdefinitive edition\b/i, /\b(?:greatest|playstation) hits\b/i, /\bplayer'?s choice\b/i, NINTENDO_SELECTS_EDITION,
  /\bplatinum hits\b/i, /\bplatinum[ -]*family[ -]*hits\b/i, /\bbonus content\b/i, /\bnot for resale\b/i,
  /\b(?:collector'?s|limited|special|deluxe|gold|ultimate) (?:edition|version)\b/i];
const otherEdition = (title, name) => EDITION_RES.some((re) => re.test(title || '') && !re.test(name));
// Named content packs are edition evidence even after platform/year/"with"
// wording. Do not treat ordinary pack-in paper or packaging as an edition.
function floorNamedContentPackMismatch(title, product) {
  if (floorToyFamily(product) || floorIsHardware(product)) return null;
  const name = product?.['product-name'] || '';
  const selectedWords = new Set(norm(floorIdentityPlatformTitle(name)).split(' '));
  const text = norm(floorIdentityPlatformTitle(title));
  // An expansion sold on its own cannot price the base game. Missing
  // DLC, a bonus code or a requirement to use a peripheral isn't that.
  if (!/\b(?:dlc|expansion|add on|downloadable content)\b/.test(norm(name))) {
    const advertised = text.replace(/\b(?:no|without|missing|not|excludes?|includes?|with|bonus) (?:the |a )?(?:stand ?alone )?(?:dlc|expansion|add on|downloadable content)\b/g, ' ');
    if (/\b(?:stand ?alone (?:expansion|dlc|add on)|(?:dlc|downloadable content|expansion|add on)(?: dis[ck]| code| pass)? only(?! available| compatible| works| valid| playable| included| for))\b/.test(advertised))
      return 'Standalone expansion or extra content only';
  }
  for (const match of text.matchAll(/\b((?:[a-z0-9]+ ){1,6})packs?\b(?! in\b| of\b)/g)) {
    const qualifiers = match[1].trim().split(' ').filter(word => !selectedWords.has(word)
      && !FLOOR_TITLE_DETAILS.test(word)
      && !/^(?:the|a|an|and|plus|comes|include|included|its|it|one|360|series|s|x|slipcover|packaging|retail|paper|safety)$/.test(word));
    if (qualifiers.length) return 'Different named content pack';
  }
  return null;
}
// A barcode or PriceCharting category is not enough: inspect the actual listing title too.
// Language words need variant context so "French Revolution" is not mistaken for French packaging.
const FLOOR_LANGUAGES = [
  ['French', 'french|francais|francaise|francophone|fr|fra|fre'], ['Spanish', 'spanish|espanol|espanola|espagnol|castellano|es|esp|spa'],
  ['German', 'german|deutsch|deutsche|de|ger|deu'], ['Italian', 'italian|italiano|italiana|it|ita'],
  ['Japanese', 'japanese|japonais|japones|jp|jpn'], ['Chinese', 'chinese|mandarin|cantonese|chn|zho'],
  ['Korean', 'korean|koreano'], ['Portuguese', 'portuguese|portugues|portuguesa'],
  ['Russian', 'russian'], ['Dutch', 'dutch|nederlands'], ['Polish', 'polish|polski'], ['Arabic', 'arabic'],
  ['English', 'english|anglais|ingles|en'],
];
// PriceCharting also files some English-language Asian releases under an
// unqualified system. Match the exact record, never a franchise or seller.
// Bandai Namco Asia: Genesis (2021-03-25), Super Robot Wars T (2019-03-20).
const FLOOR_ASIAN_ENGLISH_RECORDS = new Map([
  ['11456835', ['Nintendo Switch', 'SD Gundam G Generation Genesis']],
  ['3216007', ['Nintendo Switch', 'Super Robot Wars T']],
  ['4200272', ['Playstation 4', 'Super Robot Wars T']],
]);
function floorAsianEnglishRecord(product) {
  const record = FLOOR_ASIAN_ENGLISH_RECORDS.get(String(product?.id));
  return !!record && norm(product['console-name']) === norm(record[0]) && norm(product['product-name']) === norm(record[1]);
}
function floorReviewPlatform(product) {
  const platform = product['console-name'];
  return floorAsianEnglishRecord(product) ? 'Asian English ' + platform : platform;
}
// Only full language names in an explicit subtitle list. A slash between
// two games, or a packaging label like "Korean Version", is still evidence.
const FLOOR_OTHER_LANGUAGES = FLOOR_LANGUAGES.map(([name]) => name).filter(name => name !== 'English').join('|');
const FLOOR_SUB_LANGUAGE = '(?:English|' + FLOOR_OTHER_LANGUAGES + ')';
const FLOOR_SUB_LIST = new RegExp(String.raw`\b${FLOOR_SUB_LANGUAGE}(?:\s*(?:[/&,]|\band\b)\s*${FLOOR_SUB_LANGUAGE})+\s+(?:subtitles?|subs)\b`, 'gi');
const FLOOR_ASIA_ENGLISH = /\b(?:asian?[\s/-]+english|english[\s/-]+asian?)\b/gi;
const FLOOR_NON_ENGLISH_ONLY = new RegExp(String.raw`\b(?:${FLOOR_OTHER_LANGUAGES})(?:\s+(?:text|subtitles?|subs))?[ -]+only\b`, 'i');
function floorListingLanguages(title) {
  const text = norm(title);
  return FLOOR_LANGUAGES.filter(([, words]) => {
    const long = words.split('|').filter((w) => w.length > 2).join('|');
    if (new RegExp(`\\b(?:${long}) (?:games?|carts?|cartridges?|discs?|disks?|copies|copy)\\b`, 'i').test(text)) return true;
    // A platform followed by a language is a packaging label even when more
    // seller wording follows ("PlayStation 4 ITALIAN - FIRST PRINT"). Codes
    // remain contextual; ordinary title words and historical settings aren't languages.
    const platformLabel = `(?:ps[1-5]|playstation [1-5]|psp|vita|xbox(?: 360| one| series [sx])?|switch(?: 2)?|wii(?: u)?|3ds|nds|gba|gameboy advance|game boy advance|gamecube|n64|snes|nes|genesis|mega drive|saturn|dreamcast)`;
    return new RegExp(`\\b(?:${platformLabel}) (?:${long})\\b|\\b(?:${words}) (?:ver|version|edition|language|import|release|packaging|cover|cib|complete|sealed|first print|text|audio|subtitles)\\b|\\b(?:version|edition|edicion|language|langue|idioma|sprache|lingua) (?:in |en )?(?:${words})\\b|\\b(?:${long})$|\\b(?:${long}) (?:(?:sony|nintendo|microsoft) )?(?:ps[1-5]|playstation [1-5]|switch|xbox)\\b`, 'i').test(text)
      || new RegExp(`[\\[(][^\\])]*\\b(?:${words})\\b[^\\])]*[\\])]|(?:^|[-:|])\\s*(?:${long})\\s*(?:$|[-:|])`, 'i').test(String(title || '').normalize('NFD').replace(/[\u0300-\u036f]/g, ''));
  }).map(([language]) => language);
}
// A region-free game can still be packaged for a different market.
// Keep release labels distinct from supported languages and shipping text.
const FLOOR_PACKAGING_MARKET = /\b(?:MSE|(?:UAE|Middle East(?:ern)?|Latin America(?:n)?|LATAM|LTA)\s+(?:ver(?:sion)?|edition|release|packaging|copy|variant|import))\b/gi;
const FLOOR_REGIONS = [
  ['MSE', /\bmse\b/],
  ['Middle East', /\b(?:uae|middle east(?:ern)?) (?:ver(?:sion)?|edition|release|packaging|copy|variant|import)\b/],
  ['Latin America', /\b(?:latin america(?:n)?|latam) (?:ver(?:sion)?|edition|release|packaging|copy|variant|import)\b/],
  ['LTA', /\blta (?:ver(?:sion)?|edition|release|packaging|copy|variant|import)\b/],
  ['Japan', /\b(?:ntsc ?j|japan|jp|jpn|cero [abcdz]|japanese (?:ver(?:sion)?|edition|release|format|packaging|import|games?|carts?|cartridges?|discs?|disks?|copies|copy))\b/],
  ['Europe', /\b(?:pal|pegi|usk|europe|european|uk import|uk version|uk edition|uk release|uk pal|uk$|eu version|eu edition|eu release|eur|australian version|australian edition|australian release|aus pal)\b/],
  ['Asia', /\b(?:asia|asian|hong kong|korea|china|taiwan)\b/],
  ['North America', /\b(?:ntsc u|ntsc uc|usa|us version|us edition|north america|north american|esrb)\b/],
];
// Import games can use sellers worldwide, but the copy's region/language must
// still match. This exception belongs to our selected inventory, not a seller.
function floorAllowsOverseasSellers(product) {
  if (!product || floorIsHardware(product) || floorToyFamily(product)) return false;
  const name = product['product-name'] || '', system = product['console-name'] || '';
  const expected = norm(`${name} ${system}`);
  return FLOOR_REGIONS.some(([region, re]) => region !== 'North America' && re.test(expected))
    // A title can contain the word "Import" without being an import release.
    || /\bimport(?:ed)?\b/.test(norm(system))
    || /\bimport(?:ed)?(?: (?:edition|version|release|copy))?$/.test(norm(name))
    || /[\[(]\s*import(?:ed)?\b/i.test(name)
    || [...floorListingLanguages(name), ...floorListingLanguages(system)].some(language => language !== 'English');
}
// A negated region must never become positive "US Version" evidence.
// Limit this to release labels, not seller locations or account restrictions.
const FLOOR_NON_US_RELEASE = /\b(?:(?:non[ \u2010-\u2015-]*|not\s+(?:(?:a|an|the)\s+)?)(?:U\.?S\.?A?\.?|north america(?:n)?)|international)\s+(?:versions?|editions?|releases?|formats?|copies|copy|packaging|variants?)\b/gi;
function floorRegionMismatch(title, product, sourceConsole = '') {
  const name = product?.['product-name'] || '';
  const expected = `${name} ${product?.['console-name'] || ''}`;
  const wanted = FLOOR_REGIONS.filter(([, re]) => re.test(norm(expected))).map(([region]) => region);
  let releaseTitle = String(title || '').replace(FLOOR_NON_US_RELEASE, ' import ');
  if (wanted.includes('Japan')) {
    if (/\b(?:not (?:a |the )?|non[ -]?)(?:japan(?:ese)?|jpn?|ntsc[ -]?j)\b/i.test(releaseTitle))
      return 'Different region/import variant';
    // A shipping origin or language option cannot identify Japanese packaging.
    releaseTitle = releaseTitle.replace(/\b(?:ships?|shipping|shipped|sent|made|located|seller)\s+(?:from|in)\s+(?:japan|jpn?)\b/gi, ' ')
      .replace(/\bjpn?\s+(?:audio|voice|subtitles?|subs|language|text)\b/gi, ' ');
  }
  const listed = FLOOR_REGIONS.filter(([, re]) => re.test(norm(releaseTitle))).map(([region]) => region);
  const catalog = FLOOR_REGIONS.filter(([, re]) => re.test(norm(sourceConsole))).map(([region]) => region);
  const languages = floorListingLanguages(title);
  // Unmarked listings still follow the ordinary catalog path. An explicit
  // market must agree with the known release and identify its English copy.
  const asianEnglish = floorAsianEnglishRecord(product);
  if (asianEnglish && listed.length) {
    if (!languages.includes('English')) return 'Listing does not confirm the selected language variant';
    wanted.push('Asia');
  }
  const wantedLanguages = [...new Set([...floorListingLanguages(name), ...floorListingLanguages(product?.['console-name'])])];
  if ((wantedLanguages.includes('English') || !wantedLanguages.length && (!wanted.length || asianEnglish))
    && (/\b(?:no|not|without|non)[ -]+english\b|\benglish (?:not (?:supported|included)|unavailable)\b/i.test(title)
      || FLOOR_NON_ENGLISH_ONLY.test(title))) return 'English language unavailable';
  const palLanguages = ['English', 'French', 'Spanish', 'German', 'Italian', 'Portuguese', 'Dutch', 'Polish'];
  const unexpected = languages.find(l => !wantedLanguages.includes(l)
    && !(l === 'English' && !wantedLanguages.length)
    && !(l === 'Japanese' && wanted.includes('Japan') && !wantedLanguages.length)
    && !(wanted.includes('Europe') && !wantedLanguages.length && palLanguages.includes(l)));
  if (unexpected) return `${unexpected} language/packaging variant`;
  if (wantedLanguages.some(l => !languages.includes(l))) return 'Listing does not confirm the selected language variant';
  if (listed.some(region => !(wanted.length ? wanted : ['North America']).includes(region))) return 'Different region/import variant';
  // Explicit conflicts always win. A matching catalog region only fills an
  // omitted region; never inherit it from an unrelated or direct-search row.
  if (wanted.length && !listed.some(region => wanted.includes(region))
    && !catalog.some(region => wanted.includes(region))) return 'Listing does not confirm the selected region variant';
  if (/\bimport(?:ed)?\b/i.test(releaseTitle) && !/\bimport(?:ed)?\b/i.test(expected)
    && !expected.match(FLOOR_NON_US_RELEASE) && (!wanted.length || wanted.includes('North America'))) return 'Import variant needs review';
  return null;
}
const FLOOR_EXTRA_ITEMS = ['figurines?|figures?|statues?', 'sound[ -]?tracks?|music cds?', 'art ?books?', 'steel ?books?',
  'bonus discs?', 'demo discs?', 'strategy guides?|walkthrough guides?', 'amiibo', 'controllers?', 'memory cards?', '(?:light )?guns?|guncons?', 'sensors?', 'another game|extra games?'];
// Ordinary box contents are not a seller-added bundle. Remove only the connector
// and the named paper/packaging item when testing bundle wording; leave every
// other extra, edition, region, condition and price-outlier check in place.
const FLOOR_PACK_IN = String.raw`(?:(?:original|included|pack[ -]?in|factory|fold[ -]?out)\s+)*(?:(?:registration|reg\.?|warranty)\s+cards?|registration|reg|instructions?(?:\s+(?:manuals?|booklets?))?|manuals?|(?:instruction|warranty)\s+booklets?|(?:paper|advertising|safety|warranty)\s+inserts?|inserts?|posters?|maps?|foam(?:\s+(?:inserts?|blocks?))?)\b`;
const FLOOR_GAME_CONTENTS = String.raw`(?:(?:original|included|factory)\s+)*(?:(?:jewel\s+|game\s+)?cases?|box(?:es)?|packaging|(?:game\s+)?(?:discs?|disks?|cartridges?|carts?))\b`;
function floorBundleTitle(title, gameContents = false) {
  // In a complete game listing, a trailing "+ Mint Disc" grades the included disc.
  // Leave other separators intact so a second game or bonus disc still counts.
  if (gameContents && /\b(?:cib|complete)\b/i.test(title))
    title = title.replace(/\+\s*(?=(?:near[ -]+)?(?:mint|pristine|immaculate)\s+dis[ck]s?[!.\s]*$)/i, ' ');
  const contents = gameContents ? `${FLOOR_PACK_IN}|${FLOOR_GAME_CONTENTS}` : FLOOR_PACK_IN;
  return String(title || '').replace(new RegExp(`(?:\\bwith\\b|\\bw/|\\+|\\bplus\\b|\\binclud(?:es?|ing)\\b|\\band\\b|&)\\s*(?:the\\s+|a\\s+|an\\s+)?(?:${contents})`, 'gi'), ' ');
}
// A matching special edition can contain more than the standard box contents.
// Remove only named, plausible pack-ins joined to the game; preserve explicit
// seller-added extras, standalone parts and unrelated games/accessories.
function floorEditionContentsTitle(title, product) {
  const name = product?.['product-name'] || '';
  if (floorLunarCollectorProduct(product)) {
    // These are factory contents of this particular release. Keep standalone,
    // missing and seller-added items for the ordinary exclusion checks.
    title = String(title || '').replace(/\b(?:(?:lucia|original|included|official|cardboard|character)\s+)*(?:pendants?|standees?|figurines?|soundtracks?|omake|OST|Sndtk)\b/gi,
      (match, offset, text) => /\b(?:no|missing|without|extra|additional|spare|custom)\s*$/i.test(text.slice(0, offset)) || /^\s*(?:only|not included|missing)\b/i.test(text.slice(offset + match.length)) ? match : ' ')
      .replace(/\b(?:4|5)[ -]discs?\b/gi, ' ')
      .replace(/\bbig box\b/gi, 'box');
  }
  // Deluxe and Ultimate are often just part of the base game's title.
  // A bare adjective does not establish factory extras like a steelbook.
  if (floorToyFamily(product) || floorIsHardware(product)
    || !FLOOR_GAME_SET_LABELS.some(label => label.test(name))
      && !/\b(?:collector'?s|limited|special|(?:deluxe|ultimate) edition|premium|legendary|anniversary|signature|launch|day one|bonus content)\b|\[[^\]]*\b(?:edition|collection|deluxe|ultimate)\b[^\]]*\]/i.test(name)) return title;
  const item = String.raw`(?:posters?|maps?|art[ -]?books?|art[ -]?cards?|post[ -]?cards?|lithographs?|sound[ -]?tracks?(?:\s+(?:cds?|discs?))?|music cds?|steel[ -]?books?(?:\s+cases?)?|figurines?|figures?|statues?|pins?|patches|key[ -]?chains?|bonus discs?)\b`;
  const modifier = String.raw`(?:(?:original|official|included|pack[ -]?in|factory|bonus|exclusive|collectible|limited|mini|fold[ -]?out)\s+)*`;
  let contentsTitle = String(title || '').replace(new RegExp(`(?:\\bwith\\b|\\bw/|\\+|\\bplus\\b|\\binclud(?:es?|ing)\\b|\\band\\b|&)\\s*(?:(?:the|a|an)\\s+)?${modifier}${item}(?!\\s+(?:(?:cds?|discs?|cases?)\\s+)?(?:only|edition|of|from|for)\\b)`, 'gi'), ' ');
  // Sellers also put "Steelbook" directly beside the edition, without "with".
  // Keep it when it defines the selected edition, or describes an extra/empty case.
  if (!/\bsteel[ -]?book\b/i.test(name)) contentsTitle = contentsTitle.replace(/\bsteel[ -]?books?(?:\s+cases?)?\b(?!\s+(?:only|of|from|for)\b)/gi,
    (match, offset, text) => /\b(?:extra|additional|spare|empty|custom|aftermarket|seller[ -]added)\s*$/i.test(text.slice(0, offset)) ? match : ' ');
  return contentsTitle;
}
function floorExtraMismatch(title, name) {
  // A separately bundled guide remains extra even when a seller inserts its
  // binding type ("With Hard Strategy Guide") before the normal item name.
  title = String(title || '').replace(/(^|\s)\/w\s+/gi, '$1with ').replace(/\b(?:hard(?:[ -]?(?:cover|back))?|soft[ -]?(?:cover|back))\s+(?=(?:strategy|walkthrough)\s+guides?\b)/gi, '');
  return FLOOR_EXTRA_ITEMS.some((item) => {
    const bundled = new RegExp(`(?:\\bwith\\b|\\bw/|\\+|\\bplus\\b|\\bincludes?\\b|\\band\\b|&)\\s*(?:(?:a|an|the|official|original|bonus|extra|exclusive|collectible|limited|art|mini|new|brand new|factory sealed|sealed|additional|spare|free)\\s+)*(?:${item})\\b`, 'i');
    const selected = new RegExp(`\\b(?:${item})\\b`, 'i').test(name);
    return bundled.test(title) && !selected && !(item === 'controllers?' && rhythmKind(name) === 'bundle');
  });
}
const FLOOR_PREORDER = /\bpre[\s-]?(?:order|sale)s?\b|\bpreordering\b|\bpreordered\b/i;
// Counts may have a platform between the quantity and "games". A collection's own
// advertised count is allowed, but unrelated games in a seller's lot are not.
const FLOOR_GAME_COUNT = /\b([2-9]|\d{2,}|two|three|four|five|six|seven|eight|nine|ten)[\s\u2010-\u2015-]+(?:(?:sega|cd|nintendo|sony|microsoft|playstation|ps[1-5]|[1-5]|xbox|360|one|switch|wii|u|ds|3ds|gamecube|n64|snes|nes|video|different|more)[\s\u2010-\u2015-]+){0,4}(?:games|titles|(?:game[\s-]+)?(?:carts|cartridges))\b/gi;
const floorGameCounts = (text) => [...String(text || '').matchAll(FLOOR_GAME_COUNT),
  ...String(text || '').matchAll(/\b(?:games?|titles?|(?:game\s+)?(?:carts?|cartridges?))\s+(?:set|pack)\s+of\s+([2-9]|\d{2,}|two|three|four|five|six|seven|eight|nine|ten)\b/gi),
  ...String(text || '').matchAll(/\b(?:set|pack)\s+of\s+([2-9]|\d{2,}|two|three|four|five|six|seven|eight|nine|ten)\s+(?:games?|titles?|(?:game\s+)?(?:carts?|cartridges?))\b/gi),
  ...String(text || '').matchAll(/\b(?:games|titles|cartridges|carts|discs|disks)\s+([2-9]|\d{2,})\s*[x×](?=\s|$)/gi)]
  .map((m) => ({ two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', ten: '10' }[m[1].toLowerCase()] || m[1]));
const floorTitleWords = (text) => norm(String(text || '').replace(/['’]s\b/gi, '').replace(/['’]/g, '').replace(/\b([IVX]+)\b/gi, (v) => ({ I: '1', II: '2', III: '3', IV: '4', V: '5', VI: '6', VII: '7', VIII: '8', IX: '9', X: '10', XI: '11', XII: '12', XIII: '13', XIV: '14', XV: '15', XVI: '16' }[v.toUpperCase()] || v)))
  .replace(/\b(?:ps|playstation) ?vita\b/g, 'vita')
  .replace(/\bgame boy\b/g, 'gameboy').replace(/\bstar fox\b/g, 'starfox').replace(/\bspider man\b/g, 'spiderman').replace(/\bsteel book\b/g, 'steelbook')
  .replace(/\bworld wide\b/g, 'worldwide').replace(/\bdragon ball\b/g, 'dragonball').replace(/\bu s\b/g, 'us')
  .replace(/\b(two|three|four|five|six|seven|eight|nine|ten)\b/g, (w) => ({ two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', ten: '10' }[w]))
  .replace(/\bbrothers\b/g, 'bros').replace(/\bsystems?\b/g, 'console')
  .split(' ').filter((w) => w && !['a', 'an', 'the', 'of', 'for', 'and'].includes(w));
// Sellers often list numbered sequels together without saying "bundle" or "lot".
// Anchor the number pair to the selected series, so PS1/PS2 compatibility and
// "discs 1 & 2" do not masquerade as extra games. A selected numbered compilation
// retains its own full name and does not match a single-title series prefix.
function floorNumberedGameBundle(title, product) {
  if (floorToyFamily(product) || floorIsHardware(product)) return false;
  const words = floorTitleWords(floorVariantName(product));
  // A subtitle can separate the sequel number from the next game: "Dark Souls
  // II: Scholar of the First Sin & Dark Souls III". Compare repeated series
  // names across a list separator, not arbitrary numbers in packaging/platforms.
  // Multi-number releases (e.g. Final Fantasy X/X-2) retain their own numbers.
  const numberAt = words.findIndex(w => /^\d+$/.test(w));
  const selectedNumbers = words.filter(w => /^\d+$/.test(w));
  if (numberAt > 0 && selectedNumbers.length > 0
    && !/\b(?:collection|compilation|anthology|trilogy|bundle)\b/i.test(product['product-name'] || '')) {
    const text = floorIdentityPlatformTitle(title);
    const prefix = words.slice(0, numberAt).map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\W+(?:(?:a|an|the|of|for|and)\\W+)*');
    const mentions = [...text.matchAll(new RegExp(`\\b${prefix}\\s+([1-9]\\d?|XVI|XV|XIV|XIII|XII|XI|IX|VIII|VII|VI|IV|V|III|II|I|X)\\b`, 'gi'))];
    for (let i = 1; i < mentions.length; i++) {
      const before = mentions[i - 1], after = mentions[i];
      const between = text.slice(before.index + before[0].length, after.index);
      // A numbered compilation may repeat its own series and numbers.
      // A further numbered game in the same listing is a separate bundle.
      const a = floorTitleWords(before[1]).join(' '), b = floorTitleWords(after[1]).join(' ');
      if (/(?:[&+/,;|]|\b(?:and|plus|with)\b)/i.test(between) && a !== b
        && (!selectedNumbers.includes(a) || !selectedNumbers.includes(b))) return true;
    }
  }
  if (/^\d+$/.test(words.at(-1))) words.pop();
  if (!words.length) return false;
  const series = words.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\W+(?:(?:a|an|the|of|for|and)\\W+)*');
  const number = '(?:[1-9]\\d?|XVI|XV|XIV|XIII|XII|XI|IX|VIII|VII|VI|IV|V|III|II|I|X)';
  // "Final Fantasy PSP Game 1 and II" separates the series from
  // its numbers. Count games, never platform numbers or game discs.
  const games = /\bgames?\s+([1-9]|VIII|VII|VI|IV|V|III|II|I|IX|X)\s*(?:&|\+|\/|\band\b)\s*([1-9]|VIII|VII|VI|IV|V|III|II|I|IX|X)\b/i.exec(title);
  if (games && !/\b(?:collection|compilation|anthology|trilogy|bundle)\b/i.test(product['product-name'] || '')) {
    const [first, second] = games.slice(1).map(v => floorTitleWords(v).join(' '));
    if (first !== second && (!selectedNumbers.includes(first) || !selectedNumbers.includes(second))) return true;
  }
  // Sellers repeat Roman/Arabic numerals and put a reprint label before the
  // separator: "Grand Theft Auto IV 4 Platinum Hits & V 5". Only equivalent
  // repeated numerals are metadata; preserve unrelated numbers and editions.
  const pair = new RegExp(`\\b${series}\\s+(${number})(?:\\s+(${number}))?(?:\\s+${FLOOR_BUDGET_REPRINT_LABEL})?\\s*(?:&|\\+|/|,|\\band\\b)\\s*(?:${series}\\s+)?(${number})(?:\\s+(${number}))?\\b`, 'i').exec(String(title || ''));
  const numeric = value => floorTitleWords(value).join(' ');
  return !!pair && (!pair[2] || numeric(pair[1]) === numeric(pair[2]))
    && (!pair[4] || numeric(pair[3]) === numeric(pair[4])) && numeric(pair[1]) !== numeric(pair[3]);
}

// The separate PS1 collector package has identifiable factory pack-ins.
function floorLunarCollectorProduct(product) {
  return /^(?:playstation|ps1)$/.test(floorGamePlatform(product))
    && /^lunar 2 eternal blue complete collector(?: s|s)? edition$/.test(norm(product?.['product-name']));
}
function floorScarfaceXboxProduct(product) {
  return floorGamePlatform(product) === 'xbox'
    && /^scarface(?: the world is yours)?$/.test(norm(floorVariantName(product)));
}
// Exact retail subtitles missing from short catalog names. Normalize the
// whole phrase only on its own system. Preserve all other seller text for
// the condition, edition, region, bundle and platform checks below.
const FLOOR_RETAIL_TITLES = [
  [/^(?:game ?boy advance|gba)$/, 'Boktai The Sun in Your Hands', /\bboktai[\s:\-\u2013\u2014]+the sun (?:is )?in your hands?\b/gi],
  [/^sega cd$/, 'Eternal Champions', /\beternal champions[\s:\-\u2013\u2014]+challenge from the dark side\b/gi],
  [/^(?:nes|nintendo entertainment system)$/, 'Double Dragon II', /\bdouble dragon\s+(?:II(?:\s+2)?|2(?:\s+II)?)[\s:\-\u2013\u2014]+the revenge\b/gi],
  [/^(?:playstation 2|ps2)$/, 'Xenosaga', /\bxenosaga[\s:\-]+(?:episode\s+(?:I(?:\s+1)?|1(?:\s+I)?)\b(?:[\s:\-\u2013\u2014]+der wille zur macht\b)?|(?:I|1)[\s:\-\u2013\u2014]+der wille zur macht\b)/gi],
  [/^(?:playstation 2|ps2)$/, 'Xenosaga 2', /\bxenosaga[\s:\-]+(?:episode\s+)?(?:II(?:\s+2)?|2(?:\s+II)?)\b(?:[\s:\-\u2013\u2014]+jenseits von gut und b[o\u00f6]se\b)?/gi],
  [/^(?:playstation 2|ps2)$/, 'Xenosaga 3', /\bxenosaga[\s:\-]+(?:episode\s+)?(?:III(?:\s+3)?|3(?:\s+III)?)\b(?:[\s:\-\u2013\u2014]+also sprach zarathustra\b)?/gi],
  [/^(?:gamecube|nintendo gamecube)$/, 'P.N. 03', /\bp\.?\s*n\.?\s*03\b(?:[\s:\-]+(?:pn03|product number 03)\b)?/gi],
  [/^(?:game ?boy|gb)$/, 'Pokemon Yellow', /\bpok[e\u00e9]mon\s*:?\s*yellow(?:\s+version)?[\s:\-\u2013\u2014]+special\s+pikachu\s+edition\b/gi],
  [/^xbox$/, 'Scarface', /\bscarface\s*:?\s*the world is yours\b/gi],
  [/^(?:gamecube|nintendo gamecube)$/, 'Baten Kaitos', /\bbaten\s+kaitos\s*[:\-]?\s*eternal\s+wings\s+(?:(?:and|&)\s*)?(?:the\s+)?lost\s+ocean\b/gi],
  [/^(?:xbox|playstation 2|ps2)$/, 'Mercenaries', /\bmercenaries\s*[:\-]?\s*playground\s+of\s+destruction\b/gi],
];
// Keep the printed installment attached to the series. The word
// "version" is often ignored as metadata and "episode" can otherwise
// leave a sequel eligible for a title-only AI override.
// Compare the year only where a seller names the series. A release date
// following the platform is often the year before the season on the cover.
function floorAnnualListing(title, product) {
  const selected = /^([a-z][a-z ]*) (2k\d{1,2}|(?:19|20)\d\d|\d\d)(?: legacy edition)?$/.exec(norm(floorVariantName(product)));
  if (!selected || floorToyFamily(product) || floorIsHardware(product)) return {title};
  const [,series,season] = selected;
  // Keep the printed season for the existing annual checks. FC by itself is ambiguous.
  if (series==='ea sports fc') {
    for(const fc of title.matchAll(/\b(?:ea[\s-]*(?:sports[™®]?[\s-]*)?)?fc[\s-]*['’]?((?:19|20)?\d\d)\b/gi))
      if(fc[1].slice(-2)!==season.slice(-2))return {mismatch:'Different year for the selected game or product'};
    title=title.replace(/\bea[\s-]*(?:sports[™®]?[\s-]+)?fc[\s-]*['’]?((?:19|20)?\d\d)\b/gi,'EA Sports FC $1');
  } else if (/^(?:fifa|nhl|madden(?: nfl)?)$/.test(series)) {
    title=title.replace(/\bea[\s-]+sports[™®]?[\s-]+(?=(?:fifa|nhl|madden(?:[\s-]+nfl)?)[\s-]*['’]?(?:19|20)?\d\d\b)/gi,'');
  }
  const twoK = season.startsWith('2k');
  // Short guides sometimes drop the league or tour. Normalize only a known
  // athlete + discipline immediately followed by the printed season. Keep
  // the number for the comparison below, including in a second game.
  if (series === 'madden') title = title.replace(/\bmadden[\s-]+nfl(?=[\s-]+['’]?(?:(?:19|20)?\d\d)\b)/gi,'Madden');
  if (series === 'tiger woods') title = title.replace(/\btiger[\s-]+woods[\s-]+pga[\s-]+tour(?=[\s-]+['’]?(?:(?:19|20)?\d\d)\b)/gi,'Tiger Woods');
  const shortYear = /\b(?:nba|nfl|mlb|nhl|ncaa|pga|wwe|fifa|nascar|golf|soccer|football|baseball|basketball|hockey|madden|simulator)\b/.test(series)
    || series === 'tiger woods' || series === 'just dance' || series === 'ea sports fc';
  if (!twoK && !shortYear && season.length === 2) return {title};
  const number = twoK ? '2k(?:\\s*\\d{1,2})?' : shortYear ? '(?:(?:19|20)\\d\\d|\\d\\d)' : '(?:19|20)\\d\\d';
  // Normalize "NCAA 06 Football" only when both series and sport are
  // present. Never infer a discipline from a year or league alone.
  const discipline = /^([a-z]+) (football|basketball|baseball|soccer|hockey)$/.exec(series);
  if (discipline) {
    const [,league,game] = discipline;
    const inverted = new RegExp('\\b'+league+"\\s+['’]?("+number+')\\s+'+game+'\\b','gi');
    title = title.replace(inverted,series+' $1');
  }
  const prefix = series.replace(/ (?:nfl|nba|nhl|mlb)$/,'').split(' ').join('[\\s-]+');
  const league = /\s(nfl|nba|nhl|mlb)$/.exec(series)?.[1];
  const pattern = new RegExp('\\b'+prefix+(league ? '(?:[\\s-]+'+league+')?' : '')+"[\\s-]*['’]?("+number+')\\b','gi');
  const second = new RegExp("^\\s*(?:&|\\+|/|and\\b|plus\\b)\\s*['’]?("+number+')\\b','i');
  const full = value => shortYear && /^\d\d$/.test(value)
    ? (Number(value) >= 80 ? '19' : '20') + value : value.toLowerCase().replace(/\s/g,'');
  for (const part of title.matchAll(pattern)) {
    if (full(part[1]) !== full(season)) return {mismatch:'Different year for the selected game or product'};
    const tail = title.slice(part.index + part[0].length);
    const next = second.exec(tail);
    if (next && full(next[1]) !== full(season)
      && !/^\s*[- ]?\s*(?:days?|months?|years?|players?|games? played|cents?|shipping|delivery|sold)\b/i.test(tail.slice(next[0].length)))
      return {mismatch:'Multiple annual releases'};
  }
  return {title:title.replace(pattern,series+' '+season)};
}
function floorNumberedReleaseMismatch(title, product) {
  const selected = floorVariantName(product);
  // Keep "V 5" as a repeated Roman/Arabic numeral. Only "V2"
  // or "V.2" abbreviates version here.
  if (!/\b(?:episodes?|ep|version|ver|v)\.?\s*(?:[1-9]|[ivx])/i.test(title+' '+selected)
    || floorToyFamily(product) || floorIsHardware(product)
    || /\b(?:complete adventure|collection|compilation|anthology|trilogy)\b/i.test(selected)) return null;
  const words = floorTitleWords(selected);
  const marker = words.findIndex((w,i) => /^(?:episode|version|ver)$/.test(w) && /^\d+$/.test(words[i+1]));
  const tail = marker < 0 && /^[1-9]$/.test(words.at(-1));
  const series = marker > 0 ? words.slice(0, marker) : tail ? words.slice(0,-1) : words;
  if (!series.length || series.some(w=>/^\d+$/.test(w))) return null;
  const wanted = marker > 0 ? words[marker+1] : tail ? words.at(-1) : '1';
  for (const match of title.matchAll(/\b(?:episodes?|ep|version|ver|v(?=\.?\d))\.?\s*([1-9]|[ivx]{1,5})\b(?!\.\d)/gi)) {
    const prefix = floorTitleWords(title.slice(0,match.index));
    if (/^episode/i.test(match[0]) && prefix.at(-1) === 'episode') prefix.pop();
    if (prefix.slice(-series.length).join(' ') !== series.join(' ')) continue;
    if (floorTitleWords(match[1])[0] !== wanted) return 'Different numbered release';
    // A repeated numeral ("III 3") or a count ("III 2 discs") can
    // describe one release. A second installment cannot.
    const next = title.slice(match.index + match[0].length)
      .match(/^\s*(?:[-\u2013\u2014+&\/,]|and|to|through)?\s*(?:episodes?\s*)?([1-9]|[ivx]{1,5})\b(?!\s*[- ]?\s*(?:dis[ck]s?|players?|years?|yrs?|days?|months?)\b)/i);
    if (next && floorTitleWords(next[1])[0] !== wanted) return 'Multiple numbered releases';
  }
  // A named version cannot inherit an unnumbered or different copy
  // even after a positive identity review. Admit the exact short form.
  if (marker > 0 && words[marker] === 'version' && marker+2 === words.length) {
    const listed = ' '+floorTitleWords(title.replace(/\b(?:v(?=\.?\d)|ver|version)\.?\s*(?=[1-9]\b)/gi, ' ')).join(' ')+' ';
    if (!listed.includes(' '+series.join(' ')+' '+wanted+' ')) return 'Numbered version unconfirmed';
  }
  return null;
}
function floorTaikoSwitchJapan(product) {
  return /^jp nintendo switch$/i.test(product?.['console-name']) && norm(floorVariantName(product)) === 'taiko no tatsujin';
}
function floorRetailTitle(title, product) {
  const platform = floorGamePlatform(product);
  // The 2018 Japanese Switch catalog entry omits the localized subtitle.
  // Keep the platform and market on the listing for independent validation.
  if (floorTaikoSwitchJapan(product))
    title = title.replace(/\b(taiko no tatsujin)[\s:\-\u2013\u2014]+drum[\s'’‘-]*(?:n|and|&)[\s'’‘-]*fun\b!?/gi, '$1');
  // If the catalog already ends in the same descriptor, an adjacent
  // "Edition" repeats it. Require the complete game name immediately
  // before it. Never strip a new descriptor or any other edition words.
  if (/\b(?:deluxe|hd|remastered)\s+edition\b/i.test(title)) {
    const wanted = floorTitleWords(floorVariantName(product));
    if (wanted.length >= 2 && /^(?:deluxe|hd|remastered)$/.test(wanted.at(-1))) {
      title = title.replace(/\s+edition\b/gi, (word,index,source) =>
        floorTitleWords(source.slice(0,index)).slice(-wanted.length).join(' ') === wanted.join(' ') ? '' : word);
    }
  }
  for (const [system, short, full] of FLOOR_RETAIL_TITLES) {
    if (system.test(platform) && norm(floorVariantName(product).replace(full, short)) === norm(short))
      return title.replace(full, short);
  }
  return title;
}
// Normalize known release names while retaining other games, extra items,
// condition words and conflicting edition qualifiers for the filters.
function floorMgs2Title(title, product) {
  if (!/^(?:playstation 2|ps2)$/.test(floorGamePlatform(product))
    || !/^metal gear solid 2$/i.test(floorVariantName(product))) return title;
  return String(title || '').replace(/\b(metal\s+gear\s+solid\s+(?:2|II))\s*[:\-]?\s*sons\s+of\s+liber(?:t)?y\b/gi, '$1');
}
function floorKnownGameTitle(title, product) {
  // Expand the series abbreviation on both sides, retaining the installment.
  // "Gen" elsewhere can describe hardware or an entirely different game.
  if (/^sd gundam g gen(?:eration)?\b/i.test(product?.['product-name'] || ''))
    title = String(title || '').replace(/\bSD Gundam G Gen\b\.?/gi, 'SD Gundam G Generation')
      .replace(/\b(SD Gundam G Generation) Crossrays\b/gi, '$1 Cross Rays');
  // Possessive punctuation and "Ed." are spelling differences, not editions.
  title = String(title || '').replace(/\bcollector(?:['’]?s)?\s+(?:edition|ed\.?)(?=\s|[\]).,:-]|$)/gi, "Collector's Edition");
  // A shortened named edition still distinguishes it from the base game.
  title = title.replace(/\bltd\.?\s+(?=(?:edition|ed|edt|edn)\b)/gi,'Limited ')
    .replace(/\b(limited|special|legendary|anniversary|definitive|ultimate|gold|premium|signature|launch)\s+(?:ed|edt|edn)\b\.?/gi,'$1 Edition');
  // Keep pack-in / demo copies on their own catalog entry. Expand on
  // both sides so short forms also work for the selected NFR version.
  title = title.replace(/\b(?:not[\s-]*for[\s-]*resale|n\.?f\.?r\.?)(?!\w)/gi, 'Not for Resale');
  title = floorRetailTitle(title, product);
  // Match "Ver. 2", "V2" and "2" on a numbered Version 2 release.
  if (/\bversion [1-9]$/i.test(floorVariantName(product)))
    title = title.replace(/\b(?:v(?=\.?\d)|ver|version)\.?\s*([1-9])\b(?!\.\d)/gi,'$1');
  // Interpret "One" as a numeral only inside the selected 1 + 2 pair.
  // Never turn Xbox One or a generic "one copy" into a game number.
  if (/\b1\s*(?:\+|&|and)\s*2\b/i.test(floorVariantName(product)))
    title = title.replace(/(?<!\bxbox )\bone\s*(?:\+|&|and|plus)\s*(?:two|2)\b/gi, '1 and 2');
  if (/^(?:playstation|playstation 1|ps1|psx)$/.test(floorGamePlatform(product))
    && norm(floorVariantName(product)) === 'crash bandicoot warped') {
    title = title.replace(/\bcrash\s+bandicoot\s+(?:3|III)\s*[:\-–—]?\s*warped\b/gi, 'Crash Bandicoot Warped');
  }
  // Brawl sellers include its explicit ESRB rating, not a different subtitle.
  if (floorGamePlatform(product) === 'wii' && norm(floorVariantName(product)) === 'super smash bros brawl') {
    title = title.replace(/\bT\s*[-–—]\s*Teen\b/gi, ' ');
  }
  // Deadpool's publisher/brand credits and explicit ESRB rating are metadata,
  // not a sequel or subtitle. Keep all other title, platform and bundle words.
  if (floorGamePlatform(product) === 'xbox 360' && norm(floorVariantName(product)) === 'deadpool') {
    title = title.replace(/\b(?:marvel|activision)\b/gi, ' ')
      .replace(/\(\s*M\s*\)|\bM\s*\(\s*Mature\s*\)|\b(?:M\s+Rated|Rated\s+M)(?:\s+Mature)?\b/gi, ' ')
      .replace(/\bAction\s*(?:&|and)\s*Adventure\b/gi, ' ');
  }
  // The publisher can precede or follow a catalog title across systems.
  if (/^(?:playstation|playstation 1|ps1|psx|sega saturn|sega cd)$/.test(floorGamePlatform(product))
    && !/\bworking designs\b/i.test(product['product-name'])) {
    title = title.replace(/\bworking designs\b/gi, ' ');
  }
  // Perfect System is the PS1 release's subtitle, omitted by the US PC entry.
  // Keep Saturn, region, sequel and bundle evidence for the normal checks.
  if (/^(?:playstation|playstation 1|ps1|psx)$/.test(floorGamePlatform(product))
    && /^thunder force 5(?: perfect system)?$/.test(floorTitleWords(floorVariantName(product)).join(' '))) {
    title = title.replace(/\b(thunder\s+force\s+(?:V|5))\s*[:\-]?\s*perfect\s+system\b/gi, '$1')
      .replace(/\bworking designs\b/gi, ' ');
  }
  if (floorLunarCollectorProduct(product) && /\blunar\s*(?:2|ii)\s*:?\s*eternal blue\b/i.test(title)) {
    title = title.replace(/\bcollector['’]?s\s+box\b/gi, "Collector's Edition Box")
      .replace(/\bworking designs\b/gi, ' ')
      .replace(/\b100\s*%\s*complete\b/gi, 'Complete')
      .replace(/\bhard[ -]?(?:cover|bound)\s+manual\b/gi, 'manual')
      .replace(/\ball parts\b/gi, ' ');
    // The pendant identifies the collector package even when the seller omits
    // its marketing label. A bare CIB title alone remains insufficient.
    if (!/\bcollector's edition\b/i.test(title)
      && (/\b(?:with\s+|w\/\s*|w\s+|includes?\s+)(?:lucia\s+)?pendant\b|\bpendant\s+included\b/i.test(title)
        || /\(\s*(?:lucia\s+)?pendant\s*,\s*map\s*,\s*(?:book|manual)\s*,\s*(?:sndtk|soundtrack|ost)\s*\)/i.test(title))) title += " Collector's Edition";
  }
  // Publisher credits and a repeated FF-number abbreviation do not change the
  // game's identity. Retain other FF numbers so a sequel/bundle still fails.
  const finalFantasy = floorTitleWords(floorVariantName(product)).join(' ').match(/^final fantasy (\d+)$/);
  if (finalFantasy && /\bfinal\s+fantasy\b/i.test(title || '')) {
    title = String(title).replace(/\bsquare\s*(?:soft|enix)\b/gi, ' ')
      .replace(new RegExp(`\\bFF\\s*${finalFantasy[1]}\\b`, 'gi'), ' ')
      .replace(/\bRPG\b/gi, ' ');
  }
  // PS4's first-season disc includes 400 Days. PriceCharting labels that
  // release GOTY; retail packaging calls it The Complete First Season.
  // Normalize only this release, retaining other seasons, regions and extras.
  if (/^(?:playstation 4|ps4)$/.test(floorGamePlatform(product))
    && /^(?:the )?walking dead\s*(?:\[game of the year\]|game of the year|:?\s*(?:the )?complete first season(?: plus 400 days)?)$/i.test(String(product?.['product-name'] || '').trim())) {
    title = String(title || '').replace(/\bwalking dead\s*[:\-]?\s*(?:the )?(?:(?:complete )?first season|season (?:1|one))(?:\s*(?:plus|\+|and|with|includes?)\s*400\s*days)?\b/gi, 'Walking Dead Game of the Year');
  }
  if (floorXbox360Reissue(product)
    && floorXboxReissueKey(product['product-name']) === floorXboxReissueKey('Call of Duty Black Ops')) {
    title = String(title || '').replace(/\bBlack Ops (?:1|I)\b/gi, 'Black Ops');
  }
  // Amazon shortens the same Oblivion GOTY release to simply "Oblivion".
  // Keep all suffixes so remasters, other editions and bundles still fail.
  if (floorXbox360Reissue(product)
    && floorXboxReissueKey(product['product-name']) === floorXboxReissueKey('Elder Scrolls IV Oblivion Game of the Year Edition')
    && !/\belder\s+scrolls\b/i.test(title || '')) {
    title = String(title || '').replace(/\bOblivion\b/i, 'Elder Scrolls IV Oblivion');
  }
  // A newer console in an explicit compatibility phrase describes
  // where the game plays. Leave the physical system on the listing.
  if (!floorToyFamily(product) && !floorIsHardware(product) && /\b(?:compatible|works on|plays on|playable on|runs on)\b/i.test(title)) {
    for (const [physical, newer] of [
      [/\b(?:ps4|playstation\s*4)\b/i, '(?:ps5|playstation *5)'],
      [/\bswitch\b(?!\s*2\b)/i, '(?:nintendo *)?switch *2'],
      [/\b(?:nintendo\s*|n)?ds\b/i, '(?:nintendo *|n)?3ds'],
      [/\bwii\b(?!\s*u\b)/i, '(?:nintendo *)?wii *u']
    ]) {
      if (!physical.test(title)) continue;
      const phrase = '\\b(?:(?:also )?(?:plays on|works on|playable on|runs on|compatible with) ' + newer
        + '|' + newer + ' (?:backwards? )?compatible)\\b';
      title = String(title).replace(new RegExp(phrase, 'gi'), ' ');
    }
  }
  // Upgrade eligibility describes the physical PS4 copy, not a second game or
  // a PS5 disc. Require explicit PS4 evidence before removing this phrase.
  if (/\b(?:ps4|playstation\s*4)\b/i.test(title || '')) {
    title = String(title).replace(/\b(?:with\s+|includes?\s+)?(?:free\s+)?(?:ps5|playstation\s*5)\s+upgrade(?:\s+(?:available|included))?\b/gi, ' ');
  }
  const core = floorTitleWords(floorVariantName(product)).filter(w => w !== 'legend').join(' ');
  // PriceCharting shortens the original PS2 release to Metal Gear Solid 2.
  // Keep Substance, other games and edition qualifiers for the normal checks.
  if (core === 'metal gear solid 2') title = floorMgs2Title(title, product);
  // Sellers expand this annual series' two-digit year and include its publisher.
  // Normalize the whole franchise phrase, retaining the actual year/edition.
  // This is a title alias, never a pricing exception or a generic year eraser.
  if (/^farming simulator (?:\d{2}|20\d{2})$/.test(core)) {
    title = String(title || '').replace(/\bfarming\s+simulator\s+20(\d{2})\b/gi, 'Farming Simulator $1')
      .replace(/\bgiants(?:\s+software)?\b/gi, '');
  }
  // Older handheld guides also shorten the series. Keep the printed
  // installment in place so bundles and other numbered games still fail.
  if (/^(?:game ?boy advance|gba)$/.test(floorGamePlatform(product)) && /^tony hawk [23]$/.test(core))
    return title.replace(/\btony\s+hawk(?:['’]s|s)?\s+pro[ -]+skater(?=\s+[1-4]\b)/gi,'Tony Hawk');
  // PriceCharting calls the original PS1 and GBC Pro Skater simply "Tony Hawk".
  // Normalize that exact release only; retain sequel numbers and bundle pairs.
  if (/^(?:playstation|playstation 1|ps1|psx|game ?boy color|gbc)$/.test(floorGamePlatform(product))
    && /^tony hawks?(?: pro skater)?(?: 1)?$/.test(core)) {
    let known = String(title || '').replace(/\btony\s+hawk(?:['’]s|s)?(?:\s+pro[ -]+skater)?\b/gi, 'Tony Hawk');
    if (!floorNumberedGameBundle(known, { ...product, 'product-name': 'Tony Hawk' })) {
      known = known.replace(/\bTony Hawk\s+(?:1|I)\b/gi, 'Tony Hawk');
    }
    return known;
  }
  if (!/^(?:game ?boy advance|gba)$/.test(floorGamePlatform(product))
    || !/^zelda link to past(?: 4 swords)?$/.test(core)) return title;
  return String(title || '').replace(/(?:\s*(?:\/|&|\+|\band\b|\bwith\b|\bw\/|\bincludes?\b)\s*)?\b(?:four|4)[\s-]+swords\b(?!\s+(?:adventures?|anniversary)\b)/gi, ' ');
}

// A title must identify the selected product, not merely share its franchise.
// Unknown words before or after a game's name are held for review: "Nightmare
// Creatures" cannot price Creatures, nor can "Halo 3 ODST" price Halo 3.
const FLOOR_TITLE_DETAILS = /^(?:nintendo|sony|microsoft|sega|super|nes|snes|n64|gamecube|wii|switch|ds|3ds|nds|gba|gbc|gb|gc|gameboy|game|boy|advance|playstation|ps[1-5]|psx|psp|vita|xbox|pc|ntsc|pal|pegi|usk|eur|eu|europe|european|australian|import|imported|dutch|polish|portuguese|usa|us|uk|japan|japanese|english|french|spanish|german|italian|version|edition|cib|complete|new|used|sealed|unsealed|opened|open|preowned|pre|owned|brand|factory|authentic|original|tested|working|works|excellent|good|very|great|mint|near|clean|rare|vintage|retro|black|label|disc|disk|cartridge|cart|only|case|box|boxed|manual|manuals|instructions|inserts|registration|reg|card|cards|poster|posters|map|maps|foam|warranty|booklet|booklets|with|w|for|in|on|by|from|not|no|includes|including|free|fast|shipping|ship|ships|read|see|photos|photo|pics|picture|pictures|condition|renewed|refurbished|digital|download|code|compatible|compatibility|video|tested|\d{4})$/;
// Only for game-title identity/bundle parsing. Full platform matching still uses
// the original title. Consume the complete Xbox model/compatibility phrase before
// Roman-numeral conversion or splitting on slashes: Series X is not sequel 10,
// and Xbox One / Series X is not a second game. Hardware model names stay intact.
function floorIdentityPlatformTitle(title) {
  let text = String(title || '');
  const xbox = /\bxbox\b/i.test(text);
  text = text.replace(/\b(xbox\s+one\s+[xs])\s+enhanced\b/gi, '$1');
  // The U/C region slash is not a separator introducing another game title.
  // Region checks still receive the original, unmodified label.
  text = text.replace(/\bntsc[\s-]*u\s*\/\s*c\b/gi, 'NTSC');
  // One X/S and "One Series X/S" are compatibility labels too. Consume their
  // model letters before Roman-numeral conversion, including a separate Series
  // label after "(Xbox One)". Otherwise MK11 can borrow the hardware's X as 10.
  text = text.replace(/\bxbox\s+(?:series\s+[xs](?:\s*(?:[\/|&]|and)\s*(?:series\s+)?[xs])?(?:\s*(?:[\/|&]|and)?\s*(?:xbox\s+)?one)?|one(?:\s+[xs](?:\s*[\/|&]\s*[xs])?)?(?:\s*(?:[\/|&]|and)?\s*(?:xbox\s+)?series\s+[xs](?:\s*[\/|&]\s*[xs])?)?)\b/gi, 'Xbox');
  return xbox ? text.replace(/\bseries\s+[xs](?:\s*(?:[\/|&]|and)\s*(?:series\s+)?[xs])?\b/gi, 'Xbox') : text;
}
// Join only the conjunctions inside the selected name. Otherwise splitting
// "A & B and C" loses the selected "A & B" and hides the extra game.
function floorCatalogJoin(title, product) {
  const parts = (floorGamePair(product)?.games || floorVariantName(product).split(/[+&]|\band\b/i)).map(floorTitleWords);
  if (parts.length < 2 || parts.some(p => !p.length)) return title;
  return title.replace(/\+|&|\/|\b(?:and|plus)\b/gi, (separator, index, text) => {
    const before = floorTitleWords(text.slice(0, index)), after = floorTitleWords(text.slice(index + separator.length));
    // For a confirmed two-game disc, an acronym may appear directly
    // beside its expansion. Ignore just the join, never the words, so
    // spelling, edition, platform and region checks still see them.
    if (parts.length === 2 && product.discContents?.pair && product.discContents.id === String(product.id)) {
      const matches = (part, words, left) => {
        const side = n => left ? words.slice(-n) : words.slice(0,n);
        if (side(part.length).join(' ') === part.join(' ')) return true;
        if (part.length !== 1 || !/^[a-z]{3,6}$/.test(part[0])) return false;
        const full = side(part[0].length + 1);
        if (full.length !== part[0].length + 1 || (left ? full.shift() : full.pop()) !== part[0]) return false;
        return full.map(w => w[0]).join('') === part[0];
      };
      if (parts.some((part,i) => matches(part, before, true) && matches(parts[1-i], after, false))) return ' ';
    }
    if (parts.length === 2 && parts.every(words => words.some(w => /^[a-z]{2,}/.test(w)))
      && parts[1].every((word,k) => word === before[before.length - parts[1].length + k])
      && parts[0].every((word,k) => word === after[k])) return ' ';
    for (let i = 1; i < parts.length; i++) {
      const left = parts[i-1], right = parts[i];
      if (!left.every((word,k) => word === before[before.length - left.length + k])) continue;
      if (right.every((word,k) => word === after[k])) return ' ';
      // A numbered pair can repeat the shared franchise before game two.
      if (/^\d+$/.test(left.at(-1)) && /^\d+$/.test(right[0])
        && [...left.slice(0,-1), ...right].every((word,k) => word === after[k])) return ' ';
    }
    return separator;
  });
}
// Ignore a bonus disc only when the selected page confirms two discs
// and names the same series and installment as the seller. Never strip
// another game, a missing-disc warning or an edition qualifier.
function floorCatalogDiscTitle(title, product) {
  const name = floorVariantName(product);
  const single = /\bsingle[ -]dis[ck]\b/i;
  const info = product.discContents;
  const own = info?.id && String(product.id) === info.id;
  // A title review cannot turn an explicitly different disc configuration
  // into this release. Do not mistake the sequel in "Game 2 Disc Only"
  // or the platform in "Xbox One Disc" for a count.
  const label = product['product-name'];
  const two = /\b(?:two|2)[ -]dis[ck](?:s\b|[ -](?:set|edition|version)\b)/i;
  const wantsSingle = single.test(label);
  if (wantsSingle || own && info.bonus || two.test(label)) {
    const listing = (' ' + norm(title) + ' ').replace(' ' + norm(name) + ' ', ' ')
      .replace(/\bnot (?:the )?(?:single|two|2) dis[ck]s?\b/g,' ');
    if (wantsSingle ? two.test(listing) : single.test(listing))
      return { mismatch:'Different single or two-disc release' };
  }
  if (!own) return { title };
  if (info.pair) {
    const parts = name.split(/\s*(?:&|\+|\band\b)\s*/i).map(floorTitleWords);
    if (parts.length === 2 && parts.every(words => words.length)) {
      const text = ' ' + floorTitleWords(title).join(' ') + ' ';
      if (!parts.every(words => text.includes(' ' + words.join(' ') + ' ')))
        return { mismatch:'Catalog two-game disc requires both titles' };
    }
  }
  if (typeof info.bonus === 'string' && /\bbonus\b/i.test(title) && /\b(?:complete|cib|sealed)\b/i.test(title)
    && !wantsSingle
    && !/\b(?:no|not|only|missing|without|extra|additional|separate|replacement|incomplete|excluded|absent|single[ -]dis[ck])\b/i.test(title)) {
    const series = name.match(/^([a-z][a-z0-9 -]{1,60}) ([2-9])$/i);
    const bonus = info.bonus.match(/^([a-z][a-z0-9 -]{1,60}) ([1-9])$/i);
    if (series && bonus && norm(series[1]) === norm(bonus[1]) && Number(bonus[2]) < Number(series[2])) {
      const phrase = new RegExp('\\b(' + name + ')\\s*(?:\\+|&|with|includes?)\\s+bonus\\s+' + info.bonus + '\\s+dis[ck]\\b','i');
      title = title.replace(phrase, '$1');
    }
  }
  return { title };
}

// Keep a collection's own game list. A separate numbered title with
// its own platform on BOTH sides of a join signals two products. Require
// independent wording, not a repeated franchise or a list introduced by
// "includes". Both sides must carry the selected platform explicitly.
function floorCollectionExtra(title, product) {
  if (!/&|\band\b/i.test(title)) return false;
  const core = floorTitleWords(floorVariantName(product));
  const systems = FLOOR_PLATFORMS.filter(re => re.test(floorGamePlatform(product)));
  if (!core.length || !systems.length) return false;
  const fields = title.split(/\s*(?:&|\band\b)\s*/i);
  const parts = fields.map(field => {
    let text = norm(field);
    if (!systems.some(re => re.test(text))) return null;
    const selected = (' ' + floorTitleWords(text).join(' ') + ' ').includes(' ' + core.join(' ') + ' ');
    for (const re of systems) text = text.replace(new RegExp(re.source, 'g'), ' ');
    const words = floorTitleWords(text);
    const other = words.filter(w => !FLOOR_TITLE_DETAILS.test(w) && !/^\d+$/.test(w));
    const numbered = words.some((w,i) => /^(?:[1-9]|1[0-6])$/.test(w) && other.includes(words[i-1]));
    return { selected, extra: numbered && other.length >= 2 && !other.some(w => core.includes(w))
      && !/\b(?:includes?|including|features?|featuring|contains?|bonus|vol|volume|dis[ck]s?|controllers?|players?|manual|book|code|region|part|version|season|chapter|episode|day|insert)\b/.test(text) };
  });
  return parts.some((part,i) => part?.selected && (parts[i-1]?.extra || parts[i+1]?.extra));
}

// A title list can name a second game without saying "bundle". Require an
// explicit separator after the selected title. Extra names may be two words,
// numbered names ("Diablo 3"/"Fallout4"), or several single-word titles.
// Packaging lists and a lone descriptive word are not enough on their own.
function floorNamedGameBundle(title, product) {
  if (floorToyFamily(product) || floorIsHardware(product)) return false;
  const name = product?.['product-name'] || '';
  if (/\/\s*(?:another|extra|additional) games?\b/i.test(title) && !/\b(?:another|extra|additional) games?\b/i.test(name)) return true;
  if (/\b(?:collection|compilation|anthology|trilogy|bundle)\b/i.test(name)) return floorCollectionExtra(title, product);
  const core = floorTitleWords(floorVariantName(product));
  if (!core.length) return false;
  const selected = new Set(floorTitleWords(name));
  if (!/\bcombo[ -]dis[ck]\b|\+|\/|&|\band\b/i.test(name)
    && /\bcombo[ -]dis[ck]\b/i.test(title.replace(/\bnot (?:the )?(?:a )?combo[ -]dis[ck]\b/gi, ' '))) return true;
  if (/[&]|\band\b/i.test(name)) title = floorCatalogJoin(title, product);
  const joined = floorIdentityPlatformTitle(floorBundleTitle(floorEditionContentsTitle(title, product), true));
  const parts = joined.split(/\s*(?:[,;&+\/|]|\band\b|\bplus\b)\s*/i).map(floorTitleWords);
  const identities = [core.join(' ')];
  const pair = floorVariantName(product).split(/&|\band\b/i).map(floorTitleWords);
  if (pair.length === 2 && pair.every(words => words.length)) identities.push(pair.reverse().flat().join(' '));
  const hasName = words => identities.some(identity => (' ' + words.join(' ') + ' ').includes(' ' + identity + ' '));
  const at = parts.findIndex(hasName);
  if (at < 0) return false;
  const contents = /^(?:soundtracks?|music|cds?|slipcovers?|stickers?|art|books?|steelbook|postcards?|patches|pins?|inlays?|inlay|artwork|cover|covers)$/;
  // "Super" can start another game's name, not just the Super Nintendo platform.
  const titleWord = word => !!word && (word === 'super' || !FLOOR_TITLE_DETAILS.test(word)) && !contents.test(word) && !/^\d+$/.test(word);
  // Two installments can have different subtitles under the same series.
  // Compare the first differing word after a repeated franchise on either
  // side of a join. Ignore a repeated title, packaging and platform details.
  if (core.length >= 2 && parts.length > 1
    && !/[&+/]|\b(?:and|plus)\b/i.test(name) && parts.some((words,index) => {
      // If both sides repeat the whole name, a different subtitle may
      // come first or last. Do not count a lone title with metadata.
      if (index === at && !parts.some((part,j) => j !== at && hasName(part))) return false;
      let common = 0;
      while (common < core.length && words[common] === core[common]) common++;
      if (common < 2 || !core.slice(0,common).some(titleWord)) return false;
      if (common < core.length && (core.length < 3 || hasName(words))) return false;
      let start = common;
      if (common === core.length) while (start < words.length && selected.has(words[start])) start++;
      const extra = words[start] === 'black' || (/^[23]d$/.test(words[start]) && !selected.has(words[start])) ? words[start+1] : words[start];
      // A repeated game name may end with a system such as Dreamcast.
      if (extra && extra !== 'super' && norm(floorGamePlatform(product)).split(' ').includes(extra)) return false;
      return titleWord(extra) && /^[a-z]{3,}$/.test(extra) && !selected.has(extra)
        && !/^(?:extras?|accessories|inserts?|booklets?|maps?|sleeves?|stickers?|posters?|registration|bonus|promos?|original|official|factory|strategy|guide|edition|series|cd|dvd|dlc|disc|warranty|minty|owner|collection|spine|tray|border|seal|cover|grading|condition|saves|verified|working|console|compatible|playable|copy|documentation|cleaned|bundle)$/.test(extra);
    })) return true;
  // An explicit two-game combo can put the selected game last.
  // Ignore packaging lists and keep actual catalog pairs eligible.
  if (at > 0 && /\bcombo\b/i.test(title) && !/\bcombo\b/i.test(name)
    && !/\b(?:no|not|without)\s+(?:(?:a|the)\s+)?combo\b/i.test(title)
    && /&|\band\b/i.test(title)
    && parts.slice(0, at).some(words => words.filter(w => titleWord(w) && !selected.has(w)
      && /^[a-z]{2,}$/.test(w) && !/^(?:combo|pack|original|booklet|insert|sleeve)$/.test(w)).length >= 2)) return true;
  // An unrelated numbered game can come FIRST. Require an explicit
  // join and a distinctive word beside its installment, never the
  // system number, a disc count, a rephrased name or a packaging note.
  if (at > 0 && /&|\band\b/i.test(title)) {
    const fields = joined.split(/\s*(?:&|\band\b)\s*/i);
    for (let i = 1; i < fields.length; i++) {
      if (!hasName(floorTitleWords(fields[i]))) continue;
      const words = floorTitleWords(fields[i-1]);
      const prior = words.at(-2);
      if (/^(?:[1-9]|1[0-6])$/.test(words.at(-1)) && titleWord(prior) && !selected.has(prior)
        && /^[a-z]{3,}$/.test(prior)
        && !/^(?:insert|volume|vol|side|season|parts?|step|players?|rating|owner|region|lot|number|copy|qty|count|dis[ck]s|umds?|dvd|revision|chapter|episode|series|generation|level|class|grade|pages?|language|guide|controller|model|port|size|accessor(?:y|ies)|day|buy|pro|seal|seller|run|resale)$/.test(prior)) return true;
    }
  }
  // "Series Red & Blue (platform)" omits the second franchise. Require
  // an explicit join at the exact end of the game and the same system
  // immediately after the extra name. Retain ordinary contents and grades.
  if (core.length >= 2 && /[&+]|\band\b/i.test(title)) {
    const systems = FLOOR_PLATFORMS.filter(re => re.test(floorGamePlatform(product)));
    for (const sep of title.matchAll(/\s*(?:[&+]|\band\b)\s*/gi)) {
      const left = floorTitleWords(title.slice(0,sep.index));
      if (left.slice(-core.length).join(' ') !== core.join(' ')) continue;
      const [extra,...tail] = norm(title.slice(sep.index+sep[0].length)).split(' ');
      if (!titleWord(extra) || selected.has(extra) || !/^[a-z]{3,}$/.test(extra)
        || /^(?:tested|cleaned|inserts?|authentic|sleeve|dlc|bonus|accessories|extras|more|others?|unopened|loose|minty|guide|boxart|complete|works|plays|shipped|sealed|untested|functional|playable|manuals?)$/.test(extra)) continue;
      if (systems.some(re=>new RegExp('^(?:(?:sony|microsoft|nintendo|sega) )?(?:'+re.source+')').test(tail.join(' ')))) return true;
    }
  }
  // Sellers often omit the franchise on the second game: "Dragon Ball
  // Xenoverse and Xenoverse 2". Match a repeated series suffix followed by a
  // different sequel number, not quantities attached to manuals or discs.
  const seriesWords = core.slice();
  const selectedNumber = /^\d+$/.test(seriesWords.at(-1)) ? seriesWords.pop() : '1';
  if (parts.some((words, index) => index !== at && seriesWords.some((_, start) => {
    const suffix = seriesWords.slice(start);
    return suffix.some(titleWord) && suffix.every((word, i) => words[i] === word)
      && /^[1-9]\d?$/.test(words[suffix.length] || '')
      && words[suffix.length] !== selectedNumber;
  }))) return true;
  // A separate franchise/base title can be a second game even though all its
  // words occur in the selected sequel: "Doom & Doom Eternal", in either order.
  // Require a delimited title segment, not a shared word in ordinary metadata.
  const identity = core.filter(titleWord);
  if (identity.length > 1 && parts.some((words, index) => {
    if (index === at) return false;
    const other = words.filter(titleWord);
    return other.length > 0 && other.length < identity.length
      && other.every((word, i) => word === identity[i]);
  })) return true;
  // A standalone ownership note describes this copy. Keep all other
  // fields in the lot checks, including titles after the note.
  const following = parts.slice(at + 1).filter(words => !/^(?:one|original|single) owner$/.test(words.join(' ')));
  // A publisher can precede a second, numbered title, e.g. Sega GT 2002.
  if (following.some(([brand,word,year]) => /^(?:sega|nintendo|microsoft|sony)$/.test(brand)
    && titleWord(word) && !selected.has(word) && /^(?:19|20)\d{2}$/.test(year))) return true;
  // The reissue platform exception must not admit a second, single-word game
  // such as "Oblivion GOTY & Skyrim". Original pack-in terms remain allowed.
  if (floorXbox360Reissue(product) && following.some(words => words.length === 1
    && titleWord(words[0]) && !selected.has(words[0]))) return true;
  if (following.some(words => titleWord(words[0]) && !selected.has(words[0])
    && (/^[a-z][a-z\d]*[a-z]\d+$/.test(words[0]) || /^\d+$/.test(words[1] || '')))) return true;
  if (following.some(words => words.length >= 2
    && words.slice(0, 2).every(word => (word === 'super' || !FLOOR_TITLE_DETAILS.test(word)) && !/^\d+$/.test(word))
    && !words.every(word => contents.test(word) || FLOOR_TITLE_DETAILS.test(word) || /^\d+$/.test(word))
    && words.slice(0, 2).some(word => !selected.has(word)))) return true;
  // "A and B PS2 CIB" is still two extra names if B is followed by
  // the system and condition. Keep ordinary lists of contents eligible.
  return new Set(following.filter(([word, ...rest]) => titleWord(word) && !selected.has(word)
    && rest.every(w => FLOOR_TITLE_DETAILS.test(w))).map(words => words[0])).size >= 2;
}
// "Game A (system, year) Game B system" has two title fields, even
// without a + sign. Treat several unrelated words between the two
// platforms as ambiguous. Leave repeated titles and item details alone.
function floorSecondGameField(title, core) {
  if (!/[)\]]/.test(title)) return false;
  for (const field of title.matchAll(/[(\[]([^()[\]]{2,58})[)\]]/g)) {
    const system = norm(field[1]);
    if (!FLOOR_PLATFORMS.some(re => re.test(system))) continue;
    const after = norm(title.slice(field.index + field[0].length));
    if (after.length < 14) continue;
    const end = Math.min(...FLOOR_PLATFORMS.map(re => after.search(re)).filter(i => i >= 0));
    if (!Number.isFinite(end) || !end) continue;
    const words = floorTitleWords(after.slice(0,end));
    if (words.length < 3 || words.length > 7 || words.some(w => core.includes(w)
      || FLOOR_TITLE_DETAILS.test(w) || !/^[a-z]{3,}$/.test(w)
      || /^(?:foam|paperwork|artwork|protectors?|cleaned|pristine|minty|guaranteed?|returns|seller|perfect|scratch(?:es)?|bundle|extras?|oem|minor|wear|cop(?:y|ies)|sale|best|quality|collector|collection|fully|functional|plays|verified|adult|smoke|pet|owner|care|details|description)$/.test(w))) continue;
    const before = floorTitleWords(title.slice(0,field.index));
    if (core.length && core.every(w => before.includes(w))) return true;
  }
  return false;
}
function floorTitleIdentityMismatch(title, product) {
  if (floorNetworkAdapterProduct(product)) return floorNetworkAdapterMismatch(title);
  // Whole descriptive phrases only: never discard arbitrary title words.
  const descriptiveTitle = text => String(text || '').replace(/\bvideo[ -]?game\b/gi, 'video game').replace(/\bgently\s+used\b/gi, 'used')
    .replace(/\bplaystation one\b/gi, 'PlayStation 1')
    .replace(/\bboth (?:play |game )?dis[ck]s\b/gi, 'disc')
    // A count after a console tag describes the media. Leave numbers
    // directly next to the game name for normal sequel checking.
    .replace(/\b(ps[1-5]|playstation\s+[1-5]|xbox 360|gamecube|dreamcast|sega cd)\s+[2-9][ -]dis[ck]s\s+only\b/gi, '$1 disc only')
    .replace(/\bdis([ck])s(?=\s+(?:only|1\b|one\b|tested\b))/gi, 'dis$1')
    .replace(/\b(pegi|usk)\s*(?:3|6|7|12|16|18)\b/gi, '$1')
    .replace(/\b(?:physical\s+(?=in\s+box\b)|boot\s+(?=tested\b)|(?:4k|8k|uhd|hdr)\b(?:\s+[ETM]\b)?)/gi, ' ');
  title = descriptiveTitle(floorWithoutHandheldCode(title, product));
  const name = descriptiveTitle(product?.['product-name']);
  if (floorToyFamily(product) === 'skylanders') {
    const character = floorSkyCharacter(product);
    return character && (` ${floorSkyText(title)} `).includes(` ${character} `) ? null : 'Listing does not confirm the selected character';
  }
  const core = floorTitleWords(floorConsoleIdentityTitle(name, product).replace(/\[[^\]]*\]|\([^)]*\)/g, ' '));
  const hardware = !!floorToyFamily(product) || floorIsHardware(product) || /\b(?:console|controller|handheld|nintendo (?:3?ds|dsi)|game ?boy|psp)\b/i.test(name.replace(/\bfor\s+(nintendo\s+(?:3?ds|dsi))$/i,
    (phrase, system) => norm(system) === floorGamePlatform(product) ? '' : phrase));
  // A standalone rating-board label often follows the platform. Remove it
  // only from the identity comparison, keeping the actual region, edition
  // and every word of a possible subtitle available for their own checks.
  if (!hardware && !core.includes('esrb')) title = title.replace(/\besrb\b/gi, ' ');
  const listed = floorTitleWords(hardware ? floorConsoleIdentityTitle(title, product) : floorIdentityPlatformTitle(title));
  // A positive title review can clarify a subtitle but cannot supply a
  // missing game in a numbered pair or change one installment into another.
  if (!hardware && core.length) {
    const at = core.findIndex(w => /^(?:[1-9]|1[0-6])$/.test(w));
    if (at > 0) {
      const series = core.slice(0,at);
      const start = listed.findIndex((_,i) => series.every((w,k) => w === listed[i+k]));
      // Shortened franchise names still retain the installment number.
      // Match the final distinctive series word, never a console or grade.
      const last = series.at(-1);
      const short = start < 0 && series.length > 1 && /^[a-z]{3,}$/.test(last)
        && !FLOOR_TITLE_DETAILS.test(last) && !/^(?:part|vol|volume|chapter|episode|season)$/.test(last)
        ? listed.indexOf(last) : -1;
      const rest = start >= 0 ? listed.slice(start+at) : short >= 0 ? listed.slice(short+1) : [];
      // A bare franchise cannot prove an installment through a console,
      // seller metric or shipping promise. Preserve Roman numerals and
      // common initials with or without small words like "of".
      if (at === core.length-1 && /^[2-9]$/.test(core[at])) {
        const proof = floorTitleWords(floorIdentityPlatformTitle(title)
          .replace(/\b(?:playstation|ps|nintendo switch|switch)\s*[1-5]\b/gi, ' ')
          .replace(/\b(?:qty|quantity|model)\s*[:#-]?\s*[2-9]\b/gi, ' ')
          .replace(/\b[2-9][ -]?(?:dis[ck]s|players?|years?|yrs?|months?|mos?|controllers?|sold|available|(?:business )?days? (?:shipping|delivery|handling|returns?))\b/gi, ' '));
        const initials = words => words.map(w => w[0]).join('');
        const full = norm(name.replace(/\[[^\]]*\]|\([^)]*\)/g,' ')).split(' ').slice(0,-1);
        const codes = [initials(series), initials(full)].filter(code => code.length >= 2 && !/^(?:ps|ns|nsw|xb|xbox|gb|nds|wii)$/.test(code));
        for (const [i,word] of proof.entries()) {
          const attached = word.match(/^([a-z]{2,})([1-9])$/);
          if (!attached || attached[2] === core[at]) continue;
          const stem = attached[1], from = i-series.length+1;
          if (codes.includes(stem) || stem === series.join('') || (from >= 0 && stem === series.at(-1)
            && series.slice(0,-1).every((w,j) => proof[from+j] === w)))
            return 'Different numbered sequel';
        }
        if ((start >= 0 || codes.some(code => proof.includes(code)))
          && !proof.includes(core[at]) && !codes.some(code => proof.includes(code + core[at])))
          return 'Game installment number unconfirmed';
      }
      const pair = /^\d+$/.test(core[at+1]) && /\b\d+\s*(?:\+|&|and)\s*\d+\b/i.test(name);
      if (pair) {
        const second = series.every((w,i) => rest[i+1] === w) ? 1 + series.length : 1;
        if (start < 0 || rest[0] !== core[at] || rest[second] !== core[at+1])
          return 'Numbered game compilation contents unconfirmed';
        const extra = rest[second+1];
        if (/^(?:[1-9]|1[0-6])$/.test(extra) && !core.includes(extra)
          && !/^(?:players?|years?|games?|dis[ck]s?|months?)$/.test(rest[second+2]))
          return 'Multiple-game lot or bundle';
      } else if (/^(?:[1-9]|1[0-6])$/.test(rest[0]) && rest[0] !== core[at]
        && !/^(?:dis[ck]s?|carts?|umds?|cds?|dvds?|years?|yrs?|days?|months?|players?|pieces?)$/.test(rest[1]))
        return 'Different numbered sequel';
    }
  }
  if (!core.length || core.some((word) => !listed.includes(word))) return 'Listing does not confirm the selected game or product';
  if (!hardware && !/\b(?:collection|compilation|anthology|trilogy)\b/i.test(name)) {
    if (floorSecondGameField(title, core)) return 'Multiple-game title fields - review';
    const identityTitle = floorIdentityPlatformTitle(title);
    const identityWords = floorTitleWords(identityTitle);
    const text = ` ${floorTitleWords(floorBundleTitle(identityTitle, true)).join(' ')} `, phrase = ` ${core.join(' ')} `;
    const start = text.indexOf(phrase);
    const variantWords = floorTitleWords(name);
    // Finding all words somewhere in a title list is not a product match.
    // Allow platform/condition words between identity words, not other games.
    // This also prevents a quantity marker ("17 x") supplying Pokemon X's X.
    if (start < 0 && core.length > 1) {
      const positions = core.map(word => identityWords.indexOf(word));
      const between = identityWords.slice(Math.min(...positions), Math.max(...positions) + 1);
      if (between.some(word => !variantWords.includes(word) && !FLOOR_TITLE_DETAILS.test(word))) {
        return /[,;&+|]/.test(identityTitle) ? 'Multiple-game title list — review' : 'Different game or unconfirmed title words';
      }
    }
    // Sharing a short name inside another game's title is not a match. Check
    // the whole prefix, including when sellers insert platform/condition words.
    // Keep the established optional Zelda franchise wording, not arbitrary
    // extra title words. Original seller text remains unchanged for review.
    const first = identityWords.indexOf(core[0]);
    let prefix = (start < 0 ? identityWords.slice(0, first).join(' ') : text.slice(0, start)).trim();
    for (const platform of FLOOR_PLATFORMS) prefix = prefix.replace(new RegExp(platform.source, 'g'), ' ');
    if (core[0] === 'zelda') prefix = prefix.replace(/\blegend\b/g, '').trim();
    // Optional author/brand credits are not new game names. Strip whole
    // credits, never their individual words from arbitrary title prefixes.
    if (/^(?:rainbow|ghost|splinter|division|endwar|hawx)\b/.test(core.join(' '))) prefix = prefix.replace(/\btom clancy\b/g, ' ');
    if (/^(?:civilization|pirates|railroads|alpha centauri)\b/.test(core.join(' '))) prefix = prefix.replace(/\bsid meier\b/g, ' ');
    prefix = prefix.replace(/\bdisney(?: pixar)?\b/g, ' ');
    if (/^(?:sega )?game ?gear$/.test(floorGamePlatform(product)) && /\bgame ?gear\b/i.test(title)) prefix = prefix.replace(/\bgg\b/g, ' ');
    const prefixWords = prefix.split(/\s+/).filter(Boolean);
    const unknownPrefix = prefixWords.some(word => (word === 'super' || !FLOOR_TITLE_DETAILS.test(word)) && !variantWords.includes(word)
      && !['standard', 'regular', 'base'].includes(word));
    // Sellers may reorder a platform or descriptive subtitle. Missing identity
    // words are still rejected above; do not confuse ordering with another game.
    let tail = start < 0 ? '' : text.slice(start + phrase.length).trim();
    // Sellers often repeat a sequel number in Roman and Arabic form.
    // A positive title review must not restore "Series II 2" for "Series".
    // Only check the immediate suffix of an unnumbered, exact title.
    if (!core.some(word => /^\d+$/.test(word))) {
      if (/^([2-9]|1[0-6]) \1\b/.test(tail)) return 'Different numbered sequel';
      // Unpunctuated lists like "1 2 3 Trilogy" and "1-6" also need
      // to stay excluded after review. Do not turn "1 year" into a game.
      if (/^([1-9]|1[0-6]) (?!\1\b)(?:[1-9]|1[0-6])\b/.test(tail)
        && !/^\d+ \d+ (?:years?|yrs?|days?|months?|dis[ck]s?|players?)\b/.test(tail))
        return 'Multiple-game lot or bundle';
      // Sellers add a 1 to unnumbered originals. Require the exact base
      // title and the right system, and check all remaining words normally.
      if (/^1 (?:cib|complete|original|authentic|tested|game|sony|microsoft|sega|nintendo)\b/.test(tail)
        || /^1 /.test(tail) && FLOOR_PLATFORMS.some(re => new RegExp('^(?:'+re.source+')').test(tail.slice(2)))) {
        if (floorAmazonPlatformConfirmed({title},product)) tail = tail.slice(2);
      }
    }
    // A platform inserted before the sequel name is still the same conflict:
    // "Dynasty Warriors Gundam PS3 Reborn" is not the original game.
    for (let i = 0; i < 3 && tail; i++) {
      const platform = FLOOR_PLATFORMS.find(re => new RegExp(`^(?:(?:sony|microsoft|nintendo|sega) )?(?:${re.source})(?: |$)`).test(tail));
      if (!platform) break;
      tail = tail.replace(new RegExp(`^(?:(?:sony|microsoft|nintendo|sega) )?(?:${platform.source})(?: |$)`), '').trim();
    }
    // An explicit conflicting installment is still a conflict when
    // followed by platform or condition metadata instead of a subtitle.
    if (!core.some(w => /^\d+$/.test(w)) && /^(?:[2-9]|1[0-6])(?: |$)/.test(tail)
      && !/^\d+ (?:dis[ck]s?|carts?|umds?|cds?|dvds?|years?|yrs?|days?|months?|players?|copies|pack|games?|sides?|pieces?|screws?|button|buttons|page|pages|in 1)\b/.test(tail))
      return 'Different game - numbered sequel';
    // An explicit remaster suffix changes which release is being sold.
    // Do not infer one from descriptive text later in the listing.
    if (/^(?:hd )?remaster(?:ed)?\b/.test(tail) && !/\bremaster(?:ed)?\b/i.test(product['product-name']))
      return 'Different release: remaster';
    // Review may resolve an unfamiliar prefix, never a sequel conflict.
    if (unknownPrefix) return 'Different game or unconfirmed title prefix';
    // "Genuine game cartridge only" is a physical-media label.
    // Leave other words after "genuine" subject to normal title checks.
    tail = tail.replace(/^genuine (?=(?:game )?(?:cartridge|cart|dis[ck]|umd) only\b)/, '');
    // Keep named editions and other words. The adjective describes only the media here.
    tail = tail.replace(/^pristine (?=(?:cart(?:ridge)?|dis[ck]|umd) only\b|tested(?: 1(?:y| yr| year) guarantee)?$)/, '');
    // "Black" alone is not proof of a black-label printing. Keep the
    // next word when it names another game (Black Flag, Black Ops).
    const color = /^black ([a-z]{3,})\b/.exec(tail);
    if (color && !FLOOR_TITLE_DETAILS.test(color[1]) && !variantWords.includes(color[1])
      && !/^(?:lbl|spine|cover|print|printing|back|bottom|tray|art|artwork|sleeve|border|logo|seal|stripe|jewel|casing|plastic|carton|shell|variant)$/.test(color[1]))
      return 'Different game subtitle or color edition';
    const next = tail.split(' ')[0];
    if (next && !FLOOR_TITLE_DETAILS.test(next)
      && !['standard', 'regular', 'base'].includes(next) && !variantWords.includes(next)) return 'Different game, sequel, or unconfirmed title extension';
  }
  return null;
}
// Exclude only a complete generation token. Switch 2023, Wii Used and
// PlayStation 2000 still identify their systems for direct and catalog checks.
const FLOOR_PLATFORMS = [
  /\b(?:ps1|psx|playstation ?1|playstation(?! [2-5]\b| portable\b| vita\b| vr))\b/, /\b(?:ps2|playstation ?2)\b/, /\b(?:ps3|playstation ?3)\b/,
  /\b(?:ps4|playstation ?4|(?:playstation vr|ps ?vr)(?! ?2))\b/, /\b(?:ps5|playstation ?5|(?:playstation vr|ps ?vr) ?2)\b/, /\b(?:psp|playstation portable)\b/,
  /\b(?:(?:ps|playstation) ?)?vita\b/, /\b(?:xbox ?360|xb360|x360)\b/, /\b(?:xbox ?one|xbone|xb1)\b|\bxbox series [xs](?: [xs])? one\b/, /\bxbox (?:one )?series\b/,
  /\bxbox\b(?! (?:360|one|series))/,
  /\b(?:nintendo ?)?switch ?2\b/, /\b(?:nintendo ?)?switch\b(?! 2\b)/,
  /\b(?:nintendo ?|n)?3ds\b/, /\b(?:nintendo ?|n)?ds\b/, /\bwii ?u\b/, /\bwii\b(?! u\b)/,
  /\b(?:game ?cube|gcn|ngc)\b/, /\b(?:n64|nintendo 64)\b/,
  /\b(?:snes|super nintendo|super nes)\b/, /\b(?:nintendo nes|(?<!super )nes)\b/,
  /\b(?:sega cd|mega cd)\b/, /\b(?:sega genesis|genesis|mega drive)\b/, /\b(?:game ?gear|sgg)\b/,
  /\b(?:gba|gameboy advance|game boy advance)\b/, /\b(?:gbc|(?:game ?boy|gb) color)\b/,
  /\b(?:gameboy|game boy)\b(?! (?:advance|color))/, /\bsega saturn\b/, /\bdreamcast\b/,
  /\batari ?2600\b/, /\batari ?5200\b/, /\batari ?7800\b/, /\batari lynx\b/, /\batari jaguar\b/,
  /\bcoleco ?vision\b/, /\bintellivision\b/,
];
const floorAmazonNeutralPlatform = item => (item.platforms || []).every(p => /^(?:|no operating system|not specified|unknown|n a)$/i.test(norm(p)));
// Normalize only complete Amazon platform fields, including a transcribed
// cover banner. "Saturn" within a game title is not console evidence.
function floorAmazonPlatformLabel(value) {
  const label = norm(value).replace(/\bplaystation([1-5])\b/g, 'playstation $1');
  if (label === 'nintendo entertainment system') return 'nes';
  if (label === 'nintendo64') return 'nintendo 64';
  if (label === 'saturn') return 'sega saturn';
  return label;
}
// One Atari prefix can cover several models. Keep explicit compatibility
// notes separate from the identity of the cartridge being sold.
function floorAtariPlatformConflict(text, product, wanted) {
  const model = /^atari ?(2600|5200|7800)$/.exec(floorGamePlatform(product))?.[1];
  if (!model || floorIsHardware(product)) return false;
  const primary = text.split(/\b(?:compatible with|works (?:on|with)|playable on|plays on)\b/)[0];
  const families = primary.match(/\batari ?(?:2600|5200|7800)\b(?: (?:and |or |atari ?)?(?:2600|5200|7800)\b)*/g) || [];
  return families.some(group => group.match(/\d{4}/g).some(n => n !== model))
    || FLOOR_PLATFORMS.some(re => !wanted.includes(re) && re.test(primary));
}
function floorAmazonPlatformConfirmed(candidate, product) {
 if(product&&[candidate?.title,...(candidate?.platforms||[])].some(t=>t&&floorVintageConflict(t,product)))return false;

  const gb = floorGbAmazon(candidate,product);
  if (gb?.conflict) return false;
  if (gb?.confirmed) return true;

  if (floorXboxReissuePlatformMatch(candidate, product)) return true;
  const system = norm(product?.['console-name']).replace(/^(?:pal|jp) /, '');
  const wanted = FLOOR_PLATFORMS.filter((re) => re.test(system));
  // Amazon sometimes joins the generation to the catalog platform name.
  // Normalize that spelling without treating another generation as a match.
  const platforms = floorAmazonNeutralPlatform(candidate) && candidate.amazonIdentity?.decision === 'match'
    && candidate.amazonIdentity.coverPlatform ? [candidate.amazonIdentity.coverPlatform] : candidate.platforms || [];
  const evidence = [norm(candidate.title).replace(/\bplaystation([1-5])\b/g, 'playstation $1'), ...platforms.map(floorAmazonPlatformLabel)];
  if (evidence.some(s => floorAtariPlatformConflict(s, product, wanted))) return false;
  return wanted.length ? wanted.some((re) => evidence.some((s) => re.test(s))) : evidence.some((s) => hasPhrase(s, system));
}
// Matching depends on identity, not price or verification state. Background
// checks render the same titles repeatedly; retain bounded, immutable answers.
const floorListingMatchCache = new Map();
// Original eBay photos inspected 2026-12-05: both listings show the collector
// outer box, pendant, map and standees despite omitting the edition in the title.
// This confirms contents only, never the price or sold status. Bind the evidence
// to both the item ID and audited title so unrelated/revised listings cannot use it.
const FLOOR_LUNAR_CONTENTS_AUDIT = {
  '960102474559': 'Lunar 2: Eternal Blue Complete CiB (PlayStation 1, 2000)',
  '158302226948': 'Lunar 2: Eternal Blue Complete (Sony PlayStation 2000) Complete In Box Tested',
};
function floorLunarContentsReviewed(sale, product, title = sale.title) {
  const audited = FLOOR_LUNAR_CONTENTS_AUDIT[floorSaleKey(sale)];
  return floorLunarCollectorProduct(product) && !!audited && norm(title) === norm(audited);
}
// Catalog region is supporting evidence only for a recorded PriceCharting row.
// Direct search/Amazon/retailer titles must establish their own region.
// NES cartridge revisions are not sequel numbers. A named five-screw
// release needs affirmative evidence, even on its own catalog page.
const FLOOR_NES_FIVE = /\b(?:5|five)[\s-]*screws?\b/i;
const FLOOR_NES_THREE = /\b(?:3|three)[\s-]*screws?\b/i;
const floorNesGame = product => /^(?:nes|nintendo entertainment system)$/.test(floorGamePlatform(product))
  && !floorToyFamily(product) && !floorIsHardware(product);
const FLOOR_LONG_BOX = /\blong[\s\-‐‑–—]*(?:box|case)\b(?:\s+edition\b)?/i;
const floorPs1Game = product => /^(?:playstation(?: 1)?|ps1|psx)$/.test(floorGamePlatform(product)) && !floorIsHardware(product);
// A numbered replacement can be a real sale of the right game, but
// cannot establish the price of a playable set. Never infer a disc count
// from a sequel number or a condition note about one of the discs.
function floorPartialDiscSet(title, product) {
  title = String(title||'').replace(/\bw\s*\/\s*o(?=\s+(?:the\s+)?dis[ck]\s*#?\s*[1-9]\s*(?:$|[.!;:,\])]))/gi,'without');
  if (!/\bdis[ck]/i.test(title) || floorToyFamily(product) || floorIsHardware(product)) return false;
  // Sellers insert postage or tracking notes between "Disc 1" and
  // "Disc only". Strip just those notes for this check.
  title = String(title).replace(/\b(?:no (?:usps )?tracking|untracked|free shipping)\b/gi,' ');
  const numbered = /\bdis[ck]\s*#?\s*(?:[1-9]|one|two|three|four|five|six)\b/gi;
  if (String(product?.['product-name'] || '').match(numbered)) return false;
  const count = String(title).match(/\b([1-9])\s+of\s+([1-9])\s+dis[ck]s\b/i);
  if (count && +count[1] < +count[2]) return true;
  const discs = [...String(title).matchAll(numbered)];
  // Explicit fractions refer to a single item, unless the listing
  // describes the whole set or the condition of one disc within it.
  if (/\b(?:no|without|missing)\s+(?:the\s+)?dis[ck]s\s*#?\s*[1-9]\b(?!\s+(?:art|sleeves?|cases?|labels?)\b)/i.test(title)) return true;
  if (/\bdis[ck]s?\s*[1-9]\s*(?:&|and|,)\s*[1-9]\s+of\s+[3-9]\s+only\b/i.test(title)) return true;
  if (discs.length === 1 && !/\b(?:all|both|complete|cib|set|dis[ck]s)\b/i.test(title)) {
    const suffix = title.slice(discs[0].index + discs[0][0].length);
    // A repeated marker like "Disc 2 disk only" isn't a two-disc set.
    if (/^\s*[,():-]?\s*dis[ck]\s+only\b/i.test(suffix)
      || /^\s+of\s+[2-9]\b(?!\s+(?:is|has|shows|with|light|minor|case|sleeve|scratches)\b)/i.test(suffix)
      || /\bdis[ck]\s*#?\s*([2-9])\s*\/\s*\1\s+only\b/i.test(title)) return true;
  }
  // Seller titles may put a disc subtitle or format between the
  // number and "only". Keep multi-disc lists and cosmetic notes.
  if (discs.length === 1 && !/\b(?:all|both|complete|cib|set|dis[ck]s)\b/i.test(title)) {
    const tail = title.slice(discs[0].index + discs[0][0].length);
    const label = /^[\s(:-]+([a-z][a-z' -]{0,38}?)[\s):-]+only\b(?!\s+(?:has|shows|needs|with|minor|light|missing|wear|scratches|damage)\b)/i.exec(tail);
    if (label && !/\b(?:and|to|through|manual|case|cover|art|sleeve|label|has|shows|light|minor|wear|scratches|damage)\b/i.test(label[1])) return true;
  }
  // A platform/year can separate the disc number from the loose-only
  // label. Preserve sets, plural counts and notes about individual discs.
  if (discs.length === 1 && /\bdis[ck]\s+only\b/i.test(title)
    && !/\b(?:both|all|complete|cib|dis[ck]s|[2-9][ -]dis[ck](?!\s*#?\s*(?:[1-9]|one|two|three|four|five|six)\b)|set)\b/i.test(title)
    && /^(?:\s|[.,():-])*(?:(?:sony|microsoft|playstation|ps[1-5]|psx|xbox|360|sega|cd|saturn|gamecube|dreamcast|[1-5]|(?:19|20)\d{2}|loose|game|ea|[a-z]+ games)\b[\s.,():-]*)*dis[ck]\s+only\b/i.test(title.slice(discs[0].index + discs[0][0].length))) return true;
  for (const match of discs) {
    const before = title.slice(0, match.index).trimEnd();
    const after = title.slice(match.index + match[0].length).trimStart();
    if (/^(?:[&+\/-]\s*(?:dis[ck]\s*)?#?\d|(?:and|through|to)\b|(?:art|cover|sleeve|case|insert|label|manual)\b)/i.test(after)) continue;
    if (/\bonly(?:\s+the)?$/i.test(before)
      && /^(?:has (?:light |minor )?(?:wear|scratches)|has been resurfaced|is (?:scratched|resurfaced))\b/i.test(after)) continue;
    if (/\b(?:missing|without|no|only|replacement)\s*(?:the\s+)?(?:game\s+)?$/i.test(before)) return true;
    if (/(?:\d|one|two|three|four)\s*(?:[&+\/-]|\band)\s*$/i.test(before) && /\bdis[ck]s?\s*#?\s*(?:\d|one|two|three|four)\b/i.test(before)) continue;
    if (/^(?:of\s+[1-9]\s+)?(?:only\b(?!\s+(?:has|shows|needs|missing|with|light|minor)\b)|replacement\b|(?:is\s+)?(?:not included\b|missing\b(?!\s+(?:the\s+)?(?:manual|case|art|cover|sleeve|insert|label)\b)))/i.test(after)) return true;
  }
  return false;
}
// Ignore a single matching US handheld print code when interpreting the
// title or inventory of included parts. It appears on paperwork too. Keep
// the original title for region, platform, edition and seller evidence.
function floorWithoutHandheldCode(title, product) {
  if (!/\b(?:DMG|CGB|AGB|NTR)-/i.test(title)) return title;
  const prefix = { gameboy:'DMG', gameboycolor:'CGB', gameboyadvance:'AGB', nintendods:'NTR' }[
    floorGamePlatform(product).replace(/\s+/g, '')];
  const codes = String(title).match(/\b(?:DMG|CGB|AGB|NTR)-[A-Z0-9]{2,4}-USA(?:-\d)?(?![-\w])/gi);
  if (!prefix || codes?.length !== 1 || !codes[0].toUpperCase().startsWith(prefix + '-')
    || !/[a-z]/i.test(codes[0].split('-')[1])) return title;
  return title.replace(codes[0], ' ');
}
// Packaging and battery listings can repeat the complete game title.
// An identity approval cannot establish that the game is included or works.
function floorPackageOrSaveIssue(raw, product, description = false) {
  if (!raw || !product) return null;
  if (!/\b(?:case|box|game|dis[ck]s?|cart(?:ridge)?|umd|batter(?:y|ies)|save[sd]?|saving|guide|label)\b/i.test(raw)) return null;
  if (floorIsHardware(product) || floorToyFamily(product)) return null;
  const name = norm(product['product-name']);
  const t = (' ' + norm(raw) + ' ').replace(' ' + name + ' ', ' ').trim();
  // Only a bare inventory. Do not remove "with", "game", "CIB" or condition details.
  if (!description && /\b(?:case|box)\b/.test(t) && /\b(?:manual|booklet)\b/.test(t)) {
    const parts = t.replace(/\b(?:gb[ac]?|game ?boy(?: advance| color)?|original|oem|nintendo)\b/g,' ').replace(/\s+/g,' ').trim();
    if (/^(?:(?:case|box) (?:and )?(?:manual|booklet)|(?:manual|booklet) (?:and )?(?:case|box))$/.test(parts))
      return 'Case and manual listed, game unconfirmed - review';
  }
  const media = t.replace(/\b(?:(?:fast|free|same day) shipping|oem|one owner)$/,'').trim().replace(/\b(?:not|never) (?:missing|without)\b/g,' ')
    .replace(/\b(?:not (?:an? )?empty|no empty) (?:box|case)\b/g,' ');
  if (/\b(?:game(?: card)?|dis[ck]s?|cart(?:ridge)?|umd) (?:(?:is |are )?(?:(?:missing|removed) from (?:the |its )?(?:original )?(?:case|box)|absent|sold separately)|(?:is |are )?missing$)\b/.test(media)
    || /\b(?:no|without|missing) (?:the )?(?:game |physical )?(?:game|dis[ck]s?|cart(?:ridge)?|umd|game card) (?:or |and )?(?:instructions?|inserts?|artwork)(?: only| included)?$/.test(media)
    || /\b(?:empty (?:box|case)(?: (?:and )?(?:manual|booklet|inserts?))?(?: only)?(?: for)?$|(?:box|case) (?:is )?empty$)/.test(media)
    || /\b(?:empty (?:box|case)(?: (?:and )?(?:manual|booklet|inserts?))? for|(?:game |strategy )?guide only|(?:replacement )?label only|(?:box|case) (?:and )?inserts? only)\b/.test(media))
    return 'Missing game media';

  // A statement about cleared save files is different from broken saving.
  if (/\b(?:battery (?:replacement|installation|repair|swap) (?:kit|tools?|parts?)|(?:replacement |save )?batteries for|(?:replacement |save )?batteries only)\b/.test(t)
    || /\b(?:mail in|send (?:us )?your (?:cart|cartridge|game))\b/.test(t) && /\bbatter(?:y|ies)\b/.test(t))
    return 'Battery parts or mail-in work — game not confirmed';
  const note = t.replace(/\b(?:not (?:a )?battery replacement service|no need for battery replacement|(?:saves fine )?after battery replacement|new battery for (?:the )?clock)\b/g,' ')
    .replace(/\bno saves (?:lost|(?:on file )?(?:game saves (?:fine|well)|saves tested))\b(?! (?:but|except|however|yet))/g,' ')
    .replace(/\bnot missing (?:the )?(?:save )?battery\b/g,' ');
  if (/\b(?:(?:save )?battery (?:replacement|repair|installation|swap) service|replace (?:the )?(?:save )?battery service)\b(?! (?:completed|done|performed))/.test(note)
    || /\b(?:(?:new |replacement )?(?:save )?battery(?: replacement| installation)? for|(?:save )?battery only)\b/.test(note)
    || /(?:^| )(?:(?<!new |fresh |installed )save battery|replacement battery|battery replacement|battery installation)$/.test(note))
    return 'Battery or service listing — game not confirmed';
  if (/\b(?:no saves|(?:will not|won t|wont|does not|doesn t|doesnt|cannot|can t|cant) (?:(?:retain|keep|hold) (?:a )?)?sav(?:e|es)|fails? to save|loses? saves|saves (?:do not work|(?:disappear|erased) (?:after shutdown|when powered off))|sav(?:e|ing) (?:function )?(?:(?:is )?broken|not working)|battery (?:is )?missing|missing (?:the )?(?:save )?battery|battery (?:will not|does not|won t|doesn t) hold (?:a )?charge)\b/.test(note))
    return 'Battery or save condition needs review';
  if (/\b(?:(?:new |replacement |save )?battery(?: replacement| service)? (?:is )?(?:needed|required)|(?:needs?|requires?) (?:a )?(?:new )?(?:save )?battery (?:replaced|changed))\b/.test(note.replace(/\b(?:does not|doesn t|doesnt) need\b|\bno (?:new )?battery (?:needed|required)\b/g,' ')))
    return 'Battery or save condition needs review';
  if (/\b(?:(?:saves|save (?:data|files?)) (?:wiped|erased|cleared|lost|disappear) (?:after|when|on) (?:shutdown|power(?:ed)? (?:is )?off|reboot|restart|power cycle)|loses? save (?:data|files?)|(?:intermittent )?sav(?:e|ing) failure)\b/.test(note))
    return 'Battery or save condition needs review';
  if (description && /\bbattery\b/.test(note) && floorGameFaultMismatch(raw, product) === 'Battery or save condition needs review')
    return 'Battery or save condition needs review';
  return null;
}

// Recognize PSP inventories and a single explicit cartridge maintenance note.
// The remaining text still has to pass the platform, edition and game checks.
function floorGameInventoryTitle(raw, product) {
  if (raw && product && /\bumd\b/i.test(raw) && !floorIsHardware(product) && !floorToyFamily(product) && /^(?:psp|playstation portable)$/.test(floorGamePlatform(product))
    && !/\b(?:umd|movie|film|video(?! game)|no|without|missing|only|extra|additional)\b/i.test(String(raw).replace(/\bumd\b/i,'')) && !floorGamePair(product)) {
    const inventory = /\b(?:box\s*(?:&|and)\s*inserts,?\s+umd included|umd included with case and manual|case\s*(?:\+|and)\s*manual\s*(?:\+|and)\s*umd)[.!]*$/i;
    if (inventory.test(raw) && !/\bumd\b/i.test(product?.['product-name'] || ''))
      return raw.replace(inventory, part=>part.replace(/\bumd\b/i,'Disc'));
  }
  if (!raw || !/\b(?:battery|save[sd]?)\b/i.test(raw) || !floorCartridgeGame(product) ||
    floorIsHardware(product) || floorToyFamily(product) || floorGamePair(product)) return raw;
  const match = /(?:[|/]\s*|\s)(?:fresh (?:save )?battery installed|(?:save )?battery (?:replaced|changed)|dead battery replaced,? saves|save (?:files?|data) (?:cleared|erased|deleted)|no saves (?:lost|(?:on file,? )?(?:game saves (?:fine|well)|saves tested))|saves tested and working|does not need (?:a )?new battery)[.!]*$/i.exec(raw);
  if (!match) return raw;
  const left = raw.slice(0,match.index).trim(), name = norm(floorVariantName(product));
  if (!name || !(' '+norm(left)+' ').includes(' '+name+' ') || !floorAmazonPlatformConfirmed({title:left},product)) return raw;
  const extra = norm((' '+norm(left)+' ').replace(' '+name+' ',' '));
  if (!/^(?:(?:nintendo|sega|sony|microsoft) )?(?:game ?boy(?: color| advance)?|gb[ac]?|nes|snes|super nintendo|n64|nintendo 64|ds|3ds|switch(?: 2)?|genesis|game ?gear|ps ?vita)(?: (?:cib|complete|loose|tested|working|(?:cartridge|cart|game) only))*$/.test(extra)) return raw;
  return left;
}

function floorPlatformPhrase(title, product) {
  if (typeof title !== 'string' || !product || floorIsHardware(product) || floorToyFamily(product)) return title;
  const selected = norm(floorVariantName(product)).match(/^(.+) for (nintendo (switch|3ds|ds))$/);
  if (!selected || floorGamePlatform(product) !== selected[2] || selected[1].split(' ').length < 2) return title;
  const token = /\b(?:for\s+)?(?:nintendo\s+)?(switch|3ds|ds)\b/i.exec(title);
  if (!token || token[1].toLowerCase() !== selected[3] || norm(title.slice(0,token.index)) !== selected[1]) return title;
  const rest = title.slice(token.index + token[0].length);
  const metadata = rest.replace(/\b(?:with\s+|w\s*\/\s*|w\s+)(?:manual|case)(?:\s+and\s+(?:case|manual))?\b/gi,' ');
  if (!/^(?:\s|[-:(),.]|\b(?:cib|complete|tested|working|preowned|used|usa|ntsc|nicalis|multiplayer)\b)*$/i.test(metadata)
      && !/^\s*[-:]?\s*write (?:and|&) play your music(?: synth)?(?: nicalis)?\s*$/i.test(rest)) return title;
  if (/[+&/|]/.test(title.slice(0,token.index)) || floorOtherCatalogTitle(title,product)) return title;
  // Strip a parenthetical credit only within this already-limited metadata.
  const tail = rest.replace(/\(([^()]+)\)(?=\s+(?:w\b|with\b))/i, (credit, publisher) => {
    const known = new RegExp('^(?:' + FLOOR_PUBLISHER_CREDIT.source + ')$', 'i');
    return known.test(publisher) && !selected[1].includes(norm(publisher)) ? ' ' : credit;
  });
  return title.slice(0,token.index) + 'for ' + selected[2] + tail;
}

function floorOmittedGame(title,product) {
  if(!product || floorIsHardware(product) || floorToyFamily(product))return false;
  const text=String(title || '').replace(/\bnot\s+(?:missing|without)\s+/gi,' ');
  // Require a complete absence statement. "No case or disc damage" says nothing is missing.
  if(/\b(?:(?:no|missing|without|w\s*\/\s*o)\s+(?:the\s+)?(?:manual|box|case|booklet|artwork)\s*(?:and|or|&|\/)\s*|(?:does\s+not|doesn['’]?t)\s+(?:come\s+(?:w\/|with)|include)\s*)(?:the\s+)?(?:game\s+)?(?:dis[ck]s?|cart(?:ridge)?|umd|game card|game)\b(?=\s*(?:$|[.!;:,\])]|included\b))/i.test(text))return true;
  const missing=/\b(?:no|without|missing|w\s*\/\s*o)\s+(?:(?:the|a)\s+)?(?:physical\s+)?(?:game\s+)?(?:dis[ck]s?|cart(?:ridge)?|umd|game card|game)\b(?=\s*(?:$|[.!;:,\])]|(?:included|only)\b|(?:w\/\s*|with\s+)(?:the\s+)?(?:manual|box|case|artwork)\b|(?:or|and|&|\/)\s*(?:game|dis[ck]s?|manual|case|box|cart(?:ridge)?|umd)\s*(?:$|[.!;:,\])]|included\b)))/i;
  return floorExplicitMediaTail(title,product) || missing.test(text) && !missing.test(product['product-name']);
}

function floorDownloadOnly(title,product){
 if(!title||!/\b(?:download|physical)\b/i.test(title)||!product||floorToyFamily(product)||floorIsHardware(product))return false;
 const selected=norm(product['product-name']);
 const text=(' '+norm(title)+' ').replace(' '+selected+' ',' ');
 const exclusive=/\b(?:(?:digital )?download only|only (?:a )?digital download|no physical (?:copy|game|media))\b/g;
 for(const match of text.matchAll(exclusive)){
   const before=text.slice(0,match.index).trim();
   const after=text.slice(match.index+match[0].length).trim();
   if(/\b(?:dlc|bonus|soundtrack|ost|manual|map|expansion|add on|extra content|season pass|bonus content|updates?|additional content)(?: is| as)?$/.test(before)
      || /^(?:(?:for|as|of) (?:the )?)?(?:dlc|bonus|soundtrack|ost|manual|map|expansion|add on|season pass|extra content|updates?)\b/.test(after)
      || /\b(?:not|isn t|isnt)(?: a)?$/.test(before)
      || /\b(?:dlc|manual|soundtrack|bonus content) (?:is )?(?:available )?(?:by|as|via)$/.test(before))continue;
   return true;
 }
 return false;
}

function floorBudgetName(text){
  return String(text||'').replace(/\bplayer['’]?s[\s‐‑–-]*choice\b/gi,"Player's Choice")
    .replace(/\bnintendo[\s‐‑–-]*selects\b/gi,'Nintendo Selects')
    .replace(/\b(greatest|playstation|platinum)[\s‐‑–-]*hit\s*s\b/gi,'$1 Hits');
}
function floorRemoteNotes(text) {
 return text.replace(/\b(?:requires?|works with|compatible with|needs?|without|no) (?:the )?(?:wii[ -]?(?:remote|mote)(?:[ -]plus)?)\s*(?:and|&|\+)\s*(?:wii )?nunchu(?:c)?k\b(?!\s+(?:included|provided))/gi,' ')
    .replace(/\b(?:wii[ -]?(?:remote|mote)(?:[ -]plus)?|wii motion[ -]?plus)(?: (?:is|are))? (?:not included|sold separately|required|needed)\b/gi,' ')
    .replace(/\b(?:requires?|without|no|needs?) (?:a |the )?(?:wii[ -]?(?:remote|mote)(?:[ -]plus)?|wii motion[ -]?plus)\b/gi,' ');
}
function floorWiiExtras(title,product) {
 if(!/^wii(?: u)?$/.test(floorGamePlatform(product)) || /\b(?:controller|remote|wiimote|bundle|nunchu(?:c)?k|motion[ -]?plus)\b/i.test(product['product-name']))return false;
 const text=norm(String(title).replace(/[+&]/g,' plus '));
 const gear=/\b(?:(?:wii )?(?:remotes?|controllers?|nunchu(?:c)?ks?)|wii ?motes?|(?:wii )?motion ?plus adapters?)\b/g;
 for(const part of text.matchAll(gear)){
   const before=text.slice(0,part.index).trim().replace(/(?:\b(?:original|oem|official|nintendo|wireless|gold|golden|red|blue|green|yellow|pink|white|black|wii|a|an|the) ?)+$/,'').trim();
   const quantity=/\b(?:[2-9]x?|two|three|four|x[2-9])$/.test(before);
   const after=text.slice(part.index+part[0].length).trim().replace(/^plus /,'');
   const lead=before.replace(/\b(?:[1-9]x?|one|two|three|four|x[1-9])$/,'').trim();
   if(/\b(?:no|without|missing|not include|not including|w o|requires?|needs?|supports?|compatible with|works with|for use with)$/.test(lead)
     || /^(?:(?:is|are) )?(?:not included|sold separately|missing|required|compatible|needed)\b/.test(after))continue;
   if(/adapters?$/.test(part[0])&&!quantity)continue;
   if(quantity||/\b(?:with|w|includes?|including|plus|and)$/.test(lead)||/^(?:(?:is|are) )?(?:included|provided)\b/.test(after))return true;
 }
 return false;
}

const floorSystem32=/\b(?:sega (?:genesis )?32x|genesis 32x)\b/;
const floorSystemMaster=/\b(?:sega )?master system\b/;
FLOOR_PLATFORMS.push(floorSystem32,floorSystemMaster);
function floorVintageConflict(title,product){
 const sys=floorGamePlatform(product);
 if(!/^(?:atari (?:2600|5200|7800|lynx|jaguar)|(?:sega )?(?:master system|32x|genesis|game ?gear|cd|saturn|dreamcast)|sega mega drive)$/.test(sys)
    || floorIsHardware(product)||floorToyFamily(product))return false;
 const stem=String(title||'').split(/\b(?:compatible with|works (?:on|with)|playable on|plays on|runs on|requires)\b/i)[0];
 const model=/^atari (2600|5200|7800)$/.exec(sys)?.[1];
 if(model){
   const raw=stem.replace(/(?:[$#]|\b(?:sku|item|serial|catalog|model|no\.?|cat\.?))\s*[:#-]?\s*(?:2600|5200|7800)\b/gi,' ');
   if([...raw.matchAll(/\b(?:2600|5200|7800)\b/g)].some(m=>m[0]!==model&&!norm(product['product-name']).split(' ').includes(m[0])))return true;
 }
 const game=norm(floorVariantName(product));
 let plain=(' '+norm(stem)+' ').replace(' '+game+' ',' ').trim();
 // A 32X label can name the required host console. Keep the accessory name distinct.
 if(sys==='sega 32x')plain=plain.replace(/\b(?:sega )?genesis 32x\b/g,'sega 32x');
 const wanted=FLOOR_PLATFORMS.filter(re=>re.test(sys));
 if(!wanted.length)return false;
 // Only hold explicit mixed names and conflicts, never infer identity from an absent platform.
 const has=FLOOR_PLATFORMS.filter(re=>re.test(plain));
 return has.some(re=>!wanted.includes(re));
}

function floorOnlyPackaging(title,product){
 if(!title||!/\b(?:clam[ -]?shell|cover|sleeve)\b/i.test(title)||!product||floorIsHardware(product)||floorToyFamily(product))return false;
 const part=String.raw`(?:clam[ -]?shell|(?:front |back |replacement )?cover|(?:paper |cardboard |outer |slip )?sleeve)`;
 const alone=new RegExp('\\b(?:empty (?:original |oem )?clam[ -]?shell|'+part+' only|only (?:the )?(?:original |oem )?'+part+')\\b(?!\\s+(?:has|have|is|shows?|needs?|with|wear|damage|scratches|missing|slightly|light|minor|in|was|were|torn|damaged|cracked)\\b)','i');
 const matched=alone.exec(title);
 if(!matched||alone.test(product['product-name']))return false;
 const before=title.slice(0,matched.index);
 if(/\b(?:not|isn['’]?t)\s+(?:just |the )?$/i.test(before))return false;
 if(/\b(?:dis[ck]s?|cartridge|cart|umd|game)\s*(?:and|with|w\/|&|\+)\s*(?:the |original |oem )?$/i.test(before)
   && !/\b(?:no|without|missing|w\/o)\s+(?:the )?(?:dis[ck]s?|cartridge|cart|umd|game)\b/i.test(before))return false;
 return true;
}

// Do not treat a seller's authenticity claim as positive proof of identity.
function floorCopyConcern(title,product,detail=false){
 if(!title||!product||!/(?:repl[ií]ca|boot[\s-]*leg|counterfeit|fakes?|authentic|genuine|original|oem|official|authorized|re[\s-]*pro)/i.test(title))return null;
 if(floorIsHardware(product)||floorToyFamily(product))return null;
 let line=' '+norm(title)+' ';
 const stem=norm(floorVariantName(product));
 if(stem)line=line.replace(' '+stem+' ',' ');
 if(detail){
  // Keep plot summaries, return policies and hypotheticals out of this gate.
  if(/\b(?:if|unless|may|might|sometimes|depending|warranty|returns? policy)\b/.test(line))return null;
  if(!/^(?:(?:(?:this|the|our) )?(?:it|copy|item|game|product|listing|game card|cart(?:ridge)?|dis[ck]|umd) (?:is |was |is a |is an |is for |is for a )?|this is |you (?:will )?receive |includes? )?(?:an? )?(?:re ?pro(?:duction)?s?|counterfeit|boot ?leg|fake|replica|not (?:an? )?(?:authentic|genuine)|non authentic|unauthorized|unofficial)\b(?=\s*(?:$|(?:game|copy|version|cart(?:ridge)?|dis[ck]|umd|release|item|product|manual|box|label|case|tested|working|and|with)\b))/.test(line.trim()))return null;
 }
 const hold='Game authenticity unconfirmed — check original copy';
 // Preserve the existing repro exclusion. Never remove a second contradictory label.
 if(/\b(?:repro|reproduction)\b/.test(line))return hold;
 line=line.replace(/\b(?:not|isn t|isnt|no|never|without) (?:an? )?(?:boot ?legs?|counterfeits?|fakes?|replicas?|re ?productions?)\b/g,' ');
 if(/\b(?:re ?pro(?:duction)?s?|boot ?legs?|counterfeits?|replicas?|fakes?)\b|\b(?:(?:not|isn t|isnt|no) (?:an? )?(?:100 (?:percent )?)?|non ?|not sure (?:if |it is )?)(?:authentic|genuine)\b|\b(?:not|isn t|isnt) 100 (?:percent )?(?:oem|original)\b|\b(?:authenticity (?:not (?:verified|confirmed|guaranteed)|unconfirmed|unknown)|cannot (?:confirm|verify|guarantee) authenticity)\b|\b(?:unauthorized|unofficial) (?:game|cart(?:ridge)?|dis[ck]|umd|copy|copies|version|release)\b/.test(line))return hold;
 return null;
}

function floorCompetingSubtitle(title,product) {
 if(!product||floorIsHardware(product)||floorToyFamily(product)||floorGamePair(product))return false;
 const name=floorVariantName(product);
 const words=text=>floorTitleWords(floorIdentityPlatformTitle(String(text).replace(/\bsuper nintendo\b/gi,'Nintendo')))
   .filter(w=>/^[a-z]{3,}$/.test(w)&&(!FLOOR_TITLE_DETAILS.test(w)||w==='super')
     && !/^(?:legend|special|deluxe|limited|edition|version|collectors?|remake|remastered|gameboy|advance|color|nintendods|xboxone|one|vita|psvita|dreamcast|gamegear|genesis|saturn|oem|genuine|authenticity|tested|plays|play|playable|fully|functional|perfect|perfectly|nice|cleaned|beautiful|quality|greatest|hits|like|boxart|only|loose|cartridge|media|battery|save|saves|replacement|factory|graded|sealed|wrap|tested|includes|included|manual|artwork|art|ship|ships|delivery|same|day|next|seller|returns|feedback|see|photo|pictures|read|description|minty|vgc|euc|shape|perfect|amazing|gently|preowned|esrb|rated|platinum|selects)$/.test(w));
 const base=words(name);
 if(base.length<2)return false;
 // Exclude only a delimited ownership note in a subtitle comparison.
 const sellerText=String(title).replace(/([&/|])\s*(?:one|1)[ -]+owner\b/gi,'$1 ');
 let list=words(sellerText);
 let first=list.indexOf(base[0]);
 if(first<0){
   // Only expand a prefix to test a contradiction. Never use an
   // expansion here to establish an affirmative match.
   const full=norm(name).replace(/^the /,'').split(' ');
   const tokens=norm(sellerText).split(' ');
   for(let i=Math.min(6,full.length-1);i>=2;i--){
     const prefix=full.slice(0,i),initial=prefix.map(w=>w[0]).join('');
     if(!tokens.includes(initial)||FLOOR_TITLE_DETAILS.test(initial)||/^(?:usa|us|jp|uk|oem|eu|euc|rpg|hd|ntsc|pal|gb|gbc|vgc|dlc|esrb|jpn|xl|xlr)$/.test(initial))continue;
     const clone=tokens.slice();
     clone[clone.indexOf(initial)]=prefix.join(' ');
     list=words(clone.join(' '));first=list.indexOf(base[0]);
     if(first>=0)break;
   }
   if(first<0)return false;
 }
 let split=1;
 while(split<base.length&&base[split]===list[first+split])split++;
 if(split===base.length)return false;
 const a=base.slice(split),b=list.slice(first+split);
 if(!b.length)return false;
 // Retain common final words only when the actual subtitle is missing.
 // Liberty City Stories vs Vice City Stories must compare Liberty vs Vice.
 while(a.length>1&&b.length>1&&a.at(-1)===b.at(-1)){a.pop();b.pop()}
 if(!a.length||!b.length||a.some(w=>b.includes(w)))return false;
 // A consonant skeleton alone conflates Team and Time. Require actual vowel omission.
 const dropsVowels=(short,long)=>{
  let i=0;
  for(const c of long){if(c===short[i])i++;else if(!/[aeiou]/.test(c))return false;}
  return i===short.length;
 };
 const close=(x,y)=>{
   if(x===y||[x,y].sort().join(' ')==='night nite')return true;
   if(x.length<3||y.length<3)return false;
   if(x.length>y.length)[x,y]=[y,x];
   if(x[0]===y[0]&&(y.startsWith(x)||x.length>=4&&x.length<y.length&&x.replace(/[aeiou]/g,'')===y.replace(/[aeiou]/g,'')&&dropsVowels(x,y)))return true;
   if(y.length-x.length>1||y.length<4)return false;
   let i=0;while(i<x.length&&x[i]===y[i])i++;
   if(y.length===4&&x[0]!==y[0])return false;
   if(y.length>x.length)return x.slice(i)===y.slice(i+1);
   return x.slice(i+1)===y.slice(i+1)||x[i]===y[i+1]&&x[i+1]===y[i]&&x.slice(i+2)===y.slice(i+2);
 };
 const abbr=norm(name).split(' ').map(w=>w[0]).join('');
 const possible=new Set([abbr,a.map(w=>w[0]).join(''),base.map(w=>w[0]).join('')]);
 const at=norm(name).split(' ').lastIndexOf(base[split-1]);
 if(at>=0)possible.add(norm(name).split(' ').slice(at+1).map(w=>w[0]).join(''));
 if(b.some(w=>possible.has(w))||close(a.join(''),b.join(''))||a.some(x=>b.some(y=>close(x,y))))return false;
 return true;
}


// Two adjacent groups of initials are less evidence than a named subtitle.
// Keep explicit platform, full-word alignment and mandatory independent review.
function floorPairedInitials(title,product,words){
 if(words.length<4||words.length>13||words.some(w=>!/^[a-z]+$/.test(w)))return null;
 const reserved=w=>FLOOR_TITLE_DETAILS.test(w)||/^(?:oem|hd|sd|goty|jrpg|rpg|ugc|umd|nfr|euc|vgc|cart|dlc|ntsc|jpn|nsw|esrb|xl|gb|gba|gbc|vga|wata|psa|rom|tbd|uk|eu|us|usa|jp|na|gc|ngc|gcn|ps|xb|ns|vr|lot|box|art|tag|new|sec|wts|bin|exp|wiiu|usg|sns|sfc|psv|cgc|dvd|cd|bst|nib|bnib|cib|bnew|nsib|bnwt|nwt|nfs|vg|nm|nmib|nmmt|ex|exmt|bgs|no|yes|etc)$/.test(w);
 const tokens=[...title.matchAll(/(?=\b(([a-z]{2,6})[\s:.-]+([a-z]{2,6}\d{0,2}))\b)/gi)];
 for(const base of [words, ...(words[0]==='the'?[words.slice(1)]:[])]){
  for(let split=Math.min(6,base.length-2);split>=2;split--){
   const head=base.slice(0,split),tail=base.slice(split);
   const initials=a=>a.map(w=>w[0]).join('');
   const pair=initials(head),remaining=initials(tail);
   if((pair!=="nfs"&&reserved(pair))||reserved(remaining)||words.includes(pair)||words.includes(remaining))continue;
   for(const token of tokens){
    const prefix=token[2].toLowerCase(),next=token[3].toLowerCase();
    if(prefix!==pair||reserved(next)||words.includes(next))continue;
    if(!floorAmazonPlatformConfirmed({title},product))continue;
    if(next===remaining){
     const expanded=title.slice(0,token.index)+words.join(' ')+title.slice(token.index+token[1].length);
     return {expanded,review:true,paired:token[1]};
    }
    if((token[3]===token[3].toUpperCase()||/\d$/.test(next)||next.length===2)&&next.length<=4)
     return {expanded:title,conflict:'Different or unconfirmed game subtitle initials'};
   }
  }
 }
 return null;
}


// Negative evidence only. This is never a new way to approve an item.
function floorUnlinkedGame(title,p,reason){
 if(!p||!FLOOR_AI_AMBIGUOUS.has(reason)||floorToyFamily(p)||floorIsHardware(p)||floorGamePair(p))return null;
 const full=floorVariantName(p),name=norm(full),text=norm(title);
 const issue='Different or unconfirmed game subtitle';
 // The original and the enhanced game can be sold on the same platform.
 // "Ultra Rare" and "Super Nintendo" do not name a separate game.
 const labels=text.replace(/\bultra rare\b|\bsuper nintendo\b/g,' ');
 const sf=/^((?:ultra |super )?)street fighter (?:iv|4|ii|2)\b/.exec(name);
 if(sf){
   const other=/\b((?:ultra |super )?)street fighter (?:iv|4|ii|2)\b/.exec(labels);
   if(other&&other[1]!==sf[1])return issue;
 }
 if(reason!=='Listing does not confirm the selected game or product')return null;
 const core=floorTitleWords(full),tokens=floorTitleWords(floorIdentityPlatformTitle(String(title)
    .replace(/\bwii(fit|sports|play|party|music)\b/gi,'Wii $1')
    .replace(/(?<![a-z][.-])\b([a-z])[.-]([a-z])\b(?![.-][a-z])\.?/gi,'$1$2')
    .replace(/\bnintendo\s+64\b/gi,'N64')));
 const useful=w=>/[a-z]/.test(w)&&!FLOOR_TITLE_DETAILS.test(w)
   && !/^(?:ntsc|rated|esrb|euc|vgc|oem|nm|hd|sd|jpn|xl|ps|gc|ngc|gcn|uk|ca|na|jp|usa|gb|ns|nsw|xb|umd|genuine|cartridges?|manual|loose|complete|tested|only|preowned|minty|sealed|shape|delivery|cd|dvd|new|slipcover|steelbook|gameboy|dreamcast|genesis|saturn|handheld|serial|guaranteed|works|ntscu|system|console|color|save|battery|label|case|shipping|cover|art|discs?|disks?|message|returns|unopened|opened|vg|ex|no|by|of|on|to|at|or|is|as|it|in|and|my|up|vs|me|tv|go|an|so|if|do|we|w|a)$/.test(w);
 const wanted=core.filter(useful),listed=tokens.filter(useful);
 if(!wanted.length||!listed.length)return null;
 const chunks=norm(full).split(' '),acronyms=new Set();
 for(const set of [core,chunks]){
  for(let i=0;i<set.length;i++){
   let initials='';
   for(let j=i;j<Math.min(i+8,set.length);j++){
    initials+=set[j][0];
    if(j>i)acronyms.add(initials);
   }
  }
 }
 // Two letters immediately after a series word may name another subtitle.
 // Restrict this to missing titles. Keep matching initials, seller grades,
 // platform abbreviations and otherwise complete title words.
 const adjacent=tokens.filter(w=>!/^(?:n64|nes|snes|nintendo|gba|gbc|gb|gameboy|advance|gcn|ngc|ds|3ds|nds|psp|vita|sony|ps[1-5]|psx|xbox|x360|switch)$/.test(w)||wanted.includes(w));
 for(let i=0;i<adjacent.length-1;i++){
  const part=adjacent[i],next=adjacent[i+1];
  if(!wanted.includes(part)||!useful(next)||!/^[a-z]{2}$/.test(next)||core.includes(next)||acronyms.has(next))continue;
  const at=core.indexOf(part),rest=core.slice(at+1).filter(useful);
  if(rest.length&&!rest.some(w=>tokens.includes(w))&&!rest.some(w=>w.startsWith(next)))return issue;
 }
 if(listed.some(w=>wanted.includes(w)||acronyms.has(w.replace(/\d+$/,''))))return null;
 const plausible=(a,b)=>{
  if(a===b)return true;
  if(Math.min(a.length,b.length)<3)return false;
  if(a.startsWith(b)||b.startsWith(a))return true;
  if(Math.abs(a.length-b.length)>1)return false;
  if(a.length>b.length)[a,b]=[b,a];
  let at=0;while(at<a.length&&a[at]===b[at])at++;
  if(a.length!==b.length)return a.slice(at)===b.slice(at+1);
  return a.slice(at+1)===b.slice(at+1)||a[at]===b[at+1]&&a[at+1]===b[at]&&a.slice(at+2)===b.slice(at+2);
 };
 if(plausible(wanted.join(''),listed.join(''))||listed.some(w=>wanted.some(x=>plausible(w,x))))return null;
 if(listed.some(w=>w.length>=4))return 'Different game - no matching title evidence';
 return null;
}

function floorReviewBlocked(cur,sale,quick){
 return quick ? !!floorSaleReleaseMismatch(sale.title,cur.product,sale.sourcePcConsole,true)
              : !!floorSaleListingMismatch(sale,cur.product,sale.title,true);
}

// Do not infer an identity from a qualifier on its own.
function floorNamedRelease(title,p){
 const product=p?.['product-name'];
 if(!title||!product||! /^(?:wii (?:sports|play|fit)|pok[eé]mon )/i.test(product)||floorIsHardware(p)||floorToyFamily(p)||floorGamePair(p))return null;
 const name=norm(floorVariantName(p)),issue='Different or unconfirmed game subtitle';
 if(/^pokemon (?:(?:ultra )?(?:sun|moon)|x|y|(?:omega )?ruby|(?:alpha )?sapphire)$/.test(name)){
  const text=norm(title).replace(/\bultra rare\b/g,' ');
  const releases=[...text.matchAll(/\bpokemon (?:(?:ultra )?(?:sun|moon)|x|y|(?:omega )?ruby|(?:alpha )?sapphire)\b/g)];
  if(releases.some(x=>x[0]!==name)||/\bpokemon (?:x (?:and )?y|y (?:and )?x)\b/.test(text))return issue;
  if(/^pokemon (moon|sun)$/.test(name)&&text.includes('ultra '+name.split(' ')[1]))return issue;
 }
 if(floorGamePlatform(p)!=='wii')return null;
 const selected=/^wii (sports|fit|play)(?: (resort|plus|motion))?$/.exec(name);
 if(!selected)return null;
 // "Wii Fit+" names the game. "Wii Fit + manual" can just list contents.
 const text=norm(String(title).replace(/\bwii(fit|sports|play|party|music)\b/gi,'Wii $1')
    .replace(/\bwii sports resorts\b/gi,'Wii Sports Resort')
    .replace(/\bfit\+(?=\s|$)/gi,'Fit Plus ')
    .replace(/\bfit\s*\+(?=\s*(?:$|[().!]|(?:wii|nintendo|cib|complete|tested|used|game|disc)\b))/gi,'Fit Plus '));
 const series=/\bwii (sports|fit|play|party|music)(?: (resort|plus|motion))?\b/.exec(text);
 if(!series)return null;
 if((text.match(/\bwii (sports|fit|play|party|music)\b/g)||[]).length>1)return 'Repeated Wii game name - confirm release and contents';
 if(selected[1]!==series[1])return issue;
 if(selected[2]===series[2])return null;
 if(!selected[2]){
  if(series[2]==='motion'&&/\bmotion plus (?:required|compatible|supported)\b/.test(text))return null;
  if(series[2]==='plus'&&/\bfit plus (?:manual|case|box|inserts?|paperwork|instructions|booklet)\b/.test(text))
    return 'Wii Fit Plus or included packaging - game edition unclear';
  return issue;
 }
 if(!text.split(' ').includes(selected[2])&&!text.split(' ').includes(selected[2][0]))return issue;
 return null;
}

function floorMixedRelease(raw,p,reviewed){
 const product=p?.['product-name'];
 if(!raw||!product||floorToyFamily(p)||floorIsHardware(p)||floorGamePair(p))return null;
 const joins=/\s*(?:[&+\/|]|\b(?:and|or)\b)\s*/i;
 const sf=/^(?:super |ultra )?street fighter (?:ii|2)(?: turbo)?$/i;
 if(!joins.test(raw)&&!sf.test(product)&&!(reviewed&&joins.test(product)))return null;
 if(/\b(?:A\+{1,2}|free shipping)\s*(?:[&\/|]\s*)?(?:(?:sony|nintendo|sega|microsoft)\s+)?(?:psp[- ]?[123]\d{3}|(?:(?:3ds|gba|psp|ps[1-5]|wii|switch|snes|nes|n64|xbox(?: 360| one)?|gamecube|ds)\s+)?(?:console|controller|charger|handheld))\b/i.test(raw))return 'Console/hardware bundle, not the game';
 const name=floorVariantName(p),core=floorTitleWords(name),base=core.join(' ');
 if(core.length<2||/\b(collection|anthology|compilation|trilogy|bundle)\b/i.test(product))return null;
 const reason='Multiple-game title list — review';
 const edition='Different or unconfirmed game subtitle';
 const full=floorTitleWords(raw).join(' ');
 const has=(field,phrase)=>(' '+field+' ').includes(' '+phrase+' ');
 if(sf.test(name)){
   const seen=/\b((?:super |ultra )?)street fighter 2( turbo)?\b/.exec(full.replace(/\bsuper nintendo\b/g,' '));
   if(seen&&seen[0]!==base)return edition;
   if([...full.matchAll(/\bstreet fighter 2( turbo)?\b/g)].some(m=>!!m[1]!==base.endsWith(' turbo')))return edition;
 }
 if(reviewed&&joins.test(name)){
   // A printed compilation separated by a slash needs evidence of both sides.
   // Only veto the exact name of one game by itself. Do not map a short
   // title to the whole package or infer anything from a bare conjunction.
   const listed=full.split(' ').filter(w=>!FLOOR_TITLE_DETAILS.test(w));
   if(/\s\/\s/.test(name)&&listed.length){
    const sides=name.split(/\s+\/\s+/).map(side=>floorTitleWords(side).filter(w=>!FLOOR_TITLE_DETAILS.test(w)));
    if(sides.length===2&&sides.every(a=>a.length>=2)&&sides.some(a=>a.join(' ')===listed.join(' ')))return 'Unconfirmed compilation - only one game named';
   }
   if(!joins.test(raw)&&core.length>=3&&listed[0]===core[0]&&!core.includes(listed[1])){
    if(/^[2-9]$/.test(listed[1])&&!core.some(w=>/^\d+$/.test(w)))return edition;
    if(listed.length>=3&&listed.slice(1).every(w=>/^[a-z]{3,}$/.test(w)&&!core.includes(w))
        &&/^[a-z]{4,}$/.test(listed[1])&&listed[1][0]!==core[1][0]
        && !listed.some(w=>/^(?:cleaned|minty|warranty|tested|plays|ships|owner|saves|beautiful|shipping|great|shape|sleeve)$/.test(w)))return edition;
   }
 }
 if(!joins.test(raw))return null;
 const fields=String(raw).replace(/(?<![a-z][.-])\b([a-z])[.-]([a-z])\b(?![.-][a-z])\.?/gi,'$1$2')
                 .split(joins).map(field=>floorTitleWords(field).join(' '));
 if(fields.length<2)return null;
 if(joins.test(name))return null;
 // These short release labels double as product metadata in other series.
 // Only treat them as versions for the selected franchise.
 if(/^wii (?:fit|play|sports)(?: plus| motion| resort)?$/.test(base)&&floorGamePlatform(p)==='wii'){
  const family=/^(?:fit(?: plus)?|play(?: motion)?|sports(?: resort)?|resort|party|music)\b/;
  const found=fields.findIndex(s=>/\bwii (fit|play|sports)\b/.test(s));
  if(found>=0&&fields.some((s,i)=>i!==found&&family.test(s)))return reason;
 }
 if(/^pokemon (?:red|blue|yellow|gold|silver|crystal|ruby|sapphire|emerald|diamond|pearl|platinum|black|white|x|y|sun|moon|ultra sun|ultra moon|sword|shield|scarlet|violet)$/.test(base)){
   const version=/^(?:red|blue|yellow|gold|silver|crystal|ruby|sapphire|emerald|diamond|pearl|platinum|black|white|x|y|(?:ultra )?sun|(?:ultra )?moon|sword|shield|scarlet|violet)\b/;
   const found=fields.findIndex(s=>/\bpokemon \w+/.test(s));
   if(found>=0&&fields.some((s,i)=>i!==found&&version.test(s)&&!/^(?:black|red|blue|gold|silver|white) (?:label|case|box|shell|cartridge|cart)\b/.test(s)))return reason;
 }
 const at=fields.findIndex(s=>has(s,base));
 if(at<0)return null;
 const sibling=fields.filter((s,i)=>i!==at&&s&&!has(s,base));
 for(const field of sibling){
  // Repeated ending immediately followed by a named release qualifier.
  for(let pos=1;pos<core.length;pos++){
   const ending=core.slice(pos).join(' ');
   if(field.startsWith(ending+' ')&&/^(?:turbo|plus|deluxe|remake|remaster(?:ed)?|ultimate|royal|redux)\b/.test(field.slice(ending.length+1)))return reason;
  }
 }
 if(!reviewed)return null;
 // A separate short code after the entire title must not contradict it.
 // Do not override complete catalog conjunctions, initialisms, grades or platforms.
 const initials=new Set();
 for(const words of [core,norm(name).split(' ')])for(let i=0;i<words.length-1;i++){
  for(let j=i+2;j<=words.length;j++)initials.add(words.slice(i,j).map(x=>x[0]).join(''));
 }
 const reserved=w=>FLOOR_TITLE_DETAILS.test(w)||/^(?:nm|vg|ex|euc|vgc|oem|hd|sd|rpg|umd|nfr|dlc|jpn|nsw|esrb|xl|vga|psa|rom|uk|jp|na|ngc|gcn|ps|xb|ns|vr|lot|art|tag|sec|bin|usg|sns|sfc|psv|cgc|dvd|cd|nib|nfs|yes|etc|bag|key|top|old|now|map|pin|ad|ads|cut|pad|day|one|all|has|the|it|as|is|to|at|or|of|set|buy|new|got|and|see)$/.test(w);
 for(const field of sibling){
  const words=field.split(' '),distinct=words.filter(w=>!reserved(w)&&!/^\d+$/.test(w));
  // Short separate initials followed only by system and condition.
  if(distinct.length===1&&/^[a-z]{2,3}$/.test(distinct[0])&&!initials.has(distinct[0])&&!core.includes(distinct[0])
    && words.every(w=>w===distinct[0]||FLOOR_TITLE_DETAILS.test(w)))return reason;
  // "Super" frequently starts the second game. Preserve platform/grade uses.
  if(words[0]==='super'&&distinct.length&&distinct.every(w=>/^[a-z]{4,}$/.test(w)&&!core.includes(w))
    && !/^(?:nice|cleaned|shape|fast|rare|minty|quality|beautiful|sharp|smooth)$/.test(distinct[0]))return reason;
 }
 return null;
}

// Only remove the plus from a terminal postage claim, allowing an
// optional condition or a plain platform at the end. Keep shipping data.
function floorPostagePlus(raw,p,grades){
 if(!raw||!raw.includes('+')||!p||floorToyFamily(p)||floorIsHardware(p))return raw;
 if(/\b(?:console|system|controller|charger|handheld|psp[- ]?[123]\d{3}|gba sp|ds lite|3ds xl)\b/i.test(raw))return raw;
 const text=raw.replace(/(^|\s)\+(?=\s*free shipping\b)/gi,(match,space,i,s)=>{
   const tail=s.slice(i+match.length).replace(/^\s*free shipping\b/i,'');
   if(!/^[a-z0-9\s.,!()-]*$/i.test(tail))return match;
   const ending=norm(tail);
   if(!ending||/^(?:cib|complete|used|tested)$/.test(ending))return space;
   const plain=/^(?:(?:nintendo|sega|sony|microsoft) )?(?:wii(?: u)?|switch|gamecube|game cube|game ?boy(?: advance| color)?|gba|gbc|nes|snes|n64|3ds|ds|psp|ps ?vita|ps[1-5]|playstation [1-5]|xbox(?: 360| one)?|dreamcast|genesis|saturn)$/;
   return plain.test(ending)&&floorAmazonPlatformConfirmed({title:ending},p)?space:match;
 });
 if(!grades)return text;
 // Reject other model or equipment claims. Ignore only an isolated grade.
 return text.replace(/(\sA)\+{1,2}(?=\s*(?:(?:nintendo )?(?:3ds|ds|gba|game ?boy(?: advance| color)?|psp|ps ?vita))?\s*$)/gi,'$1');
}

const floorSellerField=/(n\s*\.?\s*m\.?\+{0,2}|v\s*\.?\s*g\.?\+{0,2}|vguc|vgc|oem|c\s*\.\s*i\s*\.\s*b\.?|same[ -]day shipping|(?:1|one)[ -]owner|super nice|high quality|non[ -]smoking home|30[ -]day returns)/i;

// leaves the full product name, a known platform and nothing unexpected.
function floorSellerWording(title,p){
 if(!title||!p||!/\b(?:n\.?m|v\.?g|vguc|vgc|oem|c\s*\.\s*i|same|1|one|super|high|non|30)\b/i.test(title))return title;
 const tail=new RegExp('(?:\\s*(?:[&/|,]| - )\\s*|\\s+)'+floorSellerField.source+'(?=$|\\s)','gi');
 const candidates=[...title.matchAll(tail)];
 if(candidates.length!==1||floorToyFamily(p)||floorIsHardware(p)||floorGamePair(p))return title;
 const {index}=candidates[0],word=candidates[0][0];
 const name=norm(floorVariantName(p));
 if(!name||/\b(?:console|handheld|controller|charger|system|graded|cgc|psa|vga|wata|bundle|lot|sealed)\b/i.test(title))return title;
 const before=title.slice(0,index).trim(),after=title.slice(index+word.length).trim();
 if(!before||/[+&/|]/.test(before+after))return title;
 const clean=(before+' '+after).trim(),all=norm(clean);
 const pos=(' '+all+' ').indexOf(' '+name+' ');
 if(pos<0)return title;
 const start=all.slice(0,pos).trim(),end=all.slice(pos+name.length).trim();
 const plain=/^(?:(?:nintendo|sega|sony|microsoft) )?(?:wii(?: u)?|switch|gamecube|game cube|game ?boy(?: advance| color)?|gba|gbc|nes|snes|n64|3ds|ds|psp|ps ?vita|ps[1-5]|playstation [1-5]|xbox(?: 360| one| series [xs])?|dreamcast|genesis|saturn)$/;
 const peel=s=>s.replace(/\b(?:cib|complete|used|tested|working)\b/g,' ').trim().replace(/\s+/g,' ');
 const platform=peel(start+' '+end);
 if(!plain.test(platform)||!floorAmazonPlatformConfirmed({title:platform},p))return title;
 if(after&&norm(after)!==platform)return title;
 return clean;
}

// The same missing-disc statement can end with a platform or a seller note.
// Match only complete omissions. "No disc or case damage" remains ordinary text.
function floorExplicitMediaTail(raw,p){
 if(!raw||!p||!/\b(?:no|without|missing|not|doesn|w\s*\/\s*o)\b/i.test(raw)||floorIsHardware(p)||floorToyFamily(p))return false;
 const text=String(raw).replace(/\bnot\s+(?:missing|without)\s+/gi,' ')
   .replace(/\bw\s*\/\s*o\b/gi,'without').replace(/\bdoesn['’]?t\b/gi,'does not');
 const end=/(?:^|\s)(?:(?:nintendo|microsoft|sega|sony)\s+)?(?:wii(?: u)?|switch|game ?cube|gb[ac]?|game ?boy(?: advance| color)?|n64|nes|snes|3ds|ds|psp|ps ?vita|ps[1-5]|playstation [1-5]|xbox(?: 360| one| series [xs])?|dreamcast|saturn|genesis)$/i;
 const absent=s=>{
  let t=s.trim().replace(/[.!:,;)\]]+$/,'').trim();
  const system=end.exec(t);
  if(system&&floorAmazonPlatformConfirmed({title:system[0].trim()},p))t=t.slice(0,system.index);
  t=t.replace(/\s*(?:[+&|/,-]\s*)?(?:(?:same[ -]day|free|fast) shipping|one owner|oem)\s*$/i,'').trim();
  const clause=/\b(?:no|without|missing|does not (?:come with|include))\s+(?:the\s+)?(?:physical\s+)?(?:(?:manual|case|booklet|artwork|box)\s*(?:or|and|&|\/)\s*(?:the\s+)?)?(?:game\s+)?(?:dis[ck]s?|cart(?:ridge)?|umd|game card|game)\b(.*)$/i.exec(t);
  if(!clause)return false;
  const remainder=clause[1].trim();
  return !remainder||/^(?:included|only|(?:(?:(?:or|and|&|\/|-|with\b)\s*(?:no\s+)?|no\s+)(?:the\s+)?(?:game\s+)?(?:dis[ck]s?|cart(?:ridge)?|umd|game card|game|manual|case|booklet|box|artwork)\b\s*){1,3}(?:included|only)?)$/i.test(remainder);
 };
 return absent(text)&&!absent(String(p['product-name']||''));
}

// A review of short seller wording cannot establish that a console
// or different game in the same title is the selected software.
function floorSellerConflict(raw,p,reviewed){
 if(!p||!raw||!/[&/|+]/.test(raw)||floorIsHardware(p)||floorToyFamily(p)||floorGamePair(p))return null;
 if(/(?:[&/|]\s*|\s)(?:n\.?m\.?\+{0,2}|v\.?g\.?\+{0,2}|oem|one owner|same day shipping|high quality|c\s*\.\s*i\s*\.\s*b\.?)\s*(?:[&/|]\s*)?(?:(?:sony|nintendo|microsoft|sega)\s+)?(?:psp[- ]?[1-3]\d{3}|(?:new )?[23]ds xl|ds lite|(?:gba|game ?boy advance) sp|(?:(?:wii|xbox(?: 360| one)?|switch|snes|nes|n64|game ?cube|dreamcast|ps[1-5])(?: (?:oled|slim|pro))?\s+)?(?:console|controller|system|charger|handheld))\s*$/i.test(raw))return 'Console model or accessory - confirm contents';
 if(!reviewed)return null;
 const parts=raw.split(/\s*[&/|]\s*/);
 if(parts.length===2&&new RegExp('^'+floorSellerField.source+'(?:\\s|$)','i').test(parts[1])&&floorCompetingSubtitle(parts[0],p))return 'Conflicting game subtitles - review selected release';
 return null;
}


function floorBarePackaging(title,product) {
  if (!product || floorToyFamily(product) || floorIsHardware(product)) return null;
  // Bare lists of original packaging are never independent evidence of a game.
  const name=norm(floorVariantName(product));
  if(!name||!(' '+norm(title)+' ').includes(' '+name+' '))return null;
  let rest=(' '+norm(title)+' ').replace(' '+name+' ',' ');
  for(const re of FLOOR_PLATFORMS)if(re.test(floorGamePlatform(product)))rest=rest.replace(new RegExp(re.source,'g'),' ');
  rest=rest.replace(/\b(?:sony|sega|nintendo|microsoft|original|oem|authentic|and|instruction)\b/g,' ').trim().replace(/\s+/g,' ');
  if(/\b(?:case|box)\b/.test(rest)&&/\b(?:artwork|cover art|inlay|insert)\b/.test(rest)
      && /^(?:(?:case|box|artwork|cover art|inlay|insert|manual|booklet|only)(?: |$))+$/.test(rest)
      && !/(?<!\be10)[+&]\s*(?:original\s+)?$/i.test(title.split(/\b(?:case|box|manual|booklet|inlay|insert|artwork|cover art)\b/i,1)[0]))
    return 'Packaging listed, game unconfirmed - review';
  return null;
}

function floorGameMediaMismatch(title, product) {
 if(product&&!/\b(?:big|long|outer|large)[ -]?box\s+only\b/i.test(title)&&/\b(?:box|manual|case|cover art)\s+only\b/i.test(title)
  && !floorIsHardware(product)&&!floorToyFamily(product)&&!/\b(?:box|manual|case|cover art)\s+only\b/i.test(product['product-name']))
  return 'Package or printed materials only — game not confirmed';
 if(floorOnlyPackaging(title,product))return 'Packaging listed, game unconfirmed - review';
  if (floorDownloadOnly(title,product)) return 'Digital voucher, physical game unconfirmed';
  if(floorOmittedGame(title,product))return 'Missing game media';
  const evidenceIssue = floorCopyConcern(title,product) || floorBarePackaging(title,product);
  if (evidenceIssue) return evidenceIssue;
  const contentsIssue = floorPackageOrSaveIssue(title, product);
  if (contentsIssue) return contentsIssue;
  title = floorGameInventoryTitle(title, product);

  if (!floorToyFamily(product) && !floorIsHardware(product)) {
    // An activation key or a DLC voucher by itself is not a physical copy.
    // Keep included extras, expired codes, and physical game-key cards.
    const token = /\b(?:(?:digital |game )?(?:activation|redemption|redeem|download|digital|dlc|season pass) (?:voucher|key|code)|dlc download)\b/;
    const tokenTitle = norm(title);
    if (token.test(tokenTitle) && !token.test(norm(product?.['product-name']))) {
      const contents = (' ' + tokenTitle + ' ').replace(' ' + norm(floorVariantName(product)) + ' ', ' ');
      const extra = /\b(?:no|without|missing|expired|used|redeemed|excludes) (?:bonus )?(?:dlc |download |activation |digital )?(?:code|voucher|key)\b|\b(?:code|voucher|key) (?:not included|missing|expired|used|redeemed)\b/.test(contents);
      if (!extra && (!/\b(?:cib|c i b|complete in box|(?:factory )?sealed (?:with|w|includes) (?:bonus )?dlc|dis[ck]s?|cart|cartridge|umd|game key card|physical (?:copy|game))\b/.test(contents)
        || /\b(?:voucher|key|code) only\b(?! available| valid| works| applies)/.test(contents)))
        return 'Digital code or voucher, physical game unconfirmed';
    }
    // A correct disc can be sold alongside items for other systems. Check
    // only the additional contents, so "assorted scratches" stays harmless.
    const assortment = String(title).match(/(?:\b(?:plus|with|includes?)\b|[+&])\s+assorted\s+(.+)/i);
    if (assortment) {
      const extras = norm(assortment[1]);
      if (/\b(?:games|cartridges|carts|discs|disks|umds)\b/.test(extras)
        || FLOOR_PLATFORMS.filter(re => re.test(extras)).length >= 2) return 'Additional games or mixed platforms';
    }
    // A title can name the correct system but explicitly offer a format
    // it cannot play. Don't let that statement establish loose condition.
    const platform = floorGamePlatform(product);
    const psp = /^(?:psp|playstation portable)$/.test(platform);
    const medium = norm(floorMediaLabel(title,product));
    if ((psp || DISC_PLATFORM_RE.test(platform)) && /\b(?:cart|cartridge) only\b/.test(medium)
      || floorCartridgeGame(product) && /\b(?:dis[ck]s?|umd) only\b/.test(medium)
      || !psp && DISC_PLATFORM_RE.test(platform) && /\bumd only\b/.test(medium))
      return 'Game media conflicts with the selected platform';
    // "No disc scratches" and "game missing manual" describe a game.
    // Only treat a clear statement about the media itself as missing.
    const absent = /\b(?:no|without|missing)\s+(?:the\s+)?(?:game\s+)?(?:discs?|disks?|cartridge|cart|umd)\b(?=\s*(?:$|[,!;:.)\]\-]|included\b|case\b\s+only\b))/i;
    const omitted = /\b(?:disc|disk|cartridge|cart|umd|game)\s+(?:is\s+)?(?:not included\b|missing(?=\s*(?:$|[,!;:.)\]\-])))/i;
    const noGame = /\b(?:no|without|missing)\s+(?:the\s+)?game\b(?=\s*(?:$|[,!;:.)\]\-]|included\b|with\b|only\b))/i;
    const absenceTitle=String(title||'').replace(/\bnot\s+(?:missing|without)\s+/gi,' ');
    if (absent.test(absenceTitle) || omitted.test(title)
      || (noGame.test(absenceTitle) && !noGame.test(product?.['product-name'] || ''))) return 'Missing game media';
    // "Game Gear" and "Game Boy" name the system, not an included game.
    // After removing the exact title and system, a bare manual inventory
    // supplies no evidence of media. Keep "w/ manual" and "no manual".
    const paperwork = /\b(?:manual|booklet|(?:operation|registration|reg|instruction|precaution|warning|warranty) card)\b/i;
    if (paperwork.test(title) && !paperwork.test(product?.['product-name'] || '')) {
      const name = norm(floorVariantName(product));
      const label = ' ' + norm(floorWithoutHandheldCode(title, product)) + ' ';
      if (name && label.includes(' ' + name + ' ')) {
        let rest = label.replace(' ' + name + ' ', ' ');
        for (const re of FLOOR_PLATFORMS) if (re.test(floorGamePlatform(product))) rest = rest.replace(new RegExp(re.source, 'g'), ' ');
        rest = rest.replace(/\b(?:sega|nintendo|microsoft|sony|original|authentic|oem|19\d\d|20\d\d)\b/g, ' ').trim();
        // Rating and region fields don't supply a game. Keep "game + manual"
        // distinct from a bare manual even though norm removes punctuation.
        rest = rest.replace(/\b(?:ntsc(?: u c)?|us canada|us ca|usa|esrb|e10|e|t|m)\b/g, ' ')
          .replace(/\s+/g, ' ').trim();
        // A bare inventory in either order is still packaging without
        // punctuation. Preserve "with case manual", media and testing notes.
        if (/^(?:(?:case|box) (?:and )?(?:instruction )?(?:manual|booklet)|(?:instruction )?(?:manual|booklet) (?:and )?(?:case|box))(?: only)?$/.test(rest)
          && !/(?<!\be10)[+&]\s*(?:original\s+)?$/i.test(title.split(/\b(?:case|box|manual|booklet)\b/i,1)[0]))
          return 'Case and manual listed, game unconfirmed - review';
        // E10+ is a rating, and "booklet & manual" is still just paperwork.
        const beforeManual = title.slice(0, title.search(paperwork));
        const included = /(?<!\be10)[+&]\s*(?:(?:instruction|original|game)\s+)*$/i.test(beforeManual);
        // A registration or operation card, even with its printed part
        // number, is paperwork. Keep "with card", "game + card" and CIB.
        if (!included && /\bcard\b/.test(rest)) {
          const other = rest.replace(/\b(?:operation|registration|reg|instruction|precaution|warning|warranty) card(?: insert)?(?: p [a-z]{3} [a-z0-9]{4}(?: [a-z]{3})?)?\b/g,' ')
            .replace(/\b(?:instructions? |game )?(?:manual|booklet)\b/g,' ').replace(/\b(?:and|for)\b/g,' ').trim();
          if (!other) return 'Paper inserts listed, game unconfirmed - review';
        }
        if (!included && /^(?:instructions? |game )?(?:manual(?:(?: and)? booklet)?|booklet(?:(?: and)? manual)?)(?: for)?$/.test(rest))
          return 'Manual listed, game unconfirmed - review';
      }
    }
    // A parts list can lack the word "only". Distinguish bare packaging
    // inventories from "with case and manual" or explicit game contents.
    if (/\b(?:(?:case|box)\s*[,/+&]\s*(?:instruction\s+)?manuals?|(?:instruction\s+)?manuals?\s*[,/+&]\s*(?:case|box))\b/i.test(title)) {
      const listing = title.replace(/\bgame\s+(?=case\b|box\b|manual\b)/gi, '');
      const contents = (' ' + norm(listing) + ' ').replace(' ' + norm(floorVariantName(product)) + ' ', ' ')
        .replace(/\b(?:game boy|game cube)\b/g, ' ');
      if (!/\b(?:cib|c i b|complete|game|discs?|disks?|cart|cartridge|umd|tested|working|works|(?:w|with|includes|including|in) (?:original )?(?:case|box|manual))\b/.test(contents))
        return 'Case and manual listed, game unconfirmed - review';
    }
  }
  return null;
}
function floorSaleListingMismatch(sale, product, title = sale.title, reviewedIdentity = false) {
  const pad = floorControllerMarket(title, product);
  if (pad?.reason) return pad.reason;
  if (pad?.title) title = pad.title;
  const missingMedia = floorGameMediaMismatch(title, product);
  if (missingMedia) return missingMedia;
  // Original photos reviewed 2026-12-20: Switch cartridge, case and English
  // subtitles. Supply only the missing platform for this unchanged listing.
  // The sold-search card alone cannot establish the transaction price.
  if (String(product?.id) === '11456835' && floorAsianEnglishRecord(product)
    && floorSaleKey(sale) === '205773466959' && (!sale.id || String(sale.id) === '205773466959')
    && norm(sale.title) === 'sd gundam g gen genesis' && norm(title) === norm(sale.title))
    title += ' Nintendo Switch';
  // A generic title recovered from the long-box catalog entry is ambiguous
  // even if eBay subsequently confirms that the transaction took place.
  if (floorPs1Game(product) && FLOOR_LONG_BOX.test(sale.sourcePcName) && !FLOOR_LONG_BOX.test(product['product-name']))
    return 'Different packaging edition: PS1 long box';
  if (floorNesGame(product) && FLOOR_NES_FIVE.test(sale.sourcePcName) && !FLOOR_NES_FIVE.test(product['product-name'])
    && !FLOOR_NES_THREE.test(title)) return 'Different NES cartridge revision: five screw';
  // A compatible disc is not proof of the selected retail packaging. Sold
  // evidence must name the selected Xbox generation, even on its own PC page.
  // Keep the verified Amazon catalog exception separate from seller titles.
  const system = floorGamePlatform(product), text = norm(title);
  // The guide name is shared with the NES game. The direct search query
  // alone cannot establish the platform of the card or original listing.
  if (sale.directEbay && floorGbaRelease(product) && hasPhrase(text, product['product-name'])
      && !floorAmazonPlatformConfirmed({title}, product))
    return 'Platform unconfirmed: sale title must identify Game Boy Advance';
  if (system === 'xbox one' && !/\b(?:xbox ?one|xbone|xb1)\b|\bxbox ?360 (?:and )?one\b/.test(text)) {
    return 'Platform unconfirmed: sale title must identify Xbox One';
  }
  if (system === 'xbox 360' && !/\b360\b|\b(?:xbox360|xb360|x360)\b/.test(text)) {
    return 'Platform unconfirmed: sale title must identify Xbox 360';
  }
  const source = sale.sourcePcConsole
    || (sale.sourcePcId && String(sale.sourcePcId) === String(product?.id) ? product['console-name'] : '');
  return floorSaleReleaseMismatch(floorLunarContentsReviewed(sale, product, title) ? `${title} Collector's Edition` : title, product, source, reviewedIdentity);
}
// A seller may write a possessive even when the catalog omits the
// apostrophe. Rejoin that exact token only. Never stem other plurals.
function floorCatalogPossessives(title, product) {
  if (typeof title !== 'string' || !/['\u2019]s\b/i.test(title) || floorToyFamily(product) || floorIsHardware(product)) return title;
  const catalog = new Set(norm(floorVariantName(product)).split(' '));
  return title.replace(/\b([a-z]{3,})['\u2019]s\b/gi, (word, stem) =>
    catalog.has(stem.toLowerCase() + 's') ? stem + 's' : word);
}
// Reuse the variant lookup as negative evidence. If the catalog actually
// has a separate release named "Game Subtitle" on this very system, AI
// cannot restore it as a spelling of "Game". Require a distinctive suffix,
// not a platform number, case label, bracketed edition or retail alias.
// A barcode or list recheck returns one product. Reuse only recently seen
// competing names for that exact catalog record in this tab. A read alone
// never extends the lifetime, and a price or AI decision is never carried.
const floorRecentCatalogNames = new Map();
function floorWithCatalogEvidence(product, results = []) {
  const found = results.length ? floorCatalogExtensions(product, results) : [];
  const id = String(product.id || ''), title = product['product-name'], system = product['console-name'];
  const names = new Set(product.otherCatalogTitles || []);
  if (/^\d+$/.test(id) && title && system) {
    const key = JSON.stringify([id, title, system]);
    const now = Date.now(), seen = floorRecentCatalogNames.get(key) || new Map();
    for (const [name, at] of seen) {
      if (at > now || now - at >= 5 * 60 * 1000) seen.delete(name);
      else names.add(name);
    }
    if (found.length) {
      for (const name of found) {
        seen.delete(name);
        seen.set(name, now);
      }
      while (seen.size > 64) seen.delete(seen.keys().next().value);
      floorRecentCatalogNames.delete(key);
      floorRecentCatalogNames.set(key, seen);
      if (floorRecentCatalogNames.size > 128) floorRecentCatalogNames.delete(floorRecentCatalogNames.keys().next().value);
    } else if (!seen.size) floorRecentCatalogNames.delete(key);
  }
  for (const name of found) names.add(name);
  return names.size ? { ...product, otherCatalogTitles: [...names] } : product;
}
function floorCatalogExtensions(product, results) {
  const base = floorTitleWords(floorRetailTitle(floorVariantName(product), product));
  const selected = floorTitleWords(product['product-name']).join(' ');
  if (!base.length || floorToyFamily(product) || floorIsHardware(product)) return [];
  const names = new Set();
  for (const p of results) {
    if (!p?.id || String(p.id) === String(product.id)
      || norm(p['console-name']) !== norm(product['console-name'])) continue;
    const words = floorTitleWords(floorRetailTitle(floorCatalogPossessives(floorVariantName(p), product), product));
    // Retain the shorter sibling too. A listing naming only that release
    // gives no evidence for the selected subtitle, even after AI review.
    const [shorter, longer] = words.length < base.length ? [words, base] : [base, words];
    if (!shorter.length || selected === words.join(' ')) continue;
    const split = shorter.findIndex((w, i) => w !== longer[i]);
    if (split !== -1) {
      // A broad series query can return siblings with different endings,
      // neither a prefix of the other. Require two shared name words and
      // distinctive, disjoint endings. Match the complete sibling later.
      const distinct = w => /^[a-z]{3,}$/.test(w) && !FLOOR_TITLE_DETAILS.test(w)
        && !/^(?:remake|remaster|remastered|regular|standard|base|deluxe|limited|special|collectors?)$/.test(w);
      const identifies = tail => tail.some(distinct) || (tail.length === 1 && /^[1-9]\d?$/.test(tail[0]));
      const left = base.slice(split), right = words.slice(split);
      if ((split >= 2 && base.slice(0,split).filter(distinct).length >= 2
        || split === 1 && distinct(base[0]) && base[0].length>=5 && left.some(distinct) && right.some(distinct) && Math.max(left.length,right.length)>=2)
        && identifies(left) && identifies(right) && !left.some(w => right.includes(w)))
        names.add(words.join(' '));
      continue;
    }
    const suffix = longer.slice(shorter.length);
    if (suffix.some(w => /^[a-z]{3,}$/.test(w) && !FLOOR_TITLE_DETAILS.test(w)
      && !/^(?:remake|standard|regular|base)$/.test(w))) names.add(words.join(' '));
  }
  return [...names];
}
function floorSaleReleaseMismatch(title, product, source, reviewedIdentity = false) {
  // A dated seller title can omit the catalog's trailing "Remake".
  // Require the exact platform and release year, then run the complete
  // ordinary matcher again. Do not generalize this to ports or remasters.
  const remake = /\s+remake$/i.test(floorVariantName(product));
  if ((remake || product?.hasRemakeSibling) && !floorIsHardware(product) && !floorToyFamily(product)) {
    const year = String(product['release-date'] || '').match(/^((?:19|20)\d{2})-/)?.[1];
    const years = norm(title).match(/\b(?:19|20)\d{2}\b/g)?.filter(y => !norm(product['product-name']).split(' ').includes(y)) || [];
    if (year && years.some(y => y !== year)) return 'Different release year for original or remake';
    const marked = /\bremake\b/i.test(title);
    if (remake && /\b(?:remaster(?:ed)?|original version|not (?:the )?(?:new )?remake)\b/i.test(title))
      return 'Different release from selected remake';
    if (remake && !marked && year && years.includes(year) && floorAmazonPlatformConfirmed({ title }, product)) {
      product = { ...product, 'product-name':product['product-name'].replace(/\s+remake(?=\s*(?:$|\[|\())/i,'') };
      reviewedIdentity = false;
    } else if (product.hasRemakeSibling && remake !== marked) return 'Original or remake not confirmed';
  }
  return floorListingMismatch(title, product, source, reviewedIdentity);
}
function floorOtherCatalogTitle(title, product) {
 // The catalog also returns the game's retail subtitle on related records.
 // Normalize it before sibling rejection as well as in ordinary title checks.
 if (product?.otherCatalogTitles?.length) title = floorMgs2Title(title, product);
 if(product?.otherCatalogTitles?.length){
   const base=floorTitleWords(floorRetailTitle(floorVariantName(product),product)).join(' ');
   const phrase=' '+floorTitleWords(title).join(' ')+' ';
   const system=floorGamePlatform(product);
   for(const shorter of product.otherCatalogTitles){
     if(!base.startsWith(shorter+' ')||!phrase.includes(' '+shorter+' ')||phrase.includes(' '+base+' '))continue;
     const tags=FLOOR_PLATFORMS.filter(re=>re.test(system)&&re.test(shorter));
     if(!tags.length)continue;
     let rest=phrase.replace(' '+shorter+' ',' ');
     for(const re of tags)rest=rest.replace(new RegExp(re.source,'g'),' ');
     if(rest.trim().split(/\s+/).every(w=>!w||FLOOR_TITLE_DETAILS.test(w)))return true;
   }
 }
  if (product?.otherCatalogTitles?.length) {
    const selected = floorTitleWords(floorRetailTitle(floorVariantName(product), product)).join(' ');
    const phrase = ' ' + floorTitleWords(title).join(' ') + ' ';
    // A platform between the base name and subtitle does not turn a
    // known sibling into the selected release. Never remove a game word
    // from the title used for region, platform or ordinary identity checks.
    let plain = norm(String(title || '').replace(/['’]s\b/gi, '').replace(/['’]/g, ''));
    const system = floorGamePlatform(product);
    for (const re of FLOOR_PLATFORMS) if (re.test(system))
      plain = plain.replace(new RegExp('(?:\\b(?:sony|nintendo|microsoft|sega) )?(?:' + re.source + ')', 'g'), ' ');
    const untagged = ' ' + floorTitleWords(plain).join(' ') + ' ';
    // Some sellers repeat the series initials between its full name and
    // the subtitle, occasionally transposing two letters. Use that spelling
    // only to recognize a complete competing catalog name on this platform.
    const initials = norm(floorVariantName(product)).split(' ').map(w => w[0]).join('');
    let expanded = untagged;
    if (/^[a-z]{3,6}$/.test(initials) && selected.includes(' ')) {
      const aliases = new Set([initials]);
      for (let i = 1; i < initials.length - 1; i++)
        aliases.add(initials.slice(0,i) + initials[i+1] + initials[i] + initials.slice(i+2));
      for (const alias of aliases) {
        const repeated = ' ' + selected + ' ' + alias + ' ';
        if (!FLOOR_TITLE_DETAILS.test(alias) && untagged.includes(repeated)) {
          expanded = untagged.replace(repeated, ' ' + selected + ' ');
          break;
        }
      }
    }
    for (const name of product.otherCatalogTitles) {
      const match = ' ' + name + ' ';
      // "Series 2 discs Subtitle" gives the full selected name when
      // removing the media count. Leave other numbers and bundle checks alone.
      if (/ \d{1,2}$/.test(name) && untagged.includes(match) && !untagged.includes(' ' + selected + ' ')) {
        const withoutCount = untagged.replace(/\b\d{1,2} (?:playable )?dis[ck]s? /g, '');
        if (withoutCount.includes(' ' + selected + ' ') && !withoutCount.includes(match)) continue;
      }
      if (selected.startsWith(name + ' ')) {
        // Leave abbreviations or other distinctive wording for review.
        if (!untagged.includes(match)) continue;
        // A territory code or rating adds no evidence of a longer subtitle.
        // Keep bare letters intact so real abbreviations still reach review.
        const rest = untagged.replace(match, ' ').replace(/\bntsc u c\b/g, ' ')
          .replace(/\b(?:esrb (?:e10|e|t|m)|rated (?:e10|e|t|m)|(?:e10|e|t|m) rated)\b/g, ' ');
        if (rest.trim().split(/ +/).every(w => !w || FLOOR_TITLE_DETAILS.test(w))) return true;
      } else if (phrase.includes(match) || untagged.includes(match) || expanded.includes(match)) return true;
      else if (name.startsWith(selected + ' ')) {
        // A seller may truncate a known longer subtitle. Require the
        // selected name followed by TWO distinctive words in catalog
        // order on this system. A single adjective is insufficient.
        const suffix = name.slice(selected.length + 1).split(' ');
        if (suffix.length > 2 && suffix.slice(0,2).every(w => /^[a-z]{3,}$/.test(w) && !FLOOR_TITLE_DETAILS.test(w))) {
          const prefix = ' ' + selected + ' ' + suffix.slice(0,2).join(' ') + ' ';
          if (phrase.includes(prefix) || untagged.includes(prefix)) return true;
        }
      }
    }
  }
  return false;
}
// A number alone is weak evidence for arbitrary initials (GOW, AC, MK).
// Only these established series can use a number as their sole anchor.
const FLOOR_NUMBERED_SERIES = new Set(['grand theft auto','final fantasy','metal gear solid',
  'resident evil','need for speed','tony hawk pro skater','tony hawks pro skater','super mario bros','call of duty',
  'dragon quest','street fighter','devil may cry','kingdom hearts','the last of us']);
const FLOOR_SHORT_WORDS = { gen:'generation', adv:'adventure', advs:'adventures', bros:'brothers',
  vol:'volume', ep:'episode', btl:'battle', anniv:'anniversary', coll:'collection', rev:'revolution' };
const FLOOR_ABBREVIATION_REVIEW = 'Abbreviated game title needs confirmation';
// Sellers sometimes use only part of a series name before the installment
// and subtitle. Require a contiguous series fragment and the entire subtitle.
// Reconstruct the phrase for normal exclusion checks, never as identity proof.
function floorShortenedSeries(title, name, distinctive) {
  const parts = name.match(/^(.+?)(?:\s+(\d{1,2}|[ivx]{1,5})\b[\s:.-]+|\s*:\s+)(.+)$/i);
  if (!parts || /\d/.test(parts[1]) || /\b(?:collection|trilogy|anthology|compilation)\b/i.test(name)) return null;
  const tokens = text => [...text.matchAll(/\p{L}+(?:['’]\p{L}+)*|\d+/gu)];
  const key = m => norm(m[0].replace(/['’]/g,''));
  const series = tokens(parts[1]).map(key);
  const subtitle = tokens(parts[3]).map(key);
  if (series.length < 2 || !series.every(Boolean) || !subtitle.every(Boolean)
    || new Set(subtitle.filter(distinctive)).size < 2) return null;
  const listing = tokens(title), words = listing.map(key);
  const installment = parts[2] && floorTitleWords(parts[2])[0];
  for (let start = 1; start < words.length; start++) {
    if (!subtitle.every((w,j) => words[start+j] === w)) continue;
    const number = installment && floorTitleWords(words[start-1])[0];
    const i = start - (/^\d+$/.test(number) ? 1 : 0);
    for (let n = Math.min(i,series.length-1); n > 0; n--) {
      const kept = words.slice(i-n,i);
      if (!kept.some(distinctive)) continue;
      const offset = series.findIndex((_,j) => kept.every((w,k) => series[j+k] === w));
      if (offset < 0 || !series.some((w,j) => (j < offset || j >= offset+n) && distinctive(w) && !words.includes(w))) continue;
      const from = listing[i-n].index, last = listing[start+subtitle.length-1], end = last.index + last[0].length;
      // Do not erase bundle separators or split tokens inside a longer word.
      if (/[^\p{L}\d\s'’™®:.,–—-]/u.test(title.slice(from,end))
        || /[\p{L}\d]/u.test(title[from-1] || '') || /[\p{L}\d]/u.test(title[end] || '')) continue;
      if (installment && number !== installment) return { expanded:title, conflict:'Different or missing game installment' };
      const before = title.slice(0,from), after = title.slice(end);
      const systems = norm(before + ' ' + after);
      if (FLOOR_PLATFORMS.filter(re => re.test(systems)).length > 1)
        return { expanded:title, conflict:'Multiple platforms on abbreviated listing' };
      return { expanded:before + name + after, review:true };
    }
  }
  return null;
}
// Expand only words actually in the catalog name. An abbreviation needs
// another distinctive title word, or a known series + installment + system.
// Standalone initials can reach title/photo review but never prove identity.
function floorGameAbbreviation(title, product, catalogPlatform = false) {
  if (typeof title !== 'string' || !product || floorIsHardware(product) || floorToyFamily(product)) return null;
  const name = floorVariantName(product);
  if (!name || /[+&/|]/.test(name)) return null;
  const catalog = norm(name.replace(/['’]s\b/gi,'').replace(/['’]/g,''));
  const words = catalog.split(' ');
  if (words.length < 2 || words.length > 24) return null;
  const raw = norm(title.replace(/['’]s\b/gi,'').replace(/['’]/g,''));
  if ((' '+raw+' ').includes(' '+catalog+' ')) return null;
  const paired = floorPairedInitials(title,product,words);
  if (paired) return paired;
  const listed = new Set(raw.split(' '));
  const coreWords = floorTitleWords(name);
  const core = coreWords.join(' ');
  const distinctive = w => /^[a-z]{3,}$/.test(w) && !FLOOR_TITLE_DETAILS.test(w)
    && !/^(?:the|and|pro|vol|rpg|goty|art|set|for|all|two|one|[ivx]+)$/.test(w)
    && !/^(?:part|episode|chapter|volume|collection|series|deluxe|ultimate|special|remastered|remake|edition|anniversary)$/.test(w);
  const tryExpansion = (token, phrase, number, rest, initials) => {
    const before = title.slice(0,token.index), after = title.slice(token.index + token[0].length);
    const anchor = rest.some(w => distinctive(w) && listed.has(w));
    if (!anchor && !initials) return null;
    let expanded = before + phrase + (number ? ' '+number : '') + after;
    // "Zelda BOTW" can omit the franchise prefix. A bare BOTW still
    // needs independent review, as do other initials with no anchor.
    if (catalog.replace(/^the /,'') === 'legend of zelda '+phrase && !listed.has('legend'))
      expanded = before.replace(/\bzelda\s*[:\-]?\s*$/i,'') + ' Legend of Zelda ' + phrase + (number ? ' '+number : '') + after;
    const installment = /^\s*[.:\-]?\s*(\d{1,2}|[ivx]{1,5})\b/i.exec((number || '') + after);
    const numbered = initials && installment && FLOOR_NUMBERED_SERIES.has(phrase);
    const complete = (' '+floorTitleWords(expanded).join(' ')+' ').includes(' '+core+' ');
    if (!complete) {
      // A positive title review must never turn GTA V into GTA IV.
      const prefix = floorTitleWords(phrase);
      const wanted = core.startsWith(prefix.join(' ')+' ') ? prefix : floorTitleWords(before+' '+phrase);
      const expected = coreWords[wanted.length];
      if (installment && /^\d+$/.test(expected) && core.startsWith(wanted.join(' ')+' ')
        && expected !== floorTitleWords(installment[1])[0]) return { expanded, conflict:'Different numbered release' };
      return null;
    }
    // A catalog word such as "Genesis" may also be a platform. Only
    // compare console evidence outside the expanded game name.
    const systems = (' '+norm(expanded)+' ').replace(' '+catalog+' ',' ');
    if (FLOOR_PLATFORMS.filter(re => re.test(systems)).length > 1)
      return { expanded, conflict:'Multiple platforms on abbreviated listing' };
    if (initials && !anchor && !catalogPlatform && !floorAmazonPlatformConfirmed({title},product)) return null;
    return { expanded, review: !anchor && !numbered };
  };
  for (const token of title.matchAll(/\b([a-z]{2,8}|(?:[a-z]\.){1,7}[a-z])(\d{1,2})?\b/gi)) {
    const key = token[1].toLowerCase().replace(/\./g,'');
    if (words.includes(key)) continue;
    const full = FLOOR_SHORT_WORDS[key];
    if (full && words.includes(full)) {
      const match = tryExpansion(token,full,token[2],words.filter(w=>w!==full),false);
      if (match) return match;
    }
    if (FLOOR_TITLE_DETAILS.test(key) || /^(?:dlc|lot|goty|nfr|usa|box|vga|graded|rom|rpg|hd|euc|ntsc|jpn|nsw|xl)$/.test(key)) continue;
    for (let start=0; start<words.length-1; start++) {
      if (words[start][0] !== key[0]) continue;
      let initial = '';
      for (let end=start; end<words.length && end<start+8; end++) {
        if (!/^[a-z]+$/.test(words[end])) break;
        initial += words[end][0];
        if (!key.startsWith(initial)) break;
        const roman = key.slice(initial.length);
        if (initial.length<2 || (roman && (token[2] || !/^[ivx]+$/.test(roman)))) continue;
        const phrase = words.slice(start,end+1).join(' ');
        if (initial.length===2 && !FLOOR_NUMBERED_SERIES.has(phrase) && !/^(?:mortal kombat|black ops|modern warfare)$/.test(phrase)) continue;
        const match = tryExpansion(token,phrase,roman || token[2],words.slice(0,start).concat(words.slice(end+1)),true);
        if (match) return match;
      }
    }
  }
  return floorShortenedSeries(title, name, distinctive);
}
function floorMarioAdvanceName(product) {
  if (floorGbGame(product) !== 'gameboy advance') return '';
  const name = floorVariantName(product);
  return /^(?:Super Mario World: Super Mario Advance 2|Yoshi['’]s Island: Super Mario Advance 3|Super Mario Advance 4: Super Mario Bros\.? 3)$/i.test(name)
    ? name.match(/Super Mario Advance [234]/i)[0] : '';
}

// Expand only confirmed numbered releases. Leave all remaining words
// (including rival numbers, edition labels and other systems) for screening.
function floorAdvanceListing(title, product, catalogPlatform = false) {
  if (floorGbGame(product) !== 'gameboy advance') return title;
  const name = floorVariantName(product);
  if (/^advance wars 2$/i.test(name))
    return title.replace(/\b(advance wars 2)\s*[:–—-]?\s*black hole rising\b/i, '$1');
  const signal = floorGbCheck(title, 'gameboy advance', product);
  if ((!signal.confirmed && !catalogPlatform) || signal.conflict) return title;
  const mario = floorMarioAdvanceName(product);
  if (mario) {
    const other = name.split(': ').find(part => part !== mario);
    if (other && !norm(title).includes(norm(other)))
      return title.replace(new RegExp('\\b'+mario+'\\b','i'), () => name);
  }
  const ff = /^final fantasy (IV|V|VI) advance$/i.exec(name);
  if (!ff) return title;
  const n = floorTitleWords(ff[1])[0], number = '(?:'+ff[1]+'|'+n+')';
  const full = new RegExp('\\bfinal fantasy '+number+'\\b', 'i');
  const initial = new RegExp('\\bFF\\s?'+number+'\\b', 'i');
  if (!full.test(title)) title = title.replace(initial, 'Final Fantasy '+ff[1]);
  if (!full.test(title)) return title;
  return title.replace(initial, ' ').replace(new RegExp(full.source+'(?!\\s+advance\\b)', 'i'), '$& Advance');
}

function floorReleaseWording(title,p) {
 if (typeof title === 'string' && floorGamePlatform(p) === 'sega 32x')
   title = title.replace(/\b(?:sega\s+)?genesis\s+32x\b/i,'Sega 32X');
 if(p&&floorVintageConflict(title,p))return {issue:'Different platform'};
 if(floorOnlyPackaging(title,p))return {issue:'Packaging listed, game unconfirmed - review'};
 if (floorDownloadOnly(title,p)) return {issue:'Digital voucher, physical game unconfirmed'};
 if(typeof title!=='string'||!p||floorToyFamily(p)||floorIsHardware(p))return {title};
 const system=floorGamePlatform(p);
 // Preserve the media, print and condition evidence when sellers abbreviate
 // packaging or append catalog details to a PS1/PS2 title.
 if (/^(?:playstation(?: [12])?|ps[12]|psx)$/.test(system)) {
   const name=p['product-name'] || '';
   if (!/\bbl\b/i.test(name) && /\b(?:disc|disk|complete|cib)\b/i.test(title))
     title=title.replace(/\bBL(?=[!.\s]*$)/i,'Black Label');
   if (!/\bimmaculate\b/i.test(name))
     title=title.replace(/\bimmaculate\s+(?=dis[ck]s?\b)/gi,'');
   if (/\b(?:disc|disk|complete|cib)\b/i.test(title))
     title=title.replace(/\+\s*(?:\d+\s*[- ]?(?:yr|year)s?\s+)?warranty(?:\s+included)?[!.\s]*$/i,' ');
   if (!/\b(?:rpg|jrpg)\b/i.test(name))
     title=title.replace(/\b(ps[12])\s+rpg\s+jrpg\b/gi,'$1');
   if (/^grand theft auto\b/i.test(name) && /\bgrand theft auto\b/i.test(title))
     title=title.replace(/\bGTA\s+(?=grand theft auto\b)|\bGTA(?=\s+PS[12]\b)/gi,' ');
   if (/^metal gear solid$/i.test(name))
     title=title.replace(/\bmetal gear solid\s+tactical espionage action\b/i,'Metal Gear Solid');
   if (/^final fantasy\b/i.test(name))
     title=title.replace(/\bSQE(?=\s*-\s*Sony PlayStation\b)/i,' ');
 }
 // PlayStation budget-print shorthand needs a release or condition anchor.
 if (/^(?:playstation(?: [123]| portable)?|ps[123]|psx|psp)$/.test(system)
     && !/\b(?:gh|guitar hero)\b/i.test(p['product-name']) && !/\bguitar hero\b/i.test(title)) {
   if (floorBudgetReprint(p) && /\b(?:not|non|isn['’]?t|no)[\s-]+(?:(?:a|an|the)[\s-]+)?g(?:h\b|\.\s*h\.)/i.test(title))
     return {issue:'Conflicting reprint evidence'};
   const expanded = title.replace(/\bg(?:h\b|\.\s*h\.)(?=\s*(?:version\b|edition\b|cib\b|complete\b|tested\b|[(\[]?\s*(?:ps[123px]\b|psp\b|sony\b|playstation\b)))/gi,'Greatest Hits');
   if (expanded !== title && floorBudgetReprint(p)) {
     const issue = floorGameMediaMismatch(title,p);
     if (issue) return {issue};
     if (FLOOR_PLATFORMS.some(re=>re.test(norm(title)) && !re.test(system))) return {issue:'Conflicting reprint platform evidence'};
   }
   title = expanded;
 }
 // A trailing disc service describes condition. Leave "resurfaced" in
 // place so this can never qualify an opened game as factory sealed.
 if (!/\bpro resurfaced\b/i.test(p['product-name']))
   title = title.replace(/\bpro(?:fessionally)?[ -]+resurfaced(?=[.!\s]*$)/i,'resurfaced');
 let text=floorAdvanceListing(floorBudgetName(title),p);
 if(/^wii(?: u)?$/.test(system)&&!/\b(?:controller|remote|wiimote|bundle|nunchu(?:c)?k|motion[ -]?plus)\b/i.test(p['product-name'])){
   const withoutNotes=floorRemoteNotes(text);
   if(/\bnunchu(?:c)?k\b/i.test(text)&&!/\bnunchu(?:c)?k\b/i.test(withoutNotes))text=withoutNotes;
 }
 if(floorBudgetReprint(p)&&(/\b(?:not|non|isn['’]?t)[ -]+(?:(?:a|the|an)[ -]+)?(?:player's choice|nintendo selects|(?:greatest|playstation|platinum) hits)\b/i.test(text)
    || /\bblack[ -]label\b/i.test(text)))return {issue:'Conflicting reprint evidence'};
 if(floorNesGame(p)&&/\b(?:[1-5]|one|two|three|four|five) ?screws? (?:are |is )?(?:missing|removed|broken)\b/i.test(text))return {issue:'NES cartridge revision or condition unclear'};
 if(floorWiiExtras(text,p))return {issue:'Bundled extra equipment'};
 if(/^(?:wii|wii u|gamecube|nes|super nintendo|nintendo 64)$/.test(system)
   && /\bnintendo switch\b/i.test(text) && !/\bnintendo switch\b/i.test(p['product-name']))return {issue:'Different platform'};
 return {title:floorPlatformPhrase(text,p)};
}

function floorListingMismatch(title, product, sourceConsole = '', reviewedIdentity = false) {
  const printed = floorPrintedProduct(title, product);
  if (printed !== product && floorAmazonPlatformConfirmed({title}, product)) product = printed;
  const wording = floorReleaseWording(title, product);
  if (wording.issue) return wording.issue;
  title = wording.title;
  title = floorCatalogPossessives(title, product);
  // Catalog evidence can arrive after an earlier, cached title check.
  const key = JSON.stringify([title, product?.['product-name'], product?.['console-name'], product?.genre, floorAsianEnglishRecord(product),
    floorIsHardware(product || {}), sourceConsole, reviewedIdentity, product?.otherCatalogTitles,
    product?.discContents && [product.id, product.discContents]]);
  if (floorListingMatchCache.has(key)) return floorListingMatchCache.get(key);
  const short = floorGameAbbreviation(title, product);
  const original = title;
  if (short) title = short.expanded;
  const alias = !short && reviewedIdentity && floorNumberedSubtitle(title, product);
  // Preview and confirmed aliases excuse only the inserted numeral. Run the
  // ordinary matcher again so the rest of the title must independently pass.
  let result = short?.conflict;
  if (!result && (floorOtherCatalogTitle(title, product) || (short && floorOtherCatalogTitle(original, product))))
    result = 'Different game listed separately in the catalog';
  if (!result) {
    if (alias) title = title.slice(0, alias.start) + title.slice(alias.end);
    result = floorComputeListingMismatch(title, product, sourceConsole, reviewedIdentity && !short && !alias);
    if (!result && short?.review && !reviewedIdentity) result = FLOOR_ABBREVIATION_REVIEW;
  }
  floorListingMatchCache.set(key, result);
  if (floorListingMatchCache.size > 2000) floorListingMatchCache.delete(floorListingMatchCache.keys().next().value);
  return result;
}
// Group only after eligibility is decided. Fault, accessory and other checks
// can run before identity, e.g. an unrelated console "for parts". Keep the
// actual mismatch for review, and keep partial matches in their normal group.
function floorUnrelatedSuggestion(title, product, mismatch) {
  if (!mismatch) return false;
  if (mismatch === FLOOR_ABBREVIATION_REVIEW) return false;
  if (mismatch === 'Listing does not confirm the selected game or product') return true;
  if (!title || floorIsHardware(product) || floorToyFamily(product)) return false;
  const words = floorTitleWords(floorVariantName(product)).filter(w => /[a-z]/.test(w) && !FLOOR_TITLE_DETAILS.test(w));
  if (!words.length) return false;
  const listed = floorTitleWords(floorKnownGameTitle(title, product));
  return !words.some(w => listed.includes(w)) && !floorGameAbbreviation(title, product);
}

// Only recognize whole feature phrases after the catalog title. A loose
// "and", a genre or an unknown subtitle can still introduce a second game.
const FLOOR_FEATURE_COPY = /\b(?:(?:write|compose|make|create|record|mix)\s+(?:and|&)\s+(?:play|share|perform|record|mix)\s+your\s+(?:own\s+)?(?:music(?:\s+synth)?|songs?|beats?|tracks?)|(?:create|build|design)\s+(?:and|&)\s+(?:share|play)\s+your\s+(?:own\s+)?(?:levels?|courses?|worlds?|creations?))\b/gi;
const FLOOR_PUBLISHER_CREDIT = /\b(?:acclaim|activision|atlus|bandai namco(?: entertainment)?|capcom|electronic arts|koei tecmo|namco|nicalis|nis america|sega of america|sony interactive entertainment|square enix|ubisoft|xseed(?: games)?)\b/gi;
function floorGameCredits(title, product) {
  const name = norm(floorVariantName(product));
  if (!name) return title;
  if (/^(?:playstation 2|ps2)$/.test(floorGamePlatform(product))
      && /^(?:kingdom hearts|final fantasy)\b/.test(name)
      && (norm(title) + ' ').startsWith('square ' + name + ' '))
    title = title.replace(/^\s*square\s+/i, '');
  const containsName = text => (' ' + norm(text) + ' ').includes(' ' + name + ' ');
  const afterName = before => containsName(before) && !/(?:[+&/|]|\b(?:and|plus|with))\s*[(\[]?\s*$/i.test(before);
  title = title.replace(FLOOR_FEATURE_COPY, (phrase, i) =>
    afterName(title.slice(0,i)) && !norm(product['product-name']).includes(norm(phrase)) ? ' ' : phrase);
  return title.replace(FLOOR_PUBLISHER_CREDIT, (publisher, i) => {
    if ((' ' + norm(product['product-name']) + ' ').includes(' ' + norm(publisher) + ' ')) return publisher;
    const rest = norm(title.slice(i + publisher.length));
    if ((rest + ' ').startsWith(name + ' ')) return ' ';
    // Restrict trailing credits to metadata positions. Preserve a studio
    // name introducing a different game, compilation or named edition.
    return afterName(title.slice(0,i)) && (!rest || /^(?:ntsc|pal|usa|cib|complete|tested|preowned|multiplayer|sealed|new|used|rare|ps[1-5]|playstation|xbox|nintendo|switch|gamecube|wii|\d{4})\b/.test(rest))
      ? ' ' : publisher;
  });
}

// Whole seller/compatibility phrases are metadata, not extra titles. Normalize
// before both bundle and identity checks, while retaining original sale text,
// conditions and region evidence. Never erase a phrase in the selected title.
function floorListingMetadataTitle(title, product) {
 if(/\b100\s*(?:%|percent\b)/i.test(title)&&product&&!floorIsHardware(product)&&!floorToyFamily(product)
   &&!/\b(?:100|authentic|original|genuine|oem)\b/i.test(product['product-name'])){
   const rest=title.replace(/[\s!,:|~-]+100\s*(?:%|percent\b)\s*(?:authentic|original|genuine|oem)[.! ]*$/i,'');
   if(rest!==title && !/\b(?:not|isn t|isnt|non|no|never|without)\s*$/i.test(norm(rest)))title=rest;
 }
  const name = product?.['product-name'] || '';
  if (floorToyFamily(product) || floorIsHardware(product)) return title;
  if (/\b(?:subtitles?|subs)\b/i.test(title) && !/\b(?:subtitles?|subs)\b/i.test(name)) {
    title = title.replace(FLOOR_SUB_LIST, list => /\benglish\b/i.test(list) ? 'English' : list);
  }
  // Preserve both market and language through region validation. A pair of
  // language names by itself never establishes the country of release.
  if (/\basian?\b/i.test(title) && !/\basian?\b/i.test(floorVariantName(product)))
    title = title.replace(FLOOR_ASIA_ENGLISH, 'Asia (English)');
  title = floorMediaLabel(floorXboxDiscLabel(title, product), product);
  // A comma-delimited generic shipping case is not a second title.
  // Condition checks still inspect the raw text for original paperwork.
  if (/\bdis[ck]s? only\b/i.test(title) && !/\bgeneric\b/i.test(name))
    title = title.replace(/,\s*(?:gamestop\s+)?generic (?:cd |dvd |jewel )?case(?=\s*(?:,|$))/gi, ' ');
  // "PSP, UMD 2005" is a format and year in the platform block.
  // Preserve UMD-only claims, movies and any separate title or edition.
  if (/^(?:psp|playstation portable)$/.test(floorGamePlatform(product))
    && !/\bumd\b/i.test(name) && !/\b(?:movie|film|video(?! game))\b/i.test(title))
    title = title.replace(/\b(psp|playstation portable)\s*[,;-]?\s+umd\s+((?:19|20)\d{2})\b/gi,'$1 $2');
  // Let the existing packaging parser see "with case" without leaving
  // "comes" as an apparent subtitle. Keep all actual contents in the title.
  title = title.replace(/\bcomes (?=with (?:a |the )?(?:case|box|manual|dis[ck]|cart(?:ridge)?)\b)/gi, '');
  // Use the same generation names for title and platform checks, including
  // rejection on the wrong platform after a positive title-only review.
  title = title.replace(/\b(?:xb1|xbone|xboxone)\b/gi, 'Xbox One')
    .replace(/\b(?:x360|xb360|xbox360)\b/gi, 'Xbox 360')
    .replace(/\bwiiu\b/gi, 'Wii U');
  // Preserve the console token for platform checks. Resolve "Super"
  // first so the full SNES name can never become an NES listing.
  if (!/\bnintendo entertainment system\b/i.test(name))
    title = title.replace(/\bsuper nintendo entertainment system\b/gi,'Super Nintendo')
      .replace(/\bnintendo entertainment system\b/gi,'NES');
  if (floorGamePlatform(product) === 'sega saturn' && !/\bsaturn\b/i.test(name))
    title = title.replace(/(?<!sega )\bsaturn\b/gi,'Sega Saturn');
  if (floorGamePlatform(product) === 'psp' && !/\bportable\b/i.test(name))
    title = title.replace(/\bpsp portable\b/gi,'PSP');
  // Keep both ends of a numbered edition range. A different range,
  // sequel or edition must still pass all the usual comparison checks.
  if (/\byears\s+\d+\s*[-\u2013]\s*\d+\b/i.test(name))
    title = title.replace(/\byear\s+(\d+)\s*[-\u2013]\s*(\d+)\b/gi,'Years $1-$2');
  if (floorGamePlatform(product) === 'nintendo switch 2' && !/\bkey[ -]?card\b/i.test(name))
    title = title.replace(/(?<!game[ -])\bkey[ -]card\b/gi, 'Game-Key Card');
  if (!/\b(?:capcom|electronic arts)\b/i.test(name))
    title = title.replace(/\b(?:capcom|electronic arts)\b(?=\s+(?:ps[1-5]|playstation|xbox|nintendo|gamecube|switch)\b)/gi, ' ');
  if (floorGamePlatform(product) === 'xbox' && !/\bog\b/i.test(name))
    title = title.replace(/\bog\s+xbox\b(?!\s+(?:360|one|series)\b)/gi, 'Xbox');
  // Some sellers join CIB to a media count. Keep both, so the
  // condition evidence and wrong-disc protections still apply.
  title = title.replace(/\bCIB(?=[2-9][ -]dis[ck]s?\b)/gi, 'CIB ');
  // A disc quantity after a named system describes the media. Preserve
  // the "only" in loose listings as well as numbered replacement discs.
  title = title.replace(/\b(game\s*cube|gcn|ps[1-5]|playstation\s*[1-5]|xbox(?: 360| one)?|dreamcast)\s+([2-9])[ -]dis[ck]s?\b(?!\s*(?:#?\d|of\b|only\b))/gi, '$1 disc');
  if (!/\bmint dis[ck]s\b/i.test(name)) title = title.replace(/^\s*mint dis[ck]s\s+/i, 'Mint Disc ');
  // "Tested & working" describes the same disc, not an extra game.
  if (!/\btested\b/i.test(name))
    title = title.replace(/\+\s*(?=tested\s+(?:and|&)\s+working\b)/gi, ' ');
  // Cosmetic grading and publisher credits are not other titles.
  if (!/\b(?:square enix|minty|slightly used)\b/i.test(name))
    title = title.replace(/\bsquare[ -]+enix\b/gi,' ').replace(/^\s*minty[! ]+/i,' ')
      .replace(/\bslightly used\b/gi,'used');
  // A fresh internal save battery is maintenance, not a bundled game.
  // Keep the original words for the fault and sealed-condition checks.
  if (/^(?:game ?boy(?: advance| color)?|gba|gbc|snes|super nintendo|nes|sega genesis|nintendo 64)$/.test(floorGamePlatform(product)))
    title = title.replace(/\+\s*(?:new|fresh|replaced)\s+(?:save\s+)?batt(?:ery)?\b(?!\s+(?:pack|kit|charger|cover|door)\b)/gi,' battery');
  // The catalog itself marks a word break inside some names. Restore
  // split seller spellings before interpreting "Gold Version" as an edition.
  for (const [joined] of floorVariantName(product).matchAll(/\b(?:[A-Z][a-z]{2,}){2,}\b/g)) {
    const parts = joined.split(/(?=[A-Z])/);
    title = String(title).replace(new RegExp('\\b' + parts.join('\\s*') + '\\b', 'gi'), joined);
  }
  // Only restore a joined pair of initials if the catalog spells
  // exactly those letters with a hyphen. Don't split arbitrary words.
  for (const [, first, second] of floorVariantName(product).matchAll(/\b([A-Z])-([A-Z])\b/g)) {
    title = String(title).replace(new RegExp('\\b' + first + second + '\\b','gi'), first + '-' + second);
  }
  // Sellers drop the apostrophe from possessives. Restore only those
  // explicitly present in this catalog name, never strip a plural globally.
  for (const [, stem] of floorVariantName(product).matchAll(/\b([a-z]{3,})['\u2019]s\b/gi)) {
    title = String(title).replace(new RegExp('\\b' + stem + 's\\b', 'gi'), stem + "'s");
  }
  // Split a joined spelling only at an exact catalog word boundary. Keep
  // every numeral, edition and extra game for the normal checks below.
  const words = norm(floorVariantName(product)).split(' ');
  for (let i = 1; i < words.length; i++) {
    const left = words[i - 1], right = words[i];
    if (!/^[a-z]{3,}$/.test(left) || !/^[a-z]{3,}$/.test(right)
      || left.length + right.length < 8 || FLOOR_TITLE_DETAILS.test(left) || FLOOR_TITLE_DETAILS.test(right)) continue;
    const joined = left + right;
    if (String(title).toLowerCase().includes(joined))
      title = String(title).replace(new RegExp('\\b' + joined + '\\b', 'gi'), left + ' ' + right);
  }
  // Only a catalog pair of numbered games supports the specific
  // "two games in one" format. Never discard counts of separate copies.
  if (/\b\d+\s*\+\s*\d+\b/.test(floorVariantName(product))) {
    title = title.replace(/\b(?:two|2)[ -]+games[ -]+in[ -]+(?:one|1)\b(?:\s+action\s+adventure\b)?/gi, ' ');
  }
  // A digit followed by the same written number is common seller
  // shorthand. Only collapse it at this product's own final numeral.
  const numeral = words.at(-1);
  if (/^\d$/.test(numeral)) {
    const written = ['zero','one','two','three','four','five','six','seven','eight','nine'][+numeral];
    title = title.replace(new RegExp('\\b'+numeral+'\\s+'+written+'\\b','gi'),numeral);
  }
  // Discs are media, not additional games. Keep bare numbers outside
  // parentheses, since they could instead identify a sequel.
  title = title.replace(/\b(?:all\s+\(?[2-9]\)?|both)\s+(?:game\s+)?dis[ck]s\b|\(\s*[2-9][ -]+dis[ck]s\s*\)/gi, ' disc ')
    .replace(/\bwith\s+dis[ck]s\s+1\s*(?:-|through|to)\s*[2-9]\b/gi,'with disc');
  // A PlayStation reprint is commonly abbreviated GH in the condition
  // or platform block. Do not expand product names or GH model numbers.
  if (/^(?:playstation(?: [123]| portable)?|ps[123]|psx|psp)$/.test(floorGamePlatform(product))
    && !/\b(?:gh|guitar hero)\b/i.test(name) && !/\bguitar hero\b/i.test(title)) {
    title = title.replace(/\bgh\b(?=\s*(?:$|[|,/)\]]|cib\b|complete\b|tested\b|[(\[]?\s*(?:ps[123px]\b|psp\b|sony\b|playstation\b)))/gi,'Greatest Hits');
  }
  const phrases = [/^nice[! ]+(?=.+\b(?:complete|cib|in original box)\b)/gi, /\blibrary\s+discard\b/gi, /\badult\s+owned\b/gi,
    /\bcleaned\s*(?:,|and\b|&)?\s*tested(?:\s*(?:and\b|&)\s*authentic\b)?\b/gi,
    /\btested\s+(?:and\s+)?cleaned\b/gi,
    /\baction\s+rpg(?=\s+(?:complete|cib|tested)\b|\s*$)/gi,
    /\bmicrosoft\s+(?:game\s+)?studios\b/gi,
    /\bstand[ -]?alone(?=[ ,:()-]*(?:original\s+)?(?:microsoft|xbox|playstation|ps[1-5]|nintendo|complete|cib|tested)\b|[.! ]*$)/gi,
    /\b(?:shooter|rpg)(?:\s+multi[ -]?player)?(?=\s+(?:tested|complete|cib)\b)/gi,
    /\b[ETM][ -]rated\b/gi,
    /\bracing\s+[ETM](?=\s+(?:manual|multi[ -]?player|NTSC)\b)/gi,
    /\b(?:like|almost|as|practically|nearly)[ -]+new(?=\s+(?:in box|tested|complete|cib)\b)/gi,
    /^vtg(?=\s+.+\b(?:sega|nintendo|sony|microsoft|xbox|playstation)\b)/gi,
    /\bloose\s+copy\b/gi, /\bplayed\s+(?:once|(?:one|1)\s+time)\b/gi, /\beuc\b/gi,
    /\bloose\b/gi, /\bfromsoftware\b/gi, /\besrb\s+[ETM]\b/gi,
    /\b(?:bnib|nib|unopened|never\s+(?:been\s+)?opened|shrink[ -]?wrapped)\b/gi,

    /\b100\s*%\s*(?=cib\b|complete\b)/gi,
    /\bamiibo[ -]+compatible\b/gi,
    /\b(?:(?:wireless|wired|gaming|bluetooth)\s+)?headsets?\s+(?:(?:is|are)\s+)?(?:sold separately|not included|required|compatible(?!\s+(?:with|for)\b))\b/gi,
    /\b(?:ESRB\s+)?rated\s+(?:M(?:\s+Mature)?|T(?:\s+Teen)?|E(?:\s+Everyone)?)\b/gi,
    /\b[ETM](?=\)?\s+NTSC\b)/gi, /\baction\s*&\s*adventure(?=\s+(?:video game|tested|cib|complete)\b|\s*$)/gi,
    // Only remove the complete genre before recognizable condition wording.
    // Never treat "Adventure" alone as metadata or erase an extra title.
    /\baction(?:\s*&\s*|[ -]+)adventure(?=[\s:-]+(?:new\s+sealed|factory\s+sealed|(?:game\s+)?dis[ck]\s+only)\b)/gi,
    /\bpuzzle\s+E10\+(?=\s|$|[),.])/gi,
    /\bsony\s+computer\s+entertainment\b/gi, /\bpolyphony\s+digital\b/gi,
    /\b(?:ESRB\s+)?E\s*[-–]\s*Everyone\b/gi,
    /\b(?:ESRB\s+)?(?:T\s*[-–]\s*Teen|M\s*[-–]\s*Mature)(?=\s+NTSC\b)/gi,
    /\btelltale(?:\s+games)?\b/gi, /\b(?:ESRB\s+)?E10\+(?=\s|$|[),.])/gi, /\bEX\+NM\b/gi,
    /\b(?:free\s+)?same\s+day\s+dispatch(?:\s+T48)?\b/gi,
    /\blightly\s+used\b/gi, /\bexpertly\s+refurbished\s+product\b/gi,
    /\b(?:shooter|action|simulation|strategy|rpg)\s*,\s*(?:E10\+|E|T|M)(?=\s*[,(-]|$)/gi,
    /\b(?:online\s+)?multi[ -]?player(?:\s+online)?\b/gi];
  phrases.push(/\bfighting\s+game\b/gi, /\bfighting(?=\s+(?:19|20)\d{2}\b)/gi,
    /\bunreal\s+engine\b/gi, /\bonline\s+play(?:\s+[ETM]\b)?/gi,
    /\bhack\s*(?:and|&|['-]?n['-]?)\s*slash\b/gi,
    /\bsurvival\s+horror\b/gi, /\bshoot\s*['’]?em\s+up\b/gi,
    /\bsave\s*[£$€](?:s|\d+(?:\.\d{2})?)\b/gi);
  if (/^(?:sega )?dreamcast$/.test(floorGamePlatform(product))) phrases.push(/\bsdc\b(?=[ ,]*(?:19|20)\d\d\b)/gi);
  if (/^(?:sega )?genesis$/.test(floorGamePlatform(product))) phrases.push(/\b16[ -]?bit(?=\s+(?:complete|cib|tested)\b)/gi);
  if (/^(?:psp|playstation portable)$/.test(floorGamePlatform(product))) {
    // UMD identifies the PSP format. Preserve movies, multiple discs and
    // disc-only wording for the condition/extra-item checks.
    phrases.push(/\bumd(?=\s+(?:w\/|with\b|cib\b|complete\b|tested\b|(?:(?:game\s+)?(?:disc|disk)\s+)?only\b))/gi);
  }
  if (/\bxbox\b/i.test(title)) phrases.push(/\bsmart\s+delivery(?:\s*[,\-]?\s*E\b)?/gi);
  // Once a platform is recognized, its following catalog fields can
  // look like a subtitle. Preserve region, media and all extra names.
  phrases.push(/\b[ETM]\s*,\s*(?:atlus|konami|capcom|namco)\s*,(?=\s*(?:NTSC|PAL)\b)/gi,
    /\b[1-4][ -]+players?\s+platformer(?=\s+(?:cart(?:ridge)?|game|dis[ck])\b)/gi);
  // Strip a trailing genre label, never an installment, bundle or part of the selected name.
  if (!/\b(?:racing|driving)\s+(?:video\s+)?(?:game|simulator|simulation)\b/i.test(name)
    && !/(?:[+&/]|\band|\bwith)\s*(?:racing|driving)\b/i.test(title))
    title = title.replace(/\s+(?:racing|driving)\s+(?:video\s+)?(?:game|simulator|simulation)\b[.! ]*$/i, '');
  title = title.replace(/\banniversary\s+ed\b\.?/gi, 'Anniversary Edition');
  // A PS4 reprint is often abbreviated "PS Hits", "PS4 Hits" or
  // "Edition Hits". Do not infer a reprint from a game name like Smash Hits.
  if (/^(?:ps4|playstation 4)$/.test(floorGamePlatform(product)) && !/\bhits\b/i.test(floorVariantName(product))) {
    title = title.replace(/\bps\s+hits\b/gi, 'PlayStation Hits')
      .replace(/\b(ps4|playstation 4|edition)\s+hits\b/gi, '$1 PlayStation Hits');
  }
  for (const re of phrases) if (!new RegExp(re.source, 'i').test(name)) title = String(title).replace(re, ' ');
  title = floorGameCredits(title, product);
  // The sale check already requires generation evidence. Expand shorthand
  // for the identity check without creating a match on a conflicting system.
  if (floorGamePlatform(product) === 'xbox 360' && /\b(?:xbox|xb|x)?360\b/i.test(title)
    && !FLOOR_PLATFORMS.some(re => re.test(norm(title)))) {
    title = title.replace(/\b(?:xbox|xb|x)?360\b(?!\s*(?:gb|mb|degrees?)\b)/gi, 'Xbox 360');
  }
  // Sellers append "Edition" to an already named Complete release. Require
  // the exact release phrase, optionally followed by its platform.
  const release = floorVariantName(product).match(/\bcomplete\s+([a-z]{4,})$/i);
  if (release && !/\bedition\b/i.test(name)) {
    const label = new RegExp('\\bcomplete\\s+' + release[1] + '\\b', 'i');
    if (label.test(title)) {
      const platform = FLOOR_PLATFORMS.find(re => re.test(floorGamePlatform(product)));
      const system = platform ? '(?:\\s+(?:(?:microsoft|sony|nintendo)\\s+)?(?:' + platform.source + '))?' : '';
      title = title.replace(new RegExp('(' + label.source + system + ')\\s+(?:complete\\s+)?edition\\b', 'gi'), '$1');
      // Only the documented full contents of the Complete Adventure
      // release qualify. Never discard arbitrary episode ranges.
      if (/^adventure$/i.test(release[1])) title = title.replace(/\bepisodes\s+1\s*[-–—]\s*8\b/gi, ' ');
    }
  }
  // A clearly labelled language list is packaging metadata, not a list of
  // games. Retain the language names for region/language checks below.
  title = String(title).replace(/\b(game\s+in|languages?)\s+((?:english|fran[cç]ais|french|german|de|spanish|es|italian|it)(?:\s*[/,|]\s*(?:english|fran[cç]ais|french|german|de|spanish|es|italian|it))+)(?=\s|[).]|$)/gi,
    (_, label, list) => `${label === 'languages' ? 'language' : label} ${list.split(/\s*[/,|]\s*/).map(word => ({ francais: 'french', français: 'french', de: 'german', es: 'spanish', it: 'italian' }[word.toLowerCase()] || word)).join(' ')}`);
  // Distributor credit, delimited from the product name; not arbitrary prefixes.
  if (!/^U\s+(?:and|&)\s+I\s+Entertainment\b/i.test(name)) {
    title = String(title).replace(/^\s*U\s+(?:and|&)\s+I\s+Entertainment\b\s*[-:–]?\s*/i, '');
  }
  if (!/^110 Industries\b/i.test(name)) title = String(title).replace(/^\s*110 Industries\b\s*[-:–]?\s*/i, '');
  if (!/\bWarner Bros\b/i.test(name)) title = String(title).replace(/\bWarner\s+Bros\.?(?:\s+Interactive\s+Entertainment)?\b/gi, '');
  if (!/\blucas\s*arts\b/i.test(name)) title = String(title).replace(/^\s*lucas\s*arts\b\s*[-:–]?\s*/i, '');
  if (!/\bWHV Games\b/i.test(name)) title = String(title).replace(/\bWHV\s+Games\b/gi, '');
  if (!/\bValve\b/i.test(name)) title = String(title).replace(/^\s*Valve(?:\s+Corporation)?\s+/i, '');
  if (!/\bAtlus\b/i.test(name)) title = String(title).replace(/\bAtlus\b/gi, '');
  if (!/\brockstar\b/i.test(name)) title = String(title).replace(/^\s*rockstar\s+games\s+/i, '');
  if (!/\b(?:capcom|disney)\b/i.test(name)) {
    title = String(title).replace(/^\s*(?:capcom\s+)?disney['\u2019]?s\s+/i, '')
      .replace(/\bcapcom(?=\s+(?:game\s+)?cartridge\s+only\b)/gi, '');
  }
  // Publisher followed by an ESRB/feature string is catalog metadata. Keep
  // publisher words when they belong to the selected title (Konami Classics).
  if (!/\bKonami\b/i.test(name)) title = String(title).replace(/\bKonami\b(?:\s+[ETM](?=\s+(?:4k|8k|uhd|hdr|multi[ -]?player|online)\b|\s*$))?/gi, ' ');
  // Whole sales/rating phrases, never arbitrary extra title words.
  for (const re of [/\bultra\s+rare\b/gi, /\bofficial\s+authentic\b/gi, /\brated\s+KA\s+kids\s+to\s+adults\b/gi]) {
    if (!new RegExp(re.source, 'i').test(name)) title = String(title).replace(re, ' ');
  }
  title = String(title).replace(/^\s*B2G1\s+Free\b/i, '');
  // A repeated acronym immediately after the full selected title is redundant,
  // e.g. "Mortal Kombat X MKX". An acronym alone never establishes a match.
  const nameWords = norm(floorVariantName(product)).split(' ').filter(Boolean);
  const acronym = nameWords.map(w => w[0]).join('');
  if (nameWords.length >= 3 && /^[a-z]{3,8}$/.test(acronym)) {
    const fullName = nameWords.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\W+');
    title = title.replace(new RegExp(`(\\b${fullName}\\s+)${acronym}\\b`, 'gi'), '$1');
  }
  title = String(title).replace(/\bvideo[ -]?games?\b/gi, 'video game')
    .replace(/\bXbox\s+One\s*,\s*(?:Xbox\s+)?Series\s+([XS])\b/gi, 'Xbox One / Xbox Series $1')
    .replace(/\b(Xbox\s+One)\s+Games\s+(?=Xbox\s+Series\b)/gi, '$1 Game ')
    .replace(/\b[ETM]\s+(?=NTSC\b|PAL\b)/gi, '')
    .replace(/\bIOB\b/gi, 'in original box')
    .replace(/\bSim\s+(?=Video\s+Game\b)/gi, '');
  if (!/\bstill sealed\b/i.test(name)) title = title.replace(/\bstill\s+sealed\b/gi, 'sealed');
  // Repeated product/platform hashtags are metadata; unfamiliar hashtags remain
  // visible to identity checks instead of hiding a second title.
  const tags = new Set([name, product?.['console-name']].map(s => norm(s).replace(/\s/g, '')));
  title = title.replace(/#([a-z0-9]+)/gi, (tag, word) => tags.has(word.toLowerCase()) ? ' ' : tag);
  if (/^pal\b/i.test(product?.['console-name'] || '')) title = title.replace(/\bneuf\b/gi, 'New');
  return title;
}
// PriceCharting's "ABG & N" describes the Wireless N adapter's supported
// standards, not literal words sellers must use. Keep model evidence mandatory:
// a generic wireless receiver or the older white A/B/G adapter is not this item.
function floorNetworkAdapterProduct(product) {
  const name = norm(product?.['product-name']).replace(/\bxbox360\b/g, 'xbox 360');
  return /\bxbox 360\b/.test(name) && /\bwireless\b/.test(name)
    && /\bnetwork(?:ing)?\b/.test(name) && /\badapt[eo]r\b/.test(name) && /\bn\b/.test(name);
}
function floorNetworkAdapterMismatch(title) {
  const text = norm(title).replace(/\bxbox360\b/g, 'xbox 360').replace(/\bwi fi\b/g, 'wifi');
  if (!/\bxbox 360\b/.test(text) || !/\badapt[eo]r\b/.test(text)
    || !/\b(?:wireless|wifi|network(?:ing)?)\b/.test(text)) return 'Listing does not confirm the selected game or product';
  if (/\b(?:controllers?|gaming receiver|for (?:windows|pc)|internal|motherboard|circuit board|replacement antenna|antenna only|cable only|box only|power supply|chargers?|datel|mcbazel|ostent|cakuuma|third party)\b/.test(text)
    || /\b(?:console|system)\s+(?:bundle|with)|\b\d+\s*(?:gb|tb)\b/.test(text)) return 'Different accessory or replacement part';
  if (/\b(?:untested|not working|non working|for parts|parts only|broken|faulty|works poorly)\b/.test(text)) return 'Faulty or untested adapter';
  if (/\b(?:1086|white|single antenna)\b/.test(text)) return 'Different wireless network adapter model';
  if (!/\b(?:n|1398)\b|\b(?:dual|two|2) antenn(?:a|as|ae)\b/.test(text)) return 'Wireless N adapter model unconfirmed — review';
  return null;
}
// Compatibility text names the device an accessory fits, not the item being sold.
// Apply this before pricing on every source, including cached Amazon candidates.

// extra words for the normal checks and never substitute a game platform.
function floorControllerSystem(raw) {
  return norm(raw).replace(/\bplaystation ?([345])\b/g,'ps$1').replace(/\bnintendo (switch|wii)\b/g,'$1')
    .replace(/\bxbox series [xs](?: [xs])?\b/g,'xbox series').replace(/\bdual (sense|shock)\b/g,'dual$1');
}
function floorControllerType(raw) {
  const text=floorControllerSystem(raw);
  if(!/\b(?:controllers?|dualsense|dualshock|wii remote)\b/.test(text))return null;
  let clean=text.replace(/^(?:(?:genuine|official|original|oem) )?/,'')
    .replace(/ (?:black|white|red|blue|silver|gray|grey|(?:no|zero) (?:stick )?drift|drift free)$/,'');
  const suffix=clean.match(/ (?:for |compatible with )?(xbox series xbox one|xbox one xbox series|xbox one|xbox series|xbox 360|ps[345]|switch 2|switch|wii)$/);
  if(suffix)clean=clean.slice(0,suffix.index);
  const explicit=suffix?.[1]||'';
  let key='',families=[];
  if(/\bxbox\b/.test(clean)&&/\belite\b/.test(clean)){
    const model=clean.match(/\b(?:model ?)?(1698|1797)$/)?.[1];
    const bare=clean.replace(/ (?:model ?)?(?:1698|1797)$/,'').replace(/\bwireless /,'').replace(/^microsoft /,'');
    const elite=/^xbox (?:one |series )?elite(?: series ([12]))? controller(?: series ([12]))?$/.exec(bare);
    if(elite){
      const a=elite[1]||elite[2]||(model==='1698'?'1':model==='1797'?'2':null);
      if(a){key='elite '+a;families=['xbox one','xbox series'];}
    }
  }else if(/^(?:microsoft )?xbox (?:360 wireless|one wireless|series(?: wireless)?) controller$/.test(clean)){
    key=clean.match(/xbox (?:360|one|series)/)[0];families=[key];
  }else if(/^(?:sony )?(?:(?:ps[345] )?(?:dualsense|dualshock [34]) (?:wireless )?controller|ps[345] (?:wireless )?controller(?: dualsense| dualshock [34])?)$/.test(clean)){
    key=clean.match(/\bps[345]\b/)?.[0]||(/dualsense/.test(clean)?'ps5':'ps'+clean.match(/dualshock ([34])/)[1]);families=[key];
  }else if(/^switch(?: 2)? pro controller$/.test(clean)){
    key=clean.replace(' pro controller','');families=[key];
  }else if(/^wii remote(?: motion plus(?: m)?)?$/.test(clean)){
    key=clean.includes('motion plus')?'wii plus':'wii';families=['wii'];
  }
  if(!key)return null;
  const paired=/^xbox (?:one xbox series|series xbox one)$/.test(explicit)&&key.startsWith('elite ');
  return {key,families,conflict:!!explicit&&!paired&&!families.includes(explicit)};
}
function floorControllerHazard(raw,system=''){
  const k=floorControllerSystem(raw);
  if(!/\b(?:controllers?|dualsense|dualshock|wii remote)\b/.test(k))return '';
  if(/\b(?:stick drift|drifting|has drift)\b/.test(k.replace(/\b(?:no|zero|without) (?:stick )?drift(?:ing)?\b|\b(?:stick )?drift free\b/g,' ')))return 'Confirm working condition. Possible stick drift.';
  if(/\b(?:controller (?:is )?not included|no controller(?: included)?(?=$| for | with )|without (?:the )?controller|tmr|hall effect)\b/.test(k))return 'Confirm controller contents and modifications.';
  if(/\bxbox\b/.test(k)&&/\belite\b/.test(k)){
    const first=/\b(?:(?:series|gen|generation) (?:1|i)|(?:model ?)?1698)\b/.test(norm(raw)),second=/\b(?:(?:series|gen|generation) (?:2|ii)|(?:model ?)?1797)\b/.test(norm(raw));
    if(first&&second)return 'Conflicting Elite model identifiers.';
    if(!first&&!second&&/^(?:microsoft )?xbox elite (?:wireless )?controller(?: for xbox (?:one|series))?$/.test(k))return 'Confirm the Elite generation.';
  }
  const family=[];
  if(/\bxbox\b/.test(k))family.push('xbox');
  if(/\b(?:ps[345]|dualshock|dualsense)\b/.test(k))family.push('playstation');
  if(/\b(?:switch|wii|joy con)\b/.test(k))family.push('nintendo');
  if(family.length>1)return 'Conflicting controller platforms.';
  if(/\bps[345]\b/.test(k)){
    const gen=k.match(/\bps([345])\b/)[1];
    if((gen!=='5'&&/\bdualsense\b/.test(k))||[...k.matchAll(/\b(?:dualshock |ps)([345])\b/g)].some(m=>m[1]!==gen))return 'Conflicting controller revisions.';
  }
  if(/\bswitch(?: 2)? pro controller\b/.test(k)&&/\bjoy con\b/.test(k))return 'Conflicting controller models.';
  const profile=floorControllerType(raw);
  if(profile?.conflict||profile&&system&&!profile.families.includes(floorControllerSystem(system)))return 'Confirm the controller platform.';
  return '';
}
function floorControllerMarket(title,product,candidate=null){
  if(!product||!/\b(?:controllers?|wii remote|dualsense|dualshock)\b/i.test(product['product-name']||'')||!floorIsHardware(product))return null;
  const name=product['product-name'],system=product['console-name'],stock=floorControllerType(name);
  // An approved title cannot turn a branded controller into another maker's
  // model. Do this in both directions before comparing ordinary stock aliases.
  const selected=norm(name);
  if(!/\b(?:shell|thumbsticks?|component|replacement|repair|accessory|cable|adapter|battery|dock|charger|grip|stand|case|box|cover|paddles?|receiver|parts?|button kit)\b/.test(selected)){
    const makers=s=>{
      const words=norm(s).replace(/\bnot (?:a )?(?:3rd|third) party\b/g,' ').replace(/\b3rd party\b/g,'third party');
      const brands=words.match(/\b(?:third party|aftermarket|knock ?off|fake|replica|hori|scuf|8 ?bit ?do|power ?a|pdp)\b/g)||[];
      return [...new Set(brands.map(x=>x.replace(/ /g,'')))].sort().join(' ');
    };
    if(makers(name)!==makers(floorPadNote(norm(title))))return {reason:'Different or unconfirmed controller manufacturer'};
    const pack=/\b(?:[2-9] pack|pack of [2-9]|(?:two|three|four|twin|double) pack|pair of controllers)\b/;
    if(pack.test(norm(title))&&!pack.test(selected))return {reason:'Multiple-controller bundle'};
  }
  if(!stock||stock.conflict||floorControllerHazard(name,system))return null;
  const risk=floorControllerHazard(floorPadNote(norm(title))),k=floorControllerSystem(title);
  const color=s=>floorControllerSystem(s).match(/\b(?:black|white|red|blue|gray|grey|silver)\b/)?.[0].replace('grey','gray');
  if(color(name)&&color(title)&&color(name)!==color(title))return {reason:'Different controller color'};
  if(risk)return {reason:risk};
  if(candidate){
    // Require explicit family evidence. Unknown metadata, such as PC support,
    // supplies no platform and remains subject to the catalog checks below.
    const labels=[...(candidate.platforms||[])];
    for(const row of candidate.regionDetails||[]){
      const field=String(row).match(/^(?:platform(?: for display)?|system)\s*:\s*([^\n.;]+)/i);
      if(field)labels.push(field[1]);
    }
    for(const label of labels){
      const systems=floorControllerSystem(label).match(/\b(?:ps[1-5]|switch 2|switch|wii u|wii|xbox (?:360|one|series))\b/g)||[];
      if(systems.some(s=>!stock.families.includes(s)))return {reason:'Conflicting controller platform fields'};
    }
  }
  if(/\b(?:dualsense edge|elite .*core|splatoon \d|xenoblade chronicles|limited edition|special edition)\b/.test(k))return {reason:'Different controller variant'};
  const other=floorControllerType(title);
  if(!other)return null;
  if(other.key!==stock.key)return {reason:'Different controller model'};
  // Only stock catalog names. Never strip a selected color or edition.
  if(/\b(?:blue|red|white|black|grey|gray|silver)\b/.test(norm(name)))return null;
  if(!stock.families.includes(floorControllerSystem(system)))return null;
  return {title:name+' for '+system};
}

// Keep generation labels and radio specifications out of quantity evidence.
// The punctuation before a count matters, e.g. "Switch - x2".
function floorPadQuantity(raw) {
  const source=String(raw||'')
    .replace(/\b2[.,]4\s*g(?:hz)?\b/gi,' ')
    .replace(/\b(?:model|version)\s*#?\s*(?:x\s*)?[2-9]x?\b/gi,' ')
    .replace(/\b(?:gen(?:eration)?|dual ?shock|playstation|switch|series)\s+(?:[2-9]|x|s)\b/gi,' ')
    .replace(/\b(?:game ?pads?|controllers?|remotes?)\s*[\[(]\s*([2-9])\s*[\])]/gi,'quantity $1');
  let text=norm(source).replace(/\b(?:(?:pack|set) of )?(?:[2-9]|two|three|four) (?:aa |aaa |usb )?(?:batteries|cables?|cords?)\b|\b(?:batteries|cables?|cords?) x ?[2-9]\b/g,' ');
  if(/\b(?:receiver|dongle)\b/.test(text))text=text.replace(/\b(?:(?:set of )?(?:two|2) (?:pieces?|pcs?|pc)(?: set)?|2pc set)\b/g,' ');
  return /\b(?:(?:qty|quantity|pack of|set of|bundle of|lot of) (?:0*[2-9]|[1-9]\d+|two|three|four|five|six|seven|eight|nine|ten)|(?:[2-9]|two|three|four|five|six|double|triple|twin) pack|(?:[2-9]|two|three|four) (?:(?:controllers?|(?:game ?)?pads?|remotes?) (?:set|bundle|pack)|controllers|(?:game ?)?pads|remotes|units)|pair of (?:controllers|(?:game ?)?pads|remotes)|[2-9] ?pcs|x ?[2-9]|[2-9] ?x|extra controllers? included)\b/.test(text);
}
function floorPadNote(input){
  return input
    .replace(/\b(?:no (?:missing|broken) (?:analog )?(?:buttons?|sticks?|triggers?|parts?)|no (?:buttons? missing|(?:issues|problems) with buttons|button damage)|(?:no|not) (?:an? )?(?:after ?market|third party)(?: parts)?|not (?:for (?:parts|repair)|untested))\b/g,' ')
    .replace(/\b(?:no (?:power|controller|gamepad) (?:issues|problems|damage)|no analog stick drift|(?:does not|doesn t|doesnt) (?:need|require) (?:a |any )?repairs?|no repairs? needed)\b/g,' ');
}
function floorPadEvidence(raw, selected) {
  const k=floorPadNote(norm(raw));
  if(floorPadQuantity(raw)&&!floorPadQuantity(selected))return 'Multiple-controller bundle';
  if(/\b(?:(?:does not|doesn t|doesnt|do not) (?:include|come with) (?:a |the )?|(?:missing|excludes?) (?:the )?)(?:game ?pad|pad|controller|remote)\b(?! (?:cables?|case|box|manual|buttons?|receiver|cover|adapter|battery|cord|pack|insert|stand|charger))/.test(k)
    || /\b(?:game ?pad|pad|controller|remote) (?:is )?(?:sold separately|not (?:included|provided|supplied|shipped|present|part of (?:the )?(?:sale|listing|offer))|absent|excluded|missing$)\b/.test(k)
    || /\b(?:no|without) (?:a |the )?(?:game ?pad|pad|controller|remote)(?: (?:included|provided|supplied|with (?:this|the) (?:listing|sale|offer)))?$/.test(k))
    return 'Controller not included';
  if(/\b(?:repair|mod|replacement(?: (?:analog )?stick)?|conversion|modification|upgrade|installation) (?:service|kit)(?: only)?\b(?! (?:completed|performed|done))|\b(?:only (?:the )?box|mail in repair|send (?:in )?your controller|only parts|(?:replacement (?:analog )?sticks?|display stand|box (?:and )?(?:paperwork|inserts|manual)) only|empty packaging$)\b/.test(k))
    return 'Controller parts or service listing';
  if(/\b(?:untested|not tested|no functionality tested|not functional|non functional|(?:does not|doesn t|doesnt|will not|won t|wont) (?:work|turn on|power on)(?! (?:with|on|for))|needs? (?:a )?repairs?|requires? (?:a )?repairs?|for repair|no power)\b/.test(k)
    || /\b(?:(?:missing|broken|no) (?:(?:left|right) )?(?:analog )?(?:sticks?|joysticks?|triggers?|buttons?)|(?:sticks?|joysticks?|triggers?|buttons?) (?:is |are )?(?:missing|broken|disconnected))\b(?! (?:drift|issues|problems|wear|damage|defects|scratches|faults))/.test(k))
    return 'Controller condition needs review';
  if(/\bhall (?:effect|sensor)\b/.test(k)&&!/\bhall (?:effect|sensor)\b/.test(selected))
    return 'Upgraded Hall sensor controller';
  if(/\bafter ?market\b/.test(k)&&!/\bafter ?market\b/.test(selected))
    return 'Aftermarket controller';
  return null;
}
function floorPadDescription(product,details){
  const selected=norm(product?.['product-name']);
  if(!details?.length||!/\b(?:controllers?|wii remote|wiimote)\b/.test(selected)||!floorIsHardware(product)
     ||/\b(?:adapter|case|holder|charger|dock|cover|replacement|kit|service|cable|pack|receiver only|grip|shell)\b/.test(selected))return null;
  for(const field of details){
    for(const line of String(field).split(/[.!?;\n]/)){
      if(/\b(?:if|unless|may|might|sometimes|depending)\b/i.test(line))continue;
      const issue=floorPadEvidence(line,selected);if(issue)return issue;
    }
  }
  return null;
}

function floorControllerMismatch(title, product) {
  const name = norm(product?.['product-name']);
  const remote = /\b(?:wii remotes?|wiimotes?)\b/.test(name);
  if (!floorIsHardware(product || {}) || (!remote && !/\bcontrollers?\b/.test(name))) return null;
  const parts = /\b(?:cables?|cords?|chargers?|charging (?:dock|station|stand)|adapters?|batter(?:y|ies)|battery (?:cover|door|pack)s?|thumb ?sticks?|joysticks?|paddles?|buttons?|grips?|shells?|faceplates?|skins?|silicone covers?|cases?|(?:replacement|spare) parts?|(?:repair|replacement) kits?|(?:component|accessor(?:y|ies)|attachment)s?\s+(?:kits?|packs?|sets?)|controller parts?)\b/;
  // A selected replacement component remains a legitimate product of its own.
  // “6-Button Controller” is a model name. A replacement button is a part.
  const cleanButtons=s=>s.replace(/\b(?:3|6|three|six) button(?= (?:wired |wireless )?controller\b)/g,' ');
  if (parts.test(cleanButtons(name)) || /\b(?:(?:repair|mod|conversion|upgrade|replacement (?:analog )?stick) (?:kit|service)|replacement (?:analog )?sticks?|display stand)\b/.test(name)) return null;
  const issue=floorPadEvidence(title,name);
  if(issue)return issue;
  const text = cleanButtons(floorPadNote(norm(String(title || '').replace(/\bw\s*\//gi, 'with '))));
  // A faulty controller may still be listed as new. Keep explicit
  // denials of drift and model names, and check the rest independently.
  const fault = text.replace(/\b(?:no|without|zero|not) (?:signs of )?(?:(?:analog|stick) )?(?:drift|drifting|defects?|defective|broken)\b|\b(?:stick )?drift free\b/g,' ');
  if (/\b(?:defective|faulty|not working|for parts|parts only|repair only|stick drift|drifting|has drift)\b/.test(fault))
    return 'Faulty controller or repair listing';
  if (remote && !/\bnunchuc?k\b/.test(name)) {
    const pack = text.replace(/\b(?:no|without|requires?|missing|works with|compatible with) (?:a |the )?(?:wii )?nunchuc?k\b|\bnunchuc?k (?:not included|sold separately|required)\b/g,' ');
    if (/\bnunchuc?ks?\b/.test(pack)) return 'Extra peripheral with remote';
  }
  // A receiver can carry the exact controller title. A controller
  // paired with its receiver is different from just the USB part.
  if (!/\b(?:receiver|dongle)\b/.test(name) && /\b(?:receiver|dongle)\b/.test(text)) {
    const only = /\b(?:receiver|dongle) only\b|\bonly (?:the )?(?:receiver|dongle)\b/.test(text);
    const pair = /\b(?:with|includes?|including|and|w) (?:a |the )?(?:(?:original|wireless|usb|oem|matching|official|authentic) )*(?:receiver|dongle)\b/.test(text)
      || /[+&]\s*(?:(?:original|wireless|usb|oem|matching|official|authentic)\s+)*(?:receiver|dongle)\b/i.test(title);
    if (only || (!pair && /\breceiver dongle\b/.test(text))) return 'Receiver only, controller unconfirmed';
  }
  // A stock controller must not inherit the price of a pair or an upgraded
  // controller. Quantity can precede a brand/model and a singular "Controller".
  const multipleControllers = value => {
    // Do not count a system / controller generation as the lot size.
    // Preserve any independent quantity ahead of the model.
    value = value.replace(/\bdual ?shock [1-4]\b/g,'dualshock')
      .replace(/\bxbox 360\b/g,'xbox').replace(/\bplaystation ([1-5])\b/g,'ps$1')
      .replace(/\b(?:nintendo )?switch 2\b/g,'switch')
      .replace(/\b(?:wii remotes?|wiimotes?)\b/g,'controller');
    const counts = /\b(?:x\s*)?(?:two|three|four|five|six|[2-9]|[1-9]\d+)(?:\s*x)?\s+(?:(?:sony|microsoft|nintendo|official|oem|original|genuine|ps[1-5]|xbox|one|switch|gamecube|game cube|gcn|wavebird|wave bird|dualsense|dualshock|wireless|wired|elite|pro|black|white|red|blue|gray|grey|platinum|silver)\s+){0,8}controllers?\b/g;
    return Array.from(value.matchAll(counts)).some(m => !/\b(?:series|gen|generation|model|playstation|xbox)\s*$/.test(value.slice(0, m.index)))
      || /\b(?:pair of (?:\w+ ){0,5}controllers?|controllers? (?:pair|duo)|controllers? x\s*[2-9]|(?:qty|quantity)\s*[2-9]|[2-9] (?:pack|pcs) (?:of )?controllers?|controllers? (?:lot|set) (?:of )?[2-9])\b/.test(value);
  };
  if (multipleControllers(text) && !multipleControllers(name)) return 'Multiple-controller bundle';
  if (/\blot\b/.test(text) && !/\blot\b/.test(name)) return 'Controller lot — multiple items or contents unconfirmed';
  // A WaveBird normally comes with one receiver, not a stack of spare receivers.
  if (/\bwave ?bird\b/.test(name) && /\b(?:two|three|four|five|six|[2-9])\s+(?:oem\s+)?(?:receivers?|dongles?|adapters?)\b/.test(text))
    return 'Bundled extra receivers';
  const stickUpgrades = [/\btmr\b/, /\bhall\s*effect\b/];
  if (stickUpgrades.some(re => re.test(text) && !re.test(name))) return 'Upgraded TMR or Hall-effect controller, not the selected stock model';
  if (/\b(?:controller (?:is )?not included|no controller included|without (?:the )?controller)\b/.test(text)) return 'Controller not included';
  // Controllers can include their ordinary charging cable/case. Only strip
  // included contents after an actual controller noun, never a cable's "for".
  const controllerAt = text.search(/\b(?:controllers?|wii remotes?|wiimotes?)\b/);
  const included = /\b(?:with|includes?|including)\s+(?:(?:a|the|original|usb|charging|carrying)\s+)*(?:cables?|cords?|chargers?|cases?|paddles?|thumbsticks?|battery packs?)(?:\s+and\s+(?:(?:usb|charging|carrying)\s+)*(?:cables?|cords?|chargers?|cases?|paddles?|thumbsticks?|battery packs?))?\b/g;
  let soldItem = text.replace(included, (phrase, offset) => controllerAt >= 0 && offset > controllerAt ? '' : phrase);
  // A missing optional accessory doesn't turn the controller into a part.
  // Keep captive cables, internal batteries and required receivers under review.
  if (controllerAt >= 0 && !/\b(?:wired|receiver|dongle|wave ?bird|adapter)\b/.test(name)) {
    if (/\b(?:wireless|dualshock|dualsense|ps[45] controller|pro controller|wii remote|elite)\b/.test(name))
      soldItem = soldItem.replace(/\bno (?:charging |usb )?cables?$/, '');
    if (/\b(?:wii remote|xbox one wireless|xbox elite series 1)\b/.test(name))
      soldItem = soldItem.replace(/\bbattery not included$/, '');
    if (!/\b(?:wireless adapter|requires? adapter)\b/.test(text) && !/\b(?:requires?|needs?)\b/.test(name))
      soldItem = soldItem.replace(/\bno adapter$/, '');
  }
  if (/\b(?:no cables?|battery not included)$/.test(soldItem)) return 'Controller power or cable condition unconfirmed — review';
  if (parts.test(soldItem) || /\b(?:case|box) only\b/.test(soldItem)) return 'Controller accessory or replacement part, not the controller';
  if (/\bxbox\b/.test(name) && /\belite\b/.test(name)) {
    const generation = value => /\b(?:series|gen(?:eration)?)\s*(?:2|ii)\b|\belite\s*2\b|\b1797\b/.test(value) ? 2
      : /\b(?:series|gen(?:eration)?)\s*(?:1|i)\b|\belite\s*1\b|\b1698\b/.test(value) ? 1 : null;
    const wanted = generation(name) || 1, listed = generation(text);
    if (listed && listed !== wanted) return 'Different Elite controller generation';
    if (wanted === 2 && listed !== 2) return 'Listing does not confirm Elite Series 2';
    if (/\bcore\b/.test(name) !== /\bcore\b/.test(text)) return 'Different Elite controller Core package';
  }
  return null;
}
function floorConsoleProduct(product) {
  return !!product && ['console', 'handheld'].includes(floorCatalogCategory(product));
}
// Normal operating equipment is not an extra-game bundle. Only remove explicit
// included-equipment phrases after the console itself, never accessory compatibility.
function floorConsoleContentsTitle(title, product) {
  if (!floorConsoleProduct(product)) return title;
  return String(title || '').replace(/(?:\bwith\b|\bw\/|\+|&|\band\b|\bincludes?\b)\s*(?:(?:all|the|a|an|original|oem|one|two|\d+)\s+)*(?:controllers?|joysticks?|cables?|cords?|power (?:supply|adapter|cord)|ac adapter|rf (?:adapter|box)|switch box)\b/gi,
    (phrase, offset, text) => /\b(?:console|system|handheld)\b/i.test(text.slice(0, offset)) ? ' ' : phrase);
}
// This hardware edition uniquely identifies the New 3DS XL. Sellers often
// omit Nintendo, Zelda, New or Limited, and spell the possessive without an
// apostrophe. Require the actual model + edition before dropping those labels;
// never apply this relaxation to games, generic gold consoles or other models.
function floorMajoraConsoleTitle(title) {
  const text = norm(title).replace(/\bmajora(?: s|s)?\b/g, 'majoras');
  return /\b3ds xl\b/.test(text) && /\bmajoras mask\b/.test(text);
}
function floorConsoleIdentityTitle(title, product) {
  if (!floorConsoleProduct(product) || !floorMajoraConsoleTitle(product['product-name']) || !floorMajoraConsoleTitle(title)) return title;
  return norm(title).replace(/\bmajora(?: s|s)?\b/g, 'majoras')
    .replace(/\b(?:new|nintendo|legend of zelda|zelda|limited|edition)\b/g, ' ');
}
function floorConsoleListingMismatch(title, product) {
  if (!floorConsoleProduct(product)) return null;
  const text = norm(title);
  const name = norm(product['product-name']);
  // Leading compatibility wording identifies what an accessory fits, including
  // titles that put the part name after the console name instead of before it.
  if (/^(?:compatible (?:with|for)|for)\b/.test(text)) return 'Console compatibility accessory, not the console';
  const parts = /\b(?:screw (?:sets?|kits?)|rubber feet|hole covers?|soft covers?|screen protectors?|protective (?:cases?|covers?)|carrying cases?|replacement (?:shells?|housing|screens?|parts?)|housing shells?|digitizers?|lcd screens?|battery (?:covers?|doors?)|buttons? (?:sets?|kits?)|silicone (?:cases?|covers?))\b/;
  const systemAt = text.search(/\b(?:3ds|2ds|ds|switch|psp|vita|console|system)\b/);
  const componentTitle = text.replace(/\b(?:with|includes?|w|and)\s+(?:a )?(?:carrying case|protective case|screen protector)\b/g,
    (phrase, offset) => systemAt >= 0 && offset > systemAt ? '' : phrase);
  if (!parts.test(name) && parts.test(componentTitle)) return 'Console accessory or replacement part, not the console';
  if (/\b(?:stylus|styli|chargers?|cables?|cases?|covers?|batter(?:y|ies)|screens?|shells?)\b.*\b(?:for|compatible with)\b.*\b(?:3ds|2ds|ds|switch|psp|vita|console|system)\b/.test(text)) return 'Console accessory or replacement part, not the console';
  // The top-loading NES is a separately catalogued hardware revision.
  // Keep ordinary equipment, but reject explicit model changes.
  if (/^(?:nes|nintendo entertainment system)$/.test(floorGamePlatform(product))) {
    const top = /\b(?:top ?load(?:er|ing)|nes ?101)\b/;
    if (top.test(name) !== top.test(text.replace(/\bnot (?:a |the )?top ?load(?:er|ing)\b/g,' '))) return 'Different or unconfirmed console revision';
  }
  // A modified console is not the stock system, even when its model/color match.
  const modifications = [/\b(?:re ?shell(?:ed)?|(?:custom|aftermarket|replacement|clear [a-z]+|transparent [a-z]+) shell)\b/, /\bcapture (?:card|board|kit)\b/, /\b(?:loopy|katsukity)\b/, /\b(?:modded|modified|modchip|jailbroken|rgh|jtag)\b/];
  if (modifications.some(re => re.test(text) && !re.test(name))) return 'Modified console, not the selected stock model';
  // Model RED-001 is shared by New 3DS XL colors; it is not proof of red casing.
  if (/\b3ds\b/.test(name)) {
    const editions = [/\bhappy home designer\b/, /\bmajora(?: s|s)? mask\b/, /\bhyrule\b/, /\bpikachu\b/, /\bpokemon\b/, /\bfire emblem\b/, /\bmonster hunter\b/, /\bsamus\b/, /\bgalaxy\b/, /\bsuper (?:mario|nintendo)\b/, /\bsnes\b/, /\byoshi\b/];
    if (editions.some(re => re.test(text) && !re.test(name))) return 'Different console special edition';
    const color = name.match(/\b(red|blue|black|white|pink|silver|gold)\b/)?.[1];
    const withoutModel = text.replace(/\bred\s*001\b/g, '');
    if (color && !new RegExp(`\\b${color}\\b`).test(withoutModel)) return 'Listing does not confirm the selected console color';
  }
  if (/\b(?:untested|not tested|broken|faulty|not working|non working|for parts|parts only|repair only|powers on only)\b/.test(text)) return 'Faulty or untested console condition';
  if (/[+&]\s*(?:\.{2,}|…)[\s]*$/.test(title)) return 'Truncated console bundle contents need review';
  const soldItem = text.replace(/\b(?:with|includes?) (?:original |factory )?(?:stickers?|decals?|skins?)\b|\b(?:serial(?: number)?|warranty) stickers?\b|\b(?:original |factory )?stickers? (?:intact|removed|present)\b/g, ' ');
  if (/\b(?:stickers?|decals?|skins?|replacement shell|motherboard|diagnostic (?:cart|cartridge)|test cartridge)\b/.test(soldItem)
    || /\b(?:controller|joystick|keypad|power supply|power adapter|cable|cord)\b.*\b(?:for|compatible with)\b.*\b(?:console|system)\b/.test(text)
    || /\b(?:console|system) (?:controller|joystick|keypad)\b/.test(text)) return 'Console accessory or replacement part, not the console';
  // A console "and games" is a seller bundle even without a numeric count.
  if (/\b(?:with|and|includes?)\s+(?:(?:some|several|assorted|extra)\s+)?games\b|[&+]\s*games\b/.test(text)) return 'Console and games bundle';
  return null;
}
// Seller equipment lists can end with a game name without saying "bundle":
// "with 2 Controllers, PSU, RF Switch Box, and Pac Man". Inspect the added
// segments before stripping ordinary equipment, retaining selected pack-in names.
function floorConsoleExtraGame(title, product) {
  if (!floorConsoleProduct(product)) return false;
  const selected = new Set(floorTitleWords(product['product-name']));
  // Optional peripherals are not ordinary operating equipment. A VCS adapter
  // adds another console's games; a trackball is a separate specialty controller.
  const extras = [/\bvcs adapt(?:er|or)\b/i, /\btrack[ -]?ball\b/i];
  const included = String(title || '').replace(/\b(?:no|without|missing) (?:vcs adapt(?:er|or)|track[ -]?ball)\b/gi, '');
  if (extras.some(re => re.test(included) && !re.test(product['product-name'] || ''))) return true;
  const parts = String(title || '').split(/\s*(?:[,;&+]|\band\b|\bwith\b|\bw\/)\s*/i);
  const equipment = /\b(?:controllers?|joysticks?|psu|power (?:supply|adapter)|rf (?:switch )?box|cables?|cords?)\b/i;
  const normal = /^(?:controllers?|joysticks?|psu|power|supply|adapter|adaptor|rf|switch|cables?|cords?|oem|ac|av|hdmi|usb|all|two|three|four|ports?|port|silver|gray|grey|white|red|light|lights|led|front|back|serial|matching|numbers?|number|intact|present|removed|needs|missing|without|no|not|tested|test|perfect|perfectly|functional|fully|operational|cleaned|clean|shape|cosmetic|wear|scratches|scuffs)$/;
  return parts.some((part, index) => {
    if (!index) return false;
    const text = norm(part);
    // Empty slots/no cartridge are descriptions, not included software.
    if (/\b(?:no|without|missing) (?:games?|carts?|cartridges?)\b|\b(?:cart|cartridge) (?:slot|port|connector|reader)\b/.test(text)) return false;
    // "& Game Tested Working" is an extra game even when every following
    // word is ordinary condition metadata and no game name was supplied.
    if (/^(?:a |one |1 )?(?:game|cart|cartridge)\b(?! (?:console|system|slot|port|connector|reader|controller)\b)/.test(text)) return true;
    const words = floorTitleWords(part);
    const extra = words.filter(w => !selected.has(w) && !FLOOR_TITLE_DETAILS.test(w) && !normal.test(w) && !/^\d+$/.test(w));
    if (/\b(?:cart|cartridge|game)\b/.test(text) && extra.length) return true;
    return equipment.test(parts.slice(0, index).join(' ')) && extra.length >= 2;
  });
}
// A game name printed on an accessory does not make the accessory a copy of the game.
// Keep this in shared identity validation so catalog, offer and cached sale reads agree.
// A named peripheral in a catalog package must also be present in
// the listing. Only simplify an explicit 'game with part' / 'part with
// game' after checking the exact parts, quantities and absence claims.
const FLOOR_NAMED_PART = /\b(?:(?:dk )?bongos?(?: controller)?|fit meters?|balance boards?|(?:guitar |hand )?grips?|dance (?:mats?|pads?)|(?:wii )?zappers?|kinect sensors?)\b/gi;
function floorPackagePart(value) {
  return norm(value).replace(/^(?:dk |wii |guitar |hand )/, '').replace(/ controller$/, '').replace(/s$/, '');
}
function floorNamedPackage(title, product) {
  const name = product['product-name'] || '';
  const sections = name.split(/\s+(?:with\s+|w\/\s*)/i);
  if (sections.length !== 2) return null;
  const parts = value => String(value).match(FLOOR_NAMED_PART) || [];
  const index = sections.findIndex(s => parts(s).length && !s.replace(FLOOR_NAMED_PART,'').replace(/\band\b|[+&\s]/gi,''));
  if (index < 0) return null;
  const base = sections[1-index].trim();
  if (!base || parts(base).length) return null;
  const selected = parts(sections[index]).map(floorPackagePart).sort();
  const found = parts(title).map(floorPackagePart).sort();
  if (selected.join('|') !== found.join('|')) return { mismatch:'Different or unconfirmed catalog peripherals' };
  for (const part of title.matchAll(FLOOR_NAMED_PART)) {
    const before = (' ' + norm(title.slice(0,part.index)) + ' ').replace(' ' + norm(base) + ' ',' ').trim();
    const after = norm(title.slice(part.index+part[0].length));
    if (/\b(?:no|without|missing|not include|doesn t include|not including|excludes?|requires?|compatible with|extra|spare|replacement|broken|two|three|[2-9]x?|[2-9] x|w o|minus)(?: (?:the|original|official|oem|a|one|working))*$/.test(before)
      || /^(?:(?:is|are) )?(?:only|missing|not included|sold separately|required|broken|x ?[2-9])\b/.test(after)
      || /\b(?:meters|boards|grips|mats|pads|zappers|sensors)\b/i.test(part[0]))
      return { mismatch:'Missing or extra catalog peripheral' };
  }
  // A bare 'Game Title Controller' may just be a branded accessory.
  if (!/\b(?:with|w|and|bundle|complete|cib|game|sealed|dis[ck]|cartridge)\b|[+&]/i.test(title.replace(/\bgame\s*(?:cube|boy|gear)\b/gi,' ')))
    return { mismatch:'Peripheral listed, game unconfirmed' };
  // Preserve every other game, region and edition word for strict matching.
  const join = new RegExp('(?:\\bwith\\b|\\bw/|\\bplus\\b|\\band\\b|[+&])?\\s*' + FLOOR_NAMED_PART.source + '(?:\\s+bundle\\b)?','gi');
  const clean = title.replace(join,' ')
    .replace(/^\s*(?:with\b|w\/|&|\+)\s*/i,'').replace(/\(\s*\)/g,' ').replace(/\s+/g,' ').trim();
  return { title:clean, product:{ ...product, 'product-name':base } };
}
function floorGameAccessoryMismatch(title, product) {
  if (floorIsHardware(product) || floorToyFamily(product)) return null;
  const name = norm(product?.['product-name']);
  const text = norm(title);
  // A listing for a card pack alone can also repeat the full game title.
  // Preserve "game card only" used for Nintendo cartridges and Vita media.
  if (/\b(?:(?:ar|promo|trading|collector|bonus) cards? only|cards only|only (?:the )?(?:ar|promo|trading|collector|bonus) cards?)\b(?! (?:show|have|missing|damaged|light|minor)\b)/.test(text)
    && !/\bcards?\b/.test(name)) return 'Packaging or accessory only';
  if (/\b(?:ar|promo|trading|collector|bonus) cards?\b/.test(text) && !/\bcards?\b/.test(name)) {
    const contents = (' '+text+' ').replace(' '+name+' ',' ').replace(/\bgame (?:boy|gear|cube)\b/g,' ');
    if (!/\b(?:game|complete|cib|manual|cart|cartridge|dis[ck]|tested|working|played|includes?|with|w|missing|without|no)\b/.test(contents)
      && !/[+&]\s*(?:sealed |unopened )?(?:ar|promo|trading|collector|bonus) cards?\b/i.test(title))
      return 'Cards listed, game unconfirmed';
  }
  // A branded accessory can include the exact game, system and a factory
  // seal in its title. Keep compatibility notes and catalogued pack-ins.
  const merch = /\b(?:headsets?|earbuds?|headphones?|charging docks?|action figures?|plush(?:ies|es)?|wall posters?|t shirts?|lanyards?|sticker sets?|key ?chains?)\b/;
  if (name && merch.test(text)) {
    const listed = norm(floorEditionContentsTitle(title, product));
    for (const m of listed.matchAll(new RegExp(merch, 'g'))) {
      if (hasPhrase(name, m[0])) continue;
      const before = listed.slice(0,m.index).trim().replace(/(?:(?:^| )(?:a|an|the|wireless|wired|gaming|usb|bluetooth|original|official|optional|compatible|stereo|vr))+$/, '');
      const after = listed.slice(m.index+m[0].length).trim();
      if (/\b(?:requires?|needs?|supports?|without|no|missing|for use with|compatible with|works with|for|not including|does not include)$/.test(before)
        || /^(?:(?:is|are) )?(?:not included|sold separately|missing|compatible(?! (?:with|for)\b)|required|supported|support|needed)\b/.test(after)) continue;
      return 'Accessory, not the game';
    }
  }
  // A trailing quantity often follows the system name. A review of the
  // cover cannot establish a per-copy price. Keep model names and stock notes.
  const trailingCount=/\b(?:x ?(?:[2-9]|[1-9]\d)|(?:[2-9]|[1-9]\d)x|(?:qty|quantity) (?:[2-9]|[1-9]\d))(?: (?:cib|complete|tested|working|used|sealed|new))*$/;
  // In an explicit Sega 32X platform label, 32X is a system name.
  // Ignore only one system tag for this count check. Keep all other quantities.
  const countText = /^(?:sega (?:genesis )?|genesis )?32x$/.test(floorGamePlatform(product))
    ? text.replace(/\b(?:sega (?:genesis )?|genesis )32x\b/, ' ').replace(/ +/g, ' ').trim() : text;
  if (trailingCount.test(countText) && !trailingCount.test(name)
      && !/\b(?:wheels?|steering wheels?|controllers?|remotes?|nunchu(?:c)?ks?|drums?|adapters?|cables?|disc|discs|card|cards|map|maps|inserts?|manuals?|players?|points?|xp|bonuses|stickers?|cases?|posters?|sleeves?|sold|available|left|remaining|shipping|stock) (?:x ?\d+|\d+x|(?:qty|quantity) \d+)$/.test(text)
      && !/\b(?:x ?\d+|\d+x)\b/.test(name)) {
    const core=norm(floorVariantName(product));
    if (core && (' '+text+' ').includes(' '+core+' '))return 'Multiple copies or quantity unconfirmed';
  }
  // Preserve stock counts, player counts, multi-disc sets and sales history.
  // An explicit quantity of game copies is not a single comparable sale.
  const copies = /\b(?:[2-9]x?|[1-9]\d+x?|two|three|four|five|six|seven|eight|nine|ten|both|pair of) (?:(?:game|physical|sealed|new|complete|boxed|loose|identical) )*copies\b(?! (?:(?:are|were) )?(?:sold|available|left|remaining|in stock|produced|printed|made|worldwide)\b)/;
  if (copies.test(text) && !copies.test(name)) return 'Multiple copies of the game';
  // A pack count may equal the game's installment number. Require a
  // separate quantity next to the whole title, never a bare numeral or
  // an X2 already in the catalog name. Counts of inserts/discs stay intact.
  if (/\b(?:[2-9]x|x[2-9]|pack)\b/.test(text) && !/\b(?:[2-9]x|x[2-9]|pack)\b/.test(name)) {
    const compact = value => value.replace(/\b([a-z]{3,}) s\b/g,'$1s');
    const base = compact(norm(floorVariantName(product)));
    const label = ' '+compact(text)+' ', marker = ' '+base+' ', at = label.indexOf(marker);
    if (base && at !== -1) {
      const before = label.slice(0,at).trim();
      const after = label.slice(at+marker.length).trim();
      const count = '(?:[2-9]x|x[2-9]|(?:[2-9]|two|three|four|five) pack|pack of (?:[2-9]|two|three|four|five))';
      if (new RegExp('\\b'+count+'$').test(before)) return 'Multiple copies of the game';
      const qty = new RegExp('^'+count+'\\b').exec(after);
      if (qty) {
        const rest = after.slice(qty[0].length).trim();
        if (!/^(?:in|(?:game )?(?:dis[ck]s?|cds?|dvds?|umds?|inserts?|maps?|cards?|manuals?|players?|points?|xp|bonuses|stickers?|cases?|posters?|sleeves?|sold|available|left|remaining|shipping))\b/.test(rest))
          return 'Multiple copies of the game';
      }
    }
  }
  if (/\b(?:psa|cgc|vga|wata)\s*(?:[1-9]\d?|100)(?:\.\d+)?\b/i.test(title)) return 'Graded game';
  // A title on a replacement component doesn't identify a complete
  // product, even if a title or image reviewer recognizes the game.
  const component = /\b(?:car|kart|grip|controller|sensor|camera|microphone|bongos?|meter|zapper|strap|ring con|board|adapter|dongle|remote|instrument)s? only\b(?! (?:has|shows|needs|works|compatible|requires|supports)\b)/;
  if (component.test(text) && !component.test(name)) return 'Peripheral only, game unconfirmed';
  const set = product['product-name']?.match(/\[([a-z0-9]+) set\]/i)?.[1];
  if (set && !/^(?:box|boxed|gift|complete|disc|collector|game)$/i.test(set)
    && !hasPhrase(text,set+' set')) return 'Selected set version unconfirmed';
  // Accessory inventories and download vouchers can have an exact
  // title and platform. A positive title review must not restore them.
  const parts = /\b(?:(?:artwork|cover art|inserts|reg(?:istration)? card|memory card|trading card|bonus card|booklets?|instructions?) only(?! (?:has|is|shows|missing|light|minor|slight|some|wear|damage)\b)|only (?:the )?(?:case|box|manual|artwork|cover art)(?! (?:has|is|shows|missing|damaged|wear)\b))\b/;
  if (parts.test(text) && !parts.test(name)) return 'Packaging or accessory only';
  // "Title Box - platform" is not proof the game was included.
  // Keep "in box", "with box", complete games and catalogued box sets.
  if (name && (' ' + text + ' ').includes(' ' + name + ' box ') && !/\bbox\b/.test(name)
    && !/\b(?:complete|cib|sealed|game|discs?|disks?|cartridge|cart|tested|working|includes|with|w|missing|without|no|box set|box edition|box protector|box wear|box damage)\b/.test(text))
    return 'Box listed, game unconfirmed';
  // A box with a tray or paperwork is still just packaging. "Only
  // minor wear" and "only missing the holder" are condition notes.
  const packaging = /\b(?:box|case|packaging) (?:(?:with|and|w) )?(?:original )?(?:cardboard |plastic )?(?:tray|holder|documentation|paperwork|inserts?|sleeve|spacer) only\b(?! (?:has|shows|is|missing|light|slight|minor|small|some|wear|damage)\b)/;
  if (packaging.test(text) && !packaging.test(name)) return 'Packaging or accessory only';
  // Packaging sales often omit "only", even under an exact retail
  // subtitle. Remove platform phrases before asking if a game is named.
  if (/\b(?:box|case) (?:and )?(?:inserts?|tray|paperwork|documentation)\b|\boriginal (?:case|box)$/.test(text)
    && !/\b(?:case|box|inserts?|tray)\b/.test(name)) {
    const contents = (' ' + text + ' ').replace(' ' + name + ' ',' ')
      .replace(/\bgame (?:gear|boy|cube)\b/g,' ').replace(/\bgame (?=(?:box|case)\b)/g,' ');
    if (!/\b(?:cib|c i b|complete|sealed|game|discs?|disks?|cartridge|cart|umd|tested|works|working|includes?|included|with|w|in|missing|without|no)\b/.test(contents)
      && !/[+&]\s*(?:original )?(?:box|case)\b/i.test(title))
      return 'Packaging listed, game unconfirmed';
  }
  if (/\b(?:cover art|artwork) sleeve\b/.test(text) && !/\b(?:cover art|artwork) sleeve\b/.test(name)) {
    const contents = (' ' + text + ' ').replace(' ' + name + ' ', ' ').replace(/\bgame (?:boy|cube|gear)\b/g,' ');
    if (!/\b(?:complete|cib|game|discs?|disks?|cartridge|cart|tested|working|includes|with|w|missing|without|no)\b/.test(contents))
      return 'Cover art listed, game unconfirmed';
  }
  if (/\bcard only\b/.test(text) && !floorLooseCard(text, product) && !/\bcard only\b/.test(name))
    return 'Card only, game unconfirmed';
  if (/\b(?:cover art|artwork)$/.test(text) && !/\b(?:cover art|artwork)\b/.test(name)
    && !/\b(?:complete|cib|game|disc|disk|cart|cartridge|tested|working|includes|with|w|no|missing|without|and)\b/.test((' ' + text + ' ').replace(' ' + name + ' ', ' ')))
    return 'Cover art listed, game unconfirmed';
  const voucher = /\b(?:code only|download card only|digital (?:download|copy only|only)|code in (?:a |the )?box|(?:digital|download) code)\b/;
  if (voucher.test(text) && !voucher.test(name)) {
    const extra = /\b(?:cib|disc|disk|cartridge|cart|game key card|dlc|bonus|includes?|with|no|without|missing)\b/.test(text)
      || /\b(?:code (?:used|redeemed|missing|expired)|(?:used|expired|no) download code)\b/.test(text);
    if (!extra || /\b(?:code only|download card only|digital copy only|digital only|code in (?:a |the )?box)\b/.test(text))
      return 'Digital voucher, physical game unconfirmed';
  }
  const accessories = [/\bskins?\b/, /\bdecals?\b/, /\bvinyl (?:wraps?|stickers?)\b/,
    /\b(?:console|controller) (?:covers?|cases?|shells?|wraps?)\b/, /\bfaceplates?\b/,
    /\bscreen protectors?\b/, /\b(?:carrying|carry|travel|protective|silicone) cases?\b/];
  return accessories.some(re => re.test(text) && !re.test(name)) ? 'Accessory, not the game' : null;
}
function floorMarioKartWiiBundleMismatch(title, product) {
  title = floorRemoteNotes(title);
  if (floorGamePlatform(product) !== 'wii' || norm(product?.['product-name']) !== 'mario kart wii') return null;
  // One original wheel is ordinary release packaging; extra wheels and playable
  // controllers add value that must not price the standard game. Inspect the
  // original title, before generic title matching discards seller wording.
  const accessory = String.raw`(?:(?:OEM|original|official|Nintendo|Wii|steering|racing|white|black)[ -]+)*(?:wheels?|remotes?|controllers?|wii[ -]?motes?|nunchu(?:c)?ks?)`;
  const text = String(title || '')
    .replace(new RegExp(`\\b(?:no|without|requires?)\\s+${accessory}\\b`, 'gi'), ' ')
    .replace(new RegExp(`\\b${accessory}\\s+(?:not included|sold separately)\\b`, 'gi'), ' ');
  const count = String.raw`(?:[2-9]|\d{2,}|two|three|four|five|six|seven|eight|nine|ten)`;
  const wheel = String.raw`(?:(?:OEM|original|official|Nintendo|Wii|steering|racing|white|black)\s+)*wheels?`;
  if (new RegExp(`\\b${count}\\s*[x×]?\\s*${wheel}\\b|\\b${wheel}\\s*[x×]\\s*${count}\\b|\\bwheels\\b`, 'i').test(text)
    || /\b(?:remotes?|wii[ -]?motes?|controllers?|nunchu(?:c)?ks?)\b/i.test(text)) {
    return 'Bundled extra wheels or controller';
  }
  return null;
}
// Standard US box contents, separate from the price policy. A matching
// factory accessory can describe a complete game. Compatibility alone
// never makes a separately sold accessory part of that release.
const FLOOR_FACTORY_PAKS = new Map([
  ['pokemon stadium', 'transfer'],
  ['star fox 64', 'rumble'],
  ['donkey kong 64', 'expansion'],
]);
// A catalog qualifier in brackets can identify distinct packaging even
// without the word "edition". A title-only AI decision cannot replace it.
const FLOOR_PACKAGE_MARKERS = [
  { label:'big box', re:/\bbig[ -]?box\b/i },
  { label:'Pokewalker', re:/\bpok[e\u00e9][ -]?walker\b/i },
];
function floorGamePackageTitle(title, product) {
  const name = product?.['product-name'] || '';
  if (floorToyFamily(product) || floorIsHardware(product)) return { title };
  if (/^(?:nintendo 64|n64)$/.test(norm(product['console-name']))) {
    const paks = [...title.matchAll(/\b(transfer|rumble|expansion)[ -]?pac?ks?\b/gi)];
    if (paks.length && !/\b(?:transfer|rumble|expansion)[ -]?pac?k\b/i.test(name)) {
      const pak = paks[0], before = title.slice(0,pak.index), after = title.slice(pak.index+pak[0].length);
      const missing = /\b(?:no|without|missing|w\/o)\s+(?:the\s+)?$/i.test(before)
        || /^\s+(?:is\s+)?(?:missing|not included)\b/i.test(after);
      if (!missing) {
        if (paks.length !== 1 || /s$/i.test(pak[0]) || /\b(?:extra|spare|two|three|four|[2-9]x?)\s*$/i.test(before)
          || /^\s*(?:x[2-9]|only)\b/i.test(after) || /\bonly\s*$/i.test(before)
          || FLOOR_FACTORY_PAKS.get(norm(name)) !== pak[1].toLowerCase())
          return { mismatch:'Extra accessory or different package' };
        if (!/\b(?:cib|complete|game|cartridge|cart|sealed|w\/\s*box|with (?:the )?box)\b/i.test(before+' '+after))
          return { mismatch:'Accessory listed, game unconfirmed' };
        title = before.replace(/(?:\+|&|\bw\/|\bwith|\band)\s*$/i,' ') + ' ' + after;
        title = title.replace(/\bbig[ -]?box\b/gi,'box');
      }
    }
  }
  for (const { label, re } of FLOOR_PACKAGE_MARKERS) {
    const wanted = re.test(name), marker = title.match(re);
    if (!wanted && !marker || wanted && re.test(floorVariantName(product))) continue;
    // A larger carton is ordinary for some vintage games and collector sets.
    if (!wanted && label === 'big box' && (cardboardGameBox({ platform:product['console-name'] })
      || /\b(?:collector['\u2019]?s|limited|special|deluxe|premium|ultimate|legendary|anniversary|bundle)\b/i.test(name))) continue;
    const before = marker ? title.slice(0, marker.index) : '';
    const after = marker ? title.slice(marker.index + marker[0].length) : '';
    const absent = marker && (/\b(?:no|not|without|missing|w\/o)\s+(?:(?:the|original|a)\s+)*$/i.test(before)
      || /^\s+(?:is\s+)?(?:not included|missing)\b/i.test(after));
    if (wanted && (!marker || absent)) return { mismatch:'Selected package unconfirmed: ' + label };
    if (!marker || absent) continue;
    if (!wanted) return { mismatch:'Different package: ' + label };
    if (/\bonly\s*$/i.test(before) || /^\s+only\b/i.test(after)) return { mismatch:'Package only, game unconfirmed' };
    // Keep all extra items, subtitles, and other variants for subsequent checks.
    title = before.replace(/\+\s*$/, '') + ' ' + after;
  }
  return { title };
}
const FLOOR_GAME_ONLY_LABEL = /[(\[]game[\s-]+only[)\]]/i;
// A controller requirement does not mean the game ships with one.
// Keep separate positive evidence and the unmodified listing for review.
function floorCompatibilityText(title) {
  return String(title || '').replace(/\b(?:compatible|works|for use) with (?=(?:(?:a|the|original|wired|wireless|official|nintendo|wii|usb|fender|dk) )*(?:controllers?|guitars?|drums?|turntables?|mics?|microphones?|bongos?|stratocasters?|wii remotes?)\b)/gi,'requires ');
}
function floorGameEquipment(title, product) {
  const name = product['product-name'] || '';
  if (!/\b(?:controllers?|remotes?|wii[ -]?motes?|turntables?|guitars?|drums?|stratocasters?|microphones?|mics?|keytars?)\b/i.test(title)) return false;
  const rhythm = rhythmKind(name);
  if (rhythm === 'bundle' || /\b(?:bundle|with|controllers?|remotes?|wiimotes?)\b/i.test(name)) return false;
  const text = (' ' + norm(String(title).replace(/[+&]/g,' plus ')) + ' ')
    .replace(' ' + norm(floorVariantName(product)) + ' ', ' ').trim();
  const gear = /\b(?:controllers?|(?:wii ?motes?|wii remotes?)(?: plus)?|turntables?|guitars?(?! hero\b)|drums?(?: kit| set)?|stratocasters?|microphones?|mics?|keytars?)\b/g;
  for (const part of text.matchAll(gear)) {
    const before = text.slice(0,part.index).trim(), after = text.slice(part.index+part[0].length).trim();
    const lead = before.replace(/(?:(?:^| )(?:wireless|wired|oem|official|original|usb|nintendo|sony|microsoft|wii|fender|rock band|dj hero|guitar hero|dk|black|white|a|an|the))+$/, '');
    if (/\b(?:no|without|w o|missing|not including|not include|doesn t include|requires?|needs?|supports?|compatible with|works with|for use with)$/.test(lead)
      || /^(?:(?:is|are) )?(?:not included|missing|required|sold separately|compatible|support|needed)\b/.test(after)) continue;
    if (/^(?:(?:is|are) )?(?:included|provided)\b/.test(after)
      || /\b(?:one|two|three|four|[1-9]x?|x[1-9]|with|plus|w|and|includes?|including)$/.test(lead)
      || rhythm === 'disc' && /\b(?:wireless guitar|fender stratocaster|turntable|drum set|drum kit|usb microphone)s?$/.test(before+' '+part[0])) return true;
  }
  return false;
}
function floorExtraPeripheral(title, product) {
  const name = product?.['product-name'] || '';
  // Some sellers append the part without a connector ("OEM Zapper",
  // "Game & New Zapper"). Preserve compatibility and absence statements.
  const parts = /\b(?:zappers?|kinect sensors?|fit meters?|balance boards?|dk bongos?)\b/g;
  if (/\b(?:zappers?|sensors?|meters?|boards?|bongos?)\b/i.test(title)) {
    const selected = (norm(name).match(parts) || []).map(floorPackagePart);
    const raw = norm(title);
    for (const part of raw.matchAll(parts)) {
      if (selected.includes(floorPackagePart(part[0]))) continue;
      const before = raw.slice(0,part.index).trim().replace(/(?:fit meters?|balance boards?|kinect sensors?|zappers?|dk bongos?) (?:or|and)(?= |$)/g,'').trim();
      const after = raw.slice(part.index+part[0].length).trim();
      if (/\b(?:no|without|missing|w o|not include|doesn t include|not including|excludes?|requires?|compatible with|works with|for use with|supports?)(?:\s+(?:the|original|oem|official|nintendo|wii))*$/.test(before)
        || /^(?:gun )?(?:(?:is|are) )?(?:not included|missing|required|sold separately|compatible|support)\b/.test(after)) continue;
      return true;
    }
  }
  if (!FLOOR_GAME_ONLY_LABEL.test(name) && rhythmKind(name) !== 'disc') return false;
  const text = (' ' + norm(String(title).replace(/\+/g, ' plus ')) + ' ')
    .replace(' ' + norm(floorVariantName(product)) + ' ', ' ')
    .replace(/\b(?:(?:compatible|works|for use) with|(?:not|doesn t|don t) include)\b/g, ' ');
  // Explicitly added equipment, including branded or matching instruments.
  // Never strip an "only" or "no" from the evidence used by other checks.
  return /\b(?:with|w|plus|and|includes?|including) (?:(?:a|an|the|matching|wireless|wired|original|official|oem|usb|dk|fender|nintendo|wii|rock band|two|[1-9]x?) )*(?:bongos?|maracas|turntables?|drums?|stratocaster|guitars?|mics?|microphones?|dance (?:mats?|pads?)|(?:balance )?board|fit meter|pedometer|(?:hand |guitar )?grip|zapper|kinect sensor)\b(?! (?:not included|missing|required|sold separately|compatible|support)\b)/.test(text);
}
// A promo copy is a different release. A retail copy with a promo
// insert, poster or card isn't. Keep NFR as a separate required marker.
function floorNonRetailCopy(text) {
  const t = norm(text).replace(/\b(?:no|not|non)(?: a| the)? (?:promo(?:tional)?|review|demo|sample|display)(?: copy| version| disc)?\b/g, ' ');
  const labels = [];
  if (/\b(?:promo(?:tional)? (?:copy|version|edition|dis[ck]|cart(?:ridge)?|umd|game|only|use only|not for (?:re)?sale|nfr)|promotional use|not for sale)\b/.test(t)
    || (/\bpromo(?:tional)?$/.test(t) && !/\b(?:(?:with|includes?|w|plus)(?: [a-z0-9]+){0,4}|bonus|card|poster|insert|dlc|code) promo(?:tional)?$/.test(t))) labels.push('promo');
  if (/\b(?:press|review|preview) (?:copy|version|dis[ck]|build|kit)\b/.test(t)) labels.push('review');
  if (/\b(?:kiosk demo|(?:playable |store )?demo (?:copy|version|cart(?:ridge)?|umd|only)|sample (?:copy|version|dis[ck]|cart(?:ridge)?))\b/.test(t)) labels.push('demo');
  if (/\b(?:for display only|display (?:box|case|copy) only|for display (?:box|case) only|fdo)\b/.test(t)) labels.push('display');
  return labels.join(' ');
}
// A console sold with a game can appear in that game's own sales.
// Look for included hardware in either order, not a bare platform label.
// Never let a title-only approval remove this conflict.
function floorIncludedConsole(title, product) {
  if (!/\b(?:console|handheld|(?:dmg|cgb|agb|ags|ntr|usg|ctr|red)[ -]?0\d{1,2}|with|includes?|including)\b|\bw\/|[+]/i.test(title)) return false;
  const name = norm(floorVariantName(product));
  if (!name || /\b(?:console|handheld|system)\b/.test(name)) return false;
  const text = norm(title);
  const at = (' '+text+' ').indexOf(' '+name+' ');
  if (at >= 0) {
    const before = text.slice(0,at).trim().replace(/\b(?:console (?:exclusive|not included)|no console|requires? (?:a )?console)\b/g,' ');
    // DMG-01 is the unit, DMG-APSE-USA is a game. Do not infer a
    // hardware offer from a label code or a compatibility note.
    if (!/\b(?:for|fits|compatible|plays on|works on|requires|no|without)\b/.test(before)
      && /\b(?:console|handheld system|dmg 01|(?:cgb|agb|ags|ntr|usg|ctr|red) 001|ags 101)\b/.test(before))
      return true;
  }
  for (const join of title.matchAll(/\b(?:with|includes?|including)\b|\bw\/|\+/gi)) {
    if (join[0] === '+' && /(?:\b[A-F]|\d+)\+*$/i.test(title.slice(0,join.index))) continue;
    const left = norm(title.slice(0,join.index));
    const right = norm(title.slice(join.index+join[0].length));
    if (!left || !right || /\b(?:compatible|works?|plays?|use|used|usable|playable|connects?|pair|pairs|use only|designed for use|for use|not included)\s*$/.test(left)) continue;
    // Sellers can put the game first, then describe the numbered system
    // as the main item. Require an actual hardware model and included game.
    if (hasPhrase(left,name) && /\b(?:dmg 01|(?:cgb|agb|ags|ntr|usg|ctr|red) 001|ags 101) (?:console|(?:handheld )?system)$/.test(left)
      && !/\b(?:for|fits|compatible|plays on|works on|requires|no|without)\b/.test(left.slice(left.lastIndexOf(name)+name.length))
      && /^(?:(?:a|the|original) )?game(?:$| (?:included|tested|working|and|complete|cib)\b)/.test(right)) return true;
    // A finish on a handheld or console followed by "with <game>".
    if (/\b(?:black|white|red|silver|blue|green|purple|indigo|pink|onyx|glacier|platinum|cobalt|gold)\b$/.test(left)
      && FLOOR_PLATFORMS.some(re => re.test(left))
      && !hasPhrase(left,name) && hasPhrase(right,name)) return true;
    // "CIB with Game Boy Color" is not "compatible with Game Boy
    // Color", "with Game Boy Color manual" or "with PS5 upgrade".
    if (!hasPhrase(left,name)) continue;
    const extra = right.replace(/^(?:(?:an?|the|original|new|sony|microsoft) )+/,'')
      .replace(/(?: (?:included|tested|working|cib|complete|system|console|xl|lite|oled|sp|black|white|red|silver|blue|green|purple|indigo|pink|onyx|glacier|platinum|cobalt|gold))+$/,'')
      .replace(/^xbox (one|series) [xs]$/,'xbox $1');
    if (!extra) continue;
    const bare = extra.replace(/^(?:nintendo|sega) /,'');
    if (FLOOR_PLATFORMS.some(re => re.exec(extra)?.[0] === extra || re.exec(bare)?.[0] === bare)) return true;
  }
  return false;
}
function floorReviewedEditionTitle(title, name) {
  let proof = title.replace(/\banniv\.?(?=\s)/gi, 'anniversary')
    .replace(/\bed\.?(?=\W|$)/gi, 'edition')
    .replace(/\b(?:goty|goy|g\.o\.t\.y)\b/gi, '$& Game of the Year Edition')
    .replace(/\bps hits\b/gi, 'PlayStation Hits');
  // Acronyms already in the game name (e.g. Halo CE) prove nothing extra.
  if (!/\bce\b/i.test(name)) proof = proof.replace(/\bce\b/gi, "Collector's Edition");
  if (!/\ble\b/i.test(name)) proof = proof.replace(/\ble\b/gi, 'Limited Edition');
  return proof;
}
// A premium set can repeat every word of the standalone game title.
// Compare the packaging label before stripping metadata or accepting an
// identity review. Neither "complete set" nor "tested & works" is a label.
const FLOOR_GAME_SET_LABELS = [
  /\bworks[ -]+set\b(?![ -]+of\b)/i,
  /\bspecial[ -]+(?:box[ -]*)?set\b/i,
  /\blimited[ -]+(?:box[ -]*)?set\b/i,
  /\bpremium[ -]+(?:box[ -]*)?set\b/i,
  /\bdeluxe[ -]+(?:box[ -]*)?set\b/i,
  /\bcollector(?:['’]?s)?[ -]+(?:box[ -]*)?set\b/i,
];
function floorPairSpelling(title, pair) {
  // A seller may omit a possessive apostrophe in either game's name.
  for (const match of pair.games.join(' ').matchAll(/\b([a-z]{3,})['’]s\b/gi))
    title = title.replace(new RegExp('\\b' + match[1] + 's\\b', 'gi'), match[0]);
  return title;
}
function floorPairListing(title, pair, product) {
  const label = /\b(dual|double|twin)[\s-]*pack\b/i;
  if (title.match(label)?.[1].toLowerCase() !== pair.kind) return { mismatch:'Different named edition' };
  title = floorPairSpelling(title, pair);
  // Require separate evidence for each game, in either order. Sellers
  // sometimes write a common series just once ("Pokemon Sword and Shield").
  const [a,b] = pair.games.map(floorTitleWords);
  let shared = 0;
  while (shared < Math.min(a.length,b.length)-1 && a[shared] === b[shared]) shared++;
  const words = ' ' + floorTitleWords(title).join(' ') + ' ';
  const both = (first,second) => {
    const name = ' ' + first.join(' ') + ' ';
    return words.includes(name) && words.replace(name,' ').includes(' ' + second.slice(shared).join(' ') + ' ');
  };
  if (!both(a,b) && !both(b,a)) return { mismatch:'Listing does not confirm both games in the selected pack' };
  // Keep negations outside the game names (e.g. "No More Heroes").
  const contents = words.replace(' ' + a.join(' ') + ' ', ' game ').replace(' ' + b.join(' ') + ' ', ' game ');
  if (/\b(?:missing|incomplete|not (?:included|complete)|only)\b/.test(contents)
    || [...contents.matchAll(/\b(?:no|not|without|minus) (\w+)/g)].some(([,w]) =>
      w === pair.kind || a.includes(w) || b.includes(w) || /^(?:game|umd|dis[ck]|cart|cartridge)s?$/.test(w)))
    return { mismatch:'Incomplete or unconfirmed game pack' };
  // UMD describes the PSP format, not a named expansion. Preserve
  // the pack label and every other content, region and edition cue.
  title = title.replace(label, pair.kind + ' pack').replace(/^nice!+\s+/i, '');
  if (/^(?:psp|playstation portable)$/.test(floorGamePlatform(product)))
    title = title.replace(/\bumd[\s-]+(?=(?:dual|double|twin) pack\b)/i, '');
  // Name evidence does not establish that both games are being sold.
  const countText=norm(String(title).replace(/\bw\s*\/\s*o\b/gi,'without').replace(/\b(?:doesn|don)['’]t\b/gi,'not'));
  if (/\b(?:no|not|without|minus|lacks?|excludes?) (?:include |includes |come with |contain |have )?(?:the )?(?:both|second|2nd|first|1st) (?:games?|umds?|dis[ck]s?|cartridges?|carts?)(?! (?:manuals?|covers?|cases?|boxes|box|damage|scratches)\b)\b/.test(countText)
    || /\b(?:(?:just|only) (?:1|one) (?:game|umd|cartridge|cart)|(?:1|one) game (?:is )?(?:included|provided|supplied))\b/.test(countText))
    return { mismatch:'Incomplete or unconfirmed game pack' };
  if (!/\b(?:not|without|minus|excludes?|no|missing|neither|except|lacks?|w\s*\/\s*o)\b/i.test(title)) {
    title=title.replace(/\s+both games(?: included)?[.! ]*$/i,'');
    if (/^(?:psp|playstation portable)$/.test(floorGamePlatform(product)))
      title=title.replace(/\s+both umds included[.! ]*$/i,'');
  }
  return { title:floorCatalogJoin(title, product) };
}
function floorComputeListingMismatch(title, product, sourceConsole = '', reviewedIdentity = false) {
  title = floorGameInventoryTitle(title, product);

  const gb = floorGbGame(product);
  if (gb) {
    const label = floorGbCheck(title, gb, product);
    const selected = norm(floorVariantName(product)), listed = norm(title);
    if (/\bdx\b/.test(selected)!==/\bdx\b/.test(listed)) return 'Different or unconfirmed DX release';
    if (/\bremake\b/.test(listed) && !/\bremake\b/.test(selected)) return 'Different or unconfirmed remake';
    if (label.conflict) return 'Different platform';
    title = label.title;
  }
  if (!floorIsHardware(product) && !floorToyFamily(product) && !/\bsaves\b/i.test(product?.['product-name']||''))
    title = String(title || '').replace(/\b(loose)\s+saves\b(?:\s+fresh (?:save )?battery)?(?=\s*(?:new (?:save )?battery\s*)?[!.]*$)/i,'$1');

  const auxiliary=floorSellerConflict(title,product,reviewedIdentity);
  if(auxiliary)return auxiliary;
  title=floorSellerWording(title,product);
  const namedRelease = floorNamedRelease(title,product);
  if (namedRelease) return namedRelease;
  const prior=floorPriorListingMismatch(title,product,sourceConsole,reviewedIdentity);
  if(prior&&!FLOOR_AI_AMBIGUOUS.has(prior))return prior;
  return floorMixedRelease(title,product,reviewedIdentity)||prior;
}
function floorPriorListingMismatch(title, product, sourceConsole = '', reviewedIdentity = false) {
  if (!String(title || '').trim()) return 'Missing listing title; match needs review';
  if (!floorToyFamily(product) && !floorIsHardware(product) && !/\bhack(?:ed)?\b/i.test(product?.['product-name'] || '')) {
    const withoutGenre = String(title).replace(/\bhack\s*(?:and|&|['-]?n['-]?)\s*slash\b/gi, ' ')
      .replace(/\b(?:not (?:a )?|no )(?:rom )?hack\b/gi, ' ');
    if (/\b(?:rom[ -]?)?hack(?:ed)?\b/i.test(withoutGenre)) return 'Modified or ROM hack game';
  }
  if (!floorToyFamily(product) && !floorIsHardware(product)) {
    const selectedName = product?.['product-name'] || '';
    // Platform metadata can follow an explicit missing-media statement.
    // Only match an entire trailing system label, never "no disc scratches".
    const missing=/\b(?:no|missing|without|w\s*\/\s*o|does not include)\s+(?:the\s+)?(?:physical\s+)?(?:game\s+)?(?:dis[ck]s?|game|cart(?:ridge)?|umd|game card)\s*[-:|,(\[]*\s*(?:ps[1-5px]|ps vita|playstation\s*[1-5]|xbox(?:\s*(?:one|360|series\s*[xs]))?|xb1|x360|xb360|(?:nintendo\s*)?(?:switch(?: 2)?|3ds|ds|wii(?: u)?|gamecube)|gba)\s*[\])!.]*$/i;
    if (missing.test(title) && !missing.test(selectedName))return 'Missing game media';
    if (/\bphysical dis[ck][.! ]*$/i.test(title) && !/\bphysical dis[ck]\b/i.test(selectedName)
      && !/\b(?:no|without|missing|not|only|instead of|rather than|replacement|download|voucher|code|digital|damaged|fake|broken|loose)\b/i.test(title))
      title=title.replace(/\bphysical (dis[ck])[.! ]*$/i,'$1');
    // Limit instrument shorthand to Taiko software. Never strip the game name.
    if (/\btaiko\b/i.test(selectedName) && rhythmKind(selectedName)==='disc' && /\b(?:bachi|drum controllers?)\b/i.test(title)) {
      const equipment=/\s+(?:(?:no|without|requires|compatible with) (?:the |a )?(?:drum controller|bachi)|(?:drum controller|bachi) (?:is |are )?(?:not included|sold separately|required))[.! ]*$/i;
      const reduced=String(title).replace(equipment,'');
      if (/\bbachi\b/i.test(reduced) && !/\bbachi\b/i.test(selectedName))return 'Drum accessory or instrument bundle';
      title=reduced;
    }
    if (/\blike[\s-]+new\b/i.test(title) && !/\blike[\s-]+new\b/i.test(selectedName)) {
      const grade = String(title).trim();
      title = grade.replace(/^(?:\(\s*like[ -]+new(?: condition)?\s*\)|\[\s*like[ -]+new(?: condition)?\s*\]|like[ -]+new condition)[\s:!-]+/i,'')
        .replace(/[\s:!-]+(?:\(\s*like[ -]+new(?: condition)?\s*\)|\[\s*like[ -]+new(?: condition)?\s*\]|like[ -]+new condition)[!\s]*$/i,'');
    }
    if (/\bboth games(?: included)?[.! ]*$/i.test(title) && !floorGamePair(product)
        && !/[+&/]|(?:\b(?:collection|compilation|anthology|trilogy|bundle|pack|duology|double|combo|and)\b)/i.test(selectedName))
      return 'Multiple games for a single title';
    // Only remove a complete edge grade for identity. Condition checks
    // still see the original title including any standalone New claim.
    if (!/\blike[ -]+new\b/i.test(selectedName))
      title = title.replace(/^\s*like[ -]+new\b[\s:!-]+|[\s:!-]+\blike[ -]+new[!\s]*$/gi, ' ').trim();
    const pair = floorGamePair(product);
    if (pair) {
      const listing = floorPairListing(title, pair, product);
      if (listing.mismatch) return listing.mismatch;
      title = listing.title;
      // A generic identity review cannot vouch for extra or missing games.
      reviewedIdentity = false;
    }
    for (const label of FLOOR_GAME_SET_LABELS) {
      if (label.test(title) && !label.test(selectedName)) return 'Different special edition set';
      if (label.test(selectedName) && !label.test(title)) return 'Selected edition set unconfirmed';
    }
    if (floorIncludedConsole(title,product)) return 'Console/hardware bundle, not the game';
    if (product.discContents || /\b(?:single|two|2)[ -]dis[ck]s?\b/i.test(product['product-name'])) {
      const disc = floorCatalogDiscTitle(title, product);
      if (disc.mismatch) return disc.mismatch;
      title = disc.title;
    }
    const selected = floorNonRetailCopy(product['product-name']);
    const listed = floorNonRetailCopy(title);
    if (listed !== selected) return listed ? 'Different promotional, review, demo or display edition'
      : 'Selected non-retail edition unconfirmed';
  }
  if (floorNesGame(product)) {
    const name = product['product-name'];
    const wanted = FLOOR_NES_FIVE.test(name) ? 5 : FLOOR_NES_THREE.test(name) ? 3 : null;
    if (/\b(?:3|5|three|five)\s*(?:\/|or|and|&|\+)\s*(?:3|5|three|five)[\s-]*screws?\b/i.test(title)
      || /\b(?:missing|needs?|replacement)\s+(?:3|5|three|five)[\s-]*screws?\b/i.test(title))
      return 'NES cartridge revision or condition unclear';
    title = title.replace(/\bnot\s+(?:(?:a|the)\s+)?(?:3|5|three|five)[\s-]*screws?\b/gi, ' ');
    const five = FLOOR_NES_FIVE.test(title), three = FLOOR_NES_THREE.test(title);
    if (five && three) return 'Conflicting NES cartridge revisions';
    if (wanted && !(wanted === 5 ? five : three)) return 'Selected NES cartridge revision unconfirmed';
    if (five && !wanted) return 'Different NES cartridge revision: five screw';
    // An unmarked standard page accepts ordinary three-screw copies.
    // Preserve every other part of the title for edition and bundle checks.
    if (five || three) {
      const clean = text => text.replace(/\b(?:3|5|three|five)[\s-]*screws?\b/gi, ' ')
        .replace(/\[\s*\]|\(\s*\)/g, ' ').replace(/\s+/g, ' ').trim();
      title = clean(title);
      if (wanted) product = { ...product, 'product-name': clean(name) };
    }
  }
  // Dreamcast reprints use their own packaging, even after title review.
  // Do not mistake All Stars in an actual game name for a label.
  if (/^(?:sega )?dreamcast$/.test(floorGamePlatform(product)) && !/\ball[ -]?stars\b/i.test(floorVariantName(product))) {
    const stars = /\b(?:sega\s+)?all[ -]?stars\b(?:\s+(?:edition|version))?/i;
    title = title.replace(/\bnot\s+(?:the\s+)?(?:sega\s+)?all[ -]?stars\b(?:\s+(?:edition|version))?/gi, ' ');
    const wanted = stars.test(product['product-name']);
    if (wanted !== stars.test(title)) return wanted ? 'Sega All Stars reprint unconfirmed' : 'Different Sega All Stars reprint';
    if (wanted) {
      title = title.replace(stars,' ');
      product = { ...product, 'product-name': product['product-name'].replace(stars,' ') };
    }
  }
  if (floorPs1Game(product)) {
    const wantsLongBox = FLOOR_LONG_BOX.test(product['product-name']);
    // A seller explicitly identifying the jewel-case version may also name
    // the edition it isn't. "Missing long box" is still an incomplete copy.
    title = title.replace(/\bnot (?:the |a )?long[\s-]*(?:box|case)\b(?:\s+(?:edition|version))?/gi, ' ');
    const listsLongBox = FLOOR_LONG_BOX.test(title);
    if (listsLongBox !== wantsLongBox) return wantsLongBox
      ? 'Selected PS1 long-box edition unconfirmed' : 'Different packaging edition: PS1 long box';
    // Once the edition matches, its spelling/position is not part of the game title.
    if (listsLongBox) {
      title = title.replace(FLOOR_LONG_BOX, ' ');
      product = { ...product, 'product-name': product['product-name'].replace(FLOOR_LONG_BOX, ' ') };
    }
  }
  if (floorPartialDiscSet(title, product)) return 'Incomplete game disc set';
  // An exact title on a strategy book is not game evidence. Preserve
  // instruction manuals, missing-guide notes and catalogued guide sets.
  if (/\bguide\b/i.test(title) && !floorToyFamily(product) && !floorIsHardware(product)
    && !/\bguide\b/i.test(product?.['product-name'] || '')) {
    const guide = /\b(?:official(?:\s+game)?|strategy|walkthrough|players?|gameplay|prima|bradygames|piggyback)\s+guide\b/;
    const label = norm(title).replace(/\bplayer s guide\b/g,'players guide')
      .replace(/\b(?:no|without|missing)\s+(?:the\s+)?(?:official\s+)?(?:(?:strategy|game|walkthrough|players?)\s+)?guide\b/g,' ')
      .replace(/\bguide (?:is )?(?:missing|not included)\b/g,' ');
    if (guide.test(label)) return 'Strategy guide or extra book';
  }
  const accessory = floorGameAccessoryMismatch(title, product);
  if (accessory) return accessory;
  if (!floorIsHardware(product) && !floorToyFamily(product)) {
    const pack = floorNamedPackage(title, product);
    if (pack) return pack.mismatch || floorComputeListingMismatch(pack.title, pack.product, sourceConsole, false);
    if (floorExtraPeripheral(title, product)) return 'Extra peripheral with game-only release';
  }
  if (/^(?:psp|playstation portable)$/.test(floorGamePlatform(product))
    && /\b(?:umd[ -]+(?:movie|film|video(?![ -]+game))|(?:movie|film)[ -]+umd)\b/i.test(title)
    && !/\b(?:umd|movie|film|video)\b/i.test(product?.['product-name'] || '')) return 'Video disc, game unconfirmed';
  const packageCheck = floorGamePackageTitle(title, product);
  if (packageCheck.mismatch) return packageCheck.mismatch;
  title = packageCheck.title;
  const kartBundle = floorMarioKartWiiBundleMismatch(title, product);
  if (kartBundle) return kartBundle;
  if (!floorIsHardware(product) && !floorToyFamily(product) && floorGameEquipment(title, product))
    return 'Bundled extra equipment';
  const fault = floorGameFaultMismatch(title, product);
  if (fault) return fault;
  // Rating/publisher cleanup must not remove region evidence.
  const listedEsrb = /\besrb\b/i.test(title);
  // A repeated generation after a comma is platform metadata, not a
  // second game named "Playstation4". Leave other generations intact.
  const ps = /^(?:playstation|ps) ?([1-5])?$/.exec(floorGamePlatform(product));
  if (ps && !floorIsHardware(product) && !floorToyFamily(product))
    title = title.replace(/\bplaystation([1-5])\b/gi,(label,n) => n === (ps[1] || '1') ? 'PS'+n : label);
  // Compatibility with newer hardware cannot establish the physical edition.
  if (floorGamePlatform(product)==='xbox series x' && !floorIsHardware(product) && !floorToyFamily(product)) {
    const labels=norm(title);
    if (/\b(?:xbox ?360|x360|xb360)\b/.test(labels) && /\b(?:xbox )?series [xs]\b/.test(labels))
      return 'Physical Xbox generation unconfirmed';
    if (/\b(?:xbox ?one|xb1|xbone)\b/.test(labels) && /\b(?:xbox )?series [xs]\b/.test(labels)) {
      const discLabels=labels.replace(/\b(?:backwards? )?(?:compatible with|plays on|playable on|works on|runs on|upgrade (?:for|to)) (?:xbox )?series [xs]\b|\b(?:xbox )?series [xs] (?:backwards? )?compatible\b/g,' ');
      if (!/\b(?:xbox )?series [xs]\b/.test(discLabels))return 'Physical Xbox generation unconfirmed';
    }
  }
  const annual = floorAnnualListing(title, product);
  if (!annual.mismatch) title = annual.title;
  const releaseIssue = floorNumberedReleaseMismatch(title, product);
  if (releaseIssue) return releaseIssue;
  title = floorListingMetadataTitle(floorKnownGameTitle(title, product), product);
  // The same software can be played on both PS4 and PS5. A mixed
  // title without a clear physical generation does not establish either.
  if (/^(?:playstation ?[45]|ps[45])$/.test(floorGamePlatform(product)) && !floorIsHardware(product) && !floorToyFamily(product)
    && /\b(?:ps4|playstation\s*4)\b/i.test(title) && /\b(?:ps5|playstation\s*5)\b/i.test(title))
    return 'Physical PlayStation generation unconfirmed';
  const knownName = floorKnownGameTitle(product?.['product-name'], product);
  if (knownName !== product?.['product-name']) product = { ...product, 'product-name': knownName };
  if (floorTaikoSwitchJapan(product)) {
    if (/\b(?:rhythm festival|donderful festival|rhythmic adventure|dokodon|rpg pack|drum session)\b/i.test(title))
      return 'Different game in the Taiko no Tatsujin series';
    if (/\b(?:drum controllers?|tatacons?|drumsticks?|drum sticks?)\b/i.test(floorCompatibilityText(title)))
      return 'Drum accessory or instrument bundle';
  }
  // Sharing a series is not a title match, even after an identity review.
  const installment = /^sd gundam g generation (genesis|cross rays|cross drive)\b/i.exec(knownName);
  if (installment && /\bsd gundam g generation\b/i.test(title)) {
    const selected = installment[1].toLowerCase();
    const listed = norm(title).match(/\b(?:genesis|cross rays|cross drive)\b/g) || [];
    if (listed.length && !listed.includes(selected)) return 'Different game in the SD Gundam G Generation series';
    if (listed.some(game => game !== selected)) return 'Multiple-game title list — review';
    if (!listed.length) return 'SD Gundam game title unconfirmed';
  }
  const toyMismatch = floorToyListingMismatch(title, product);
  if (toyMismatch) return toyMismatch;
  const name = product?.['product-name'] || '';
  const controllerMismatch = floorControllerMismatch(title, product);
  // Sellers price the unpatched Liberty City Stories UMD separately. Black
  // label, a map, or a 2005 release date alone do not identify that revision.
  if (/^(?:psp|playstation portable)$/.test(floorGamePlatform(product))
    && /\b(?:grand theft auto|gta) liberty city stories\b/.test(norm(name))) {
    const unpatched = /\bun[ -]?patched\b|\b(?:v(?:er(?:sion)?)?\.?\s*|rev(?:ision)?\.?\s*)1\.05\b/i;
    if (unpatched.test(title) !== unpatched.test(name)) return 'Different disc revision: unpatched PSP release';
  }
  // A named store variant is different from a store receipt, sticker
  // or seller. Keep Amazon's verified poster-only exception separate.
  if (!floorIsHardware(product) && !floorToyFamily(product)) {
    const retail = /\b(wal ?mart|best ?buy|target|game ?stop) (?:exclusive )?(?:edition|variant|version)\b/;
    const store = text => retail.exec(norm(text).replace(/\b(?:not|without) (?:the )?(?:wal ?mart|best ?buy|target|game ?stop) (?:exclusive )?(?:edition|variant|version)\b/g,' '))?.[1].replace(/ /g,'');
    const listed = store(title);
    if (listed && listed !== store(name)) return 'Different retailer edition';
  }
  // A foil box is a separate retail package. A bonus foil card is
  // not evidence of that box, nor is a plain first-print claim.
  if (/\bfoil\b/i.test(name + ' ' + title) && !floorIsHardware(product) && !floorToyFamily(product)) {
    const foil = text => /\b(?:foil (?:box|packaging)|(?:first|1st) print(?:ing)? foil)\b/.test(
      norm(text).replace(/\b(?:non|not|no|without|missing) (?:the )?foil\b/g,' '));
    if (foil(title) !== foil(name)) return 'Different or unconfirmed foil packaging';
  }
  if (floorAudioOnly(title) && !floorToyFamily(product) && !floorIsHardware(product)
    && !/\b(?:demo|sampler|sound[ -]?track|audio cd|bonus disc|OST)\b/i.test(name))
    return 'Bonus or audio media only';
  // These release names also appear on standard-case copies.
  if (/\bsteel[ -]?book\b/i.test(title) && !/\bsteel[ -]?book\b/i.test(name)
    && (/\bskyrim\b/i.test(name) || (norm(name) === 'mass effect legendary edition'
      && /^(?:playstation 4|ps4)$/.test(floorGamePlatform(product))))) return 'Different steelbook edition';
  if (controllerMismatch) return controllerMismatch;
  const consoleMismatch = floorConsoleListingMismatch(title, product);
  if (consoleMismatch) return consoleMismatch;
  if (FLOOR_PREORDER.test(title)) return 'Preorder/presale is not comparable sold inventory';
  if (floorXbox360Reissue(product) && /\b(?:strategy guide|walkthrough book)\b/i.test(title)) return 'Guide, not a comparable game listing';
  // Keep explicit multi-year editions distinct even after a positive AI
  // title review. A matching platform's number is not edition evidence.
  const yearRange = /\byears?\s+(\d+)\s*[-\u2013]\s*(\d+)\b/i;
  const wantedYears = name.match(yearRange), listedYears = title.match(yearRange);
  if ((wantedYears || listedYears) && /\bedition\b/i.test(name + ' ' + title)
    && (!wantedYears || !listedYears || wantedYears[1] !== listedYears[1] || wantedYears[2] !== listedYears[2]))
    return 'Different or unconfirmed multi-year edition';
  if (floorNumberedGameBundle(title, product)) return 'Multiple-game lot or bundle';
  if (annual.mismatch) return annual.mismatch;
  if (/&|\band\b/i.test(name) && (/\+|\bplus\b/i.test(title) || product.discContents?.pair)
    && !floorToyFamily(product) && !floorIsHardware(product)
    && floorVariantName(product).split(/&|\band\b/i).every(side => floorTitleWords(side).some(w => /^[a-z]{2,}/.test(w))))
    title = floorCatalogJoin(title, product);
  if (name.includes('+') && /\w[^+]*\+[^+]*\w/.test(floorVariantName(product)) && !floorToyFamily(product) && !floorIsHardware(product)) {
    title = floorCatalogJoin(title, product);
    const remaining = floorBundleTitle(floorEditionContentsTitle(title,product), true)
      .replace(/\b(?:a\+{1,2}|e10\+)(?=\s|$)/gi, ' ')
      .replace(/\+\s*(?:\d+\s*[- ]?\s*(?:yr|year)s?\s+warranty|free\s+shipping)\b/gi, ' ');
    if (/\+\s*[a-z0-9]|\bplus\s+[a-z0-9]/i.test(remaining)
      || /\b[1-9]\d?\s*(?:&|\/|\band\b)\s*[1-9]\d?\b/i.test(remaining))
      return 'Multiple-game lot or bundle';
  }
  if (floorNamedGameBundle(title, product)) return 'Multiple-game title list — review';
  const wantedCounts = floorGameCounts(name);
  if (/\btrilogy\b/i.test(name)) wantedCounts.push('3');
  const collection = /\b(?:collection|compilation|anthology)\b/i.test(name);
  if (!collection && floorGameCounts(title).some((count) => !wantedCounts.includes(count))) return 'Multiple-game lot or bundle';
  if (floorConsoleExtraGame(title, product)) return 'Console with additional game or unconfirmed bundle contents';
  // Missing game identity should not be reported as a region problem (e.g. a
  // Farming Simulator 25 joystick while pricing Farming Simulator 22 PAL).
  if (!reviewedIdentity && floorTitleIdentityMismatch(title, product) === 'Listing does not confirm the selected game or product') return 'Listing does not confirm the selected game or product';
  const regionMismatch = floorRegionMismatch(listedEsrb ? 'ESRB ' + title : title, product, sourceConsole);
  if (regionMismatch) return regionMismatch;
  // Once validated, the market is not an extra word in the game title.
  title = title.replace(/\bAsia \(English\)/g, 'English');
  if (/^jp /i.test(product['console-name']) && !floorIsHardware(product) && !floorToyFamily(product)
    && !/\b(?:japan(?:ese)?|jpn?|cero|ntsc|version|ver)\b/i.test(name)) {
    // Strip only validated market labels, exposing any following subtitle.
    // A numbered version or a named special edition still needs its own proof.
    if (/\b(?:japan(?:ese)?|jpn?)[\s-]+ver(?:sion)?\.?\s*(?:\d{1,3}|[ivx]+)\b/i.test(title)) return 'Unconfirmed numbered release';
    title = title.replace(/\b(?:japan|jpn?)[\s-]+edition\b/gi, 'Japanese Edition')
      .replace(/\b(?:ntsc[\s-]?j|cero[\s-]+[abcdz]|(?:japan(?:ese)?|jpn?)[\s-]+(?:ver(?:sion)?|release|format|packaging|import)|japan|jpn?)\b\.?/gi, ' ');
    if (/\bver\b/i.test(title)) {
      const platform = FLOOR_PLATFORMS.find(re => re.test(floorGamePlatform(product)));
      if (platform) title = title.replace(new RegExp('(' + platform.source + ')\\s+ver\\b\\.?(?!\\s*(?:\\d|[ivx]+\\b))', 'gi'), '$1');
    }
  }
  if (/\bcomplete\s+\w+$/i.test(name) && !/\bseason\b/i.test(name)
    && /\bseason\s*(?:pass|two|[2-9]|ii)\b/i.test(title)) return 'Different season or season pass';
  if (/\bcomplete adventure$/i.test(name) && /\bepisodes?\s+\d/i.test(title)) return 'Unconfirmed episode contents';
  const contentPackMismatch = floorNamedContentPackMismatch(title, product);
  if (contentPackMismatch) return contentPackMismatch;
  // Marketing "limited edition" on an already verified special figure is not
  // a separate game edition. Other edition names still require confirmation.
  const packInTitle = floorEditionContentsTitle(title, product);
  const editionCheckTitle = floorToyFamily(product) === 'skylanders' && floorToyVariant(product).rare
    ? floorSkyMarketingTitle(title) : packInTitle;
  if (otherEdition(editionCheckTitle, name)) return 'Different special edition or reprint';
  // Region checks have already run on the unmodified release label.
  // "US Edition" describes the market, unless US ends the actual name.
  let editionTitle = norm(editionCheckTitle);
  if (/^jp /i.test(product['console-name'])) editionTitle = editionTitle.replace(/\bjapanese edition\b/g, '');
  if (!/\b(?:us|usa)$/.test(norm(floorVariantName(product)))) editionTitle = editionTitle.replace(/\b(?:us|usa) edition\b/g, '');
  editionTitle = editionTitle.replace(/\b(?:standard|regular|base) edition\b/g, '');
  for (const platform of FLOOR_PLATFORMS.filter((re) => re.test(norm(product?.['console-name'])))) {
    editionTitle = editionTitle.replace(new RegExp(`(?:${platform.source})\\s+edition\\b`, 'g'), '');
  }
  if (/\bedition\b/i.test(editionTitle) && !/\bedition\b/i.test(name)
    && !EDITION_RES.some((re) => re.test(name) && re.test(title))) return 'Unconfirmed named or numbered edition';
  // Named collector releases can say "Collection" rather than "Edition".
  // Do not confuse those with a seller describing their personal collection,
  // or with an actual compilation whose selected product name says Collection.
  const collectionTitle = norm(editionCheckTitle)
    .replace(/\b(?:(?:from|out of) )?(?:(?:my|our|a|the) )?personal collection\b/g, '')
    .replace(/\b(?:from|out of) (?:my|our) collection\b|\b(?:add|addition) to (?:your|any|a) collection\b/g, '');
  if (!floorToyFamily(product) && !floorIsHardware(product)
    && /\bcollection\b/.test(collectionTitle) && !/\bcollection\b/i.test(name)) return 'Different collection or collector release';
  const selectedEdition = name.match(/\[[^\]]*\b(?:edition|collection|pack)\b[^\]]*\]|\([^)]*\b(?:edition|collection|pack)\b[^)]*\)/gi) || [];
  // "Edition" is a catalog label, not distinguishing evidence. A seller's
  // "Steelbook" confirms [Steelbook Edition]; retain every actual qualifier.
  // A positive review may explain a release abbreviation, but a bare
  // game title cannot establish the selected edition. Keep all unrelated
  // identity, contents and platform checks on the original title.
  const proof = reviewedIdentity && !floorLunarCollectorProduct(product)
    ? floorReviewedEditionTitle(title, name) : title;
  const editionWords = text => floorTitleWords(text.replace(/\bcollectors\b/gi, "collector's"));
  const listedEditionWords = editionWords(proof);
  if (selectedEdition.some((edition) => editionWords(edition).filter(word => word !== 'edition')
    .some((word) => !listedEditionWords.includes(word)))) return floorLunarCollectorProduct(product)
      ? 'Collector edition contents unconfirmed — review original listing' : 'Different named edition';
  if (EDITION_RES.some((re) => re.test(name) && !re.test(proof)
    && !(re.test('Limited Edition') && floorConsoleProduct(product) && floorMajoraConsoleTitle(name) && floorMajoraConsoleTitle(title)))) return 'Listing does not confirm the selected edition';
  if (/\b(?:bonus|demo) disc\b/i.test(packInTitle) && !/\b(?:bonus|demo) disc\b/i.test(name)) return 'Bonus/demo disc variant';
  const equipmentTitle = floorConsoleContentsTitle(packInTitle, product);
  if (floorExtraMismatch(floorIsHardware(product) ? equipmentTitle : floorCompatibilityText(equipmentTitle), name)) return 'Bundled extra item';
  const bundleTitle = /\bbonus content\b/i.test(name) ? equipmentTitle.replace(/\bwith bonus content\b/gi, '') : equipmentTitle;
  if ((/\b(?:bundle|bundled|lot of|with bonus|with extras)\b|\s\+\s/i.test(floorBundleTitle(floorToyFamily(product) ? floorFigurePackagingTitle(bundleTitle) : floorPostagePlus(bundleTitle,product,false), !floorToyFamily(product) && !floorIsHardware(product))))
    && !/\b(?:bundle|lot)\b|\s\+\s/i.test(name) && rhythmKind(name) !== 'bundle') return 'Bundle or extra items';
  const wantedPlatforms = FLOOR_PLATFORMS.filter((re) => re.test(norm(product?.['console-name'])));
  // A system name inside the game title (Mario Kart DS, Wii Sports)
  // must not cancel an explicit different platform after that title.
  let platformText = norm(title);
  const catalogTitle = norm(floorVariantName(product));
  if (wantedPlatforms.some(re => re.test(catalogTitle)) && !floorIsHardware(product)
    && !/\b(?:compatible|works (?:on|with)|playable on|plays on)\b/.test(platformText))
    platformText = (' ' + platformText + ' ').replace(' ' + catalogTitle + ' ', ' ').trim();
  const listedPlatforms = FLOOR_PLATFORMS.filter((re) => re.test(platformText));
  // A single physical copy cannot serve two competing console families.
  // Retain compatibility across generations in the same family.
  if (listedPlatforms.length>1 && !floorIsHardware(product) && !floorToyFamily(product)) {
    const labels=(' '+platformText+' ').replace(' '+catalogTitle+' ',' ')
      .replace(/\b(?:not (?:for |compatible with )?|incompatible with )(?:ps[1-5]|playstation ?[1-5]|xbox (?:one|series [xs]|360)|nintendo switch(?: 2)?)\b/g,' ');
    const xbox=/\b(?:xbox(?:one|360)?|xbone|xb1|xb360|x360)\b/.test(labels);
    const sony=/\b(?:ps[1-5]|psx|psp|ps vita|playstation(?:[1-5])?)\b/.test(labels);
    const nintendo=/\b(?:switch|wii|wiiu|game ?cube|gcn|nintendo ?(?:switch|64|ds|3ds)|n64|nes|snes|3ds|nds|n3ds|gba|game ?boy)\b/.test(labels);
    if (+xbox + +sony + +nintendo > 1) return 'Different platform';
  }
  // A matching pack or import label cannot resolve multiple systems.
  // Ignore platform words inside the actual name (e.g. "Generation Genesis").
  if (listedPlatforms.length > 1 && (floorGamePair(product) || floorAsianEnglishRecord(product) || /^asian? english\b/.test(norm(product['console-name'])))) {
    const labels = (' ' + platformText + ' ').replace(' ' + catalogTitle + ' ', ' ');
    if (listedPlatforms.some(re => !wantedPlatforms.includes(re) && re.test(labels))) return 'Different platform';
  }
  if (floorAtariPlatformConflict(platformText, product, wantedPlatforms)) return 'Different platform';
  if (wantedPlatforms.length && listedPlatforms.length && !wantedPlatforms.some((re) => re.test(platformText))
    && !floorXboxReissuePlatformMatch({ title }, product)) return 'Different platform';
  const identity = floorTitleIdentityMismatch(packInTitle, product);
  const disputed = reviewedIdentity && floorUnlinkedGame(packInTitle,product,identity);
  if (disputed) return disputed;
  if (reviewedIdentity && identity === 'Listing does not confirm the selected game or product' && floorCompetingSubtitle(packInTitle,product)) return 'Conflicting game subtitles - review selected release';
  return reviewedIdentity && FLOOR_AI_AMBIGUOUS.has(identity) ? null : identity;
}

// Catalog titles sometimes omit the edition printed on the cover. These are
// verified product identities, not price overrides. B01823MODW's live cover and
// EAN 0662248900100 identify the US Greatest Hits reprint (checked 2026-11-21).
const FLOOR_AMAZON_VERIFIED_EDITIONS = { B01823MODW: 'Greatest Hits' };
// B00554EV56: Mario Party 9's product description explicitly says Japanese
// Format (NTSC-J), with Japanese/CERO cover art (checked 2026-12-05).
// Retain this evidence when revalidating older saved responses lacking details.
const FLOOR_AMAZON_VERIFIED_REGIONS = { B00554EV56: 'NTSC-J' };
function floorAmazonRegionTitle(amazon) {
  // Preserve catalog bullet boundaries even without terminal punctuation.
  // A rating in its own field is evidence, not part of adjacent marketing copy.
  const rawDetails = (amazon.regionDetails || []).join('\n');
  const details = rawDetails.replace(FLOOR_NON_US_RELEASE, ' ');
  // Extract explicit release/format labels only, not plot locations, seller
  // geography, manufacturing country, or a game's supported language list.
  const labels = details.match(/\bNTSC[- ]?(?:J|U(?:\/C)?)\b|\b(?:Japanese|Japan|European|EU|PAL|UK|USA|US|Asian)\s+(?:format|version|edition|release|import|packaging)\b/gi) || [];
  labels.push(...(details.match(FLOOR_PACKAGING_MARKET) || []));
  // Explicit ratings in a catalog bullet identify the printed release.
  for (const line of rawDetails.split(/[.!?;\n]+/)) {
    const rating = line.trim().match(/^(?:(?:age )?rating:\s*|rated )?(PEGI|USK|CERO)(?:[ :\-]+(?:rated|rating|[0-9]{1,2}\+?|[ABCDZ]))?$/i);
    if (rating) labels.push(/^cero$/i.test(rating[1]) ? 'NTSC-J' : rating[1]);
    // Don't infer the market from where a seller ships, the factory,
    // spoken languages or the consoles a region-free game can run on.
    const region = line.trim().match(/^(?:(?:game |video game )?region(?: code)?\s*:\s*|version\s*:\s*|imported from\s+)(Japan|JP|JPN|Europe|EU|UK|PAL|Asia|USA|US|North America)$|^(PAL)$/i);
    if (region) {
      const code = region[1] || region[2];
      labels.push(/^(?:japan|jp|jpn)$/i.test(code) ? 'NTSC-J'
        : /^(?:usa?|north america)$/i.test(code) ? 'NTSC-U' : /^asia$/i.test(code) ? 'Asia' : 'PAL');
    }
  }
  if (details !== rawDetails) labels.push('import');
  const verified = FLOOR_AMAZON_VERIFIED_REGIONS[amazon.asin];
  if (verified) labels.push(verified);
  return [amazon.title, ...labels.map(label => /^(?:Japanese|Japan)\s/i.test(label) ? 'NTSC-J'
    : /^(?:US|USA)\s/i.test(label) ? 'NTSC-U' : /^(?:EU|UK)\s/i.test(label) ? 'PAL' : label)].join(' ');
}
// A retailer's paper insert can be the only difference on the regular game.
// Require affirmative catalog evidence. Never relax eBay or a named edition.
const AMAZON_EXCLUSIVE = /\bamazon(?:\.com)?[ -]+exclusive(?:[ -]+edition)?\b/i;
function floorAmazonPrintBonus(amazon, product) {
  if (!AMAZON_EXCLUSIVE.test(amazon.title) || floorToyFamily(product) || floorIsHardware(product)
    || /\[|\b(?:exclusive|edition|deluxe|collector'?s|limited|steel[ -]?book|bundle)\b/i.test(product['product-name'])) return false;
  const details = amazon.regionDetails || [];
  if (/\b(?:steel[ -]?(?:book|case)|(?:special|launch|gold|ultimate|premium|limited|collector'?s?|deluxe) edition|bundle|season pass|dlc|download code|digital code|art[ -]?book|figurine|statue|soundtrack|pre[ -]?order|while supplies last)\b/i.test([amazon.title, ...details].join(' '))) return false;
  return details.some(text => {
    const line = norm(text);
    return !/\b(?:not|no|without|sold separately|may|might|separately)\b/.test(line)
      && /\b(?:amazon(?: com)? exclusive(?: edition)?(?: bonus)?(?: includes?| comes with)?|includes? (?:an? )?(?:amazon )?exclusive) (?:an? )?(?:(?:2|two|double) sided |mini |bonus |fold out )*(?:poster|art card|postcard)\b/.test(line);
  });
}
// Catalog bullets describe the product, not an individual seller's copy.
// Only act on concrete format statements. A physical Game-Key Card, bonus
// download or mention of another console in the game description is normal.
// Amazon product descriptions often give the contents as short clauses.
// Keep the qualifier with the noun. "No game disc" and "no game disc
// scratches" have different meanings, as do "disc only" and "DLC only".
function floorAmazonContentsMismatch(text, condition, product) {
  if (floorOmittedGame(text,product)) return 'Amazon description identifies packaging without a game';
  const copyIssue = floorCopyConcern(text,product,true);
  if (copyIssue) return copyIssue;
  const contentsIssue = floorPackageOrSaveIssue(text, product, true);
  if (contentsIssue) return contentsIssue === 'Missing game media' ? 'Amazon description identifies packaging without a game' : contentsIssue;
  const missing = 'Amazon description identifies packaging without a game';
  const incomplete = 'Amazon description identifies an incomplete copy';
  const clauses = text.split(/[,|]|\s+[-\u2013\u2014]\s+/);
  for (const clause of clauses) {
    const line = norm(clause).replace(/^(?:(?:this|the) (?:listing|item|product|copy|game) is (?:for )?|you (?:will )?receive |for )(?:an? |the )?/,'');
    if (/^(?:no|without) (?:the |a )?(?:physical )?(?:game(?: card| dis[ck]| cartridge)?|dis[ck]|cartridge|umd)(?: (?:is )?included)?$/.test(line)
      || /^(?:the )?(?:game(?: card| dis[ck]| cartridge)?|dis[ck]|cartridge|umd) (?:is )?not included(?: (?:with|in) (?:this|the) (?:listing|item|sale|box|case|purchase))?$/.test(line)
      || /^(?:(?:this|the) (?:listing|game|item|product|copy) )?(?:does not|doesn t|doesnt) (?:include|come with) (?:a |the )?(?:physical )?(?:game(?: card| dis[ck]| cartridge)?|dis[ck]|cartridge|umd)$/.test(line)
      || /^(?:(?:empty|replacement|game|original) )?(?:(?:case|box)(?: (?:and )?(?:instruction )?manual)?|(?:instruction )?manual|cover art) only(?: no game)?$/.test(line))
      return missing;
    if (/^(?:empty|replacement) (?:case|box)(?: for |$)/.test(line)) {
      if (clauses.length === 1 || !/\b(?:includes? (?:the )?(?:game|dis[ck]|cartridge)|(?:game|dis[ck]|cartridge) included)\b/i.test(text))
        return missing;
      if (condition !== 'loose') return incomplete;
    }
    if (/^(?:digital (?:copy|download) only|download only|digital only|(?:download |digital |dlc )?code only|code in (?:a |the )?box|download card only)$/.test(line)
      && (clauses.length === 1 || !/\b(?:dlc|bonus|add[ -]?on|extra content|preorder)\b/i.test(text)))
      return 'Amazon description identifies a digital voucher';
    if (condition === 'loose') continue;
    if (/^(?:(?:includes?|comes with) (?:the )?)?(?:game )?(?:dis[ck](?: ?s)?|cd|umd|cart(?:ridge)?|(?:key )?card) only(?: (?:no|without|in|comes in) .+)?$/.test(line)
      || /^game only$/.test(line) && !FLOOR_GAME_ONLY_LABEL.test(product['product-name'] || '')
      || /^only (?:the )?(?:game(?: card| dis[ck]| cartridge)?|dis[ck]|cartridge|cart|umd) (?:is )?included$/.test(line)
      || /^(?:no|without) (?:the )?(?:original )?(?:case|box|packaging)(?: (?:or |and )?manual)?(?: included)?$/.test(line)
      || /^(?:the |this )?(?:game|copy) (?:is missing|comes without) (?:the |its )?(?:original (?:case|box)|manual and (?:the |its )?(?:original )?(?:case|box))\b/.test(line)
      || /^(?:(?:(?:this|the) )?(?:game|copy|product|item) )?(?:will )?(?:comes?|ships?|arrives?|packaged|sent|shipped) (?:with|in) (?:a )?(?:generic|replacement|non original) (?:jewel )?(?:case|box|sleeve)$/.test(line)
      || /^(?:includes? |contains? )?(?:the )?(?:original )?(?:game|disc|disk|cartridge)(?: and manual)? in (?:a )?(?:generic|replacement|non original) (?:jewel )?(?:case|box|sleeve)$/.test(line))
      return incomplete;
  }
  return null;
}
function floorAmazonDescriptionMismatch(amazon, product, condition) {
  for (const detail of amazon.regionDetails || []) {
    for (const sentence of String(detail).split(/[.!?;\n]+/)) {
      const text = sentence.trim();
      if (!text || /\b(?:if|unless|may|might|sometimes|depending)\b/i.test(text)) continue;
      if (floorSingleDiscStatement(text, product)) return 'Amazon description identifies an incomplete disc set';
      const contents = floorAmazonContentsMismatch(text, condition, product);
      if (contents) return contents;
      const label = text.match(/^(?:platform(?: for display)?|system)\s*:\s*(.+)$/i)?.[1];
      if (label && FLOOR_PLATFORMS.some(re => re.test(floorAmazonPlatformLabel(label)))
        && !floorAmazonPlatformConfirmed({ platforms:[label] }, product)) return 'Different Amazon description platform';
      const line = norm(text).replace(/^(?:this (?:listing|item|product) is (?:for )?|you (?:will )?receive |for )(?:an? |the )?/, '');
      if (/^(?:(?:includes?|comes with) (?:the )?)?(?:sound ?track|audio|music|bonus|demo|sampler|ost)(?: cd| dis[ck])? only$/.test(line) && floorAudioOnly(line) && !/\b(?:demo|sampler|sound[ -]?track|audio cd|bonus disc|OST)\b/i.test(product['product-name']))
        return 'Amazon description identifies bonus or audio media only';
      if (/^(?:promo(?:tional)?|press|review|preview|demo|sample|kiosk demo|for display only|not for sale)\b/.test(line)
        && floorNonRetailCopy(line) && floorNonRetailCopy(line) !== floorNonRetailCopy(product['product-name']))
        return 'Amazon description identifies a non-retail edition';
    }
  }
  return null;
}
// A book can name the exact platform and even say "console" in its subtitle.
// Check the product title only. Real hardware often lists a guide in the box.
function floorAmazonStandaloneGuide(title, product) {
  const guide = /\b(?:(?:user|owner|beginner|player)(?: s|s)?|instruction|setup|quick start|how to|strategy|walkthrough|unofficial|step by step|repair|reference)\s+(?:guides?|manuals?|handbooks?)\b|\b(?:guide|manual|handbook) (?:for|to|only)\b/;
  if (guide.test(norm(product?.['product-name']))) return false;
  const label = norm(title);
  const match = guide.exec(label);
  if (!match) return false;
  // A bundled strategy guide is still subject to the normal game rules.
  const before = label.slice(0,match.index).trim();
  return !/\s(?:with|w|includes?|including|comes with|and|plus|without|no|missing)(?: (?:a|the|original|printed|its))*$/.test(before)
    && !/^(?:is )?(?:included|missing|not included)\b/.test(label.slice(match.index + match[0].length).trim());
}
// Amazon lists compatibility in both the title and platform fields. Only
// inspect the main product, not equipment explicitly included with a system.
function floorAmazonConsoleAccessory(title, product) {
  if (!floorConsoleProduct(product)) return false;
  const label = norm(String(title || '').replace(/[+&]/g,' and '));
  if (/\b(?:console|system) (?:is )?not included\b|\b(?:no|without) (?:the )?console\b/.test(label)) return true;
  const [main] = label.split(/\b(?:compatible with|with|w|includes?|including|and|plus)\b/);
  const accessory = /\b(?:accessor(?:y|ies)|docks?|docking stations?|chargers?|charging stations?|stands?|mounts?|holders?|brackets?|organizers?|cooling fans?|coolers?|cases?|covers?|bags?|straps?|grips?|protectors?|adapters?|adaptors?|cables?|cords?|power suppl(?:y|ies)|battery packs?|memory cards?|microsd|headsets?|replacement parts?)\b/;
  if (accessory.test(main) && !accessory.test(norm(product['product-name']))) return true;
  // Catch unrecognized part names, including "X compatible with <model>".
  const fit = label.match(/\b(?:for|fits?|compatible with|compatible for) (?:the )?(.+)$/);
  return !!fit && floorAmazonPlatformConfirmed({title:fit[1]}, product)
    && !floorAmazonPlatformConfirmed({title:label.slice(0,fit.index)}, product);
}
function floorAmazonTitleCondition(title, product) {
  if (!title || floorToyFamily(product) || floorIsHardware(product)) return '';
  const media = floorMediaLabel(title, product);
  // A separately cataloged "(Game Only)" release can exclude a controller.
  const contents = FLOOR_GAME_ONLY_LABEL.test(product['product-name']) ? media.replace(FLOOR_GAME_ONLY_LABEL, ' ') : media;
  if (floorExplicitLooseMedia(media, product) || NOT_COMPLETE_RE.test(contents)) return 'loose';
  return /\b(?:pre ?(?:played|owned)|used)\b/.test(norm(title)) ? 'used' : '';
}
// Only a trailing platform name can be omitted, never a number or a
// leading/internal word such as Advance in Advance Wars or Mario Advance 2.
function floorAmazonPortName(product) {
  const name = floorVariantName(product);
  const port = /^(.+) (Advance|DS|3DS|Wii|PSP|Vita)$/i.exec(name);
  if (!port || floorTitleWords(port[1]).length < 2) return null;
  const system = floorGamePlatform(product);
  if (norm(port[2]) === 'advance' ? floorGbGame(product) !== 'gameboy advance'
    : !system.split(' ').includes(norm(port[2]))) return null;
  return { base:port[1], name };
}

// Amazon often separates the console banner from the title. Use it only to
// propose a reading of a short name, never as a missing installment or edition.
function floorAmazonShortTitle(title, product, platforms, coverPlatform) {
  if (!title || !platforms?.length || floorIsHardware(product) || floorToyFamily(product)
    || floorOtherCatalogTitle(title, product)) return null;
  const system = floorGamePlatform(product);
  const wanted = FLOOR_PLATFORMS.filter(re => re.test(system));
  if (wanted.length !== 1) return null;
  const different = label => FLOOR_PLATFORMS.some(re => re !== wanted[0] && re.test(label));
  if (different(norm(title)) || ![...platforms, ...(coverPlatform ? [coverPlatform] : [])].every(value => {
    const label = floorAmazonPlatformLabel(value);
    return wanted[0].test(label) && !different(label);
  })) return null;

  const mario = floorMarioAdvanceName(product);
  const series = mario && new RegExp('\\bSMA\\s?' + mario.slice(-1) + '\\b', 'i');
  const numbered = floorAdvanceListing(series ? title.replace(series, mario) : title, product, true);
  if (numbered !== title) return numbered;
  const short = floorGameAbbreviation(title, product, true);
  if (short && !short.conflict && short.expanded !== title) return short.expanded;

  // Ports such as Final Fantasy Tactics Advance and Super Mario 64 DS.
  // Require the entire base title. Do not drop a leading or internal word.
  const port = floorAmazonPortName(product);
  if (port) {
    // Condition labels are checked separately. Preserve them when retesting
    // the expanded name so a game-only or Renewed copy cannot change grades.
    const tag = title.match(/\s*\((?:renewed|refurbished|(?:pre[ -]?(?:played|owned)|used)(?:\s*-\s*game only)?|game only)\)\s*$/i)?.[0] || '';
    if (norm(title.slice(0, title.length - tag.length)) === norm(port.base)) return port.name + tag;
  }
  return null;
}

function floorAmazonMismatch(cur, catalogPreview = false) {
  if (floorGamePlatform(cur.product) === 'sega 32x' && cur.amazon?.title)
    cur = {...cur, amazon:{...cur.amazon, title:cur.amazon.title.replace(/\b(?:sega\s+)?genesis\s+32x\b/i,'Sega 32X')}};
 const sellerTitle=cur?.amazon?.title;
 if(typeof sellerTitle==='string'&&floorGamePlatform(cur.product)==='wii u'&&/\bwii u\b/i.test(sellerTitle)&&!floorIsHardware(cur.product)){
    const cleaned=floorRemoteNotes(sellerTitle);
    if(cleaned!==sellerTitle)cur = {...cur,amazon:{...cur.amazon,title:cleaned}};
 }
  if (!cur.amazon?.found) return null;
  const padDetail = floorPadDescription(cur.product,cur.amazon.regionDetails);
  if (padDetail) return padDetail;
  const pad = floorControllerMarket(cur.amazon.title, cur.product, cur.amazon);
  if (pad?.reason) return pad.reason;
  if (pad?.title) cur = {...cur, amazon:{...cur.amazon, title:pad.title}};

  const gb = floorGbAmazon(cur.amazon,cur.product);
  if (gb?.conflict) return 'Different platform';
  if (gb?.confirmed && gb.title!==cur.amazon.title) cur={...cur,amazon:{...cur.amazon,title:gb.title}};

  if (floorAmazonStandaloneGuide(cur.amazon.title, cur.product)) return 'Standalone guide or manual';
  if (floorAmazonConsoleAccessory(cur.amazon.title, cur.product)) return 'Amazon accessory for the console';
  const identity = cur.amazon.amazonIdentity;
  if (identity?.decision === 'mismatch') return identity.evidence || 'Different Amazon release';
  // A partially retained review is not a fresh match. Recheck the actual
  // cover platform independently of a possibly conflicting catalog field.
  if (identity && identity.decision !== 'match') return 'Amazon game or edition unconfirmed';
  if (identity?.coverPlatform && !floorAmazonPlatformConfirmed({ platforms:[identity.coverPlatform] }, cur.product))
    return 'Different or unconfirmed Amazon cover platform';
  if (!floorIsHardware(cur.product) && !floorToyFamily(cur.product)) {
    const grade = cur.amazon.newReference && !catalogPreview ? 'new' : cur.condition;
    const title = floorMediaLabel(cur.amazon.title, cur.product);
    const usage = floorAmazonTitleCondition(cur.amazon.title, cur.product);
    if (grade !== 'loose' && usage === 'loose') return 'Amazon title identifies an incomplete copy';
    if (grade === 'new' && usage === 'used') return 'Amazon title identifies a pre-owned copy';
    const issue = floorGameMediaMismatch(title, cur.product)
      || floorAmazonDescriptionMismatch(cur.amazon, cur.product, grade);
    if (issue) return issue;
  }
  const reviewed = floorAiMismatch(cur, cur.amazon, false, true);
  if (reviewed) return reviewed;
  const catalogRegionMismatch = floorRegionMismatch(floorAmazonRegionTitle(cur.amazon), cur.product,
    // Exact barcode handling below supplies omitted region evidence. Here only
    // reject explicit conflicts; an absent region label is not a new requirement.
    cur.product?.['console-name']);
  if (catalogRegionMismatch) return catalogRegionMismatch;
  // A Generic/unbranded game cartridge is not evidence of an original release.
  // Do not apply this to legitimate third-party hardware or toys.
  if (!floorIsHardware(cur.product) && !floorToyFamily(cur.product)
    && cur.amazon.publishers?.some(name => /^(?:generic|unbranded)$/i.test(String(name).trim())))
    return 'Unverified original game manufacturer';
  if (floorNetworkAdapterProduct(cur.product) && cur.amazon.publishers?.length
    && !cur.amazon.publishers.some(name => /\b(?:microsoft|xbox)\b/i.test(name))) return 'Different adapter manufacturer';
  // An exact catalog GTIN can supply a missing region label, never override
  // conflicting title/region/edition evidence or substitute for platform proof.
  const barcode = value => /^\d{8,14}$/.test(String(value || '')) ? String(value).padStart(14, '0') : '';
  const selectedCodes = floorCatalogBarcodes(cur.product).map(barcode);
  const sameBarcode = (cur.amazon.barcodes || []).some(code => selectedCodes.includes(barcode(code)));
  const regionEvidence = sameBarcode && floorAmazonPlatformConfirmed(cur.amazon, cur.product) ? cur.product['console-name'] : '';
  const edition = FLOOR_AMAZON_VERIFIED_EDITIONS[cur.amazon.asin];
  const title = /^madden nfl \d+\b/i.test(cur.product?.['product-name'] || '')
    ? cur.amazon.title?.replace(/^ea\s+sports[™®]?\s+(?=madden nfl\b)/i, '') : cur.amazon.title;
  // NSW is a retailer suffix. It cannot establish the platform on its own.
  const retailTitle = floorGamePlatform(cur.product) === 'nintendo switch'
    && floorAmazonPlatformConfirmed({ ...cur.amazon, title:'' }, cur.product)
    ? title?.replace(/\s+\(NSW\)\s*$/i, '') : title;
  const baseTitle = floorAmazonPrintBonus(cur.amazon, cur.product) ? retailTitle.replace(AMAZON_EXCLUSIVE, ' ') : retailTitle;
  let matchingTitle = edition ? `${baseTitle} [${edition}]` : baseTitle;
  if (!floorIsHardware(cur.product) && !floorToyFamily(cur.product))
    matchingTitle = matchingTitle?.replace(/\bpreplayed\b/gi, 'pre-played');
  // A platform word in an exact title ("Wii Party U") can point to
  // another generation. Require the selected platform independently
  // from the catalog or cover. Extra seller wording still stands.
  const stem = norm(floorVariantName(cur.product));
  const embeddedSystem = !edition && FLOOR_PLATFORMS.some(re => re.test(stem));
  const suffix = !edition && stem && norm(baseTitle).startsWith(stem + ' ')
    // PlayStation Hits identifies the print, not another console. The
    // unmodified listing still has to match the selected edition.
    ? norm(baseTitle).slice(stem.length + 1).replace(/\bplaystation hits\b/g,' ').trim() : '';
  // Count independent platform labels outside the title. An otherwise
  // matching cover cannot resolve a mixed product selector.
  if (suffix && !floorIsHardware(cur.product) && !floorToyFamily(cur.product)) {
    const labels = suffix.split(/\b(?:compatible with|works (?:on|with)|playable on|plays on|runs on)\b/)[0];
    const systems = FLOOR_PLATFORMS.filter(re => re.test(labels));
    // Preserve dual-generation products, explicit upgrades and known
    // backward-compatible reissues. They still face the usual checks.
    if (systems.length > 1 && !systems.every(re => re.test('xbox one xbox series x'))
      && !/\b(?:upgrade|backwards? compatible|cross gen)\b/.test(labels)
      && !floorXboxReissuePlatformMatch(cur.amazon, cur.product)) return 'Multiple Amazon platforms in listing title';
  }
  // Only a shared system name can explain the apparent conflict (Wii
  // inside a Wii U title). Another console's name stays a hard conflict,
  // even when an image and a catalog field both suggest the wrong product.
  const namedSystem = embeddedSystem && FLOOR_PLATFORMS.find(re => re.test(stem))?.exec(stem)?.[0];
  if (namedSystem && norm(baseTitle) === stem
    && floorGamePlatform(cur.product).startsWith(namedSystem + ' ')
    && !floorAmazonPlatformConfirmed({ title:baseTitle }, cur.product)
    && (floorAmazonNeutralPlatform(cur.amazon) || cur.amazon.platforms.every(label =>
      floorAmazonPlatformConfirmed({ platforms:[label] }, cur.product)))
    // A neutral catalog preview may proceed to the cover check. A final
    // decision still requires independent platform evidence.
    && ((catalogPreview && !identity && !cur.amazon.platforms?.length)
      || floorAmazonPlatformConfirmed({ ...cur.amazon, title:'' }, cur.product)))
    matchingTitle += ' - ' + cur.product['console-name'];
  if (floorPs1Game(cur.product)) {
    const wantsLong = FLOOR_LONG_BOX.test(cur.product['product-name']);
    const pictured = cur.amazon.amazonIdentity?.ps1Case;
    const namedLong = FLOOR_LONG_BOX.test(title);
    const namedJewel = !namedLong && /\b(?:standard|regular|short|square|cd)\s+jewel\s*case\b|\bjewel\s*case\s+(?:edition|version)\b/i.test(title);
    if ((pictured === 'long_box' || namedLong) && !wantsLong) return 'Different packaging edition: PS1 long box';
    if ((pictured === 'jewel_case' || namedJewel) && wantsLong) return 'Different packaging edition: PS1 jewel case';
    // The initial catalog pass has no visual verdict yet. Defer only this
    // packaging requirement; all game, region and platform checks still run.
    if (wantsLong && !namedLong && (catalogPreview || pictured === 'long_box')) matchingTitle += ' [Long Box]';
    if (!catalogPreview && cur.condition !== 'loose' && cur.product.hasLongBoxEdition && !wantsLong
      && !namedJewel && pictured !== 'jewel_case') return 'Amazon PS1 case format unconfirmed for this edition';
  }
  const context = `${regionEvidence} ${floorAmazonRegionTitle(cur.amazon)}`;
  const target = floorPrintedProduct(matchingTitle, cur.product);
  let mismatch = floorListingMismatch(matchingTitle, target, context);
  // The guide name alone is shared with an older console. Only an
  // independent image match against the printed release can price it.
  if (!mismatch && target === cur.product && floorGbaRelease(cur.product)) mismatch = FLOOR_ABBREVIATION_REVIEW;
  if (mismatch === 'Listing does not confirm the selected game or product') {
    const expanded = floorAmazonShortTitle(matchingTitle, cur.product, cur.amazon.platforms, identity?.coverPlatform);
    if (expanded) mismatch = floorListingMismatch(expanded, cur.product, context) || FLOOR_ABBREVIATION_REVIEW;
  }
  // Let a reviewable abbreviation reach the independent cover check. The
  // server only returns an image match after checking game, system and release.
  // Never promote an ASIN, barcode, text-only decision or unreviewed cache hit.
  if (mismatch === FLOOR_ABBREVIATION_REVIEW) {
    if (!(catalogPreview && cur.pendingCover && !identity)
      && !(identity?.decision === 'match' && identity.source === 'image' && identity.coverPlatform))
      return mismatch;
  } else if (mismatch) return mismatch;
  if ((cur.amazon.platforms?.length || identity?.source === 'title')
    && !floorAmazonPlatformConfirmed({ ...cur.amazon, title:'' }, cur.product)) {
    // A title-only review with no catalog system must quote the whole
    // title and its system, whether the field was neutral or omitted.
    // Never let this fallback replace a conflicting named platform or image.
    const proof = identity?.source === 'title' && identity.evidence;
    const label = floorAmazonPlatformLabel(suffix && FLOOR_PLATFORMS.some(re => re.test(suffix)) ? suffix : proof);
    if (!floorAmazonNeutralPlatform(cur.amazon) || !proof || norm(proof) !== norm(cur.amazon.title)
      || FLOOR_PLATFORMS.filter(re => re.test(label)).length !== 1
      || !floorAmazonPlatformConfirmed({ title:proof }, cur.product)) return 'Different or unconfirmed Amazon catalog platform';
  }
  const rhythm = rhythmKind(cur.product?.['product-name']);
  // Amazon Used does not distinguish loose from CIB, so do not claim a manual/box is verified.
  if (!floorIsHardware(cur.product) && (floorOdd({ title: cur.amazon.title }, !cur.amazon.newLikeNewFallback && (cur.condition === 'new' || cur.amazon.newReference) ? 'new' : 'loose', rhythm, cur.product, false)
    || HOME_CONSOLE_RE.test(cur.amazon.title))) return 'Non-comparable item, bundle, or condition';
  if (/\b(?:digital code|download code|digital download)\b/i.test(cur.amazon.title)
    && !/\bdigital\b/i.test(cur.product?.['product-name'] || '')) return 'Digital variant';
  if (AMAZON_RENEWED_RE.test(cur.amazon.title) && !(cur.amazon.renewedFallback && cur.condition !== 'new')) return 'Renewed listing requires the verified used/CIB fallback';
  return null;
}
// A home console sold with the game (Fortnite, PS4, CIB, Oct 2026: "Sony PlayStation 4 PS4 Slim 1TB Fortnite Neo Versa
// Console Bundle" at $134.99 topped its sales; the game sells for ~$100). BUNDLE_RE only knows handhelds.
const HOME_CONSOLE_RE = /\b\d+ ?(tb|gb)\b|\b(slim|pro) (console|bundle|system)\b|\bconsole (bundle|system)\b|\bconsole\b.*\bbundle\b|\bbundle\b.*\bconsole\b/i;

// Rhythm-game discs: a sale far above the disc's typical loose sale came with instruments, titled or not
// (Guitar Hero Live, Wii U, Oct 2026: loose median $7.42; half its CIB sales were $31–$100 bundles, many titled
// just "Guitar Hero Live (Wii U, 2015)"). Above RHYTHM_DISC_SALE_CAP × that median a sale doesn't count, and
// neither does a GameStop price (floorGsFor). Infinity when it doesn't apply or there are under 3 loose sales.
const RHYTHM_DISC_SALE_CAP = { loose: 3, cib: 3, new: 5 };
function rhythmDiscSaleCap(cur) {
  const rhythm = rhythmKind(cur.product?.['product-name']);
  if (rhythm !== 'disc') return Infinity;
  const loose = (cur.sales?.loose || []).filter((s) => !floorOdd(s, 'loose', rhythm) && !floorSaleListingMismatch(s, cur.product)).map((s) => s.price).sort((a, b) => a - b);
  if (loose.length < 3) return Infinity;
  return loose[Math.floor((loose.length - 1) / 2)] * RHYTHM_DISC_SALE_CAP[cur.condition];
}

// A rhythm-game bundle's loose sales can't be trusted when, after the disc-only filter, fewer than 3 are left or
// their median is under a quarter of the boxed (CIB) sales' median: they're discs nobody titled "game only".
function looseBundleUnreliable(cur) {
  const median = (cond) => {
    const a = (cur.sales?.[cond] || []).filter((s) => !floorOdd(s, cond, 'bundle') && !floorSaleListingMismatch(s, cur.product)).map((s) => s.price).sort((x, y) => x - y);
    return a.length >= 3 ? a[Math.floor((a.length - 1) / 2)] : null;
  };
  const loose = median('loose');
  const cib = median('cib');
  return loose == null || (cib != null && loose < cib * 0.25);
}

// Confirmed out-of-stock GameStop prices remain visible, but cannot set a minimum.
const floorGsOutOfStock = (cur) => cur.gamestopStock?.state === 'out' && !!cur.gamestopStock.title
  && !floorListingMismatch(cur.gamestopStock.title, cur.product);
function floorGsFor(cur) {
  if (cur.condition === 'new' || floorGsOutOfStock(cur) || cur.gamestopStock?.mismatch
    || cur.gamestopStock?.title && (floorListingMismatch(cur.gamestopStock.title, cur.product) || floorGameMediaMismatch(cur.gamestopStock.title,cur.product))) return null;
  const gs = floorGs(cur.product);
  return gs != null && gs > rhythmDiscSaleCap(cur) ? null : gs;
}

// The highest comparable sale after title/condition filters and isolated-high-sale detection.
// sales are highest first; staff may explicitly include a flagged sale after reviewing it.
function floorAutoSale(sales) {
  const normal = sales.filter((s) => !s.odd && !s.outlier);
  if (!normal.length) return { sale: null, count: 0 };
  return { sale: normal[0], count: normal.length };
}

// Shop policy for game packaging, not a claim that Amazon guarantees inserts.
function floorAmazonSub(o) {
  const sub = String(o?.sub || '').toLowerCase().replace(/[\s_-]+/g, '');
  return ({ good: 'good', acceptable: 'acceptable', verygood: 'very_good', likenew: 'like_new', mint: 'like_new' })[sub] || sub;
}
function floorAmazonUsesGrades(cur) {
  const a = cur.amazon;
  return cur.condition !== 'new' && !floorIsHardware(cur.product) && !floorToyFamily(cur.product)
    && !a?.newReference && String(a?.offerCondition || a?.condition || '').toLowerCase() !== 'new';
}
const floorAmazonGradeTier = o => ({ very_good: 0, like_new: 0, good: 1, acceptable: 2 })[floorAmazonSub(o)] ?? Infinity;
function floorAmazonUsedTier(cur) {
  return Math.min(...(cur.amazon?.offers || []).filter(o => Number(o.price) > 0 && Number.isFinite(Number(o.price)))
    .map(floorAmazonGradeTier));
}
function floorAmazonEligibleOffers(cur) {
  const offers = (cur.amazon?.offers || []).filter(o => Number.isFinite(Number(o.price)) && Number(o.price) > 0
    && (cur.condition !== 'new' || (cur.amazon?.newLikeNewFallback ? floorAmazonSub(o) === 'like_new' : !o.sub || floorAmazonSub(o) === 'new')));
  if (!floorAmazonUsesGrades(cur)) return offers;
  if (cur.condition === 'loose') return offers;
  const tier = cur.amazon?.usedGradeTier ?? floorAmazonUsedTier(cur);
  return Number.isFinite(tier) ? offers.filter(o => floorAmazonGradeTier(o) === tier) : [];
}
function floorAmazonConditionFallback(cur) {
  if (cur.condition === 'new' && cur.amazon?.newLikeNewFallback && floorAmazonEligibleOffers(cur).length) return 'Lower-condition fallback: Like New';
  if (!floorAmazonUsesGrades(cur) || cur.condition === 'loose') return '';
  const offer = floorAmazonEligibleOffers(cur)[0];
  return offer && floorAmazonGradeTier(offer) > 0 ? `Lower-condition fallback: ${AMZ_SUB[floorAmazonSub(offer)]}` : '';
}
function floorAmazonNewOnlyReference(cur) {
  const a = cur.amazon;
  if (cur.condition === 'new' || !a?.newReference || !a.references) return false;
  const used = a.references.used;
  return !(used && floorAmazonLowest({ ...cur, amazon: used }) > 0);
}
// Shipping included. Loose games use any grade; other conditions retain their filters.
function floorAmazonLowest(cur, showPartial = false) {
  if (cur.amazon?.incomplete && !showPartial) return null;
  if (!cur.amazon?.found || floorAmazonMismatch(cur)) return null;
  if (floorAmazonNewOnlyReference(cur)) return null;
  const a = cur.amazon, offerCondition = String(a.offerCondition || a.condition || '').toLowerCase();
  if (cur.condition === 'new' ? a.renewedFallback || (offerCondition === 'used' && !a.newLikeNewFallback) || a.displayOnly
    : a.displayOnly) return null;
  const prices = floorAmazonEligibleOffers(cur).map(o => Number(o.price));
  const lowest = prices.length ? Math.min(...prices) : floorAmazonUsesGrades(cur) || a.newLikeNewFallback || a.offers?.length ? null : Number(cur.amazon.lowest);
  return Number.isFinite(lowest) && lowest > 0 && lowest <= rhythmDiscSaleCap(cur) ? lowest : null;
}

// Regular and verified Renewed references share the baseline rules, including
// the nearby-Amazon preference for ordinary low-price games.
// Games with sold evidence and a $500+ sale or Amazon offer
// use sales/GameStop instead of either Amazon baseline. Specific adjustments follow.
function floorUnverifiedBasis(cur = floorCur, inspected = null) {
  const switchGs = floorSwitchGsBasis(cur);
  if (switchGs) return switchGs;
  const msrp = floorSwitchMsrpStatus(cur);
  if (msrp && !msrp.need) return msrp;
  const evaluate = item => {
    if (!inspected) return floorOwnBasis(item);
    const rows = floorSales(item);
    inspected.push(rows);
    return floorOwnBasis(item, rows);
  };
  const own = evaluate(cur);
  if (msrp?.need) {
    own.msrpReview = true;
    own.checks.push(`MSRP fallback: ${msrp.need} Normal automatic pricing used; owner review later. Staff do not need to enter an MSRP or price.`);
  }
  if (cur.typed != null || own.waiting || !floorStandardGame(cur.product)) return own;
  const standard = cur.standardGame || { product: floorStandardGame(cur.product), sales: {}, salesError: 'Standard catalog entry not available' };
  // A variant and its standard reference share the same item-check run.
  // An unchecked standard sale cannot raise a price after that run stopped.
  const baseCur = { ...standard, condition: cur.condition, pick: null, typed: null, manualMissing: false,
    targetedEbay: cur.targetedEbay,
    directEbay: floorComparisonEvidence(cur.directEbay?.timedOut ? { ...cur.directEbay.standard, timedOut: true } : cur.directEbay?.standard, cur.directEbay),
    amazon: cur.amazon?.standard || (cur.amazon?.error ? { error: cur.amazon.error } : { found: false }) };
  const base = evaluate(baseCur);
  return floorCompareStandard(own, base, baseCur);
}
function floorCompareStandard(own, base, baseCur) {
  const checks = [...own.checks];
  if (base.basis > 0) checks.push(`Standard-game baseline ${money(base.basis)} (${baseCur.product['product-name']}, ${GAME_CONDITIONS[baseCur.condition]}). The variant cannot use a lower baseline; specific premiums and deductions still apply`);
  for (const note of base.checks.filter(n => n.includes(FLOOR_EBAY_LABELS.offer) || /unavailable|incomplete|failed|fallback|out of stock|within \$2 below|Amazon outlier/i.test(n))) checks.push(`Standard game: ${note}`);
  const standardReference = { ...base, cur: baseCur };
  if (base.basis > 0 && (own.basis == null || base.basis > own.basis)) {
    return { ...base, from: 'standard', referenceMin: base.basis, checks, standardReference, variantBasis: own.basis,
      amazonOutlier: own.amazonOutlier, variantHighValue: !!own.expensiveGameBasis, ...(own.msrpReview ? { msrpReview: true } : {}) };
  }
  return { ...own, checks, standardReference };
}
function floorRenewedReferenceOnly(cur) {
  const pc = Number(cur.product?.[PC_FIELDS.market[cur.condition]]);
  const price = cur.amazon?.renewedFallback && !cur.amazon.error ? floorAmazonLowest(cur) : null;
  return pc > 0 && price > pc * 2 + FLOOR_PRICE_CUTOFF_BUFFER;
}
function floorAmazonAboveMarket(price, reference) {
  return reference > 0 && price > reference * FLOOR_AMAZON_OUTLIER + FLOOR_PRICE_CUTOFF_BUFFER;
}
function floorOwnBasis(cur = floorCur, projectedSales) {
  cur = floorConditionCur(cur);
  const sales = projectedSales ?? floorSales(cur);
  const auto = floorAutoSale(sales);
  const picked = cur.pick != null ? sales.find((s) => s.i === cur.pick && !floorEbayExcluded(s.verification)) : null;
  const sale = picked && (!auto.sale || picked.price >= auto.sale.price) ? picked : auto.sale;
  const gs = floorGsFor(cur); // confirmed out-of-stock listings cannot set a minimum
  const checks = [];
  const specificRule = floorPricingRule(cur.product?.['product-name'], cur.product?.['console-name']);
  if (specificRule) checks.push(`Specific pricing rule: ${specificRule.phrase}${specificRule.system ? ` on ${specificRule.system}` : ''}. General 3× PriceCharting, isolated-high-sale and median-group exclusions do not apply; listing identity, condition, location and sale verification checks still apply`);
  if (cur.directEbay?.result) {
    const search = cur.directEbay.result;
    checks.push(search.state === 'ready' ? `Direct eBay search read ${search.sales.length} sold-result cards. ${search.reason || 'Visible sold dates and non-struck prices required.'} Direct sale totals include known shipping once; item/shipping amounts are shown in each row. Shipping marked unknown is not assumed free. Matching used copies, including loose games, can support CIB pricing.` : search.reason);
  }
  if (floorGsOutOfStock(cur)) checks.push('GameStop is confirmed out of stock online; its price is reference-only and does not set a minimum');
  const oldRetained = sales.filter(s => s.ageInfo?.retained);
  const oldExcluded = sales.filter(s => s.ageInfo && !s.ageInfo.retained);
  if (oldRetained.length) checks.push(`${oldRetained.length} older sale${oldRetained.length === 1 ? '' : 's'} retained as slow-selling evidence: fewer than ${FLOOR_RECENT_SALE_MIN} valid matching sales found within six months. Review the age before labeling`);
  const historical = sales.filter(s => s.historicalInfo?.retained);
  if (historical.length) checks.push(`${historical.length} historical PriceCharting sale${historical.length === 1 ? '' : 's'} retained as unverified evidence. Automatic checks open eligible historical listings too; an Ended result is excluded at any age. Unreadable archives are checked once and remain subject to the slow-seller exception. Amber dates mark unverified history. Identity, condition, location, accepted-offer and price-outlier exclusions still apply`);
  if (oldExcluded.length) checks.push(`${oldExcluded.length} sales older than six months excluded${oldExcluded.some(s => s.ageInfo.pending) ? '; recent-sales search incomplete, so slow-selling status is not established' : ''}`);
  if (sales.some(s => s.exclusion === 'Seller outside North America')) checks.push('Sales explicitly located outside North America are excluded. Canadian and other North American sales still include shipping; shipping cost alone never establishes location');
  if (sale?.directEbay && floorSaleLocation(sale) === 'unknown') checks.push('Selected direct eBay sale has no confirmed seller country; review its location. Shipping cost alone does not prove overseas origin');
  if (cur.gamestopStock?.mismatch || cur.gamestopStock?.title && (floorListingMismatch(cur.gamestopStock.title, cur.product) || floorGameMediaMismatch(cur.gamestopStock.title,cur.product))) checks.push('GameStop listing does not match this product or variant; its displayed price does not set a minimum');
  checks.push(...(cur.salesNotes || []));
  checks.push(...(cur.amazon?.matchNotes || []));
  if (cur.ebayChecks?.unavailable) checks.push('Optional eBay check unavailable. Check the helper status above and retry the listing.');
  if (sales.some(s => s.verification?.state === 'multi-sold')) checks.push('Multi-quantity eBay evidence included for review: Sold search price matches the original item price and visible units-sold count. Individual transaction prices are not confirmed.');
  if (sales.some(s => s.verification?.state === 'photo-deferred')) checks.push('AI photo checks blocked by API billing. Using previously confirmed sales or the normal market fallback.');
  if (sales.some(s => s.verification?.state === 'photo-unclear')) checks.push('Price-raising sale excluded after a second photo check could not confirm the pictured edition.');
  if (sales.some(s => s.verification?.skipped)) checks.push('Unreadable eBay listings were skipped from automatic pricing and need manual review; they are not confirmed sold or ended');
  if (sales.some(s => s.verification?.state === 'unknown' && !s.verification.skipped)) checks.push('An eBay listing could not be verified. It remains PriceCharting evidence, not a verified sale; review manually');
  for (const state of ['ended', 'offer', 'price', 'mismatch', 'location']) {
    const count = sales.filter(s => s.verification?.state === state).length;
    if (count) checks.push(`${count} eBay listing${count === 1 ? '' : 's'} excluded: ${FLOOR_EBAY_LABELS[state]}`);
  }
  const mismatches = sales.filter(s => s.mismatch && !s.unrelatedSuggestion);
  if (mismatches.length) checks.push(`${mismatches.length} eBay listing${mismatches.length === 1 ? '' : 's'} excluded from automatic pricing for title/variant mismatch or other listing issues. Review the marked rows`);
  if (picked?.mismatch) checks.push(`Manually included listing: ${picked.mismatch}`);
  const amazonMismatch = floorAmazonMismatch(cur);
  if (amazonMismatch) checks.push(`Amazon excluded from pricing: ${amazonMismatch}. Review the linked listing`);
  if (sales.some(s => s.repeatedHigh)) checks.push('Repeated high listings count as one source. Matching title and price, title and detailed location, or price and detailed location cannot independently lift the PriceCharting cutoff.');
  for (const s of sales.filter(s => s.pcSupport)) {
    checks.push(`${money(s.price)} above PriceCharting — corroborated by eBay · ${floorHighSupportLabel(s)}`);
  }
  for (const s of sales.filter((s) => s.outlier)) {
    const comparison = s.outlier.pcMarket
      ? `above ${FLOOR_SALE_PC_LIMIT_RATIO}× PriceCharting ${GAME_CONDITIONS[cur.condition]} ${money(s.outlier.pcMarket)} (including $2 buffer: ${money(s.outlier.pcLimit)})`
      : s.outlier.groupCount
      ? `group of ${s.outlier.groupCount} high sales; eligible-sales median ${money(s.outlier.median)}, next sale below group ${money(s.outlier.nextPrice)}`
      : `next comparable sale ${money(s.outlier.nextPrice)}`;
    checks.push(`${picked?.i === s.i ? 'Manually included' : 'Excluded from automatic pricing'} possible high sale outlier ${money(s.price)}: ${comparison}${s.outlier.lowerCount != null ? `, with ${s.outlier.lowerCount} lower sales` : ''}. Verify the sale, condition and whether the price is representative before including it`);
  }
  if (cur.pick == null) {
    if (cur.sales && auto.count && auto.count < FLOOR_FEW_SALES) checks.push(`Only ${auto.count} recent sale${auto.count === 1 ? '' : 's'} to go by`);
    const newest = sales.reduce((d, s) => (s.date > d ? s.date : d), '');
    const cutoff = floorSaleAgeWindow().cutoff;
    if (newest && newest < cutoff) checks.push(`Newest sale is from ${newest}`);
  }
  if (cur.typed != null) return { basis: cur.typed, from: 'typed', sale, checks: [] };
  if (floorGs(cur.product) && cur.gamestopStock?.state === 'loading') return { basis: null, sale, checks, waiting: true };
  // Never publish a fallback while the primary sold evidence or required checks are still loading.
  if (cur.fullLoading || cur.salesLoading || cur.directEbay?.loading || (!cur.sales && !cur.salesError)) return { basis: null, sale, checks, waiting: true };
  if (cur.fullError) checks.push('Full PriceCharting lookup failed; GameStop may be missing. Retry the search before labeling');
  if (cur.amazon?.error) checks.push(`Amazon check unavailable: ${cur.amazon.error}`);
  const waiting = !!(amazonSet && (!cur.amazon || cur.amazon.loading));
  if (waiting) return { basis: null, sale, checks, waiting };
  const renewedReferenceOnly = floorRenewedReferenceOnly(cur);
  const amz = cur.amazon?.error || renewedReferenceOnly ? null : floorAmazonLowest(cur);
  if (floorAmazonNewOnlyReference(cur)) checks.push('Amazon has only a New offer for this pre-owned item; reference only. Use eligible sales and PriceCharting fallback with applicable GameStop and specific pricing rules.');
  if (renewedReferenceOnly) checks.push(`Amazon Renewed ${money(floorAmazonLowest(cur))} is above 2× PriceCharting ${GAME_CONDITIONS[cur.condition]} ${money(Number(cur.product[PC_FIELDS.market[cur.condition]]))} plus the $2 buffer; reference only. Eligible sales, GameStop and specific premiums still apply`);
  const game = !floorToyFamily(cur.product) && !floorIsHardware(cur.product);
  const expensiveGameBasis = game && !!sale && Math.max(sale.price, amz || 0) > FLOOR_EXPENSIVE_GAME + FLOOR_PRICE_CUTOFF_BUFFER;
  const reference = Math.max(sale?.price ?? 0, gs || 0);
  const aboveMarket = floorAmazonAboveMarket(amz, reference);
  const amazonOutlier = game && !expensiveGameBasis && aboveMarket;
  const eligibleAmazon = expensiveGameBasis || amazonOutlier ? null : amz;
  const renewedReference = !!(eligibleAmazon && cur.amazon.renewedFallback);
  const toyGroup = floorToyGroup(cur);
  // A verified, priced Amazon match switches figures to the usual three-source
  // baseline. Without one, retain their common-average / uncommon-sale rules.
  if (['review', 'common', 'uncommon', 'rare'].includes(toyGroup) && !amz) {
    if (toyGroup === 'review') return { basis: null, sale, checks, need: 'Choose Common or Uncommon for this figure; choose Rare variant for a special Skylander with the $20 minimum.' };
    if (toyGroup === 'common') {
      const basis = Number(cur.product[PC_FIELDS.market[cur.condition]]);
      return basis > 0 ? { basis, from: 'toyaverage', sale: null, checks, toyGroup }
        : { basis: null, sale: null, checks, need: 'No PriceCharting market price for this condition. Check the product and type a price.' };
    }
    if (sale) return { basis: sale.price, from: 'sale', sale, checks, toyGroup };
    return { basis: null, sale: null, checks, need: 'No usable sold evidence for this figure and condition. Review the listings or type a price.' };
  }
  if (amz && ['review', 'common', 'uncommon', 'rare'].includes(toyGroup)) {
    checks.push('Verified Amazon offer found: using the highest of the highest eligible eBay sale, lowest matching Amazon offer, and GameStop; figure premiums, minimums and rounding still apply');
  }
  // A loose rhythm-game bundle (the disc plus its instruments, no box): PriceCharting sometimes files mostly
  // disc-only copies under a bundle's Loose sales, and filtering them still leaves untitled disc sales (World Tour
  // [Band Kit], Oct 2026: 27 of 30 were "game only"; the other 3 sold for $7, $0.99 and $0.07). When what's left
  // looks like discs (looseBundleUnreliable), no automatic price: staff click a sale with the instruments, or
  // type one. Other bundles' loose sales are real (Guitar Hero Live [Bundle], Wii U: $25–$59, game + guitar).
  if (cur.pick == null && cur.condition === 'loose' && rhythmKind(cur.product['product-name']) === 'bundle' && looseBundleUnreliable(cur)) {
    return { basis: null, sale: null, checks: [], need: 'Loose bundle: PriceCharting\'s loose sales for instrument bundles are mostly the disc alone, so there\'s no automatic price. Click a sale that includes the instruments, or type a price (the eBay sold link shows real ones).' };
  }
  // For a rhythm-game disc, Amazon offers above the bundle cap are likely the bundle sold under the disc's barcode.
  const rhythmCap = rhythmDiscSaleCap(cur);
  // PriceCharting's condition-specific market price is the last fallback, never a competing maximum.
  const pcRaw = Number(cur.product[PC_FIELDS.market[cur.condition]]) || null;
  const pc = pcRaw && pcRaw <= rhythmCap ? pcRaw : null;
  if (expensiveGameBasis) {
    checks.push('High-value game: eligible sold evidence or the lowest verified Amazon offer is above $502 ($500 plus the $2 buffer). Amazon is reference-only; GameStop minimum, specific adjustments and final rounding still apply');
  } else if (amazonOutlier) {
    const comparison = 'the highest eligible eBay or GameStop price';
    checks.push(`Amazon outlier ${money(amz)} is reference only. It exceeds ${FLOOR_AMAZON_OUTLIER}× ${comparison} (${money(reference)}) plus $2.`);
  } else if (aboveMarket) {
    checks.push(`Amazon's lowest offer (${money(amz)}) is more than ${FLOOR_AMAZON_OUTLIER}× eBay/GameStop plus the $2 buffer; verify the match and asking price`);
  } else if (sale && amz && Math.abs(amz - reference) > FLOOR_STEP) {
    checks.push(`Amazon's lowest offer is ${money(amz)}; compare it with the sold evidence before labeling`);
  }
  if (!sale) checks.push('No usable eBay sold evidence for this condition; fallback price — verify before labeling');
  if (renewedReference) checks.push('Renewed reference: compare the lowest verified Amazon Renewed offer with the highest eligible eBay sale and applicable GameStop price; use the highest. Specific premiums, deductions and rounding still apply');
  const options = [[sale?.price, 'sale'], [eligibleAmazon, 'amazon'], [gs, 'gamestop']].filter(([v]) => v > 0);
  // For ordinary low-price games, a nearby matching Amazon offer is the more
  // useful shelf reference. Keep the sale as evidence, not as a floor that
  // would immediately undo this preference during rounding.
  if (sale && sale.price <= 8000 && eligibleAmazon > 0 && amz < sale.price && sale.price - amz <= 200
    && !(gs > amz) && !specificRule && cur.pick == null && !cur.manualMissing
    && !floorIsHardware(cur.product) && !floorToyFamily(cur.product)
    && autoShitboxReason({ name: cur.product['product-name'], genre: cur.product.genre }) !== 'sports game') {
    checks.push(`Matching Amazon offer ${money(amz)} is within $2 below the highest eligible sale ${money(sale.price)}; using Amazon for this game through $80`);
    return { basis: amz, from: 'amazon', sale, checks, waiting, referenceMin: amz,
      renewedReference, renewedReferenceOnly, expensiveGameBasis, nearbyAmazon: true };
  }
  const referenceMin = options.length ? Math.max(...options.map(([v]) => v)) : null;
  if (!options.length && pc > 0) options.push([pc, 'pricecharting']);
  if (options.length) {
    const [basis, from] = options.reduce((a, b) => (b[0] > a[0] ? b : a));
    // A high unchecked sale can keep Amazon eligible. If it fails, the
    // strongest confirmed comparison (or a remaining low sale) may exclude Amazon.
    let amazonNeedsSaleCheck = false;
    if (game && from === 'amazon' && sale && !['sold', 'multi-sold'].includes(sale.verification?.state)) {
      const peers = sales.filter(s => !s.odd && !s.outlier);
      const confirmed = peers.find(s => ['sold', 'multi-sold'].includes(s.verification?.state));
      const stable = Math.max(gs || 0, confirmed?.price || 0);
      amazonNeedsSaleCheck = floorAmazonAboveMarket(amz, stable || peers.at(-1)?.price);
    }
    // A small sample cannot exclude a sale under the four-sale rule. Flag a
    // large gap for staff without changing the basis or counting excluded rows.
    let highSaleWarning = '';
    if (from === 'sale' && game && !specificRule && cur.pick == null && pc > 0
        && auto.count < FLOOR_SALE_OUTLIER_MIN && cur.condition !== 'new') {
      const peer = sales.find(s => !s.odd && !s.outlier && s !== sale);
      const comparison = Math.max(pc, peer?.price || 0, gs || 0, eligibleAmazon || 0);
      if (basis > Math.max(comparison * FLOOR_SALE_OUTLIER_RATIO, comparison + FLOOR_SALE_OUTLIER_GAP) + FLOOR_PRICE_CUTOFF_BUFFER) {
        highSaleWarning = `Check the ${money(basis)} sale before labeling. Only ${auto.count} eligible sale${auto.count === 1 ? '' : 's'}. The highest other comparison is ${money(comparison)}.`;
        checks.push(highSaleWarning);
      }
    }
    return { basis, from, sale, checks, waiting, referenceMin, renewedReference, renewedReferenceOnly, highSaleWarning,
      expensiveGameBasis, amazonOutlier, amazonNeedsSaleCheck };
  }
  if (waiting) return { basis: null, sale, checks, waiting };
  return { basis: null, sale, checks, need: 'No usable sold evidence or fallback price. Check the links and type a price.' };
}

// Consoles, controllers and other hardware can be floor priced too, but the game rules (the $5 shitbox
// floor, the missing-manual deduction) don't apply to them.
// A software title can contain "system". Only discount that single
// cue with positive game metadata and no named hardware or bundle.
function floorCatalogCategory(p) {
  const name = p['product-name'] || '', genre = p.genre || '';
  if (/(?:^system\s+[a-z]|\b(?:in|of|against|within) (?:the )?system\b)/i.test(name) && /^(?:action(?: & adventure)?|adventure|shooter|rpg|role[ -]playing|simulation|strategy|puzzle|platformer|fighting|racing|sports|horror)$/i.test(genre)
    && !/\b(?:console|handheld|bundle|hardware|model|unit|replacement|refurbished|computer|arcade machine|only|stand|case|shell)\b|\d\s*(?:gb|tb)\b/i.test(name)
    && !FLOOR_PLATFORMS.some(re => re.test(norm(name)))) {
    return guessCategory(name.replace(/\bsystem\b/gi,' '), genre);
  }
  return guessCategory(name, genre);
}
const floorIsHardware = (p) => !isGameCat(floorCatalogCategory(p)) || /^(systems?|consoles?|accessor)/i.test(p.genre || '');

// A rolling three-calendar-year window for the selected release/edition, not the
// franchise's original release. Missing metadata never becomes a guessed MSRP.
function floorRecentSwitch(cur, now = Date.now()) {
  const p = cur.product || {};
  if (!['loose', 'cib'].includes(cur.condition) || !/^nintendo switch(?: 2)?$/i.test(p['console-name'] || '')
    || floorIsHardware(p) || floorToyFamily(p)) return null;
  if (cur.fullLoading) return { waiting: true };
  const release = p['release-date'];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(release || '') || !Number.isFinite(Date.parse(release))
    || new Date(release).toISOString().slice(0, 10) !== release)
    return { need: 'Release date is missing or invalid; the recent Nintendo MSRP rule could not be confirmed.' };
  const today = new Date(now).toISOString().slice(0, 10), date = new Date(today);
  const year = date.getUTCFullYear() - 3, month = date.getUTCMonth();
  const cutoff = new Date(Date.UTC(year, month, Math.min(date.getUTCDate(), new Date(Date.UTC(year, month + 1, 0)).getUTCDate()))).toISOString().slice(0, 10);
  if (release > today) return { need: 'Release date is in the future; the recent Nintendo MSRP rule could not be confirmed.' };
  return release >= cutoff ? { release } : null;
}
function floorSwitchPublisher(cur) {
  const candidates = cur.amazon?.publisherCandidates || [];
  const states = new Set();
  for (const c of candidates) {
    if (!/^[A-Z0-9]{10}$/.test(c.asin || '') || !['amazon-publisher', 'amazon-manufacturer'].includes(c.publisherSource)
      || !Array.isArray(c.publishers) || AMAZON_RENEWED_RE.test(c.title || '')
      || floorAmazonCandidateMismatch({ ...c, newReference: true }, cur.product, cur.condition, true)) continue;
    for (const value of c.publishers) {
      if (typeof value !== 'string') continue;
      const name = value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
      if (!name || /^(?:unknown|not specified|not available|generic|video games|n a|nintendo switch(?: 2)?)$/.test(name)) continue;
      states.add(/^nintendo(?: of america)?(?: inc| incorporated| co ltd| ltd)?$/.test(name) ? 'nintendo' : 'other');
    }
  }
  return states.size === 1 ? [...states][0] : 'unknown';
}
function floorLooseSwitch(cur) {
  const p = cur.product || {};
  return cur.condition === 'loose' && /^nintendo switch(?: 2)?$/i.test(p['console-name'] || '')
    && !floorIsHardware(p) && !floorToyFamily(p);
}
function floorSwitchGsBasis(cur) {
  if (!floorLooseSwitch(cur) || cur.typed != null) return null;
  const checks = ['Loose Switch games with matching GameStop pre-owned stock: use GameStop for Nintendo-published games; subtract $5 for other publishers, then apply normal shelf rounding. No additional premiums or deductions.'];
  const pending = { basis: null, from: 'switchgs', checks };
  if (cur.fullLoading || cur.gamestopStock?.state === 'loading'
    || !cur.gamestopStock && (cur.gamestopUrl || !cur.sales && !cur.salesError)) return { ...pending, waiting: true };
  const gs = floorGsFor(cur);
  const stock = cur.gamestopStock;
  if (!(gs > 0) || stock?.state !== 'in' || !stock.title || stock.mismatch
    || floorListingMismatch(stock.title, cur.product)) return null;
  const a = cur.amazon;
  if (a?.loading || amazonSet && !a) return { ...pending, waiting: true };
  const publisher = !a || a.error || a.incomplete || amazonSandbox ? 'unknown' : floorSwitchPublisher(cur);
  if (publisher === 'unknown') return { ...pending, need: 'Confirm whether Nintendo published this game. Publisher details are missing or conflicting; match GameStop for first-party or subtract $5 for third-party, then type the price.' };
  const discount = publisher === 'nintendo' ? 0 : 500;
  if (gs <= discount) return { ...pending, need: 'GameStop minus $5 would be zero or negative. Review this loose Switch game and type a price.' };
  checks.push(`${publisher === 'nintendo' ? 'Nintendo' : 'Third-party publisher'} confirmed by matching Amazon publisher/manufacturer metadata. GameStop pre-owned ${money(gs)}${discount ? ' minus $5' : ''}.`);
  return { basis: gs - discount, from: 'switchgs', gamestopPrice: gs, switchPublisher: publisher, switchDiscount: discount, checks };
}
function floorSwitchMsrpBasis(cur) {
  const status = floorSwitchMsrpStatus(cur);
  return status?.need ? null : status;
}
// Uncertain catalog metadata is a review note, never a manual-entry gate.
function floorSwitchMsrpStatus(cur) {
  if (cur.typed != null) return null; // Deliberate staff overrides remain explicit.
  const recent = floorRecentSwitch(cur);
  if (!recent) return null;
  const checks = ['Nintendo-published pre-owned Switch / Switch 2 games released within 3 years: MSRP minus $5, then normal shelf rounding. No additional premiums, market floors or manual-missing deduction.'];
  const pending = { basis: null, from: 'msrp', checks };
  if (recent.waiting) return { ...pending, waiting: true };
  const a = cur.amazon;
  if (a && !a.loading && !a.error && !a.incomplete && !amazonSandbox && floorSwitchPublisher(cur) === 'other') return null;
  if (recent.need) return { ...pending, need: recent.need };
  if (a?.loading || amazonSet && !a) return { ...pending, waiting: true };
  if (!a || a.error || a.incomplete || amazonSandbox) return { ...pending,
    need: 'Publisher/MSRP check unavailable.' };
  const publisher = floorSwitchPublisher(cur);
  if (publisher === 'other') return null;
  if (publisher !== 'nintendo') return { ...pending,
    need: 'Publisher details are missing or conflicting.' };
  checks.push('Nintendo confirmed by publisher/manufacturer metadata on matching Amazon game listings; console branding and character names are not publisher evidence.');
  const candidates = (a.msrpCandidates || []).filter(c => /^[A-Z0-9]{10}$/.test(c.asin || '')
    && c.msrpSource === 'amazon-list-price' && Number.isSafeInteger(c.msrp) && c.msrp > 500
    && !AMAZON_RENEWED_RE.test(c.title || '')
    && !floorAmazonCandidateMismatch({ ...c, newReference: true }, cur.product, cur.condition, true));
  const prices = [...new Set(candidates.map(c => c.msrp))];
  if (prices.length !== 1) return { ...pending, need: prices.length
    ? 'Matching listings disagree on MSRP.'
    : 'No verified MSRP returned for this edition; seller asking prices are not MSRP.' };
  const msrp = prices[0], source = candidates[0];
  checks.push(`MSRP ${money(msrp)} from Amazon’s manufacturer ListPrice for ${source.asin}; release ${recent.release}.`);
  return { basis: msrp - 500, from: 'msrp', msrp, msrpUrl: `https://www.amazon.com/dp/${source.asin}`, checks };
}

// The shelf price for a game being priced (or re-checked): { b: floorBasis, r: floorPrice, shitbox, premium, hw }.
const floorNeedsCibFloor = cur => cur.condition === 'new' && cur.typed == null
  && !floorToyFamily(cur.product) && !floorIsHardware(cur.product);

// Same product/edition, evaluated independently as complete CIB. Never let a
// New sale, manual deduction, picked sale or typed override leak into this floor.
function floorCibCur(cur) {
  const saved = cur.cibComparison || {};
  const amazon = cur.amazon?.cibComparison || (cur.amazon?.loading ? cur.amazon
    : saved.amazon && !saved.amazon.loading ? saved.amazon : (cur.amazon ? { error: 'CIB Amazon comparison unavailable.' } : null));
  // The scan owns the selected-page snapshot. The CIB copy must never
  // shadow a completed read with its earlier loading placeholder.
  return { ...cur, ...saved, quickSales: cur.quickSales, marketWindow: cur.marketWindow, product: cur.product, condition: 'cib', manualMissing: false,
    pick: null, typed: null, cibComparison: null, amazon,
    aiReviews: cur.aiReviews, researchRequested: cur.researchRequested,
    sales: cur.sales, salesError: cur.salesError, salesLoading: cur.salesLoading, fullLoading: cur.fullLoading,
    gamestopStock: cur.gamestopStock,
    standardGame: cur.standardGame ? { ...cur.standardGame, ebayChecks: saved.standardGame?.ebayChecks } : null,
    directEbay: saved.directEbay, ebayChecks: saved.ebayChecks, ebayRun: saved.ebayRun, targetedEbay: saved.targetedEbay };
}

function floorResult(cur, display = null) {
  const result = floorConditionResult(cur, display);
  if (!floorNeedsCibFloor(cur) || result.b.need) return result;
  const cibCur = floorCibCur(cur), cib = floorConditionResult(cibCur);
  const b = { ...result.b, checks: [...result.b.checks], cibReference: {
    price: cib.r?.price || null, ...(cib.b.quick ? { quickPricing: true } : {})
  } };
  if (cib.b.waiting || cib.b.ebayChecking) {
    return { ...result, b: { ...b, waiting: true, cibWaiting: true }, r: null };
  }
  const review = !!(cib.b.need || cib.b.ebayReview || cib.b.aiUnavailable || floorCibEbayFailure(cur) || !cib.b.quick && [cibCur.amazon, cibCur.amazon?.standard].some(a => a?.error || a?.incomplete));
  if (review) {
    b.cibReview = true;
    b.checks.push('CIB comparison needs review.', ...cib.b.checks.filter(Boolean).map(note => `CIB: ${note}`));
  }
  if (!result.r || !(cib.r?.price > result.r.price)) return { ...result, b };
  b.checks.push(`New price held at the complete CIB recommendation: ${money(cib.r.price)}. Each condition keeps its own pricing rules; no second premium or rounding.`);
  return { ...result, b, r: { ...result.r, price: cib.r.price, cibFloor: cib.r.price, beforeCibFloor: result.r.price } };
}

function floorAiGame(cur) {
  return floorAiSet && cur.quickPricingEnabled && cur.typed == null && cur.pick == null
    && !floorToyFamily(cur.product) && !floorIsHardware(cur.product);
}

// Title and photo decisions belong to this release and grade. Store rules set the price.
function floorAiScope(cur, quick) {
  return JSON.stringify([cur.product.id, cur.product['product-name'], cur.product['console-name'], cur.condition, quick]);
}
function floorAiListingKey(row, amazon = false) {
  return JSON.stringify([amazon ? 'Amazon' : 'Sale', amazon ? row.asin : floorSaleKey(row), row.title]);
}
function floorAiMismatch(cur, row, quick, amazon = false) {
  if (!cur.aiReviews || !floorAiGame(cur)) return null;
  return cur.aiReviews[floorAiScope(cur, quick)]?.excluded?.[floorAiListingKey(row, amazon)] || null;
}
const FLOOR_AI_AMBIGUOUS = new Set([
  FLOOR_ABBREVIATION_REVIEW,
  'Listing does not confirm the selected game or product', 'Different game or unconfirmed title words',
  'Different game or unconfirmed title prefix', 'Different game, sequel, or unconfirmed title extension',
  'Different named edition', 'Listing does not confirm the selected edition',
]);
// A quoted platform or CIB label is not identity evidence. Keep real
// acronyms and numeric titles available for exact-release review.
function floorAiIdentityQuote(quote, product) {
  const words = floorTitleWords(floorIdentityPlatformTitle(quote.replace(/\bc\.i\.b\.?/gi, 'CIB')));
  return words.length > 0 && (words.join(' ') === floorTitleWords(product['product-name']).join(' ')
    || words.some(w => !FLOOR_TITLE_DETAILS.test(w) && !/^\d+$/.test(w)));
}
// A matching platform and a seller-entered year alone do not establish
// another edition. Only disregard this one AI objection to an otherwise
// eligible sale. Preserve annual titles, real edition evidence and all other checks.
function floorAiCatalogYearOnly(product, listing, reason, quote) {
  if (listing.source !== 'Sale' || reason !== 'Different edition'
    || /\b(?:19\d\d|20\d\d|\d{2}|2k\d{1,2})\b/i.test(product['product-name'])) return false;
  const systems = [floorGamePlatform(product), norm(floorEbaySystem(product))];
  for (const [label, platform, year] of listing.title.matchAll(/\(([^(),]+),\s*((?:19|20)\d{2})\s*\)/g)) {
    if (!quote.includes(year) || !label.includes(quote.trim())) continue;
    const system = norm(platform).replace(/^(?:sony|microsoft) /, '');
    if (systems.includes(system)) return true;
  }
  return false;
}
// "Original box" describes the packaging of many complete games. The AI
// quote alone cannot exclude a boxed game when the title also names media.
// Do not use this to establish loose or sealed condition, or restore a sale.
function floorAiIncludedPackaging(condition, listing, reason, quote) {
  if (condition !== 'cib' || listing.source !== 'Sale' || reason !== 'Accessory or packaging only'
    || !/^(?:(?:video )?game )?(?:(?:in|with|w) )?original (?:box|case|packaging)$/.test(norm(quote))) return false;
  const title = norm(listing.title);
  if (/\b(?:only|empty|no|not|missing|without|w o|replacement|repro(?:duction)?|display|artwork|cover art|protector|shell)\b/.test(title)) return false;
  return /\b(?:game|dis[ck]|cartridge|cart|umd) (?:(?:with|in|and|w|includes) )?(?:the )?original (?:box|case|packaging)\b/.test(title)
    || /\b(?:cib|complete in box|(?:game|dis[ck]|cartridge|cart|umd) included)\b/.test(title);
}
function floorAiTitleMatch(cur, sale, quick, reason) {
  if (!cur.aiReviews || !FLOOR_AI_AMBIGUOUS.has(reason) || !floorAiGame(cur)) return null;
  const photo = floorTitlePhoto(cur, sale, quick);
  if (photo?.confirmed && photo.reason === reason) return photo.detail;
  const match = cur.aiReviews[floorAiScope(cur, quick)]?.restored?.[floorAiListingKey(sale)];
  return match?.reason === reason && !floorReviewBlocked(cur,sale,quick) ? match.quote : null;
}
// A seller can insert the installment number between the series and subtitle.
// Identify that pattern for review; only a confirmed alias may restore the sale.
function floorNumberedSubtitle(title, product) {
  // Do not erase quantities or model numbers as a game's installment.
  if (product && floorIsHardware(product)) return null;
  const core = floorTitleWords(floorVariantName(product));
  if (core.length < 2 || core.some(word => /^\d+$/.test(word))) return null;
  for (const token of String(title || '').matchAll(/\b(?:[1-9]|1\d|[ivx]{1,5}|two|three|four|five|six|seven|eight|nine|ten)\b/gi)) {
    const number = floorTitleWords(token[0])[0];
    if (!/^\d+$/.test(number)) continue;
    const start = token.index, end = start + token[0].length;
    const before = floorTitleWords(title.slice(0, start)), after = floorTitleWords(title.slice(end));
    for (let split = 1; split < core.length && split <= before.length; split++) {
      if (core.slice(0, split).every((word, i) => word === before[before.length - split + i])
        && core.slice(split).every((word, i) => word === after[i]))
        return { start, end, phrase: [...core.slice(0, split), number, ...core.slice(split)].join(' ') };
    }
  }
  return null;
}
// New can be raised by a separate CIB recommendation. Check both grades
// in parallel using the same per-scan, per-grade decisions as a condition switch.
function runFloorTitleChecks(cur) {
  const own = runFloorAi(cur);
  if (!floorNeedsCibFloor(cur) || !floorAiSet || !cur.quickPricingEnabled) return own;
  cur.aiReviews ||= {};
  const other = runFloorAi(floorCibCur(cur), cur);
  return other ? Promise.all([own, other]) : own;
}
// Check at most one unresolved leader per title pass. The normal matcher
// still enforces platform, region, condition, bundle and sale restrictions.
async function floorCheckTitlePhoto(cur, state, sale, active) {
  const item = floorSaleKey(sale);
  const body = { game:floorReviewGame(cur.product), platform:floorReviewPlatform(cur.product), condition:cur.condition,
    item, title:sale.title, price:sale.itemPrice ?? sale.price, state:'unknown', statusText:'', photos:[],
    titlePhoto:true, checkDescription:true };
  const helper = globalThis.window?.P2WEbayHelper;
  let original;
  if (helper?.checkTargeted) {
    // The helper already bounds navigation and expansion of archived
    // listings. Cutting it off before the reader finishes loses the gallery.
    const signal = state.photoController?.signal;
    try { original = await floorPacedEbayRead(helper, signal, () => active() ? helper.checkTargeted(sale.url, signal) : null); }
    catch (_) { /* The server can still read the original gallery. */ }
  }
  if (!active()) return;
  let sold = false;
  if (original?.id === item) {
    const proof = floorEbayResult({ ...sale, aiTitleMatch:true }, cur.product, original, cur.condition);
    if (floorEbayExcluded(proof) || ['ended','offer'].includes(original.state))
      return { label:'Original listing conflicts with this sale' };
    sold = proof.state === 'sold';
    if (Array.isArray(original.photos)) body.photos = original.photos.slice(0, 3);
  }
  let label = 'Title photo check unavailable';
  for (const retryPhoto of [false, true]) {
    if (!active()) break;
    const timeout = AbortSignal.timeout(16000);
    const signal = state.photoController && typeof AbortSignal.any === 'function'
      ? AbortSignal.any([state.photoController.signal, timeout]) : timeout;
    cur.marketWindow?.activity?.();
    try {
      const review = await api('floor/ai-sale', { method:'POST', body:{ ...body, retryPhoto }, signal });
      if (!active()) return;
      if (review.descriptionConflict) return { label:'Seller description conflicts with this game' };
      const observation = typeof review.observation === 'string' && review.observation.trim();
      if (review.photosRead === true && observation) {
        if (review.photo === 'mismatch') return { label:'Title photo mismatch', detail:observation };
        if (review.photo === 'consistent') {
          return { label:sold ? 'Title confirmed by photos · sold price verified' : 'Title confirmed by photos',
            detail:observation, confirmed:true, sold };
        }
      }
      label = review.photosRead ? 'Photos could not confirm title' : 'No original title photos available';
    } catch (err) {
      const limit = floorAiBudgetError(err);
      if (limit) { state.apiLimit = limit; break; }
      label = 'Title photo check unavailable';
    }
  }
  return { label };
}
function floorTitlePhoto(cur, sale, quick) {
  if (!cur.aiReviews || !floorAiGame(cur)) return null;
  const check = cur.aiReviews[floorAiScope(cur, quick)]?.photos?.[floorAiListingKey(sale)];
  if (check?.confirmed && floorReviewBlocked(cur,sale,quick))return null;
  return check?.price === sale.price && check.date === sale.date ? check : null;
}
// A sale below a retail price can still decide whether Amazon qualifies.
// In particular, a single sale can disqualify a $502+ offer. With no
// GameStop comparison, even a low sale can trigger the 2× exclusion.
function floorResearchMinimum(cur, rows) {
  if (cur.pick != null || floorToyFamily(cur.product) || floorIsHardware(cur.product)
    || rhythmKind(cur.product['product-name']) === 'bundle') return 0;
  const gs = floorGsFor(cur) || 0;
  const amz = cur.amazon?.error || cur.amazon?.loading || floorRenewedReferenceOnly(cur) ? 0 : floorAmazonLowest(cur);
  if (!(amz > gs)) return gs;
  if (amz > FLOOR_EXPENSIVE_GAME + FLOOR_PRICE_CUTOFF_BUFFER) return 0;
  if (gs) return floorAmazonAboveMarket(amz, gs) ? gs : amz;
  if (!rows || rows.some(s => (!s.odd || s.ageInfo || s.historicalInfo || FLOOR_AI_AMBIGUOUS.has(s.mismatch || s.exclusion))
    && floorAmazonAboveMarket(amz, s.price))) return 0;
  return amz;
}
function floorRankedMinimum(cur) {
  if (cur.fullLoading || cur.salesLoading || cur.gamestopStock?.state === 'loading'
    || cur.amazon?.loading || amazonSet && !cur.amazon || floorStandardGame(cur.product)) return 0;
  // Unseen cheap sales can invalidate Amazon without a supporting GameStop
  // price. An Amazon title still subject to review cannot close pagination.
  const minimum = floorResearchMinimum(cur);
  return floorAiGame(cur) && !cur.amazon?.amazonIdentity ? Math.min(minimum, floorGsFor(cur) || 0) : minimum;
}
function runFloorAi(cur, owner = cur) {
  if (!floorAiGame(cur)) return;
  if (floorSwitchGsBasis(cur)?.basis > 0 || floorSwitchMsrpBasis(cur)?.basis > 0) return;
  const quick = floorQuickPricing(cur);
  if (quick ? !cur.quickSales || cur.quickSales.loading : !cur.sales && !cur.salesError) return;
  const reviews = cur.aiReviews ||= {};
  const scope = floorAiScope(cur, quick);
  const state = reviews[scope] ||= { checked: new Set(), excluded: {}, restored: {}, calls: 0 };
  if (state.pending || state.failed || state.calls >= 2) return;
  // Reserve the second pass for the completed marketplace search.
  if (state.calls && (cur.fullLoading || cur.salesLoading || cur.directEbay?.loading || cur.amazon?.loading)) return;
  // Review the original leaders, so applying an exclusion doesn't start a chain of paid calls.
  const raw = { ...cur, aiReviews: null };
  const rows = quick ? floorQuickSales(raw) : floorSales(raw);
  // A standard edition's GameStop floor also protects the variant. Keep
  // its own Amazon comparison separate: a lower sale may disqualify it.
  const standardGs = !quick && cur.standardGame?.product && floorStandardGame(cur.product)
    ? floorGsFor({ ...cur.standardGame, condition:cur.condition }) || 0 : 0;
  const minimum = quick ? 0 : Math.max(floorResearchMinimum(cur, rows), floorAmazonLowest(cur) > standardGs ? 0 : standardGs);
  const items = rows.filter(s => s.price >= minimum && !s.odd && !s.outlier && s.title && !floorLunarContentsReviewed(s, cur.product))
    .slice(0, 14).map(s => ({ key: floorAiListingKey(s), source: 'Sale', title: s.title }));
  const best = rows.find(s => !s.odd && !s.outlier && !state.excluded[floorAiListingKey(s)])?.price || 0;
  const contenders = new Map(rows.filter(s => s.price >= minimum && s.price >= best && s.odd && s.title?.length <= 240 && FLOOR_AI_AMBIGUOUS.has(s.mismatch || s.exclusion))
    .map(s => [floorAiListingKey(s), s.mismatch || s.exclusion]));
  let photoLeader;
  if (contenders.size) {
    // Run the complete eligibility pipeline hypothetically. An identity decision
    // cannot cure an ended sale, a condition mismatch, a price outlier, etc.
    const preview = quick ? floorQuickSales(raw, true) : floorSales(raw, true);
    photoLeader = preview.find(s => !s.odd && !s.outlier
      && s.price > best && contenders.has(floorAiListingKey(s)) && !state.checked.has(floorAiListingKey(s))
      && /^\d{9,15}$/.test(floorSaleKey(s))
      && (!s.directEbay || contenders.get(floorAiListingKey(s)) !== 'Listing does not confirm the selected game or product'));
    const candidates = preview.filter(s => !s.odd && !s.outlier && contenders.has(floorAiListingKey(s))
      && !state.checked.has(floorAiListingKey(s)));
    // A full series and subtitle around an extra number are stronger evidence
    // than one shared franchise word. Keep the same bounded review request.
    const words = floorTitleWords(cur.product['product-name']).filter(w => w.length > 2);
    const ranked = candidates.map(sale => {
      const numbered = floorNumberedSubtitle(sale.title, cur.product)?.phrase;
      const listed = floorTitleWords(sale.title);
      const abbreviated = contenders.get(floorAiListingKey(sale)) === FLOOR_ABBREVIATION_REVIEW;
      return { sale, numbered, rank: numbered || abbreviated ? 2 : Number(words.some(w => listed.includes(w))) };
    }).sort((a, b) => b.rank - a.rank || b.sale.price - a.sale.price);
    for (const { sale, numbered } of ranked.slice(0, 12)) {
      const key = floorAiListingKey(sale);
      items.push({ key, source: 'Sale', title: sale.title, reconsider: contenders.get(key), numbered });
    }
  }
  if (!quick && cur.amazon?.title && !cur.amazon.amazonIdentity && floorAmazonLowest(raw) > Math.max(standardGs, floorGsFor(cur) || 0) && !FLOOR_AMAZON_VERIFIED_EDITIONS[cur.amazon.asin])
    items.push({ key: floorAiListingKey(cur.amazon, true), source: 'Amazon', title: cur.amazon.title });
  const fresh = items.filter(item => !state.checked.has(item.key));
  if (!fresh.length && !photoLeader) return;
  const listings = fresh.map(({ source, title, reconsider, numbered }) => ({ source, title: title.slice(0, 240),
    ...(reconsider ? { reconsider: numbered ? 'Confirm this number is a known alias for this exact release on this platform. If certain, quote the full numbered title.' : reconsider } : {}) }));
  const evidence = { game: floorReviewGame(cur.product), platform: floorReviewPlatform(cur.product), condition: cur.condition, listings };
  state.calls++;
  state.pending = true;
  if (!quick) owner.marketWindow?.activity?.();
  const interactive = floorCur === owner;
  const active = () => owner.aiReviews === reviews && reviews[scope] === state && floorAiGame(cur)
    && floorAiScope(cur, floorQuickPricing(cur)) === scope && (!interactive || floorCur === owner)
    && (owner.condition === evidence.condition || evidence.condition === 'cib' && floorNeedsCibFloor(owner))
    && (quick || !owner.marketWindow?.expired);
  const titles = listings.length ? api('floor/ai-price', { method: 'POST', body: evidence, signal: AbortSignal.timeout(25000) })
    : Promise.resolve({ excluded:[] });
  return titles.then(answer => {
    if (reviews[scope] !== state) return;
    if (!Array.isArray(answer?.excluded)) throw new Error('Invalid listing review');
    if (typeof answer.model === 'string') state.model = answer.model;
    for (const { index, reason, quote } of answer.excluded) {
      if (Number.isInteger(index) && listings[index] && !listings[index].reconsider && typeof quote === 'string' && quote.trim()
        && listings[index].title.includes(quote) && typeof reason === 'string'
        && !floorAiCatalogYearOnly(cur.product, listings[index], reason, quote)
        && !floorAiIncludedPackaging(evidence.condition, listings[index], reason, quote))
        state.excluded[fresh[index].key] = `AI · ${reason} (${quote})`;
    }
    for (const { index, quote } of answer.restored || []) {
      const item = fresh[index];
      if (Number.isInteger(index) && item?.reconsider && typeof quote === 'string' && quote.trim()
        && listings[index].title.includes(quote) && floorAiIdentityQuote(quote, cur.product)
        && quote.includes(floorGameAbbreviation(item.title,cur.product)?.paired || '')
        && (!item.numbered || floorNumberedSubtitle(quote, cur.product)?.phrase === item.numbered))
        state.restored[item.key] = { reason: item.reconsider, quote };
    }
  }).catch(err => { state.failed = true; state.apiLimit = floorAiBudgetError(err); }).then(async () => {
    const needsPhoto = () => active() && (quick || photoLeader.price >= floorResearchMinimum(cur, rows));
    if (photoLeader && needsPhoto() && !state.apiLimit) {
      const key = floorAiListingKey(photoLeader);
      if (!state.restored[key]) {
        state.checkingPhoto = true;
        const controller = state.photoController = typeof AbortController === 'function' ? new AbortController() : null;
        if (interactive) renderFloorPricer();
        const result = await floorCheckTitlePhoto(cur, state, photoLeader, () => needsPhoto() && !controller?.signal.aborted);
        if (controller?.signal.aborted) return;
        if (result && active()) {
          state.photos ||= {};
          state.photos[key] = { ...result, reason:contenders.get(key), price:photoLeader.price, date:photoLeader.date };
        }
      }
    }
    if (photoLeader && !active()) return;
    fresh.forEach(item => {
      if (!photoLeader || item.key !== floorAiListingKey(photoLeader) || needsPhoto()) state.checked.add(item.key);
    });
    if (photoLeader && needsPhoto()) state.checked.add(floorAiListingKey(photoLeader));
  }).finally(() => {
    state.photoController = null;
    state.checkingPhoto = false;
    state.pending = false;
    if (reviews[scope] === state && floorCur === owner && owner.aiReviews === reviews
      && (owner.condition === evidence.condition || evidence.condition === 'cib' && floorNeedsCibFloor(owner))) renderFloorPricer();
  });
}

// Enumerate possible winning amounts, not combinations of listing verdicts.
// Age and sample-based outliers can become eligible again after another exclusion.
function* floorPossibleBases(cur, quick) {
  const rows = quick ? floorQuickSales(cur, true) : floorSales(cur, true);
  const possible = rows.filter(s => !s.outlier?.pcLimit && (!s.odd || s.ageInfo || s.historicalInfo));
  const state = cur.aiReviews?.[floorAiScope(cur, quick)];
  const titleSettled = s => !floorAiGame(cur) || state?.failed || state?.checked.has(floorAiListingKey(s))
    || state?.calls >= 2 && !state.pending;
  const lowest = possible.at(-1)?.price || 0;
  const safeFromOutliers = s => possible.length < FLOOR_SALE_OUTLIER_MIN
    || !quick && floorPricingRule(cur.product['product-name'], cur.product['console-name'])
    || s.price <= Math.max(lowest * FLOOR_SALE_OUTLIER_RATIO, lowest + FLOOR_SALE_OUTLIER_GAP) + FLOOR_PRICE_CUTOFF_BUFFER;
  const current = quick ? floorQuickSales(cur) : floorSales(cur);
  const { cutoff, today } = floorSaleAgeWindow();
  const stable = current.filter(s => !s.odd && !s.outlier && titleSettled(s) && safeFromOutliers(s)
    && (quick || ['sold', 'multi-sold'].includes(s.verification?.state) && s.date >= cutoff && s.date <= today));
  const search = cur.directEbay?.result;
  if (!quick && search?.state === 'ready' && !cur.directEbay.shortSearch && floorAiGame(cur)
    && ((floorSearchTitleWords(cur.product).length > 1 && floorRecentMatchingCount(stable) < FLOOR_RECENT_SALE_MIN)
      || (floorPlayStationSearch(cur.product) && (stable.filter(s => s.directEbay).length < (cur.researchRequested ? 8 : 1) || floorRecentMatchingCount(stable) < FLOOR_RECENT_SALE_MIN)))) {
    yield null; // Further exclusions can trigger discovery of an unseen higher sale.
    return;
  }
  if (!quick && search?.stoppedAtMatch && (search.more || search.sharedCache)
    && !stable.some(s => s.directEbay && (!search.sharedCache || s.id === search.coverageId))) {
    yield null; // Losing the match could open another search page with unseen prices.
    return;
  }
  const floor = stable[0]?.price || 0;
  const winners = [...new Map(possible.filter(s => s.price >= floor).map(s => [s.price, s])).values()];
  if (!floor) winners.unshift(null); // Every sale could fail. Include the actual fallback.
  const sources = [cur];
  if (!quick && cur.amazon?.title && !cur.amazon.amazonIdentity && !FLOOR_AMAZON_VERIFIED_EDITIONS[cur.amazon.asin]
    && floorAiGame(cur) && !state?.checked.has(floorAiListingKey(cur.amazon, true)))
    sources.push({ ...cur, amazon: { found: false } });
  for (const source of sources) for (const winner of winners) {
    const sales = winner ? [{ ...winner, odd: false, outlier: null }] : [];
    yield quick ? floorQuickBasis(source, sales) : floorOwnBasis(source, sales);
  }
}

function floorShelfSettled(cur, b) {
  if (cur.targetedEbay?.running && cur.targetedEbay.checkingHigh) return false;
  if (b.waiting || b.need || !(b.basis > 0)) return false;
  if (['switchgs', 'msrp', 'typed'].includes(b.from)) return true;
  if (floorToyFamily(cur.product) || rhythmKind(cur.product['product-name']) === 'bundle' || cur.pick != null) return false;
  const price = floorConditionPrice(cur, b).r?.price;
  if (!price) return false;
  const standard = b.standardReference?.cur;
  const standardBases = standard ? [...floorPossibleBases(standard, false)] : [];
  for (const own of floorPossibleBases(cur, !!b.quick)) {
    if (!own || own.waiting) return false;
    if (standard) {
      for (const base of standardBases) {
        if (!base || base.waiting || floorConditionPrice(cur, floorCompareStandard(own, base, standard)).r?.price !== price) return false;
      }
    } else if (floorConditionPrice(cur, own).r?.price !== price) return false;
  }
  return true;
}

// A verified offer may coexist with an unreachable listing on another
// ASIN or comparison. Keep the verified evidence and surface the gap.
function floorAmazonIdentityUnavailable(value) {
  return !!(value && (value.identityUnavailable || floorAmazonIdentityUnavailable(value.standard)
    || floorAmazonIdentityUnavailable(value.cibComparison)));
}
function floorAiBasis(cur, b) {
  if (floorAmazonIdentityUnavailable(cur.amazon) && !floorQuickPricing(cur)) b = { ...b, marketIncomplete: true,
    checks: [...b.checks, 'Amazon could not verify every listing. Only verified matches were considered.'] };
  if (cur.marketWindow?.expired && !floorQuickPricing(cur)) b = { ...b, marketIncomplete: true,
    checks: [...b.checks, 'Marketplace checks stalled. Only completed checks were used. You can retry unfinished checks.'] };
  // A failed search is not evidence that the guide is the shelf price.
  if (cur.marketWindow?.expired && !floorQuickPricing(cur) && b.from === 'pricecharting'
    && (cur.directEbay?.timedOut || cur.targetedEbay?.timedOut)) {
    const message = 'No sale confirmed before eBay stopped responding. PriceCharting is a reference only.';
    return { ...b, basis:null, need:message, ownerReview:true, checks:[...b.checks, message] };
  }
  if (!floorAiGame(cur)) {
    if (b.ebayChecking && floorShelfSettled(cur, b))
      return { ...b, ebayChecking: false, checks: [...b.checks, 'Remaining listing checks give the same rounded shelf price.'] };
    return b;
  }
  const quick = floorQuickPricing(cur), state = cur.aiReviews?.[floorAiScope(cur, quick)];
  const checks = [...b.checks];
  if (state?.failed) checks.push(state.apiLimit ? state.apiLimit + '. Earlier title decisions still apply.' : 'AI listing check unavailable. Store pricing rules applied.');
  if (state?.checked.size) checks.push(`${state.model || 'AI'} checked ${state.checked.size} listing titles. Store pricing rules selected the price.`);
  for (const photo of Object.values(state?.photos || {}))
    checks.push(money(photo.price) + ' · ' + photo.label + (photo.detail ? ' · ' + photo.detail : ''));
  if (b.sale?.aiTitleMatch && !b.sale.titlePhoto) checks.push(`AI recovered a comparable originally excluded by title: "${b.sale.title}". Matching evidence: "${b.sale.aiTitleMatch}".`);
  const fixed = b.basis > 0 && (b.from === 'msrp' || b.from === 'switchgs');
  const aiChecking = !fixed && !!state?.pending;
  if (!b.waiting && !state?.checkingPhoto && (b.ebayChecking || aiChecking || cur.targetedEbay?.running) && floorShelfSettled(cur, b))
    return { ...b, ebayChecking: false, checks: [...checks, 'Remaining listing checks give the same rounded shelf price.'] };
  if (b.waiting || b.ebayChecking || aiChecking || (!fixed && !quick && cur.targetedEbay?.running)) {
    return { ...b, waiting: true, basis: null, aiChecking, checkingTitlePhoto:state?.checkingPhoto, checks };
  }
  if (b.need) return { ...b, ownerReview: true, checks: [...checks, b.need] };
  return { ...b, checks, aiReviewed: !!state?.checked.size, aiUnavailable: !!state?.failed };
}

function floorConditionResult(cur, display = null) {
  cur = floorConditionCur(cur);
  const b = floorAiBasis(cur, floorBasis(cur, display));
  if (b.highSaleWarning && b.from === 'sale') b.ebayReview = true;
  return floorConditionPrice(cur, b);
}
function floorConditionPrice(cur, b) {
  const p = cur.product;
  const toy = floorToyFamily(p), toyGroup = floorToyGroup(cur);
  const hw = !!toy || floorIsHardware(p);
  const shitbox = hw ? null : autoShitboxReason({ name: p['product-name'], genre: p.genre });
  const playability = !hw && deadGameMatch(p['product-name'], p['console-name']);
  const handling = deadGamePolicy(playability);
  if (handling?.shelfHold) {
    const note = handling.title + '. ' + handling.instruction;
    return { b: { ...b, need: note, checks: [...b.checks, `${note} ${playability.caveats}`] }, r: null, shitbox, premium: null, hw, toy, toyGroup, playability };
  }
  const typed = b.from === 'typed';
  if (b.from === 'switchgs' || b.from === 'msrp'
    || typed && (floorSwitchGsBasis({ ...cur, typed: null }) || floorSwitchMsrpStatus({ ...cur, typed: null }))) {
    const basis = b.basis;
    const price = basis > 0 ? Math.max(FLOOR_STEP, basis <= 8000 ? floorLowRound(basis) : floorShelfRound(basis)) : null;
    const r = price != null ? { price, full: price, premiumBasis: basis, beforeShelfRound: basis, min: FLOOR_STEP, ded: 0 } : null;
    return { b, r, shitbox: null, premium: null, hw, toy, toyGroup, playability };
  }
  const premium = typed ? null : floorPremium(p['product-name'], p['console-name']);
  const manualMissing = !hw && cur.condition === 'cib' && cur.manualMissing;
  // Owner clarification: specific adjustments outrank the general three-reference baseline,
  // including discounts below it. A 0% premium only exempts a title from a broader premium.
  const specific = !!(premium?.pct || manualMissing);
  const r = toy ? floorToyPrice(b.basis, { family: toy, group: toyGroup, premium }) : floorPrice(b.basis, { shitbox: !!shitbox, manualMissing,
    gs: typed || specific || b.quick ? null : floorGsFor(cur), premium, referenceMin: typed || specific ? null : b.referenceMin,
    sportsAdjustment: !typed && shitbox === 'sports game',
    amazonRounding: b.from === 'amazon' || b.from === 'standard' && b.standardReference?.from === 'amazon' });
  return { b, r, shitbox, premium, hw, toy, toyGroup };
}

// Display-only preview: never use this for Add to list, saved prices or audits.
// Run the same pricing rules against available evidence, including premiums.
function floorEstimate(cur, basis = null, rows = null) {
  if (floorSwitchGsBasis(cur) || floorSwitchMsrpBasis(cur)) return null;
  if (!(basis ?? floorResult(cur).b).waiting || !floorAutoSale(rows ?? floorSales(cur)).sale) return null;
  return floorResult({ ...cur, fullLoading: false, salesLoading: false, directEbay: cur.directEbay ? { ...cur.directEbay, loading: false } : undefined,
    amazon: !cur.amazon || cur.amazon.loading ? { found: false } : cur.amazon,
    gamestopStock: cur.gamestopStock?.state === 'loading' ? { state: 'unknown' } : cur.gamestopStock,
  }).r;
}

function floorStandardHtml(b, currentSales = null) {
  const ref = b.standardReference;
  if (!ref || !(ref.basis > 0)) return '';
  const cur = ref.cur, p = cur.product;
  const sales = currentSales ?? floorSales(cur);
  const rows = sales.filter(s => !s.odd && !s.outlier).slice(0, 8);
  const rejected = sales.filter(s => floorEbayExcluded(s.verification));
  const multiSold = ref.from === 'sale' && ref.sale?.verification?.state === 'multi-sold';
  const unverified = ref.from === 'sale' && !['sold', 'multi-sold'].includes(ref.sale?.verification?.state);
  const status = multiSold ? 'baseline · multi-quantity review' : unverified ? ref.sale?.verification?.state === 'pending' ? 'candidate · checking sale' : 'candidate · unverified' : 'baseline';
  return `<details class="floor-details"><summary>Standard game · ${money(ref.basis)} ${status}${b.from === 'standard' && !unverified ? ' · used' : ''}</summary>
    <p class="muted small-print">${pcLink(p.id, p['product-name'])} · ${esc(GAME_CONDITIONS[cur.condition])} · ${esc(FROM_LABELS[ref.from] || ref.from)}.
    Specific premiums and deductions apply afterward.</p>
    ${unverified ? '<p class="muted small-print">This standard-game sale is not verified. The price may change after checking its original eBay listing; a Sold search result alone is not confirmation.</p>' : ''}
    ${cur.amazon ? `<div class="eyebrow">Standard-game Amazon</div>${floorAmazonReferencesHtml(cur, ref)}${cur.amazon.incomplete || cur.amazon.error || cur.amazon.identityUnavailable ? '<button type="button" class="link" data-floor-act="amazon">Retry Amazon</button>' : ''}` : ''}
    ${cur.gamestopUrl ? `<p class="muted small-print"><a href="${esc(cur.gamestopUrl)}" target="_blank" rel="noopener noreferrer">Standard-game GameStop ${money(floorGs(p))} · ${floorGameStopStock(cur)} ↗</a></p>` : ''}
    ${floorSaleTable(rows, ref, false)}
    ${rejected.length ? `<details><summary>Standard-game sales not verified / excluded (${rejected.length})</summary>${floorSaleTable(rejected, ref, false)}</details>` : ''}
    </details>`;
}

const FLOOR_SALE_GROUPS = { abbreviation: 'Abbreviated titles needing review', game: 'Different game / sequel', variant: 'Edition / figure variant',
  foreign: 'Region / language mismatch', platform: 'Different platform', bundle: 'Bundles / extra items',
  condition: 'Condition / packaging', verification: 'Sale not verified / price unavailable',
  age: 'Older than six months', location: 'Seller outside North America', outlier: 'Possible price outliers', other: 'Other excluded listings' };
function floorSaleGroup(s) {
  if (s.unrelatedSuggestion) return 'suggestions';
  if (s.ageInfo?.pending || s.historicalInfo?.pending) return 'history';
  if (s.ageInfo && !s.ageInfo.retained) return 'age';
  if (s.historicalInfo && !s.historicalInfo.retained) return 'verification';
  if (s.exclusion === 'Seller outside North America' || s.verification?.state === 'location') return 'location';
  const reason = s.mismatch || '';
  if (reason === FLOOR_ABBREVIATION_REVIEW) return 'abbreviation';
  if (/language|region|import/i.test(reason)) return 'foreign';
  if (/platform/i.test(reason)) return 'platform';
  if (/bundle|multiple-game|extra item/i.test(reason)) return 'bundle';
  if (/edition|reprint|variant|character|content pack/i.test(reason)) return 'variant';
  if (/game|sequel|title extension|product/i.test(reason)) return 'game';
  if (/condition|packaging|box|case|manual/i.test(reason)) return 'condition';
  if (!reason && ['service-error','timeout'].includes(s.verification?.state)) return 'interrupted';
  if (floorEbayExcluded(s.verification)) return 'verification';
  return s.outlier ? 'outlier' : 'other';
}
function floorSalesSections(sales, b) {
  const eligible = [], groups = {};
  for (const sale of sales) {
    if (!(sale.odd || sale.outlier) || b.from === 'sale' && b.sale?.i === sale.i) eligible.push(sale);
    else (groups[floorSaleGroup(sale)] ||= []).push(sale);
  }
  return { eligible, groups };
}
function floorSaleDateHtml(s) {
  const label = s.ageInfo?.pending || s.historicalInfo?.pending ? 'Historical · reference only'
    : s.historicalInfo?.retained ? 'Historical · not verified' : s.ageInfo?.retained ? 'Older · slow seller' : '';
  return label ? `<span class="floor-sale-date-old">${esc(s.date)} · ${label}</span>` : esc(s.date || '');
}
// Open the same archived item as the helper, even when the source row
// uses a title slug or tracking parameters. Leave other sources unchanged.
function floorOriginalSaleUrl(url) {
  const id = String(url).match(/^https:\/\/(?:www\.)?ebay\.com\/itm\/(?:[^/?#]+\/)?(\d{9,15})\/?(?:[?#]|$)/i)?.[1];
  return id ? 'https://www.ebay.com/itm/' + id + '?nordt=true&rt=nc' : url;
}
function floorHighSupportLabel(s) {
  if (s.pcMultiUnits) return `Verified sale within 25% of listing with ${s.pcMultiUnits} sold · review`;
  return `${s.pcSupport} verified sales within 25%${s.pcSupport === 2 ? ' · review' : ''}`;
}
function floorHighLimitNote(s, b) {
  if (!s.outlier?.pcLimit || b.quick) return '';
  const low = Math.ceil(s.price * 4 / 5), high = Math.floor(s.price * 5 / 4);
  return `<br><small>Above ${money(s.outlier.pcLimit)} cutoff · no qualifying pair<br>Independent comparison needed: ${money(low)}–${money(high)} delivered</small>`;
}
function floorSaleTable(rows, b, selectable = true) {
  return `<table class="floor-sales"><tbody>${rows.map(s => `<tr${selectable ? ` data-sale="${s.i}"` : ''} class="${['sale', 'pcsale'].includes(b.from) && b.sale?.i === s.i ? 'picked' : ''}${s.odd || s.outlier ? ' odd' : ''}">
    <td class="num">${s.verification?.state === 'offer' ? `<s>${money(s.price)}</s><br><small>Paid price hidden</small>` : money(s.price)}${floorHighLimitNote(s,b)}${s.pcSupport ? `<br><span class="badge info">Above PriceCharting — corroborated by eBay</span><br><small>${esc(floorHighSupportLabel(s))}</small>` : ''}${s.repeatedHigh ? '<br><small>Repeated listing details · counts once</small>' : ''}</td>
    <td>${s.url ? `<a href="${esc(floorOriginalSaleUrl(s.url))}" target="_blank" rel="noopener noreferrer">${esc(s.title || 'Sale')}</a>` : esc(s.title || 'Sale')}${s.odd || s.verification || s.exclusion ? ` <span class="badge info">${esc(s.exclusion || s.mismatch || (s.verification?.state === 'multi-sold' ? `${s.verification.unitsSold} sold · matching search price · review` : FLOOR_EBAY_LABELS[s.verification?.state]) || 'odd listing')}</span>` : ''}${s.titlePhoto ? ' <span class="badge info" title="' + esc(s.titlePhoto.detail || '') + '">' + esc(s.titlePhoto.label) + '</span>' : ''}${s.looseQuote ? ' <span class="badge info" title="' + esc(s.looseQuote) + '">Seller confirms loose</span>' : ''}${s.ageInfo?.retained ? ' <span class="badge info">Older sale · slow-selling evidence</span>' : ''}${s.outlier ? ' <span class="badge warn">Possible high outlier · review</span>' : ''}</td>
    <td class="muted">${floorSaleDateHtml(s)}${s.directEbay ? `<br>Direct eBay · ${esc(s.conditionText)}${s.shipping != null ? `<br>${money(s.itemPrice)} + ${money(s.shipping)} shipping included` : '<br>Shipping unknown · item price only'}` : ''}${s.sellerCountry ? `<br>Located in ${esc(s.sellerCountry)}` : s.directEbay ? '<br>Seller location not returned' : ''}${s.recovered ? `<br><a href="${esc(pcUrl(s.sourcePcId))}" target="_blank" rel="noopener noreferrer">Filed under ${esc(s.sourcePcName)}</a>` : ''}${s.verification?.aiNote ? `<br>${esc(s.verification.aiNote)}` : ''}</td></tr>`).join('')}</tbody></table>`;
}
function floorSalesHtml(cur, sales, b) {
  const { eligible, groups } = floorSalesSections(sales, b);
  const shown = cur.showAll ? eligible : eligible.slice(0, 8);
  const excluded = Object.entries(groups).filter(([key]) => !['suggestions','history','interrupted'].includes(key)).reduce((n, [, rows]) => n + rows.length, 0);
  const open = cur.openSaleGroups || {};
  const attrs = key => `data-sale-group="${key}" data-sale-condition="${cur.condition}"${open[key] ? ' open' : ''}`;
  const referenceGroup = (key, label, note) => groups[key]?.length ? `<details class="floor-details floor-sale-group" ${attrs(key)}><summary>${label} (${groups[key].length})</summary><p class="muted small-print">${note}</p><div data-sale-group-body>${open[key] ? floorSaleTable(groups[key], b) : ''}</div></details>` : '';
  return `${floorLimitedHistoryHtml(cur, sales, b)}${shown.length ? floorSaleTable(shown, b) : '<p class="muted">No eligible sales found. Review the history and excluded listings below.</p>'}
    ${eligible.length > 8 ? `<button type="button" class="link" data-floor-act="all">${cur.showAll ? 'Show fewer eligible sales' : `Show all ${eligible.length} eligible sales`}</button>` : ''}
    ${referenceGroup('interrupted', 'Matching listings awaiting verification', 'eBay checks stopped before these listings could be confirmed. They cannot set the price while unverified.')}
    ${referenceGroup('history', 'Older matching sales · reference only', 'Recent-sales check incomplete. These dates remain visible for review; the slow-seller rule determines whether they can set the automatic price.')}
    ${excluded ? `<details class="floor-details floor-excluded" ${attrs('excluded')}><summary>Excluded listings (${excluded})</summary>
      ${Object.entries(FLOOR_SALE_GROUPS).filter(([key]) => groups[key]?.length).map(([key, label]) => `<details class="floor-details floor-sale-group" ${attrs(key)}><summary>${label} (${groups[key].length})</summary><div data-sale-group-body>${open.excluded && open[key] ? floorSaleTable(groups[key], b) : ''}</div></details>`).join('')}
    </details>` : ''}
    ${referenceGroup('suggestions', 'Unrelated eBay results', 'Titles missing the selected game name. These often come from eBay’s broader suggestions and cannot set the automatic price.')}`;
}
function floorQuickSalesHtml(cur, b) {
  if (!cur.quickSales || cur.quickSales.loading) return '<p class="muted">Loading PriceCharting sales…</p>';
  const sales = floorQuickSales(cur);
  if (!sales.length) return `<p class="muted">${cur.quickSales.error ? esc(cur.quickSales.error) : 'No PriceCharting sales with usable prices for this condition.'}</p>`;
  return `${floorSaleTable(cur.showAll ? sales : sales.slice(0, 8), b, false)}
    ${sales.length > 8 ? `<button type="button" class="link" data-floor-act="all">${cur.showAll ? 'Show fewer PriceCharting sales' : `Show all ${sales.length} PriceCharting sales`}</button>` : ''}`;
}
function floorLimitedHistoryHtml(cur, sales, b) {
  if (!cur.sales || cur.salesLoading) return '';
  const { cutoff, today } = floorSaleAgeWindow();
  const comparable = sales.filter(s => !s.outlier && (!s.odd || s.ageInfo?.pending || s.historicalInfo?.pending)
    && /^\d{4}-\d{2}-\d{2}$/.test(s.date || '') && Number.isFinite(Date.parse(s.date))
    && new Date(s.date).toISOString().slice(0, 10) === s.date && s.date <= today);
  const count = floorRecentMatchingCount(comparable);
  if (count >= FLOOR_RECENT_SALE_MIN) return '';
  const latest = comparable.map(s => s.date).sort().pop();
  const pending = floorHistoryIncomplete(cur);
  return `<p class="muted small-print"><strong>Limited sales history</strong> · ${count} usable matching sale${count === 1 ? '' : 's'} found in six months${latest ? ` · Latest matching sale: <span${latest < cutoff ? ' class="floor-sale-date-old"' : ''}>${esc(latest)}</span>` : ''}${pending ? ' · Search incomplete' : ''}${b.from === 'pricecharting' ? ` · PriceCharting average fallback: ${money(b.basis)}` : ''}. Review before labeling.</p>`;
}
function onFloorSalesToggle(e) {
  const detail = e.target, key = detail.dataset?.saleGroup;
  if (!floorCur || !key || detail.dataset.saleCondition !== floorCur.condition) return;
  const host = $('#floorPricer');
  if (host.contains && !host.contains(detail)) return;
  (floorCur.openSaleGroups ||= {})[key] = detail.open;
  // Hidden groups do not need hundreds of table rows. Populate only on demand.
  const { b } = floorResult(floorCur), { groups } = floorSalesSections(floorSales(floorCur), b);
  const fill = node => {
    const body = node.querySelector('[data-sale-group-body]');
    if (body) body.innerHTML = (['history', 'suggestions', 'interrupted'].includes(node.dataset.saleGroup) || floorCur.openSaleGroups.excluded) && node.open ? floorSaleTable(groups[node.dataset.saleGroup] || [], b) : '';
  };
  if (key === 'excluded') detail.querySelectorAll('[data-sale-group]').forEach(node => {
    if (detail.open) fill(node);
    else { const body = node.querySelector('[data-sale-group-body]'); if (body) body.innerHTML = ''; }
  });
  else fill(detail);
}

let floorRenderTimer = null;
function queueFloorPricerRender(cur, condition) {
  if (floorRenderTimer !== null) clearTimeout(floorRenderTimer);
  floorRenderTimer = setTimeout(() => {
    floorRenderTimer = null;
    if (floorCur === cur && cur.condition === condition) renderFloorPricer();
  }, 0);
}
// Keep this observer out of floorResult. Projections, estimates and read-only
// batch reports must never be logged as staff decisions.
const FLOOR_HISTORY_VERSION = globalThis.document?.currentScript?.src?.split('?v=')[1] || '20261213-history';
const floorRecorded = new WeakMap();
let floorHelperSummary = 'Status unknown';
function floorHistorySale(row) {
  if (!row) return null;
  const key = floorSaleKey(row);
  const v = row.verification;
  const why = row.exclusion || row.mismatch || (row.outlier ? 'Price outlier' : null)
    || (row.ageInfo?.pending || row.historicalInfo?.pending ? 'Older reference only' : null)
    || FLOOR_EBAY_LABELS[v?.state] || (row.odd ? 'Not comparable' : 'PriceCharting reference');
  const evidence = v?.photoMatched ? 'Photo matched' : v?.textSupport === 'seller' ? 'Seller text matched'
    : v?.textSupport === 'sale' ? 'Comparable sale matched' : v?.photoIssue ? 'Photo check · ' + v.photoIssue
    : /photo mismatch/i.test(v?.aiNote) ? 'Photo mismatch'
    : /seller description mismatch/i.test(v?.aiNote) ? 'Seller description mismatch'
    : /unavailable/i.test(v?.aiNote) ? 'Listing AI unavailable' : '';
  return { title: String(row.title || '').slice(0,200), item: /^\d{9,15}$/.test(key) ? key : '',
    date: row.date, price: row.price, shipping: row.shipping, why: [why,evidence].filter(Boolean).join(' · ').slice(0,220) };
}
function floorStandardAmazonDrives(b) {
  return b.from === 'standard' && b.standardReference?.from === 'amazon' && !!b.standardReference.cur;
}
function floorAmazonOutsideBaseline(cur, b) {
  if (b.amazonOutlier) return 'outlier';
  if (floorRenewedReferenceOnly(cur)) return 'Renewed above guide limit';
  if (floorAmazonNewOnlyReference(cur)) return 'New without eligible Used';
  if (b.from === 'standard' ? b.variantHighValue : b.expensiveGameBasis) return 'high-value game';
  return '';
}
function floorHistoryDecision(cur, b, r, sales, incomplete) {
  const p = cur.product;
  const origin = r.cibFloor ? floorCibCur(cur) : cur;
  const comparison = r.cibFloor ? floorConditionResult(origin) : null;
  const basis = comparison?.b || b, quick = !!basis.quick;
  const ref = basis.from === 'standard' ? basis.standardReference : basis;
  const selected = ['sale','pcsale','ebay'].includes(ref?.from) ? ref.sale : null;
  const rows = quick ? floorQuickSales(origin) : ref?.cur ? floorSales(ref.cur) : r.cibFloor ? floorSales(origin) : sales;
  const higher = rows.filter(s => s.price > (selected?.price ?? basis.basis ?? r.price) && !s.unrelatedSuggestion
    && (s.odd || s.outlier || s.exclusion || s.mismatch || s.ageInfo?.pending || s.historicalInfo?.pending));
  const direct = origin.directEbay, target = origin.targetedEbay;
  const aiState = origin.aiReviews?.[floorAiScope(origin, quick)];
  const timeout = !!(r.cibFloor && !b.quick && (cur.marketWindow?.expired || cur.directEbay?.timedOut || cur.targetedEbay?.timedOut))
    || (quick ? !!origin.quickLooseTimedOut : !!(origin.marketWindow?.expired || direct?.timedOut || target?.timedOut));
  const warnings = quick ? [] : floorSearchReviewWarnings(origin).map(w => w.label);
  const amzCur = !quick && (floorStandardAmazonDrives(basis) || !floorAmazonLowest(origin)) && basis.standardReference?.cur && floorAmazonLowest(basis.standardReference.cur)
    ? basis.standardReference.cur : origin;
  const a = quick ? null : amzCur.amazon;
  const outside = a?.found && !a.error && !a.incomplete && !a.loading ? floorAmazonOutsideBaseline(amzCur, amzCur === origin ? basis : basis.standardReference) : '';
  const kind = a?.renewedFallback ? 'renewed' : a?.newLikeNewFallback ? 'used' : a?.newReference || amzCur.condition === 'new' ? 'new' : 'used';
  const refs = a?.references || { [kind]: a };
  function reference(k) {
    const offer = refs[k];
    if (!offer || a?.error) return null;
    const condition = k === 'new' || amzCur.condition === 'new' && offer.newLikeNewFallback ? 'new'
      : amzCur.condition === 'new' ? 'cib' : amzCur.condition;
    return floorAmazonLowest({ ...amzCur, condition, amazon:{ ...offer, displayOnly:false } }, true);
  }
  return {
    id:uid(), version:FLOOR_HISTORY_VERSION, game:p['product-name'], platform:p['console-name'], pcId:String(p.id || ''),
    condition:GAME_CONDITIONS[cur.condition] + (cur.condition === 'cib' && cur.manualMissing ? ' · manual missing' : ''),
    staff:floor.staff, session:floor.name, source:(r.cibFloor ? 'CIB · ' : '') + (FROM_LABELS[basis.from] || basis.from), price:r.price, basis:basis.basis,
    math:floorMath(b,r) + (comparison?.r ? ' · CIB calculation ' + floorMath(basis, comparison.r) : ''), quick, timeout, review:!!(timeout || b.ownerReview || b.ebayReview || b.cibReview || b.marketIncomplete || b.quickFallback || incomplete),
    sale:floorHistorySale(selected), higher:higher.slice(0,16).map(floorHistorySale), higherCount:higher.length,
    pc:Number(p[PC_FIELDS.market[cur.condition]]) || null, gs:Number(p['gamestop-price']) || null,
    stock:cur.gamestopStock?.state, msrp:b.msrp,
    amazon:quick ? null : floorAmazonLowest(amzCur), used:reference('used'), new:reference('new'), renewed:reference('renewed'),
    amazonStatus:quick ? 'Skipped' : !a ? 'Not checked' : a.error || a.incomplete || (!a.found && floorAmazonIdentityUnavailable(a))
      ? 'Incomplete' : a.loading ? 'Pending' : !a.found ? 'No verified match' : (amzCur === origin ? '' : 'Standard · ') + (r.cibFloor ? 'CIB · ' : '') + kind
        + (outside ? ' · ' + outside + ', reference only' : '') + (floorAmazonIdentityUnavailable(a) ? ' · Incomplete' : ''),
    helper:floorHelperSummary, ai:floorScanAiLimit(cur) || (basis.aiUnavailable || aiState?.failed ? 'Unavailable' : basis.aiReviewed || aiState?.checked?.size ? 'Titles checked'
      : !floorAiSet ? 'Off' : aiState?.pending ? 'Pending when priced' : 'No title decision'),
    research:(r.cibFloor ? 'CIB minimum · ' : '') + (quick ? 'Quick pricing' : [direct?.result?.state || 'No direct search', target?.serviceError && 'Item check unavailable',
      ...warnings, incomplete && 'Incomplete'].filter(Boolean).join(' · '))
  };
}
function floorHistoryMissed() {
  const el = $('#floorHistoryWarning');
  if (el) el.hidden = false;
}
async function saveFloorDecision(body, request = api) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const data = await request('floor/history', {method:'POST', body, signal:AbortSignal.timeout(6500), keepalive:true});
      if (data?.saved) return;
    } catch (err) {
      if (err.status && err.status < 500) break;
    }
  }
  floorHistoryMissed();
}
function recordFloorDecision(cur, b, result, sales, incomplete, added = false) {
  if (!auth.enabled || !auth.role || !result || b.waiting || b.ebayChecking || b.need
      || !globalThis.P2WDeadGames || (b.from === 'typed' && !added)) return;
  try {
    // A rerender, expanding a group, or finishing a background check with the
    // same basis is not another scan. A new scan gets a new card object.
    const signature = JSON.stringify([cur.condition,!!cur.manualMissing,cur.toyGroup,!!b.quick,b.from,b.basis,
      result.price, b.sale && floorSaleKey(b.sale), b.sale?.date, b.sale?.verification?.state, result.cibFloor]);
    if (floorRecorded.get(cur) === signature) return;
    const decision = floorHistoryDecision(cur,b,result,sales,incomplete);
    floorRecorded.set(cur,signature);
    void saveFloorDecision(decision);
  } catch (_) { floorHistoryMissed(); }
}
function floorHistoryHtml(rows) {
  const cost = value => value > 0 ? money(value) : '—';
  function listing(s) {
    const item = /^\d{9,15}$/.test(s.item) ? '<a target="_blank" rel="noopener noreferrer" href="https://www.ebay.com/itm/'
      + s.item + '?nordt=true&amp;rt=nc">' + esc(s.title) + '</a>' : esc(s.title);
    return '<li>' + cost(s.price) + ' ' + item + ' · ' + esc(s.date || 'Undated')
      + (s.shipping != null ? ' · includes ' + money(s.shipping) + ' shipping' : '') + ' · ' + esc(s.why) + '</li>';
  }
  return rows.map(row => {
    const date = new Date(row.at).toLocaleString('en-US', { timeZone:'America/New_York', dateStyle:'short', timeStyle:'medium' });
    const meta = [date + ' ET',row.staff || row.role,row.session].filter(Boolean).join(' · ');
    return '<details class="floor-details"><summary>' + cost(row.price) + ' · '
      + esc([row.game,row.platform,row.condition].join(' · ')) + (row.review ? ' · Needs review' : '')
      + ' <span class="muted small-print">' + esc(meta) + '</span></summary>'
      + '<p>' + esc(row.math) + '</p>'
      + (row.sale ? '<strong>Sale used</strong><ul>' + listing(row.sale) + '</ul>' : '')
      + '<p>PriceCharting ' + cost(row.pc) + ' · GameStop ' + cost(row.gs) + ' ' + esc(row.stock)
      + (row.msrp ? ' · MSRP ' + cost(row.msrp) : '') + '</p>'
      + '<p>Amazon ' + esc(row.amazonStatus) + ' · Used ' + cost(row.used) + ' · New ' + cost(row.new)
      + ' · Renewed ' + cost(row.renewed) + (/reference only/i.test(row.amazonStatus || '') ? ' · Reference ' : ' · Selected ') + cost(row.amazon) + '</p>'
      + '<p class="muted small-print">Helper ' + esc(row.helper) + ' · AI ' + esc(row.ai)
      + ' · ' + esc(row.research) + (row.timeout ? ' · Timed out' : '') + ' · Tool ' + esc(row.version) + '</p>'
      + (row.higher.length ? '<strong>Higher exclusions (' + row.higher.length + ' of ' + row.higherCount + ')</strong><ul>'
        + row.higher.map(listing).join('') + '</ul>' : '') + '</details>';
  }).join('');
}
let floorHistoryRequest = 0;
async function loadFloorHistory() {
  if (!auth.enabled || !isManager()) return;
  const id = ++floorHistoryRequest, status = $('#floorHistoryStatus'), box = $('#floorHistoryRows');
  status.textContent = 'Looking up prices…';
  box.innerHTML = '';
  try {
    const data = await api('floor/history', { params:{q:$('#floorHistoryQuery').value.trim()}, signal:AbortSignal.timeout(12000) });
    if (id !== floorHistoryRequest || !isManager()) return;
    box.innerHTML = floorHistoryHtml(data.rows);
    status.textContent = data.rows.length ? 'Newest matches first, up to 40. Open a price to see the calculation and up to 16 higher exclusions.' : 'No matching price decisions yet.';
  } catch (_) {
    if (id === floorHistoryRequest) status.textContent = 'History unavailable. Try refreshing the search.';
  }
}


// Only the Floor Pricing editor accepts this syntax. Other money fields keep
// their existing semantics. The current draft is never an automatic basis.
function floorEntryCents(value) {
  const text = String(value ?? '').trim();
  if (!/^\$?\s*(?:(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{0,2})?|\.\d{1,2})$/.test(text)) return null;
  const [whole, part = ''] = text.replace(/[$,\s]/g, '').split('.');
  const cents = Number(whole + part.padEnd(2, '0'));
  // Keep the typed amount representable on the Floor history receipt.
  return Number.isSafeInteger(cents) && cents > 0 && cents <= 100000000 ? cents : null;
}
function floorEntryTarget(input) {
  return floorCur && input?.dataset?.floorField === 'typed' && input.isConnected !== false
    && (!input.entryCard || (input.entryCard === floorCur && input.entryCondition === floorCur.condition));
}
function floorDraftButton(cur) {
  const add = $('#floorPricer [data-floor-act="add"]');
  if (!add || cur.priceDraft == null) return;
  const value = floorEntryCents(cur.priceDraft);
  // Show the rounded price that would be added without starting a second
  // research pass, capturing a receipt, or changing the automatic result.
  const price = value && globalThis.P2WDeadGames
    ? floorConditionPrice({ ...cur, typed: value }, { from:'typed', basis:value, checks:[] }).r?.price : null;
  add.disabled = !(price > 0);
  add.textContent = price > 0 ? 'Add ' + money(price) : 'Add to list';
}
function floorEntryInput(e) {
  if (!floorEntryTarget(e.target)) return;
  floorCur.priceDraft = e.target.value;
  e.target.removeAttribute?.('aria-invalid');
  floorDraftButton(floorCur);
}
function floorCommitEntry(cur, value) {
  cur.priceDraft = value;
  const cents = floorEntryCents(value);
  if (cents == null) {
    $('#floorPricer [data-floor-field="typed"]')?.setAttribute?.('aria-invalid', 'true');
    const add = $('#floorPricer [data-floor-act="add"]');
    if (add) add.disabled = true;
    toast('Enter a price from 0.01 to 1,000,000.00 with up to two decimal places.', 'error');
    return false;
  }
  cur.typed = cents;
  cur.priceDraft = null;
  return true;
}
function floorExitEntry() {
  floorCur.typed = null;
  floorCur.priceDraft = null;
  floorCur.pick = null;
  renderFloorPricer();
}
function floorEntryKey(e) {
  if (!floorEntryTarget(e.target) || e.isComposing) return;
  if (e.key === 'Escape') { e.preventDefault(); floorExitEntry(); return; }
  if (e.key !== 'Enter') return;
  e.preventDefault();
  const card = floorCur;
  if (e.repeat || !floorCommitEntry(card, e.target.value)) return;
  renderFloorPricer();
  if (floorCur === card && floorResult(card).r) addFloorItem();
}

function renderFloorPricer() {
  const el = $('#floorPricer');
  el.hidden = !floorCur;
  if (!floorCur) { el.innerHTML = ''; return; }
  const cur = floorCur = floorConditionCur(floorCur);
  const condition = cur.condition;
  const quick = floorQuickPricing(cur);
  if (quick && !cur.quickLoosePending) {
    const check = checkFloorQuickLoose(cur, () => floorCur === cur && cur.condition === 'loose', api, globalThis.window?.P2WEbayHelper);
    if (check) void check.then(() => { if (floorCur === cur) renderFloorPricer(); });
  }
  if (!quick) floorMarketWindow(cur);
  if (quick || !cur.marketWindow.expired) runFloorTitleChecks(cur);
  if (quick && !cur.quickSales) startFloorResearch(); // Stock checks may return a loose Switch game to quick mode.
  if (!quick && floorLooseSwitch(cur) && cur.gamestopStock?.state === 'in'
    && !cur.amazon && !cur.fullLoading && amazonSet) void loadFloorAmazon();
  if (cur.condition === 'new' && cur.typed != null) cur.cibComparison = null;
  if (!quick && floorNeedsCibFloor(cur)) {
    // Full New research can still have a quick CIB minimum. Use the
    // selected catalog page only, never full research's merged editions.
    if (floorQuickPricing({ ...cur, condition:'cib' })) ensureFloorQuickSales(cur);
    const comparison = floorCibCur(cur);
    const cib = cur.cibComparison ||= {};
    if (cib.standardGame && comparison.standardGame) {
      Object.assign(cib.standardGame, comparison.standardGame);
      comparison.standardGame = cib.standardGame;
    }
    Object.assign(cib, comparison);
    const stopped = () => floorCur !== cur || cur.condition !== 'new' || cur.typed != null || cur.cibComparison !== cib;
    const progress = () => { if (!stopped()) queueFloorPricerRender(cur, 'new'); };
    void runFloorEbaySearch(cib, progress, stopped);
    void runFloorTargetedEbay(cib, progress, stopped);
  }
  if (!quick) void runFloorEbaySearch(cur, () => queueFloorPricerRender(cur, cur.condition), () => floorCur !== cur);
  if (!quick) void runFloorTargetedEbay(cur, () => {
    if (floorCur === cur && cur.condition === condition) queueFloorPricerRender(cur, condition);
  }, () => floorCur !== cur || cur.condition !== condition || cur.typed != null);
  const ebayRecovery = !quick && floorScheduleEbayRecovery(cur);
  const p = cur.product;
  const tier = floorTier(p['console-name']);
  const links = floorLinks(p, cur.condition);
  // One synchronous render only. Recompute after any change to this card.
  const display = {};
  const { b, r: result, shitbox, premium, hw, toy, toyGroup } = floorResult(cur, display);
  const researching = b.waiting && floorAiGame(cur);
  const estimate = b.waiting && !researching && !quick ? floorEstimate(cur, b, display.own) : null;
  const rhythm = rhythmKind(p['product-name']);
  const belowGs = !quick && !toy && b.from === 'typed' && result && floorGsFor(cur) && result.price < floorGsFor(cur);
  const conditions = Object.entries(GAME_CONDITIONS).filter(([c]) => !toy || c !== 'cib');
  const pcPrices = conditions.map(([c, label]) => `${label} ${money(Number(p[PC_FIELDS.market[c]]) || null)}`).join(' · ')
    + (tier.id === 'modern' ? ` · Retail sell reference ${Object.entries(GAME_CONDITIONS).map(([c, label]) => `${label} ${money(Number(p[PC_FIELDS['retail-sell'][c]]) || null)}`).join(' · ')}` : '');
  const gs = Number(p['gamestop-price']) > 0 ? ` · ${esc(`GameStop pre-owned ${money(Number(p['gamestop-price']))}`)}` : '';

  const condBtns = conditions.map(([c, label]) => `<button type="button" class="seg${c === cur.condition ? ' on' : ''}" data-floor-cond="${c}">${label}</button>`).join('');
  const sales = quick ? [] : display.own ?? floorSales(cur);
  let salesHtml;
  const saleToCheck = sales.find(s => s.i === cur.pick && !s.odd) || (b.from === 'standard' ? floorAutoSale(sales).sale : b.sale);
  const checkSelected = saleToCheck?.url ? `<button type="button" class="link" data-floor-act="ebay" data-ebay-sale="${saleToCheck.i}">Check selected sale</button> · ` : '';
  if (!cur.sales && !cur.salesError) salesHtml = '<p class="muted"><span class="spinner"></span>Reading recent sales from PriceCharting…</p>';
  else if (cur.salesError && !sales.length) salesHtml = `<p class="muted">${esc(cur.salesError)}${links.pc ? ` <a href="${esc(links.pc)}" target="_blank" rel="noopener noreferrer">Open the PriceCharting page</a> to see its sales.` : ''}</p>`;
  else if (!sales.length) salesHtml = `<p class="muted">No recent ${esc(GAME_CONDITIONS[cur.condition])} sales in the checked sources.</p>`;
  else salesHtml = floorSalesHtml(cur, sales, b);

  const pcMarket = floorGuideCents(p, condition);
  const showTyped = cur.priceDraft != null || (!!b.need && !b.ownerReview) || cur.typed != null;
  const activePrice = document.activeElement;
  const selection = showTyped && floorEntryTarget(activePrice) && el.contains?.(activePrice)
    ? [activePrice.selectionStart, activePrice.selectionEnd, activePrice.selectionDirection] : null;
  const reviewNotes = [...new Set(b.checks)];
  const excluded = quick ? 0 : sales.filter(s => s.mismatch && !s.unrelatedSuggestion).length;
  const amazonExcluded = quick ? 0 : cur.amazon?.rejected?.length || 0;
  const outliers = sales.filter((s) => s.outlier).length;
  const incomplete = !quick && !!(cur.marketWindow?.expired || floorAmazonIdentityUnavailable(cur.amazon) || cur.fullError || cur.salesError || cur.amazon?.error || cur.amazon?.incomplete || cur.amazon?.standard?.error || cur.amazon?.standard?.incomplete);
  recordFloorDecision(cur, b, result, sales, incomplete);
  el.innerHTML = `
    <div class="floor-pinned-header">
    <div class="floor-price-actions" role="group" aria-label="Game, condition, and price">
      <div class="floor-price-identity">
        <div class="item-name">${pcLink(p.id, p['product-name'])}</div>
        <div class="sub">${esc(p['console-name'])} · ${esc(GAME_CONDITIONS[cur.condition])}${cur.condition === 'cib' && cur.manualMissing && !hw ? ' · Manual missing' : ''}</div>
        ${!toy && !hw ? '<button type="button" class="link" data-floor-act="variants">Other editions</button>' : ''}
      </div>
      <div class="floor-pinned-condition">
        <div class="segs" role="group" aria-label="Condition">${condBtns}</div>
        ${cur.condition === 'cib' && !hw ? `<label class="check floor-pinned-manual"><input type="checkbox" data-floor-field="manual"${cur.manualMissing ? ' checked' : ''}> Manual missing</label>` : ''}
      </div>
      <div class="floor-price${showTyped ? ' is-editing' : ''}">
        <div class="floor-price-value"><span class="eyebrow">${researching ? 'Researching' : b.ownerReview ? 'Owner review' : quick ? b.checkingLoose ? 'Checking loose condition' : b.waiting ? 'Checking PriceCharting' : b.quickFallback ? 'PriceCharting fallback' : 'Quick price' : b.ebayChecking ? 'Checking sales' : estimate ? 'Estimate' : b.ebayReview || b.cibReview || b.marketIncomplete ? 'Needs review' : 'Shelf price'}</span><strong>${result || estimate ? money((result || estimate).price) : '—'}</strong></div>
        <div class="floor-price-edit">
          <label class="floor-typed"${showTyped ? '' : ' hidden'}><span>Your price</span>
            <span class="money-input"><span>$</span><input type="text" inputmode="decimal" autocomplete="off" data-floor-field="typed" value="${esc(cur.priceDraft ?? plain(cur.typed))}" placeholder="0.00"></span>
          </label>
          ${!showTyped ? '<button type="button" class="link" data-floor-act="type">Type a different price</button>' : '<button type="button" class="link" data-floor-act="auto">Use automatic price</button>'}
          ${!showTyped && cur.pick != null ? '<button type="button" class="link" data-floor-act="auto">Use automatic price</button>' : ''}
          ${quick ? '<button type="button" class="link" data-floor-act="research">Research this item</button>' : ''}
        </div>
      </div>
      <button type="button" class="btn primary" data-floor-act="add"${(cur.priceDraft == null && result && !b.waiting && !b.ebayChecking && globalThis.P2WDeadGames) ? '' : ' disabled'}>Add to list</button>
      <button type="button" class="icon-btn" data-floor-act="close" title="Close" aria-label="Close">×</button>
    </div>
    <div class="floor-market-quick" aria-label="Market references">
      <a href="${esc(cur.gamestopUrl || links.gamestop)}" target="_blank" rel="noopener noreferrer" title="${cur.gamestopUrl ? 'Open the matching GameStop listing' : 'Product link unavailable — search this game on GameStop'} (new tab)">GameStop pre-owned <strong class="gamestop-market-price">${Number(p['gamestop-price']) > 0 ? money(Number(p['gamestop-price'])) : cur.fullLoading ? 'Checking…' : '—'}</strong> ${floorGameStopStock(cur)} ↗</a>
      ${links.pc ? `<a href="${esc(links.pc)}" target="_blank" rel="noopener noreferrer" title="Open this product on PriceCharting (new tab)">` : '<span>'}PriceCharting ${esc(GAME_CONDITIONS[cur.condition])} <strong class="pricecharting-market-price">${money(pcMarket)}</strong>${links.pc ? ' ↗</a>' : '</span>'}
      ${quick ? `<span class="muted">Marketplace research skipped · under ${money(FLOOR_QUICK_CUTOFF)}</span>` : floorAmazonReferencesHtml(cur, b, true)}
      ${b.msrp ? `<a href="${esc(b.msrpUrl)}" target="_blank" rel="noopener noreferrer">MSRP <strong>${money(b.msrp)}</strong> · minus $5 ↗</a>` : ''}
      <a href="${esc(links.ebay)}" target="_blank" rel="noopener noreferrer" title="Open eBay sold listings filtered for the selected condition (new tab)">eBay sold ↗</a>
    </div>
    ${floorStashHtml(pcMarket)}
    </div>
    <div class="floor-price-context">
        ${deadGameNotice(p['product-name'], p['console-name'])}
        ${result ? `<div class="floor-math muted">${esc(floorMath(b, result))}</div>` : ''}
        ${result && b.from === 'sale' && b.highSaleWarning ? `<p class="floor-need">${esc(b.highSaleWarning)}</p>` : ''}
        ${ebayRecovery ? '<p class="floor-need">eBay returned repeated errors. Keeping results. Leave this lookup visible for one automatic retry of unfinished checks.</p>' : ''}
        ${b.waiting ? `<p class="muted small-print"><span class="spinner"></span>${estimate ? 'Estimate may change · ' : ''}${b.checkingLoose ? 'Checking original listings for loose condition…' : b.cibWaiting ? 'Checking CIB comparison…' : b.checkingTitlePhoto ? 'Checking original listing photos…' : b.aiChecking ? 'Checking listing titles…' : b.ebayChecking || cur.targetedEbay?.running ? 'Checking eBay sales…' : cur.fullLoading ? 'Checking product…' : b.from === 'msrp' ? 'Checking MSRP…' : !cur.sales && !cur.salesError ? 'Checking sold prices…' : cur.salesLoading ? 'Checking related editions…' : floorGs(cur.product) && cur.gamestopStock?.state === 'loading' ? 'Checking GameStop stock…' : cur.directEbay?.loading ? 'Searching eBay sold listings…' : 'Checking Amazon…'}</p>` : ''}
        ${b.need ? `<p class="floor-need">${b.ownerReview ? 'Set aside for owner review. See review notes.' : esc(b.need)}</p>` : ''}
        ${b.cibReview && !quick && !cur.marketWindow.expired && floorCibEbayFailure(cur)
          ? '<p class="muted small-print">CIB eBay check incomplete. <button type="button" class="link" data-floor-act="retry-cib-ebay">Retry CIB check</button></p>'
          : b.cibReview ? '<p class="muted small-print">CIB comparison needs review · see review notes.</p>' : ''}
        ${!quick && cur.marketWindow.expired ? `<p class="small-print">Marketplace checks stalled after retry · <button type="button" class="link" data-floor-act="retry-market">Retry unfinished checks</button></p>` : ''}
        <div class="floor-review-summary">
          ${floorAiBadges(cur, b)}
          ${b.msrpReview ? '<span class="badge info">Automatic price · MSRP review later</span>' : ''}
          ${b.ebayReview ? `<span class="badge warn">Price needs review · ${b.photoWarning ? esc(b.photoWarning) : b.multiSoldReview ? 'eBay multi-quantity price' : b.searchReview ? esc(floorSearchReviewWarnings(cur).map(w => w.label).join(' · ')) : b.highSaleWarning ? 'Few comparable sales' : 'eBay sale unverified'}</span>` : ''}
          ${b.renewedReference ? '<span class="badge info">Renewed reference</span>' : ''}
          ${b.renewedReferenceOnly ? '<span class="badge info">Renewed above 2× PriceCharting + $2 · reference only</span>' : ''}
          ${b.amazonOutlier ? '<span class="badge info">Amazon outlier · reference only</span>' : ''}
          ${b.expensiveGameBasis ? '<span class="badge info">$500+ game · Amazon reference only</span>' : ''}
          ${excluded ? `<span class="badge info">${excluded} eBay mismatch${excluded === 1 ? '' : 'es'}</span>` : ''}
          ${amazonExcluded ? `<span class="badge info">${amazonExcluded} Amazon mismatch${amazonExcluded === 1 ? '' : 'es'}</span>` : ''}
          ${outliers ? `<span class="badge warn">${outliers} possible outlier${outliers === 1 ? '' : 's'} · review notes</span>` : ''}
          ${incomplete ? '<span class="badge warn">Source check incomplete · review notes</span>' : ''}
          ${result && result.price >= FLOOR_REVIEW ? `<span class="badge warn">Review $${FLOOR_REVIEW / 100}+ price</span>` : ''}
          ${belowGs ? `<span class="badge warn">Below GameStop ${money(floorGsFor(cur))}</span>` : ''}
        </div>

        ${shitbox ? `<span class="badge guide">${esc(shitbox)}: can go on the shelf at $5</span>` : ''}
        ${hw && !toy ? '<span class="badge info">Hardware pricing</span>' : ''}
        ${toyGroup === 'rare' ? '<span class="badge guide">Rare Skylander: $20 minimum</span>' : ''}
        ${rhythm === 'disc' ? '<span class="badge info">Disc only</span>' : ''}
        ${rhythm === 'bundle' ? '<span class="badge guide">With instruments · check included items</span>' : ''}
        ${premium ? `<span class="badge guide">${esc(premiumText(premium))}</span>` : ''}
    </div>
    <div class="floor-controls">
      ${['skylanders', 'infinity'].includes(toy) ? `<label>Figure pricing group<select data-floor-field="toyGroup"${floorToyVariant(p).rare ? ' disabled' : ''}>
        <option value="auto"${!['common', 'uncommon', 'rare'].includes(cur.toyGroup) ? ' selected' : ''}>Automatic — ${esc(floorToyGroup(cur, true))}</option>
        <option value="common"${cur.toyGroup === 'common' ? ' selected' : ''}>Common — PriceCharting average</option>
        <option value="uncommon"${cur.toyGroup === 'uncommon' ? ' selected' : ''}>Uncommon — highest eligible sale</option>
        ${toy === 'skylanders' ? `<option value="rare"${cur.toyGroup === 'rare' ? ' selected' : ''}>Rare variant — highest sale, $20 minimum</option>` : ''}
      </select></label>` : ''}
    </div>
    <div class="floor-body">
      <div class="floor-sales-wrap">
        ${quick ? `<div class="eyebrow">${esc(GAME_CONDITIONS[cur.condition])} PriceCharting sales · quick pricing</div>
        <p class="muted small-print">${b.quickFallback ? 'PriceCharting average fallback. ' : b.sale ? `Highest matching PriceCharting sale: ${money(b.sale.price)}. ` : ''}${cur.condition === 'loose' ? 'Loose condition requires explicit listing evidence. Sale prices come from PriceCharting.' : cur.aiReviews?.[floorAiScope(cur, true)]?.photos ? 'Title photo check shown below. Prices from PriceCharting.' : 'Local checks only · sales not verified.'} Use <strong>Research this item</strong> for full checks.</p>
        ${floorQuickSalesHtml(cur, b)}` : `
        <div class="eyebrow">Recent ${esc(GAME_CONDITIONS[cur.condition])} eBay sales · PriceCharting + direct search</div>
        ${floorDirectSearchHtml(cur)}
          <p class="small-print muted">${cur.targetedEbay?.running ? 'Checking up to two sales at once…' : cur.ebayChecks?.loading ? 'Checking one sale…' : cur.targetedEbay?.serviceError ? 'eBay returned an error page. <button type="button" class="link" data-floor-act="ebay-resume">Retry sale checks</button>' : cur.targetedEbay?.unavailable ? `${checkSelected}Individual sale verification unavailable. <button type="button" class="link" data-floor-act="ebay-resume">Retry sale checks</button> · Check the helper connection; search results alone are not verified sales.` : `${checkSelected}Automatic checks skip lower sales that cannot affect pricing. Select a sale for a manual check.`}${cur.ebayChecks?.serviceError ? ' eBay returned an error page. No new verification.' : cur.ebayChecks?.unavailable ? ' Check unavailable. Check the helper status above and retry the listing.' : ''}</p>
        ${salesHtml}
        ${floorStandardHtml(b, display.standard)}
        ${amazonSet && !floorIsHardware(cur.product) && !toy ? `<details class="floor-details floor-amazon-details">
          <summary>Amazon condition guide</summary>
          <p class="muted small-print">How we price game conditions:</p>
          <ul>
            <li><strong>Good / Acceptable:</strong> treated as loose / disc only.</li>
            <li><strong>Very Good:</strong> game with case / cover art and/or manual. Treated as CIB.</li>
            <li><strong>Like New (Mint):</strong> better-condition CIB. CIB uses the cheaper of Very Good and Like New; if neither is available, use Good, then Acceptable.</li>
            <li><strong>Loose pricing:</strong> lowest matching offer across all Used grades and New, including shipping. A cheaper CIB-grade or New copy counts too.</li>
            <li><strong>New:</strong> can price Loose or CIB when cheaper than eligible Used. If no eligible Used offer exists, New is reference-only. New inventory uses New first; if unavailable, Like New (Mint) only is the lower-condition Amazon fallback.</li>
            <li><strong>Renewed:</strong> CIB compares verified refurbished offers when Amazon has a New price. A lower eligible Used price takes priority. Loose uses Renewed as a fallback.</li>
          </ul>
          <p class="muted small-print">These are our pricing categories; check seller notes for exact contents. Prices include shipping. Specific pricing rules and premiums still apply.</p>
        </details>` : ''}
        ${floorAmazonHtml(cur, b)}
        `}
      </div>
      <aside class="floor-result" aria-label="Pricing details">
        ${reviewNotes.length ? `<details class="floor-details"><summary>Review notes (${reviewNotes.length})</summary><ul>${reviewNotes.map((c) => `<li>${esc(c)}</li>`).join('')}</ul></details>` : '<p class="muted small-print">No review notes.</p>'}
        <details class="floor-details"><summary>Market references</summary><p class="muted small-print">PriceCharting ${pcPrices}${gs}</p>${fulcrumReference(cur, result?.price)}</details>
        <details class="floor-details"><summary>Pricing rules</summary><p class="muted small-print">${b.expensiveGameBasis ? "High-value game: highest eligible PriceCharting sale, with the GameStop minimum. Amazon is reference-only. Specific adjustments and final rounding still apply" : toy ? 'Toys to life: with a verified Amazon offer, use the highest of the highest eligible eBay sale, lowest matching Amazon offer, and GameStop. Without one, Skylanders/Infinity below $15 on PriceCharting use its market average; $15 and up use the highest eligible sale. Recognized special Skylanders keep a $20 minimum regardless of the average. Review unrecognized variants using the pricing group. Amiibo: $5 steps. Other figures: $2 steps below $15, then $5 steps. Nearest step, ties up.' : esc(tier.rule)}</p>
          ${!toy ? `<ul>
            <li>Loose Switch / Switch 2 games when matching GameStop pre-owned stock is confirmed: GameStop for Nintendo-published games, or $5 less for other publishers, then normal shelf rounding. No extra premiums or deductions. Unknown publisher needs review. Out-of-stock, unknown stock or missing GameStop prices use normal pricing.</li>
            <li>Otherwise, Nintendo-published pre-owned Switch / Switch 2 games released within 3 years: MSRP minus $5, then normal shelf rounding, with no further premiums or deductions. Missing or conflicting release, publisher or MSRP details use normal automatic pricing, flagged for owner review later.</li>
            <li>Ordinary games with a PriceCharting average below ${money(FLOOR_QUICK_CUTOFF)} use the highest matching sale after local identity, condition and outlier checks, without sale verification. All rows remain visible with exclusion reasons. The average is a fallback when no eligible price is available. Research this item runs full checks. Missing values, ${money(FLOOR_QUICK_CUTOFF)} and above, hardware, toys-to-life, edition baselines and specific pricing rules retain full research.</li>
            <li>Researched games use the highest of the eligible eBay sale, lowest eligible Amazon offer and GameStop price.</li>
            <li>Amazon is reference only when it exceeds twice the higher eligible eBay or GameStop price plus $2. One eligible comparison is enough. With neither, this limit does not apply.</li>
            <li>Games with a valid sale and either sold or lowest Amazon above $502 ($500 + $2 buffer): use sold evidence and the GameStop minimum; Amazon is reference-only.</li>
            <li>Amazon: use the lowest eligible offer for the selected condition, including shipping.</li>
            <li>General price exclusions allow a $2 buffer, including Renewed above 2× PriceCharting and sales above 3× PriceCharting. Full research allows higher sales within 25% of the lowest total. Two verified sales or one verified sale plus a separate listing with at least five sold can set the higher price with review. Three or more verified sales use normal pricing. Specific premiums stay intact.</li>
            <li>When Renewed supplies the Amazon reference, compare it with eligible eBay sales and GameStop using the normal shelf-pricing rules.</li>
            <li>Outside the recent Switch fixed-price rule, specific premiums and deductions take priority. PriceCharting is the last fallback.</li>
            <li>General high-sale outlier filters do not apply when a specific pricing rule matches. Invalid listings remain excluded.</li>
            <li>If the original photos are still missing after one retry, a confirmed sale needs an exact title plus seller evidence or another independently verified sale within 20% of the higher total. Review these prices. A conflicting or inconclusive photo cannot use this fallback.</li>
            <li>With at least four comparable sales, an isolated high sale stays reference only until another eligible sale supports the price. Photos and seller text can confirm the item but cannot establish the market price.</li>
            <li>General rounding (except toy steps): through $80, nearest $5 ($22 → $20; $22.50 → $25; $27.99 → $30). Over $80 through $500, nearest $10 or $25. Above $500, nearest $50. Round once after adjustments; ties up.</li>
          </ul>` : ''}
        </details>
      </aside>
    </div>`;
  const entry = el.querySelector?.('[data-floor-field="typed"]');
  if (entry && showTyped) {
    entry.entryCard = cur;
    entry.entryCondition = condition;
    floorDraftButton(cur);
    if (selection) { entry.focus({ preventScroll: true }); entry.setSelectionRange?.(...selection); }
  }
}

// Separate condition references; only the engine-selected reference affects pricing.
function floorAmazonReferencesHtml(cur, b, compact = false, standardFallback = false) {
  const standard = b.standardReference;
  if (!standardFallback && (compact && floorStandardAmazonDrives(b) || !(floorAmazonLowest(cur) > 0)) && standard?.cur && floorAmazonLowest(standard.cur) > 0) {
    const refs = floorAmazonReferencesHtml(standard.cur, { ...standard, waiting: b.waiting,
      from: b.from === 'standard' ? standard.from : 'reference' }, compact, true);
    return compact ? refs : `<div class="eyebrow floor-amz-head">Standard-game Amazon fallback</div>${refs}`;
  }
  const a = cur.amazon, selectedKind = a?.renewedFallback ? 'renewed' : a?.newLikeNewFallback ? 'used' : a?.newReference || cur.condition === 'new' ? 'new' : 'used';
  const refs = a?.references || { [selectedKind]: a };
  const kinds = ['used', 'new', ...(a?.renewedChecked || refs.renewed ? ['renewed'] : [])];
  const rows = kinds.map(kind => {
    const ref = refs[kind], referenceCur = { ...cur, condition: kind === 'new' || (cur.condition === 'new' && ref?.newLikeNewFallback) ? 'new' : cur.condition === 'new' ? 'cib' : cur.condition, amazon: ref ? { ...ref, displayOnly: false } : ref };
    const selectedOffer = floorAmazonEligibleOffers(referenceCur).sort((x, y) => Number(x.price) - Number(y.price))[0];
    const grade = kind === 'used' && (floorAmazonUsesGrades(referenceCur) || ref?.newLikeNewFallback) && selectedOffer ? AMZ_SUB[floorAmazonSub(selectedOffer)] : '';
    const conditionFallback = floorAmazonConditionFallback(referenceCur);
    const label = { used: 'Used', new: 'New', renewed: 'Renewed' }[kind] + (grade ? ` · ${grade}` : '');
    const price = ref && !a?.error ? floorAmazonLowest(referenceCur, true) : null;
    const renewedReferenceOnly = kind === 'renewed' && floorRenewedReferenceOnly(referenceCur);
    const outlier = kind === selectedKind && b.amazonOutlier;
    const high = price > 0 && kind === selectedKind && !a?.incomplete && floorAmazonOutsideBaseline(cur, b) === 'high-value game';
    const selected = price > 0 && floorAmazonLowest(cur) > 0 && kind === selectedKind && !a?.incomplete && !a?.error && !b.waiting && !renewedReferenceOnly && !outlier && !high && !floorStandardAmazonDrives(b);
    const failure = a?.error || a?.referenceErrors?.[kind];
    const status = high ? 'Reference only · high-value game' : outlier ? 'Reference only · above 2× eBay/GameStop + $2' : a?.loading ? 'Checking…' : failure ? `Unavailable: ${failure}`
      : a?.incomplete ? `Search incomplete${a.searchError ? ': ' + a.searchError : ''}` : price > 0 ? selected ? b.from === 'amazon' ? 'Sets baseline' : 'Selected Amazon reference' : 'Reference only'
      : !a ? 'Not checked' : a.identityUnavailable ? 'Identity check unavailable'
      : !a.found && a.catalogCount === 0 ? 'No catalog results'
      : !a.found && a.rejected?.length ? 'No verified listing' : 'No matching offers';
    const statusLabel = renewedReferenceOnly ? 'Reference only · above 2× PriceCharting + $2' : kind === 'new' && price > 0 && !a?.incomplete && floorAmazonNewOnlyReference(cur) ? 'Reference only · no eligible Used offer' : price > 0 && conditionFallback ? `${status} · ${conditionFallback}` : status;
    const url = ref?.url || floorLinks(cur.product, kind === 'new' ? 'new' : 'cib').amazon;
    const link = `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer" title="${esc(statusLabel)} · ${ref?.url ? 'Open matching listing' : 'Search Amazon'}">${compact ? standardFallback ? 'Standard Amazon ' : 'Amazon ' : ''}${label} ${compact ? `<strong class="amazon-market-price">${a?.loading ? 'Checking…' : money(price)}</strong>${selected ? ' · selected' : a?.incomplete ? ' · partial' : a?.error || a?.referenceErrors?.[kind] ? ' · unavailable' : ''}${price > 0 && conditionFallback ? ' · fallback' : ''}` : ''} ↗</a>`;
    return compact ? link : `<tr${selected ? ' class="picked"' : ''}><td>${link}</td><td class="num amazon-market-price">${money(price)}</td><td>${esc(statusLabel)}</td></tr>`;
  });
  return compact ? rows.join('') : `<table class="floor-sales floor-amazon-references" aria-label="Amazon prices by condition"><tbody>${rows.join('')}</tbody></table><p class="muted small-print">Shipping included. “Selected” identifies the Amazon reference; other sources and specific pricing rules still apply.</p>`;
}

// Amazon's offers for the game, with only the lowest matching offer used for pricing.
function floorAmazonHtml(cur, b) {
  if (!amazonSet) return '';
  const a = cur.amazon;
  const label = a?.renewedFallback ? 'Amazon Renewed fallback offers' : a?.newLikeNewFallback ? 'Amazon Like New fallback offers' : a?.newReference ? 'Amazon new offers' : `Amazon ${amazonCond(cur.condition) === 'new' ? 'new' : 'used'} offers`;
  if (!a) return `<button type="button" class="link floor-amz-check" data-floor-act="amazon">Check Amazon ${amazonCond(cur.condition) === 'new' ? 'new' : 'used'} offers</button>`;
  if (a.loading) return `<div class="eyebrow floor-amz-head">${label}</div><p class="muted"><span class="spinner"></span>${a.retrying ? 'Retrying unfinished Amazon checks once…' : 'Checking Amazon…'}</p>`;
  if (a.error) return `<div class="eyebrow floor-amz-head">${label}</div>${floorAmazonReferencesHtml(cur, b)}<p class="muted">${a.retryAttempted ? 'Still unavailable after one automatic retry. ' : ''}${esc(a.error)}</p><button type="button" class="link" data-floor-act="amazon">Retry Amazon</button>`;
  const identityNote = (!a.found || !a.incomplete) && floorAmazonIdentityUnavailable(a)
    ? '<p class="small-print muted">' + (!a.found && a.identityUnavailable
      ? 'Amazon listings found, but identity verification was unavailable. No unverified offer was used.'
      : 'Some Amazon listing checks were unavailable. Only verified matches were considered.')
      + ' <button type="button" class="link" data-floor-act="amazon">Retry Amazon</button></p>' : '';
  const matchNote = identityNote + ((a.matchNotes || []).length ? `<details class="floor-details floor-amazon-details"><summary>Amazon match details</summary><p class="muted small-print">${esc(a.matchNotes.join('. '))}.</p></details>` : '');
  if (!a.found) {
    if (a.identityUnavailable) return `<div class="eyebrow floor-amz-head">${label}</div>${floorAmazonReferencesHtml(cur, b)}${matchNote}`;
    const edition = floorStandardGame(cur.product) || NINTENDO_SELECTS_EDITION.test(norm(cur.product['product-name']));
    const unclear = a.rejected?.find(row => row.aiDecision === 'unclear');
    const summary = a.catalogCount === 0 ? 'Amazon returned no catalog results.'
      : unclear ? 'Amazon returned listings, but the identity check was inconclusive.' +
        (unclear.reason ? ' ' + esc([unclear.title, unclear.reason].filter(Boolean).join(' — ')) : '')
      : a.rejected?.length ? 'Amazon returned listings. See match details for exclusions.'
      : 'No eligible offer was available.';
    return `<div class="eyebrow floor-amz-head">${label}</div>${floorAmazonReferencesHtml(cur, b)}<p class="muted">No verified Amazon match${edition ? ' for this edition' : ''}. ${summary}</p>${matchNote}`;
  }
  const offers = a.offers || [];
  const eligible = floorAmazonEligibleOffers(cur);
  const lowestAt = offers.findIndex((o) => eligible.includes(o) && Number(o.price) === floorAmazonLowest(cur, true));
  const outside = floorAmazonOutsideBaseline(cur, b);
  const note = b.waiting ? 'Comparison pending' : a.incomplete ? '' : outside === 'outlier' ? 'Amazon outlier · reference only'
    : outside === 'New without eligible Used' ? 'New only; reference only for pre-owned inventory'
    : outside ? 'Reference only · ' + outside : floorStandardAmazonDrives(b) ? 'Reference only' : '';
  const usedAt = b.from === 'amazon' && !note ? lowestAt : -1;
  const partial = a.incomplete ? `<p class="muted"><span class="badge warn">Search incomplete · reference only</span> ${a.retryAttempted ? 'Still incomplete after one automatic retry. ' : ''}Showing verified matches found so far. <button type="button" class="link" data-floor-act="amazon">Retry Amazon</button></p>` : '';
  const variantNote = floorStandardAmazonDrives(b) && !b.waiting && floorAmazonLowest(cur) > 0 ? '<p class="muted small-print">Standard-game Amazon sets the baseline. This edition is shown for comparison.</p>' : '';
  const head = `${variantNote}${floorAmazonReferencesHtml(cur, b)}<div class="eyebrow floor-amz-head">${label} · <a href="${esc(a.url)}" target="_blank" rel="noopener noreferrer">${esc(a.title || 'Amazon page')} ↗</a></div>${partial}${matchNote}`;
  const mismatch = floorAmazonMismatch(cur);
  if (mismatch) return `${head}<p class="muted"><span class="badge warn">Excluded from pricing</span> ${esc(mismatch)}. Review the listing title and variant; its offers are not used.</p>`;
  if (!offers.length) return `${head}<p class="muted">${a.incomplete
    ? 'No priced offer found yet; Amazon search is incomplete.'
    : `No matching ${amazonCond(cur.condition) === 'new' ? 'new' : 'used'} offers returned by Amazon${a.renewedFallback ? ', including Renewed' : ''}.`}</p>`;
  const more = a.count > offers.length ? `<p class="muted small-print">Showing Amazon's ${offers.length} lowest of ${a.count} offers.</p>` : '';
  return `${head}<table class="floor-sales"><tbody>${offers.map((o, i) => `<tr class="${i === usedAt ? 'picked' : !eligible.includes(o) ? 'muted' : ''}">
      <td class="num">${money(o.price)}</td><td>${esc(AMZ_SUB[floorAmazonSub(o)] || AMZ_SUB[o.sub] || o.sub || 'Unknown grade')}${o.fba ? ' <span class="badge info">Prime</span>' : ''}</td><td class="muted nowrap">${!eligible.includes(o) ? 'Not used for this condition' : note ? b.waiting ? 'Pending' : 'Reference only' : i === lowestAt ? a.incomplete ? 'lowest found so far' : 'lowest eligible' : ''}</td></tr>`).join('')}</tbody></table>
    <p class="muted small-print">Shipping included · ${a.incomplete ? 'partial search; offers not used for automatic pricing' : note ? esc(note) : usedAt >= 0 ? 'lowest matching offer used' : 'offers shown for comparison'}.${amazonSandbox ? ' Sandbox keys: sample data, not real prices.' : ''}</p>${more}`;
}

function floorMath(b, r) {
  if (r.cibFloor) return `${floorMath(b, { ...r, price: r.beforeCibFloor, cibFloor: null })} → held at CIB price ${money(r.cibFloor)}`;
  if (r.sportsDiscount) return `${floorMath(b, { ...r, price: r.price + r.sportsDiscount, sportsDiscount: 0 })} → sports under $20 −${money(r.sportsDiscount)}: ${money(r.price)}`;
  if (b.from === 'msrp') return `MSRP ${money(b.msrp)} − $5.00 = ${money(b.basis)} → ${b.basis <= 8000 ? 'nearest $5' : b.basis > 50000 ? 'nearest $50' : 'nearest $10 or $25'} shelf rounding: ${money(r.price)}`;
  if (b.from === 'switchgs') return `GameStop pre-owned ${money(b.gamestopPrice)}${b.switchDiscount ? ` − $5.00 = ${money(b.basis)}` : ' matched'} → ${b.basis <= 8000 ? 'nearest $5' : b.basis > 50000 ? 'nearest $50' : 'nearest $10 or $25'} shelf rounding: ${money(r.price)}`;
  const parts = [`${FROM_LABELS[b.from] || ''} ${money(b.basis)}`];
  if (r.premium) parts.push(`${premiumText(r.premium)}: ${money(r.premiumBasis)}`);
  if (r.toy) {
    if (r.full !== r.premiumBasis) parts.push(`${r.rareMinimum ? 'rare Skylander minimum' : 'minimum'} ${money(r.min)}`);
    if (r.price !== r.beforeShelfRound) parts.push(`rounded to toys-to-life ${r.toy === 'amiibo' || r.beforeShelfRound >= 1500 ? '$5' : '$2 / $15'} step: ${money(r.price)}`);
    return parts.join(' → ');
  }
  const lowLabel = 'nearest $5 rounding';
  const typedShelf = b.from === 'typed' && r.full === r.price && r.beforeShelfRound === r.premiumBasis;
  const typedMinimum = typedShelf && r.price === r.min && r.beforeShelfRound < r.min;
  if (r.full !== r.premiumBasis && (!typedShelf || typedMinimum)) parts.push(r.full === r.min && r.premiumBasis < r.min ? `minimum ${money(r.min)}` : `${lowLabel}: ${money(r.full)}`);
  if (r.ded) parts.push(`manual missing −${money(r.ded)}`);
  if (r.gsRaised) parts.push(`raised to GameStop's ${money(r.gsRaised)}`);
  if (r.marketRaised) parts.push(`held at market minimum ${money(r.marketRaised)}`);
  if (!typedMinimum && r.price !== r.beforeShelfRound) parts.push(`${r.beforeShelfRound > 50000 ? 'rounded to nearest $50' : r.beforeShelfRound > 8000 ? 'rounded to nearest $10 or $25 multiple' : lowLabel}: ${money(r.price)}`);
  return parts.join(' → ');
}

// Where a list item's price came from (kept on the item; shown in the "Based on" column).
const floorBasisInfo = (b) => ({
  basis: b.basis, from: b.from,
  ...(b.quick ? { quickPricing: true } : {}),
  ...(b.cibReference ? { cibReference: b.cibReference } : {}),
  saleDate: ['sale', 'pcsale'].includes(b.from) ? b.sale?.date || '' : '',
  reviewNotes: b.checks || [],
  ...(b.from === 'msrp' ? { msrp: b.msrp, msrpUrl: b.msrpUrl } : {}),
  ...(b.from === 'switchgs' ? { gamestopPrice: b.gamestopPrice, switchPublisher: b.switchPublisher, switchDiscount: b.switchDiscount } : {}),
});

function addFloorItem() {
  if (!floorCur || !deadShelfReady([])) return;
  const cur = floorCur;
  const input = $('#floorPricer [data-floor-field="typed"]');
  const draft = input?.entryCard === cur && floorEntryTarget(input) ? input.value : cur.priceDraft;
  if (draft != null && !floorCommitEntry(cur, draft)) return;
  const p = cur.product;
  const { b, r, hw } = floorResult(cur);
  if (!r || b.waiting || b.ebayChecking) return;
  const manualMissing = !hw && cur.condition === 'cib' && !!cur.manualMissing;
  const same = floor.items.find((x) => x.pcId === String(p.id) && x.condition === cur.condition && !!x.manualMissing === manualMissing);
  if (same && !floorAiGame(cur) && !confirm(`${p['product-name']} (${GAME_CONDITIONS[cur.condition]}${manualMissing ? ', no manual' : ''}) is already on this list at ${money(same.price)}. Add it again?`)) return;
  if (b.from === 'typed') recordFloorDecision(cur, b, r, [], false, true);
  floor.items.unshift({
    id: uid(), pcId: String(p.id), name: p['product-name'], platform: p['console-name'] || '', condition: cur.condition,
    pcMarket: floorGuideCents(p, cur.condition), manualMissing, toyGroup: cur.toyGroup || 'auto', ...floorBasisInfo(b), price: r.price, edited: false,
  });
  floor.dirty = true;
  saveFloorLocal();
  releaseFloorCard();
  renderFloorPricer();
  renderFloorList();
  $('#floorScan').focus();
}

function onFloorPricerClick(e) {
  if (!floorCur || e.target.isConnected === false) return;
  const cond = e.target.closest('[data-floor-cond]')?.dataset.floorCond;
  if (cond) {
    const amazonChanged = cond !== floorCur.condition;
    if (amazonChanged) {
      cancelFloorTitlePhotos(floorCur);
      floorCur.quickLooseController?.abort();
      floorCur.marketWindow?.ebayController?.abort();
      floorCur.marketWindow = null;
    }
    if (amazonChanged && floorCur.condition === 'new') floorCur.cibComparison = null;
    if (amazonChanged && floorCur.condition === 'cib') {
      // Preserve completed checks, not an employee's manual price or deduction.
      const completed = checks => checks ? { loading: false,
        results: Object.fromEntries(Object.entries(checks.results || {}).filter(([, value]) => value.state !== 'pending')) } : null;
      floorCur.cibComparison = { amazon: floorCur.amazon?.loading ? null : floorCur.amazon,
        directEbay: floorCur.directEbay?.loading ? null : floorCur.directEbay,
        ebayChecks: completed(floorCur.ebayChecks),
        standardGame: floorCur.standardGame ? { ...floorCur.standardGame, ebayChecks: completed(floorCur.standardGame.ebayChecks) } : null };
    }
    Object.assign(floorCur, { condition: cond, pick: null, typed: null, priceDraft: null, showAll: false, openSaleGroups: {} });
    if (cond !== 'cib') floorCur.manualMissing = false;
    if (amazonChanged && floorCur.amazon) { floorCur.amazon = null; if (!floorCur.quickPricingEnabled) loadFloorAmazon(); }
    floorCur.ebayChecks = null; floorCur.ebayRun = null; floorCur.targetedEbay = null;
    if (floorCur.standardGame) floorCur.standardGame.ebayChecks = null;
    if (floorCur.quickPricingEnabled) startFloorResearch();
    renderFloorPricer();
    return;
  }
  const act = e.target.closest('[data-floor-act]')?.dataset.floorAct;
  if (act === 'research') {
    cancelFloorTitlePhotos(floorCur);
    floorCur.quickLooseController?.abort();
    floorCur.researchRequested = true;
    startFloorResearch();
    renderFloorPricer();
    return;
  }
  if (act === 'variants') { runFloorVariants(floorCur.product); $('#floorScan').focus(); $('#floorScan').scrollIntoView({ block: 'center', behavior: 'smooth' }); return; }
  if (act === 'close') { releaseFloorCard(); renderFloorPricer(); $('#floorScan').focus(); return; }
  if (act === 'add') { const card = floorCur; addFloorItem(); if (card === floorCur && card.typed != null && card.priceDraft == null) renderFloorPricer(); return; }
  if (act === 'all') { floorCur.showAll = !floorCur.showAll; renderFloorPricer(); return; }
  if (act === 'auto') { floorExitEntry(); return; }
  if (act === 'retry-cib-ebay') {
    if (!floorCibEbayFailure(floorCur)) return;
    if (floorCur.marketWindow?.expired) { retryFloorMarket(floorCur); return; }
    if (floorCur.marketWindow?.finished) floorMarketWindow(floorCur, true);
    resetFailedCibEbay(floorCur);
    renderFloorPricer();
    return;
  }
  const manualMarket = ['amazon','ebay-search','ebay-resume'].includes(act);
  if (act === 'retry-market' || (floorCur.marketWindow?.expired && manualMarket
      && (act === 'amazon' ? floorCur.amazon?.timedOut : floorCur.directEbay?.timedOut || floorCur.targetedEbay?.timedOut))) {
    retryFloorMarket(floorCur);
    return;
  }
  if (manualMarket && floorCur.marketWindow?.finished) floorMarketWindow(floorCur, true);
  if (act === 'amazon') { loadFloorAmazon(); return; }
  if (act === 'ebay-resume') {
    if (floorCur.targetedEbay?.serviceError && !floorCur.targetedEbay.running) {
      floorComparisonItems.delete(floorCur.marketWindow);
      floorCur.targetedEbay = null;
      renderFloorPricer();
      return;
    }
    if (floorCur.targetedEbay?.unavailable && !floorCur.targetedEbay.running) {
      floorCur.targetedEbay.unavailable = false;
      floorCur.targetedEbay.recoveryAttempted = false;
      renderFloorPricer();
    }
    return;
  }
  if (act === 'ebay-search') {
    if (!floorCur.directEbay?.loading) {
      prepareFloorSearchRetry(floorCur);
      renderFloorPricer();
    }
    return;
  }
  if (act === 'ebay') { if (!floorCur.ebayChecks?.loading && !floorCur.targetedEbay?.running) loadFloorEbayCheck(floorCur, Number(e.target.closest('[data-ebay-sale]')?.dataset.ebaySale)); return; }
  if (act === 'type') {
    floorCur.priceDraft = '';
    renderFloorPricer();
    const input = $('#floorPricer [data-floor-field="typed"]');
    input?.focus({ preventScroll: true });
    input?.select();
    return;
  }
  const row = e.target.closest('tr[data-sale]');
  if (row && !e.target.closest('a')) {
    const sale = floorSales(floorCur).find(s => s.i === Number(row.dataset.sale));
    if (floorEbayExcluded(sale?.verification)) { toast('This eBay listing was excluded by its original-listing check.', 'error'); return; }
    floorCur.pick = Number(row.dataset.sale);
    floorCur.typed = null;
    floorCur.priceDraft = null;
    renderFloorPricer();
  }
}

function onFloorPricerChange(e) {
  if (!floorCur) return;
  const field = e.target.dataset.floorField;
  if (field === 'manual') floorCur.manualMissing = e.target.checked;
  if (field === 'toyGroup') { floorCur.toyGroup = e.target.value; floorCur.pick = null; floorCur.typed = null; floorCur.priceDraft = null; }
  if (field === 'typed') {
    if (!floorEntryTarget(e.target) || !floorCommitEntry(floorCur, e.target.value)) return;
  }
  renderFloorPricer();
}

/* ---------------------------------------------------------------- the list */

const FROM_LABELS = { ai: 'AI market basis', switchgs: 'Loose Switch · in-stock GameStop', msrp: 'MSRP minus $5', standard: 'Standard-game baseline', sale: 'eBay sale', pcsale: 'PriceCharting sale', toyaverage: 'PriceCharting market average', pricecharting: 'PriceCharting', retailsell: 'PriceCharting retail sell', gamestop: 'GameStop', amazon: 'Amazon', amazonMid: 'Toward Amazon', ebay: 'eBay', typed: 'Typed' };

// A re-check's suggestion that differs from the list price (it.recheck = { price, basis, from, saleDate, at } or { error }).
const recheckChanged = (it) => !!globalThis.P2WDeadGames && !deadGameHeld(it.name, it.platform)
  && it.recheck?.price != null && (it.recheck.price !== it.price || it.recheck.condition && it.recheck.condition !== it.condition);
const floorReviewHtml = (it) => (it.reviewNotes || []).map((note) => `<div class="sub warn-text">Review: ${esc(note)}</div>`).join('');

function recheckHtml(it) {
  const rc = it.recheck;
  if (!rc) return '';
  if (!globalThis.P2WDeadGames || deadGameHeld(it.name, it.platform)) {
    return '<div class="sub warn-text">Price suggestion held pending playability review. Saved price kept.</div>';
  }
  if (rc.error) return `<div class="sub warn-text" title="${esc(rc.error)}">Couldn't re-check</div>`;
  const review = floorReviewHtml(rc);
  if (!recheckChanged(it)) return `<div class="sub">✓ Still this price</div>${review}`;
  const up = rc.price > it.price;
  return `<div class="sub recheck ${up ? 'up' : 'down'}">Now ${money(rc.price)} ${rc.price === it.price ? '' : up ? '▲' : '▼'}${rc.condition && rc.condition !== it.condition ? ` · ${esc(GAME_CONDITIONS[rc.condition])}` : ''}
    <button type="button" class="link" data-floor-use>Use</button><button type="button" class="link" data-floor-keep>Keep</button></div>${review}`;
}

function renderFloorList() {
  const items = floor.items;
  $('#floorBody').innerHTML = items.map((it) => `<tr data-id="${esc(it.id)}">
      <td class="item"><div class="item-name">${pcLink(it.pcId, it.name)}</div>${floorStashHtml(it.pcMarket)}${deadGameNotice(it.name, it.platform)}</td>
      <td>${esc(it.platform)}</td>
      <td>${esc(GAME_CONDITIONS[it.condition] || it.condition)}${it.manualMissing ? '<div class="sub">Manual missing</div>' : ''}</td>
      <td class="muted">${it.basis != null ? `${esc(FROM_LABELS[it.from] || '')} ${money(it.basis)}` : '—'}${it.saleDate ? `<div class="sub">${esc(it.saleDate)}</div>` : ''}${floorReviewHtml(it)}</td>
      <td class="num"><span class="money-input"><span>$</span><input type="text" inputmode="decimal" autocomplete="off" data-floor-price value="${esc(plain(it.price))}"${it.edited ? ' class="overridden" title="Edited by hand"' : ''} aria-label="Shelf price"></span>${recheckHtml(it)}</td>
      <td><button type="button" class="icon-btn" data-floor-remove title="Remove" aria-label="Remove">×</button></td>
    </tr>`).join('');
  $('#floorEmpty').hidden = items.length > 0;
  const total = items.reduce((sum, it) => sum + (it.price || 0), 0);
  $('#floorCount').textContent = items.length ? `${items.length} game${items.length === 1 ? '' : 's'} · ${money(total)} on the shelf` : '';
  const changes = items.filter((it) => recheckChanged(it) && !it.edited).length;
  $('#floorUseAll').hidden = !changes || floorRecheck.running;
  $('#floorUseAll').textContent = `Use ${changes} new price${changes === 1 ? '' : 's'}`;
  $('#floorRecheck').textContent = floorRecheck.running ? `Stop (${floorRecheck.done} of ${floorRecheck.total})` : 'Re-check prices';
  $('#floorRecheck').disabled = !items.length;
  renderFloorStatus();
}

/* ---------------------------------------------------------------- re-checking a saved list */

// Prices go stale: re-run every game on the list through today's sales, GameStop and Amazon, one at a time
// (the server keeps PriceCharting and Amazon to their rate limits). Changes are suggestions until staff
// press Use (or "Use N new prices", which skips prices edited by hand).
const floorRecheck = { running: false, stop: false, done: 0, total: 0 };
let floorEpoch = 0;

async function recheckFloorPrices() {
  if (floorRecheck.running) { floorRecheck.stop = true; return; }
  const items = floor.items.filter((it) => /^\d+$/.test(it.pcId || ''));
  if (!items.length) { toast('Nothing on the list can be re-checked.'); return; }
  Object.assign(floorRecheck, { running: true, stop: false, done: 0, total: items.length });
  renderFloorList();
  const epoch = floorEpoch; // opening or starting another session bumps it
  for (const it of items) {
    if (floorRecheck.stop || floorEpoch !== epoch) break;
    try {
      const product = floorWithCatalogEvidence(await PC.byId(it.pcId));
      const condition = floorCondition(product, it.condition);
      const pcMarket = floorGuideCents(product, condition);
      if (pcMarket && condition === it.condition) it.pcMarket = pcMarket;
      // A saved full check stays full even if AI is available and the guide
      // drops. A New item can have a separately quick CIB comparison.
      const cur = { product, condition, quickPricingEnabled: true,
        recheckQuick: { [condition]: !!it.quickPricing,
          cib: !!it.quickPricing || (condition === 'new' && !!it.cibReference?.quickPricing) },
        manualMissing: it.manualMissing, toyGroup: it.toyGroup, pick: null, typed: null };
      if (floorQuickPricing(cur)) {
        cur.quickSales = await fetchFloorQuickSales(product);
      } else {
        const quickCib = floorNeedsCibFloor(cur) && floorQuickPricing({ ...cur, condition:'cib' })
          ? fetchFloorQuickSales(product) : null;
        Object.assign(cur, await fetchFloorProductSales(product));
        if (quickCib) cur.quickSales = await quickCib;
        if (amazonSet) cur.amazon = await fetchFloorAmazon(product, it.condition).catch((err) => ({ error: err.message }));
        cur.gamestopStock = await fetchFloorGameStopStock(product, cur.gamestopUrl);
      }
      await runFloorTitleChecks(cur);
      if (floorQuickPricing(cur)) await checkFloorQuickLoose(cur, () => !floorRecheck.stop && floorEpoch === epoch);
      const { b, r } = floorResult(cur);
      it.recheck = r ? { price: r.price, condition, pcMarket, ...floorBasisInfo(b), at: new Date().toISOString() } : { error: b.need || 'no sales to go by' };
    } catch (err) {
      it.recheck = { error: err.message };
    }
    if (floorEpoch !== epoch) break;
    floorRecheck.done += 1;
    floor.dirty = true;
    saveFloorLocal();
    renderFloorList();
  }
  const stopped = floorRecheck.stop || floorEpoch !== epoch;
  Object.assign(floorRecheck, { running: false, stop: false });
  renderFloorList();
  const changed = floor.items.filter(recheckChanged).length;
  toast(`${stopped ? 'Stopped after' : 'Re-checked'} ${floorRecheck.done} game${floorRecheck.done === 1 ? '' : 's'}: ${changed ? `${changed} price${changed === 1 ? '' : 's'} changed` : 'no price changes'}.`);
}

function useRecheck(it) {
  if (!recheckChanged(it)) return false;
  const { price, basis, from, saleDate, reviewNotes = [] } = it.recheck;
  if (it.recheck.condition) {
    if (it.condition !== it.recheck.condition) it.pcMarket = it.recheck.pcMarket ?? null;
    it.condition = it.recheck.condition;
    if (it.condition !== 'cib') it.manualMissing = false;
  }
  Object.assign(it, { price, basis, from, saleDate, reviewNotes, quickPricing: !!it.recheck.quickPricing, edited: false });
  if (it.recheck.cibReference) it.cibReference = { ...it.recheck.cibReference };
  else delete it.cibReference;
  delete it.recheck;
  return true;
}

function useAllRechecks() {
  const todo = floor.items.filter((it) => recheckChanged(it) && !it.edited);
  if (!todo.length) return;
  todo.forEach(useRecheck);
  const skipped = floor.items.filter(recheckChanged).length;
  floor.dirty = true;
  saveFloorLocal();
  renderFloorList();
  toast(`Updated ${todo.length} price${todo.length === 1 ? '' : 's'}.${skipped ? ` ${skipped} edited by hand ${skipped === 1 ? 'was' : 'were'} left for you to decide.` : ''}`);
}

/* ---------------------------------------------------------------- shelf labels */

// Price labels on Avery 5160-size sheets (30 per letter page, 2⅝" × 1"), in list order.
function printFloorLabels() {
  if (!deadShelfReady(floor.items)) return;
  if (!floor.items.length) { toast('Nothing to print yet.'); return; }
  const labels = floor.items.map((it) => `<div class="label">
      <div class="label-name">${esc(it.name)}</div>
      <div class="label-sub">${esc([it.platform, `${GAME_CONDITIONS[it.condition] || it.condition}${it.manualMissing ? ', no manual' : ''}`].filter(Boolean).join(' · '))}</div>
      <div class="label-price">${money(it.price)}</div>
    </div>`);
  const pages = [];
  for (let i = 0; i < labels.length; i += 30) pages.push(`<div class="label-page">${labels.slice(i, i + 30).join('')}</div>`);
  $('#printArea').innerHTML = pages.join('');
  window.print();
}

function renderFloorStatus(msg) {
  const el = $('#floorStatus');
  if (msg) { el.textContent = msg; return; }
  if (floor.dirty) el.textContent = floor.id ? 'Unsaved changes' : (floor.items.length ? 'Not saved yet' : '');
  else el.textContent = floor.savedAt ? `Saved ${fmtTime(floor.savedAt)}` : '';
  $('#floorDelete').hidden = !floor.id;
}

function onFloorListChange(e) {
  const tr = e.target.closest('tr[data-id]');
  const it = tr && floor.items.find((x) => x.id === tr.dataset.id);
  if (!it || !e.target.matches('[data-floor-price]')) return;
  const cents = parseMoney(e.target.value);
  if (Number.isNaN(cents) || cents == null) { toast('Enter a price like 20', 'error'); e.target.value = plain(it.price); return; }
  if (cents !== it.price) Object.assign(it, { price: cents, edited: true });
  floor.dirty = true;
  saveFloorLocal();
  renderFloorList();
}

function onFloorListClick(e) {
  const tr = e.target.closest('tr[data-id]');
  const it = tr && floor.items.find((x) => x.id === tr.dataset.id);
  if (it && (e.target.closest('[data-floor-use]') || e.target.closest('[data-floor-keep]'))) {
    if (e.target.closest('[data-floor-use]')) { if (!useRecheck(it)) return; }
    else delete it.recheck;
    floor.dirty = true;
    saveFloorLocal();
    renderFloorList();
    return;
  }
  if (!e.target.closest('[data-floor-remove]')) return;
  const id = tr.dataset.id;
  floor.items = floor.items.filter((x) => x.id !== id);
  floor.dirty = true;
  saveFloorLocal();
  renderFloorList();
}

function floorListText() {
  const rows = floor.items.map((it) => [it.name, it.platform, `${GAME_CONDITIONS[it.condition] || it.condition}${it.manualMissing ? ' (no manual)' : ''}`, plain(it.price)]);
  return [['Game', 'System', 'Condition', 'Price'], ...rows].map((r) => r.join('\t')).join('\n');
}

async function copyFloorList() {
  if (!deadShelfReady(floor.items)) return;
  if (!floor.items.length) { toast('Nothing to copy yet.'); return; }
  try {
    await navigator.clipboard.writeText(floorListText());
    toast('Copied. Paste it into a spreadsheet.');
  } catch {
    toast("Couldn't copy here. Use Print list instead.", 'error');
  }
}

function printFloorList() {
  if (!deadShelfReady(floor.items)) return;
  if (!floor.items.length) { toast('Nothing to print yet.'); return; }
  const rows = floor.items.map((it) => `<tr><td>${esc(it.name)}${floorStashHtml(it.pcMarket)}${it.manualMissing ? '<div class="sub">Manual missing</div>' : ''}</td><td>${esc(it.platform)}</td>
    <td>${esc(GAME_CONDITIONS[it.condition] || it.condition)}</td><td class="num">${money(it.price)}</td></tr>`).join('');
  const meta = ['Floor pricing', floor.name, floor.staff, fmtTime(new Date().toISOString())].filter(Boolean);
  $('#printArea').innerHTML = `<h1>${esc(settings.shopName)}</h1><p class="print-meta">${meta.map(esc).join(' · ')}</p>
    <table><thead><tr><th>Game</th><th>System</th><th>Condition</th><th class="num">Price</th></tr></thead><tbody>${rows}</tbody>
    <tfoot><tr><td colspan="3">${floor.items.length} games</td><td class="num">${money(floor.items.reduce((s, it) => s + it.price, 0))}</td></tr></tfoot></table>`;
  window.print();
}

/* ---------------------------------------------------------------- saved sessions */

async function loadFloorSessions() {
  const sel = $('#floorOpen');
  try {
    const list = (await api('floor-sessions')) || [];
    sel.innerHTML = `<option value="">${list.length ? 'Open a saved session…' : 'No saved sessions yet'}</option>${list.map((s) => `<option value="${esc(s.id)}"${s.id === floor.id ? ' selected' : ''}>${esc(s.name)} · ${s.count} game${s.count === 1 ? '' : 's'} · ${esc(fmtTime(s.updated))}${s.staff ? ` · ${esc(s.staff)}` : ''}</option>`).join('')}`;
    sel.disabled = false;
  } catch (err) {
    sel.innerHTML = '<option value="">Saved sessions unavailable</option>';
    sel.disabled = true;
    sel.title = err.message;
  }
}

async function saveFloorSession() {
  floor.name = $('#floorName').value.trim();
  floor.staff = $('#floorStaff').value.trim();
  if (!floor.name) { toast('Name the session first.', 'error'); $('#floorName').focus(); return; }
  if (!floor.items.length) { toast('Price some games first.'); return; }
  renderFloorStatus('Saving…');
  try {
    // baseUpdated: the server refuses (409) if someone else saved this session since we opened or saved it.
    const r = await api('floor-sessions', { method: 'PUT', body: { id: floor.id, baseUpdated: floor.savedAt, name: floor.name, staff: floor.staff, items: floor.items } });
    Object.assign(floor, { id: r.id, savedAt: r.updated, dirty: false });
    saveFloorLocal();
    renderFloorStatus();
    toast('Session saved.');
    loadFloorSessions();
  } catch (err) {
    renderFloorStatus();
    if (err.status === 409 && err.data?.conflict) { floorSaveConflict(err.data.conflict); return; }
    toast(`Couldn't save: ${err.message}`, 'error');
  }
}

// Someone else saved this session after we opened it. Never overwrite their games: save ours as a copy.
function floorSaveConflict(c) {
  const who = c.staff ? `${c.staff} saved` : 'Someone saved';
  if (!confirm(`${who} “${floor.name}” at ${fmtTime(c.updated)}, after you opened it.\n\nOK: save your list as a separate copy, so both are kept.\nCancel: don't save (open the session again to see their version).`)) return;
  Object.assign(floor, { id: null, savedAt: null, name: `${floor.name} (copy)` });
  $('#floorName').value = floor.name;
  saveFloorSession();
}

function floorUnsavedOk() {
  const ok = !floor.dirty || !floor.items.length || confirm('This list has unsaved changes. Continue without saving them?');
  if (ok) floorEpoch += 1; // a re-check in progress belongs to the list being closed
  return ok;
}

async function openFloorSession(id) {
  if (!id) return;
  if (!floorUnsavedOk()) { $('#floorOpen').value = floor.id || ''; return; }
  try {
    const s = await api('floor-sessions', { params: { id } });
    Object.assign(floor, { id: s.id, name: s.name, staff: s.staff || '', items: s.items || [], dirty: false, savedAt: s.updated });
    saveFloorLocal();
    releaseFloorCard();
    showFloor();
  } catch (err) {
    toast(err.message, 'error');
    loadFloorSessions();
  }
}

function newFloorSession() {
  if (!floorUnsavedOk()) return;
  Object.assign(floor, { id: null, name: '', staff: '', items: [], dirty: false, savedAt: null });
  saveFloorLocal();
  releaseFloorCard();
  showFloor();
  $('#floorName').focus();
}

async function deleteFloorSession() {
  if (!floor.id || !confirm(`Delete the saved session "${floor.name}"? This can't be undone.`)) return;
  try {
    await api('floor-sessions', { method: 'DELETE', body: {}, params: { id: floor.id } });
    Object.assign(floor, { id: null, dirty: floor.items.length > 0, savedAt: null });
    saveFloorLocal();
    toast('Session deleted. The list is still here until you start a new one.');
    renderFloorStatus();
    loadFloorSessions();
  } catch (err) {
    toast(err.message, 'error');
  }
}

function wireFloor() {
  $('#floorHistory')?.addEventListener('toggle', () => {
    if ($('#floorHistory').open) void loadFloorHistory();
  });
  $('#floorHistoryForm')?.addEventListener('submit', event => {
    event.preventDefault();
    void loadFloorHistory();
  });
  if (window.P2WEbayHelper) window.P2WEbayHelper.onStatus = displayFloorHelperStatus;
  $('#floorHelperStatus')?.addEventListener('click', (event) => {
    if (event.target.closest('a')) $('#floorHelperUpdateHelp').open = true;
  });
  window.addEventListener('focus', () => { if (currentView === 'floor') refreshFloorHelperStatus(); });
  $('#fulcrumFiles').addEventListener('change', importFulcrumFiles);
  $('#fulcrumClear').addEventListener('click', clearFulcrum);
  $('#fulcrumFilter').addEventListener('input', renderFulcrum);
  $('#fulcrumReview').addEventListener('click', (e) => {
    const button = e.target.closest('[data-fulcrum-key]');
    const group = button && fulcrumData?.groups.get(button.dataset.fulcrumKey);
    if (!group) return;
    $('#floorScan').value = `${group.name} ${group.system}`;
    runFloorSearch($('#floorScan').value);
    $('#floorScan').focus();
    $('#floorScan').scrollIntoView({ block: 'center', behavior: 'smooth' });
  });
  const scan = $('#floorScan');
  const go = () => {
    const q = scan.value.trim();
    if (!q) return;
    if (/^\d{8,14}$/.test(q)) { scan.value = ''; floorScanUpc(q); return; }
    // Enter again on the same search picks the top result (handy right after a search).
    if (floorSearch.results?.length && floorSearch.q === q) { pickFloorGame(floorSearch.results[0]); return; }
    runFloorSearch(q);
  };
  scan.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); go(); }
    if (e.key === 'Escape') { scan.value = ''; closeFloorResults(); }
  });
  scan.addEventListener('input', () => { if (floorSearch.results || floorSearch.error || floorSearch.loading) closeFloorResults(); });
  $('#floorSearchBtn').addEventListener('click', () => { go(); scan.focus(); });
  $('#floorResults').addEventListener('click', (e) => {
    if (e.target.closest('[data-floor-variants-retry]')) { if (floorSearch.variantProduct) runFloorVariants(floorSearch.variantProduct); return; }
    const r = e.target.closest('.result');
    if (r) pickFloorGame(floorSearch.results[Number(r.dataset.i)]);
  });
  document.addEventListener('click', (e) => { if (!e.target.closest('.floor-scan, [data-fulcrum-key], [data-floor-act="variants"]') && !$('#floorResults').hidden) closeFloorResults(); });

  const pricer = $('#floorPricer');
  pricer.addEventListener('click', onFloorPricerClick);
  pricer.addEventListener('change', onFloorPricerChange);
  pricer.addEventListener('toggle', onFloorSalesToggle, true);
  pricer.addEventListener('input', floorEntryInput);
  pricer.addEventListener('keydown', floorEntryKey);
  // Let the click finish before a blur/change replaces the button.
  pricer.addEventListener('mousedown', e => {
    if (e.button === 0 && floorEntryTarget(document.activeElement)
      && e.target.closest('[data-floor-act], [data-floor-cond]')) e.preventDefault();
  });

  $('#floorBody').addEventListener('change', onFloorListChange);
  $('#floorBody').addEventListener('click', onFloorListClick);
  $('#floorBody').addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('input')) e.target.blur(); });
  $('#floorName').addEventListener('input', (e) => { floor.name = e.target.value; floor.dirty = true; saveFloorLocal(); renderFloorStatus(); });
  $('#floorStaff').addEventListener('input', (e) => { floor.staff = e.target.value; saveFloorLocal(); });
  $('#floorSave').addEventListener('click', saveFloorSession);
  $('#floorNew').addEventListener('click', newFloorSession);
  $('#floorDelete').addEventListener('click', deleteFloorSession);
  $('#floorOpen').addEventListener('change', (e) => openFloorSession(e.target.value));
  $('#floorCopy').addEventListener('click', copyFloorList);
  $('#floorPrint').addEventListener('click', printFloorList);
  $('#floorLabels').addEventListener('click', printFloorLabels);
  $('#floorRecheck').addEventListener('click', recheckFloorPrices);
  $('#floorUseAll').addEventListener('click', useAllRechecks);
}

const VIEWS = ['trade', 'bulk', 'floor', 'sky', 'dead', 'log', 'hardware', 'settings'];

function showView(name) {
  if (name === 'dead' && !$('#view-dead')) { toast('Update the shop-PC HTML and register together before opening Dead Games.', 'error'); return; }
  if (currentView === 'sky' && name !== 'sky') skyTester?.disconnect();
  currentView = name;
  for (const v of VIEWS) { const section = $(`#view-${v}`); if (section) section.hidden = v !== name; }
  $$('.tabs button').forEach((b) => b.classList.toggle('active', b.dataset.view === name));
  $('#totalsBar').hidden = name !== 'trade';
  if (name === 'log') loadLog();
  if (name === 'hardware') renderHardware();
  if (name === 'settings') {
    void showFloorAiUsage();
    if (settingsDirty) { renderTokenStatus(); renderAmazonStatus(); } else fillSettingsForm(); // keep unsaved edits
  }
  if (name === 'bulk') showBulk();
  if (name === 'floor') showFloor();
  if (name === 'dead') showDeadGames();
  if (name === 'trade') { renderLines(); focusScan(); }
}

let skyTester;
function wireEvents() {
  const skyTab = $('.tabs button[data-view="sky"]');
  if (typeof window !== 'undefined' && window.P2WSkylanders && skyTab && $('#view-sky')) {
    skyTester = window.P2WSkylanders.mount((view, query) => {
      showView(view);
      const input = $(view === 'trade' ? '#scanInput' : '#floorScan');
      input.value = query;
      if (view === 'trade') runPcSearch(query);
      else runFloorSearch(query);
      input.scrollIntoView({ block: 'center' });
    });
    skyTab.hidden = false;
  }
  wireDeadGames();
  wireFloor();
  $$('.tabs button').forEach((b) => b.addEventListener('click', () => showView(b.dataset.view)));
  $$('[data-goto]').forEach((b) => b.addEventListener('click', () => showView(b.dataset.goto)));

  const scan = $('#scanInput');
  scan.addEventListener('keydown', onScanKeydown);
  scan.addEventListener('input', onScanInput);
  $('#searchBtn').addEventListener('click', () => {
    const q = scan.value.trim();
    if (/^\d{8,14}$/.test(q)) { scan.value = ''; closeResults(); scanUpc(q); } else if (q) runPcSearch(q);
    scan.focus();
  });
  $('#results').addEventListener('click', onResultsClick);
  $('#customBtn').addEventListener('click', addCustom);
  $('#tradeSort').value = ['value-desc', 'value-asc'].includes(tradeSort) ? tradeSort : 'added';
  $('#tradeSort').addEventListener('change', (e) => {
    tradeSort = e.target.value;
    store.set('p2w-trade-sort', tradeSort);
    renderLines();
  });
  // The condition menu that opens the PriceCharting picker must not close it again.
  document.addEventListener('click', (e) => { if (!e.target.closest('.scan, [data-field="condition"]') && !$('#results').hidden) closeResults(); });

  const body = $('#lineBody');
  pinTradePayouts(body.closest('table'));
  body.addEventListener('change', onLineChange);
  body.addEventListener('click', onLineClick);
  body.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.matches('input')) { e.target.blur(); focusScan(); }
  });

  $('#customerName').value = trade.customer || '';
  $('#customerName').addEventListener('input', (e) => { trade.customer = e.target.value; saveTrade(); });

  $('#printBtn').addEventListener('click', printQuote);
  $('#holdBtn').addEventListener('click', holdTrade);
  $('#heldSelect').addEventListener('change', (e) => { const id = e.target.value; e.target.value = ''; resumeHeld(id); });
  renderHeld();
  $('#clearBtn').addEventListener('click', () => {
    if (trade.lines.length && !confirm('Clear this trade and start a new one?')) return;
    resetTrade();
  });

  // TCG bulk tab
  const bulkBox = $('#bulkGroups');
  bulkBox.addEventListener('input', onBulkInput);
  bulkBox.addEventListener('click', (e) => { if (e.target.closest('[data-bulk-retry]')) loadBulkRates(); });
  bulkBox.addEventListener('keydown', (e) => { // Enter moves to the next count, then to "Add to trade"
    if (e.key !== 'Enter' || !e.target.dataset.bulk) return;
    e.preventDefault();
    const all = $$('.bulk-count');
    (all[all.indexOf(e.target) + 1] || $('#bulkAdd')).focus();
  });
  $('#bulkAdd').addEventListener('click', addBulkToTrade);
  $('#bulkClear').addEventListener('click', () => {
    trade.bulk.counts = {};
    saveTrade();
    renderBulk();
  });

  // Editable cash total (totals bar)
  const cashTotal = $('#totalCash');
  cashTotal.addEventListener('focus', () => cashTotal.select());
  cashTotal.addEventListener('change', () => setCashTotal(cashTotal));
  cashTotal.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { cashTotal.blur(); focusScan(); }
    if (e.key === 'Escape') { cashTotal.value = money(tradeTotals().cash); cashTotal.blur(); focusScan(); }
  });
  $('#cashReset').addEventListener('click', () => {
    trade.cashTotal = null;
    saveTrade();
    renderTotals();
    cashTotal.value = money(tradeTotals().cash);
  });
  for (const selector of ['#totalCredit', '#payCredit']) {
    const input = $(selector);
    input.addEventListener('focus', () => input.select());
    input.addEventListener('change', () => setCreditTotal(input));
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); input.blur(); if (selector === '#totalCredit') focusScan(); }
      if (e.key === 'Escape') { e.preventDefault(); input.value = money(tradeTotals().credit); input.blur(); }
    });
  }
  $('#payCredit').addEventListener('input', () => { $('#completeForm').elements.payout.value = 'credit'; });
  $('#creditReset').addEventListener('click', resetCreditTotal);
  $('#payCreditReset').addEventListener('click', resetCreditTotal);

  // A barcode scanner types like a keyboard - if focus drifted off an input, send keystrokes to the scan box.
  document.addEventListener('keydown', (e) => {
    if (currentView !== 'trade' || e.ctrlKey || e.metaKey || e.altKey || e.key.length !== 1) return;
    if (e.target.closest?.('input, select, textarea')) return;
    scan.focus();
  });

  $('#hwFilter').addEventListener('input', renderHardware);
  $('#hwBody').addEventListener('change', onHwChange);
  $('#hwBody').addEventListener('click', (e) => {
    const tr = e.target.closest('[data-action="delete"]')?.closest('tr[data-id]');
    if (!tr) return;
    hardware = hardware.filter((h) => h.id !== tr.dataset.id);
    setHwDirty(true);
    renderHardware();
  });
  $('#hwAdd').addEventListener('click', () => {
    const h = { id: uid(), name: '', category: 'console', complete: null, unit: null, parts: null };
    hardware.unshift(h);
    $('#hwFilter').value = '';
    setHwDirty(true);
    renderHardware();
    $(`#hwBody tr[data-id="${h.id}"] [data-field="name"]`).focus();
  });
  $('#hwSave').addEventListener('click', saveHardware);
  $('#hwBuiltIn').addEventListener('click', addBuiltIns);
  $('#hwPasteToggle').addEventListener('click', () => { $('#hwPastePanel').hidden = false; $('#hwPasteText').focus(); });
  $('#hwPasteCancel').addEventListener('click', () => { $('#hwPastePanel').hidden = true; });
  $('#hwPasteApply').addEventListener('click', applyPaste);

  $('#settingsForm').addEventListener('submit', saveSettings);
  $('#settingsForm').addEventListener('input', () => setSettingsDirty(true));
  $('#settingsForm').addEventListener('change', () => setSettingsDirty(true));
  $('#rulesBody').addEventListener('input', renderRuleExamples);
  $('#rulesBody').addEventListener('change', renderRuleExamples);
  $('#dedAdd').addEventListener('click', () => {
    $('#dedBody').insertAdjacentHTML('beforeend', dedRowHtml({ id: uid(), label: '', appliesTo: 'game', amount: 0, resurface: false }));
    $('#dedBody tr:last-child [data-k="label"]').focus();
    setSettingsDirty(true);
  });
  $('#dedBody').addEventListener('click', (e) => {
    const row = e.target.closest('[data-action="del-ded"]')?.closest('tr');
    if (row) { row.remove(); setSettingsDirty(true); }
  });
  $('#settingsDiscard').addEventListener('click', () => fillSettingsForm());
  $$('[data-history]').forEach((b) => b.addEventListener('click', () => showHistory(b.dataset.history)));
  $$('.history-list').forEach((box) => box.addEventListener('click', (e) => {
    const [of, i] = (e.target.closest('[data-restore]')?.dataset.restore || '').split(':');
    if (of) restoreHistory(of, Number(i));
  }));
  $('#tokenSave').addEventListener('click', saveToken);
  $('#amzSave').addEventListener('click', saveAmazonKeys);
  $('#floorAiSave').addEventListener('click', () => configureFloorAi({ key: $('#floorAiKey').value.trim(), saveOnly: true }));
  $('#floorAiToggle').addEventListener('change', event => configureFloorAi({ enabled: event.target.checked }));
  $('#floorAiKeyFile').addEventListener('change', async (event) => {
    const input = event.target, file = input.files[0];
    if (!file) return;
    const field = $('#floorAiKey'), status = $('#floorAiStatus');
    field.value = '';
    try {
      if (file.size > 65536) throw new Error();
      const contents = await file.text();
      const match = contents.match(/^[ \t]*(?:export[ \t]+)?OPENAI_API_KEY[ \t]*=[ \t]*(['"]?)(sk-[A-Za-z0-9_-]{20,500})\1[ \t]*(?:#.*)?\r?$/m);
      if (!match) throw new Error();
      field.value = match[2];
      status.textContent = 'Key loaded. Select Save key.';
    } catch {
      status.textContent = 'Could not read OPENAI_API_KEY from this file.';
    } finally {
      input.value = '';
    }
  });
  $('#amzTest').addEventListener('click', testAmazonKeys);
  $('#amzClear').addEventListener('click', clearAmazonKeys);
  $('#tokenTest').addEventListener('click', testToken);
  $('#passwordSave').addEventListener('click', changePasswords);
  $('#authForm').addEventListener('submit', submitAuth);
  $('#logoutBtn').addEventListener('click', logout);

  // Split payout (totals bar)
  $('#splitBtn').addEventListener('click', () => {
    trade.split = { by: 'cash', amount: null };
    saveTrade();
    renderTotals();
    $('#splitCash').focus();
  });
  // Type the cash or the store credit the customer wants; the other box fills in.
  for (const [by, sel] of Object.entries(SPLIT_INPUTS)) {
    $(sel).addEventListener('input', (e) => {
      const cents = parseMoney(e.target.value);
      if (!Number.isNaN(cents)) trade.split = { by, amount: cents };
      saveTrade();
      renderTotals();
    });
    $(sel).addEventListener('change', (e) => {
      const t = tradeTotals();
      if (trade.split.by === by && trade.split.amount != null) {
        if (trade.split.amount > t[by]) {
          trade.split.amount = t[by];
          toast(by === 'cash' ? `Cash can't be more than the ${money(t.cash)} cash total.`
            : `Store credit can't be more than the ${money(t.credit)} store credit total.`);
        }
        trade.split.amount = roundTotal(trade.split.amount);
      }
      e.target.value = splitShown(t, by);
      saveTrade();
      renderTotals();
    });
    $(sel).addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.target.blur(); focusScan(); } });
  }
  $('#splitClear').addEventListener('click', () => {
    trade.split = null;
    saveTrade();
    renderTotals();
    focusScan();
  });

  // Complete trade dialog
  $('#completeBtn').addEventListener('click', openComplete);
  $('#completeSave').addEventListener('click', () => saveCompleted(false));
  $('#completePrint').addEventListener('click', () => saveCompleted(true));
  $('#completePcMatches').addEventListener('click', (e) => {
    const id = e.target.closest('[data-pc-match]')?.dataset.pcMatch;
    const line = trade.lines.find((l) => l.id === id);
    if (!line) return;
    $('#completeDialog').close();
    openPcPicker(line, line.condition, true);
  });
  $('#completeDialog [data-close]').addEventListener('click', () => $('#completeDialog').close());
  // Keep what was typed if the dialog is cancelled and reopened; the customer box mirrors the top bar's.
  $('#staffName').addEventListener('input', (e) => { trade.staff = e.target.value; saveTrade(); });
  $('#completeCustomer').addEventListener('input', (e) => {
    trade.customer = e.target.value;
    $('#customerName').value = e.target.value;
    saveTrade();
  });
  $('#completeDialog').addEventListener('close', focusScan);
  for (const [by, sel] of Object.entries(PAY_SPLIT_INPUTS)) {
    $(sel).addEventListener('input', () => {
      dialogSplitBy = by;
      $('#completeForm').elements.payout.value = 'split';
      updateDialogSplit();
    });
    $(sel).addEventListener('change', (e) => { // show the whole-dollar amount that will be paid
      if (dialogSplitBy !== by) return;
      const s = splitPayout(tradeTotals(), parseMoney(e.target.value), by);
      if (s) e.target.value = plain(s[by]);
    });
  }

  // Trade log
  $('#logSearchBtn').addEventListener('click', loadLog);
  $$('#logSearch, #logFrom, #logTo').forEach((el) => el.addEventListener('keydown', (e) => { if (e.key === 'Enter') loadLog(); }));
  $('#logToday').addEventListener('click', () => {
    $('#logFrom').value = $('#logTo').value = localDay();
    loadLog();
  });
  $('#logExport').addEventListener('click', exportLog);
  $('#logBody').addEventListener('click', onLogClick);
  $('#logBody').addEventListener('change', (e) => {
    if (e.target.matches('[data-f="payoutType"]')) logEditPayoutFill(e.target.closest('.log-edit'));
  });
  // Typing the payout amounts sets "Customer took" to match them (cash, store credit, or split).
  $('#logBody').addEventListener('input', (e) => {
    if (!e.target.matches('[data-k="payoutCash"], [data-k="payoutCredit"]')) return;
    const box = e.target.closest('.log-edit');
    const cents = (k) => parseMoney($(`[data-k="${k}"]`, box).value) || 0;
    const kind = payoutKind({ cash: cents('payoutCash'), credit: cents('payoutCredit') });
    if (kind) $('[data-f="payoutType"]', box).value = kind;
  });

  window.addEventListener('beforeunload', (e) => { if (hwDirty || settingsDirty) { e.preventDefault(); e.returnValue = ''; } });
}

/* ================================================================== sourced console playability */
function deadGameMatch(name, system) {
  return globalThis.P2WDeadGames?.match(name, system) || null;
}
function deadGameHeld(name, system) {
  return !!deadGamePolicy(deadGameMatch(name, system))?.shelfHold;
}

// Store handling is separate from the research classification and trade offer math.
function deadGamePolicy(e) {
  if (!e) return null;
  if (e.category === 'unplayable') return {
    title: 'STOP: completely unplayable on this console',
    instruction: 'Do not buy or sell as ordinarily playable. Menus or a title screen are not gameplay.',
    shelfHold: true,
  };
  if (e.category === 'conditional') return {
    title: 'STOP: not normally playable - unofficial or special setup',
    instruction: 'Do not buy or sell as ordinarily playable. Verify and explain the unofficial service or special setup with a manager. This is separate from a confirmed completely dead game.',
    shelfHold: true,
  };
  if (e.normalPlay === 'requires-lan') return {
    title: 'SETUP REQUIRED: LAN-only gameplay, not solo disc play',
    instruction: 'Not completely dead: LAN gameplay exists. Do not buy or sell as ordinary solo disc play; verify and explain the extra compatible systems and network setup with a manager.',
    shelfHold: true,
  };
  if (e.category === 'upcoming') return {
    title: 'VERIFY: new-owner playability uncertain - not confirmed dead',
    instruction: 'Check used-copy setup and remaining single-player before selling as ordinarily playable. A future closure date is not proof that all gameplay is gone.',
    shelfHold: false,
  };
  return null; // Offline-playable exclusions such as Evolve are not warnings.
}

function deadGameNotice(name, system, checkpoint = 'Pricing') {
  const reg = globalThis.P2WDeadGames;
  if (!reg) return '<div class="dead-callout">Playability register unavailable. Reload the calculator or update the shop-PC files before shelving.</div>';
  const e = reg.match(name, system);
  const policy = deadGamePolicy(e);
  if (!policy) return ''; // Exact editions only; title prefixes must not flag successors.
  return '<div class="dead-callout dead-staff-warning dead-' + esc(e.category) + '" role="note" aria-label="' + esc(checkpoint) + ' playability checkpoint">'
    + '<span class="eyebrow">' + esc(checkpoint) + ' checkpoint</span><strong class="dead-warning-title">' + esc(policy.title) + '</strong>'
    + '<p class="dead-warning-instruction">' + esc(policy.instruction) + '</p><p>' + esc(e.caveats) + '</p><span class="muted">Reviewed ' + esc(e.reviewedAt) + '.</span> '
    + '<button type="button" class="link" data-dead-find="' + esc(e.title) + '">Evidence &amp; edition</button></div>';
}

function showDeadGames() {
  const reg = globalThis.P2WDeadGames;
  if (!reg) {
    $('#deadMetadata').textContent = 'Register unavailable. Update dead-games.js with the calculator frontend; no playability check has completed.';
    $('#deadEntries').innerHTML = '';
    $('#deadExport').disabled = true;
    return;
  }
  const d = reg.data, category = $('#deadCategory').value;
  $('#deadExport').disabled = false;
  const systems = [...new Set(d.entries.flatMap((e) => e.platforms))].sort();
  if ($('#deadPlatform').options.length === 1) {
    $('#deadPlatform').innerHTML += systems.map((s) => '<option>' + esc(s) + '</option>').join('');
  }
  $('#deadSummary').innerHTML = Object.entries(reg.labels).map(([k, label]) =>
    '<button type="button" class="dead-stat dead-' + k + (category === k ? ' selected' : '') + '" data-dead-category="' + k
    + '" aria-pressed="' + (category === k) + '"><strong>' + d.entries.filter((e) => e.category === k).length
    + '</strong><span>' + esc(label) + '</span></button>').join('');
  const rows = reg.filter($('#deadSearch').value, $('#deadPlatform').value, category);
  $('#deadCount').textContent = rows.length + ' of ' + d.entries.length + ' register entries. Counts describe entries, some covering several consoles.';
  $('#deadMetadata').innerHTML = 'Snapshot revision ' + d.revision + ' · Updated ' + esc(d.updatedAt) + '. '
    + esc(d.notice) + ' <a href="' + esc(d.sourceRegister) + '" target="_blank" rel="noopener noreferrer">Source register (access required)</a>';
  $('#deadEntries').innerHTML = rows.length ? rows.map((e) =>
    '<article class="panel dead-card dead-' + e.category + '"><div class="dead-card-head"><div><h2>' + esc(e.title)
    + '</h2><div class="muted">' + esc(e.platforms.join(' · ')) + '</div></div><span class="dead-label">' + esc(reg.labels[e.category])
    + '</span></div><p><strong>' + esc(e.classification) + '</strong></p>'
    + (deadGamePolicy(e) ? '<p class="dead-card-policy"><strong>Store handling:</strong> ' + esc(deadGamePolicy(e).title) + '. ' + esc(deadGamePolicy(e).instruction) + '</p>' : '')
    + '<dl><dt>Exact edition</dt><dd>' + esc(e.edition)
    + '</dd><dt>Closure / effective date</dt><dd>' + esc(e.effective) + '</dd><dt>Evidence reviewed</dt><dd>' + esc(e.reviewedAt)
    + ' · First listed here ' + esc(e.firstListed) + '</dd></dl><p>' + esc(e.caveats)
    + '</p><div class="dead-sources" aria-label="Evidence sources">' + e.sources.map((s) => '<a href="' + esc(s.url)
    + '" target="_blank" rel="noopener noreferrer">' + esc(s.label) + '</a>').join('')
    + '</div></article>').join('') : '<div class="panel"><h2>No entries match these filters</h2><p>Absence from the starter register does not verify playability. Clear filters or check the exact edition with a manager.</p></div>';
  const overrides = settings.guide.deadGames || [];
  $('#deadOverrides').hidden = !overrides.length && settings.guide.enabled;
  const conflicts = overrides.filter((s) => d.entries.some((e) => e.category === 'offline'
    && e.aliases.some((a) => baseTitle(a) === baseTitle(s))));
  $('#deadOverrides').innerHTML = (overrides.length ? '<strong>Independent manager overrides are configured.</strong> They apply to matching titles on every platform when the buying guide is enabled, separately from this register: '
    + overrides.map(esc).join(', ') + '.' : '')
    + (conflicts.length ? '<p><strong>Conflict with offline-playable evidence:</strong> ' + conflicts.map(esc).join(', ')
      + '. A manager must review this policy in Settings. No custom rule was removed.</p>' : '')
    + (!settings.guide.enabled ? '<p>The buying guide is disabled; automatic trade-in restrictions are off. Shelf playability holds still apply.</p>' : '');
  $('#deadChanges').innerHTML = '<ul>' + d.changes.slice().reverse().map((c) => '<li>' + esc(c.date) + ' · '
    + esc({ coverage: 'New coverage', shutdown: 'Verified shutdown', status: 'Classification change', correction: 'Correction', review: 'Evidence review', policy: 'Store handling policy' }[c.type])
    + ': ' + esc(c.summary) + '</li>').join('') + '</ul>';
}

function deadShelfReady(items) {
  if (!globalThis.P2WDeadGames) {
    toast('Playability register unavailable. Reload or update the shop-PC frontend before shelving.', 'error');
    return false;
  }
  const held = items.filter((it) => deadGameHeld(it.name, it.platform));
  if (held.length) {
    toast('Shelf hold: ' + held.map((it) => it.name + ' (' + it.platform + ')').join(', ') + '. Check Dead Games; saved prices were kept.', 'error');
    return false;
  }
  return true;
}

function wireDeadGames() {
  // Old updaters can leave old HTML in place. Preserve the existing calculator
  // and show the unavailable-register hold rather than throwing during startup.
  if (!$('#deadSearch')) return;
  for (const id of ['deadSearch', 'deadPlatform', 'deadCategory']) {
    $('#' + id).addEventListener(id === 'deadSearch' ? 'input' : 'change', showDeadGames);
  }
  $('#deadClear').addEventListener('click', () => {
    $('#deadSearch').value = ''; $('#deadPlatform').value = ''; $('#deadCategory').value = ''; showDeadGames();
  });
  document.addEventListener('click', (e) => {
    const cat = e.target.closest('[data-dead-category]');
    if (cat) { $('#deadCategory').value = $('#deadCategory').value === cat.dataset.deadCategory ? '' : cat.dataset.deadCategory; showDeadGames(); }
    const find = e.target.closest('[data-dead-find]');
    if (find) { $('#deadSearch').value = find.dataset.deadFind; $('#deadCategory').value = ''; $('#deadPlatform').value = ''; showView('dead'); }
  });
  $('#deadExport').addEventListener('click', () => {
    const d = globalThis.P2WDeadGames?.data;
    if (!d) return;
    const url = URL.createObjectURL(new Blob([JSON.stringify(d, null, 2) + '\n'], { type: 'application/json' }));
    const a = document.createElement('a'); a.href = url; a.download = 'p2w-dead-games-r' + d.revision + '.json'; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
}

/* ================================================================== login (website only) */

function showAuth(mode) {
  floorHistoryRequest++;
  if ($('#floorHistory')) {
    $('#floorHistory').open = false;
    $('#floorHistoryRows').innerHTML = '';
    $('#floorHistoryQuery').value = '';
  }
  skyTester?.disconnect();
  clearFulcrum();
  auth.mode = mode;
  currentView = 'auth';
  for (const v of VIEWS) { const section = $(`#view-${v}`); if (section) section.hidden = true; }
  $('#view-auth').hidden = false;
  $('.tabs').hidden = true;
  $('#totalsBar').hidden = true;
  $('#demoBanner').hidden = true;
  $('#account').hidden = true;
  $('#authTitle').textContent = mode === 'setup' ? 'First-time setup' : 'Staff login';
  $('#setupFields').hidden = mode !== 'setup';
  $('#loginFields').hidden = mode !== 'login';
  $('#authSubmit').textContent = mode === 'setup' ? 'Finish setup' : 'Log in';
  $(mode === 'setup' ? '#setupCode' : '#loginPassword').focus();
}

async function submitAuth(e) {
  e.preventDefault();
  const f = e.target.elements;
  const error = $('#authError');
  error.textContent = '';
  try {
    if (auth.mode === 'setup') {
      if (f.managerPassword.value !== f.managerPassword2.value) throw new Error("The two manager passwords don't match.");
      await api('setup', {
        method: 'POST',
        body: { code: f.setupCode.value, managerPassword: f.managerPassword.value, staffPassword: f.staffPassword.value, token: f.setupToken.value.trim() },
      });
    } else {
      await api('login', { method: 'POST', body: { password: f.loginPassword.value } });
    }
    e.target.reset();
    await startApp(await api('status'));
  } catch (err) {
    error.textContent = err.message;
  }
}

async function logout() {
  if (hwDirty && !confirm('You have unsaved hardware price changes. Log out anyway?')) return;
  try { await api('logout', { method: 'POST', body: {} }); } catch { /* cookie is cleared server-side; show login regardless */ }
  auth.role = null;
  setHwDirty(false);
  showAuth('login');
}

async function changePasswords() {
  const staffPassword = $('#newStaffPassword').value;
  const managerPassword = $('#newManagerPassword').value;
  const status = $('#passwordStatus');
  try {
    await api('passwords', { method: 'PUT', body: { staffPassword, managerPassword } });
    $('#newStaffPassword').value = '';
    $('#newManagerPassword').value = '';
    status.textContent = 'Passwords changed ✓ Every other device will need to log in again with the new password.';
  } catch (err) {
    status.textContent = err.message;
  }
}

// Staff can run trade-ins; only managers see the Hardware Prices and Settings tabs.
function applyRole() {
  const manager = isManager();
  $$('.tabs button[data-view="hardware"], .tabs button[data-view="settings"]').forEach((b) => { b.hidden = !manager; });
  $('.tabs').hidden = false;
  $('#account').hidden = !auth.enabled;
  $('#accountRole').textContent = manager ? 'Manager' : 'Staff';
  $('#passwordPanel').hidden = !(auth.enabled && manager);
  $$('.history-panel').forEach((p) => { p.hidden = !(auth.enabled && manager); }); // the shop PC's server keeps no history
}

/* ================================================================== startup */

async function startApp(status) {
  auth.role = status.role;
  tokenSet = !!status.tokenSet;
  floorAiSet = !!status.floorAiSet;
  $('#floorAiPanel').hidden = !(status.auth && status.role === 'manager' && 'floorAiSet' in status);
  floorAiKeySaved = !!status.floorAiKeySaved;
  $('#floorAiKeySettings').open = !floorAiKeySaved;
  renderFloorAiSetting();
  amazonSet = !!status.amazonSet;
  amazonSandbox = !!status.amazonSandbox;
  const [saved, hw] = await Promise.all([api('settings'), api('hardware')]);
  settings = mergeSettings(saved);
  // First run (or a list saved before per-condition prices existed): load the Game Buying Guide prices.
  if (Array.isArray(hw) && hw.length && hw.every((h) => 'unit' in h)) {
    hardware = hw;
  } else {
    hardware = seedHardware();
    if (isManager()) await api('hardware', { method: 'PUT', body: hardware });
  }
  $('#view-auth').hidden = true;
  migrateCustomLines();
  migrateToyPortalLines();
  applyHardwareMatches();
  applyRole();
  renderTokenStatus();
  showView('trade');
  ensureTradeConsoleReferences();
}

async function init() {
  wireEvents();
  try {
    const status = await api('status');
    auth.enabled = !!status.auth;
    if (status.setupNeeded) showAuth('setup');
    else if (auth.enabled && !status.role) showAuth('login');
    else await startApp(status);
  } catch (err) {
    toast(err.message, 'error');
  }
}

init();
