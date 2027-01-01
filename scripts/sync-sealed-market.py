"""Build the staff sealed market during site deployment. Never query TCGCSV per scan."""
import json
import re
import time
from datetime import datetime
from decimal import Decimal
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

# English Pokémon, TCGplayer category 3. Only active sets on the shop buy list.
GROUPS = {
    24831: "Delta Reign",
    24722: "30th Celebration",
    24688: "Pitch Black",
    24655: "Chaos Rising",
    24587: "Perfect Order",
    24541: "Ascended Heroes",
    24448: "Phantasmal Flames",
    24380: "Mega Evolution",
    24325: "Black Bolt",
    24326: "White Flare",
    24269: "Destined Rivals",
    24073: "Journey Together",
    23821: "Prismatic Evolutions",
    23651: "Surging Sparks",
    23537: "Stellar Crown",
    23529: "Shrouded Fable",
    23473: "Twilight Masquerade",
    23381: "Temporal Forces",
    23353: "Paldean Fates",
    23286: "Paradox Rift",
    23237: "151",
    23228: "Obsidian Flames",
    23120: "Paldea Evolved",
    22873: "Scarlet & Violet",
    17688: "Crown Zenith",
    3170: "Silver Tempest",
    3118: "Lost Origin",
    3064: "Pokémon GO",
    3040: "Astral Radiance",
    2948: "Brilliant Stars",
    2906: "Fusion Strike",
    2867: "Celebrations",
    2848: "Evolving Skies",
    2807: "Chilling Reign",
    2765: "Battle Styles",
    2754: "Shining Fates",
    2701: "Vivid Voltage",
    2685: "Champion's Path",
    2675: "Darkness Ablaze",
    2626: "Rebel Clash",
    2585: "Sword & Shield",
    2534: "Cosmic Eclipse",
    2480: "Hidden Fates",
    2464: "Unified Minds",
    2420: "Unbroken Bonds",
    2409: "Detective Pikachu",
    2377: "Team Up",
    2328: "Lost Thunder",
    2295: "Dragon Majesty",
    2278: "Celestial Storm",
    2209: "Forbidden Light",
    2178: "Ultra Prism",
    2071: "Crimson Invasion",
    2054: "Shining Legends",
    1957: "Burning Shadows",
    1919: "Guardians Rising",
    1863: "Sun & Moon",
}

# Missing or alternate retail barcodes, keyed by exact TCGplayer product.
# Source for each cross-check: https://www.target.com/p/-/A-<TCIN in comment>
RETAIL = {
    502000: "820650853210",  # 88897904
    503313: "820650853159",  # 88897899
    502005: "820650855412",  # 88897906
    593355: "196214105133",  # 1011206804
    600518: "196214112544",  # 93954446
    630431: "196214129290",  # 94681770
    630689: "196214113619",  # 94636860
    630696: "196214129283",  # 94681785
    528040: "820650856181",  # 89432659
    668496: "196214132474",  # 95082118
    668541: "196214141506",  # 95120834
    543845: "820650857980",  # 91619960
    543852: "820650853982",  # 91619954
    552999: "820650858536",  # 91600215
    553031: "820650413094",  # 92436710
    610930: "196214108554",  # 93803439
    610953: "196214108417",  # 94300074
    672401: "196214152038",  # 95230445
    672396: "196214150478",  # 95230447
    493974: "820650853661",  # 88164371
    496914: "820650853623",  # 88164376
    712102: "196214165809",  # 1012793604
    712097: "196214165823",  # 1013166578
    541017: "820650853197",  # 89952655
    557350: "820650859229",  # 91619912
    557345: "820650858550",  # 91619942
    527562: "820650858963",  # 94091405
}


def barcode(value):
    digits = re.sub(r"[-\s]", "", str(value))
    if not re.fullmatch(r"[0-9]{12,14}", digits):
        return None
    if not int(digits) or sum(int(n) * (1 if i % 2 == 0 else 3) for i, n in enumerate(digits[::-1])) % 10:
        return None
    return digits.lstrip("0").zfill(12)


def package(title):
    """Only single retail units with a known rate. Never strip a case/display suffix."""
    name = re.sub(r"[^a-z0-9]+", " ", title.lower()).strip()
    if re.search(r"\b(case|display|set of|art bundle|half|lot|empty|code|japanese|costco|sam s club|bundle pack)\b", name) or "+" in title:
        return None
    if "bundle" in name and not name.endswith("booster bundle"):
        return None
    if re.search(r"\b[2-9] pack\b", name) and "blister" not in name:
        return None
    for pattern, kind in [
        (r"elite trainer box", "Elite Trainer Box"),
        (r"booster box", "Booster Box"),
        (r"booster bundle", "Booster Bundle"),
        (r"ultra premium collection", "UPC"),
        (r"super premium collection", "SPC"),
        (r"mini tin", "Mini Tin"),
        (r"tin", "Full-Size Tin"),
        (r"ex (?:box|collection)", "EX Box"),
        (r"(?:battle|theme|play) deck", "Play Deck"),
        (r"(?:[2-9]|two|three|four) pack blisters?", "Multi-pack Blister"),
        (r"blisters?|sleeved booster pack", "Blister"),
        (r"booster pack$", "Loose Booster Pack"),
    ]:
        if re.search(r"\b" + pattern + r"\b", name):
            return kind
    return None


def group_rows(group, products, prices):
    markets = {}
    for quote in prices:
        if quote.get("subTypeName") == "Normal":
            value = quote.get("marketPrice")
            cents = Decimal(str(value)) * 100 if value is not None else 0
            pid = quote["productId"]
            markets[pid] = int(cents) if pid not in markets and 0 < cents <= 100000000 and int(cents) == cents else None
    for product in products:
        if product["categoryId"] != 3 or product["groupId"] != group:
            raise ValueError("Wrong Pokémon group")
        fields = product["extendedData"]
        if any(f["name"] in ("Rarity", "Number", "Card Type") for f in fields):
            continue
        pid, name = product["productId"], product["name"]
        codes = {barcode(f["value"]) for f in fields if f["name"] == "UPC"}
        codes.add(barcode(RETAIL.get(pid)))
        codes.discard(None)
        kind = None if product["presaleInfo"]["isPresale"] else package(name)
        # Retain conflicts even if one variant is unsupported or unpriced.
        if kind or codes:
            yield dict(id=pid, name=name, set=GROUPS[group], product=kind,
                       codes=sorted(codes), market=markets.get(pid) if kind else None)


def fetch(path):
    # https://tcgcsv.com/docs — identify the app and space requests.
    time.sleep(.15)
    request = Request("https://tcgcsv.com/" + path, headers={"User-Agent": "Play2WinSealedSync/1.0"})
    for attempt in range(3):
        try:
            with urlopen(request, timeout=15) as response:
                return response.read().decode("utf-8")
        except (URLError, TimeoutError) as error:
            if attempt == 2 or (isinstance(error, HTTPError) and error.code < 500):
                raise
            time.sleep(2 ** attempt)


def collection(group, resource):
    data = json.loads(fetch(f"tcgplayer/3/{group}/{resource}"))
    rows = data["results"]
    if not data["success"] or not rows or len(rows) != data.get("totalItems", len(rows)):
        raise ValueError("Incomplete TCGCSV collection")
    return rows


def refresh(previous):
    stamp = datetime.fromisoformat(fetch("last-updated.txt").strip())
    updated = int(stamp.timestamp())
    if updated <= previous.get("updated", 0):
        return previous
    if updated > time.time() + 3600:
        raise ValueError("Future market timestamp")
    items = []
    for group in GROUPS:
        items.extend(group_rows(group, collection(group, "products"), collection(group, "prices")))
    if len({r["id"] for r in items}) != len(items) or sum(bool(r["market"]) for r in items) < 300:
        raise ValueError("Incomplete sealed market")
    return {"updated": updated, "items": items}


def main():
    cache = Path(".github/sealed-cache/market.json")
    previous = json.loads(cache.read_text()) if cache.exists() else {}
    try:
        data = refresh(previous)
    except Exception as error:
        print(f"::warning::Sealed market sync failed ({type(error).__name__}: {error}). Keeping last complete snapshot.")
        data = previous
    if not data:
        return  # Never block unrelated site releases. Manual entry stays available.
    body = json.dumps(data, separators=(",", ":"), allow_nan=False)
    cache.parent.mkdir(exist_ok=True)
    cache.write_text(body)
    # Direct requests exit without returning data. The authenticated API reads the JSON tail.
    Path("_site/trade-in/sealed-market.php").write_text("<?php exit; __halt_compiler();\n" + body)
    print("Sealed market", data["updated"], len(data["items"]), "products")


if __name__ == "__main__":
    main()
