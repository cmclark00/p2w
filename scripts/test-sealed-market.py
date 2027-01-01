"""Offline TCGCSV ingestion checks. Run from the repository root."""
import runpy

sync = runpy.run_path("scripts/sync-sealed-market.py")
barcode, package, rows = (sync[k] for k in ("barcode", "package", "group_rows"))
assert all(barcode(code) == code for code in sync["RETAIL"].values())
assert barcode("0-820650-853159") == barcode("00820650853159") == "820650853159"
assert barcode("820650853150") is None
assert barcode("000000000000") is None
assert package("151 Elite Trainer Box") == "Elite Trainer Box"
assert package("151 Ultra-Premium Collection") == "UPC"
assert package("151: Zapdos ex Collection") == "EX Box"
assert package("Silver Tempest Mini Tin [Example]") == "Mini Tin"
assert package("Ascended Heroes Tin [Example]") == "Full-Size Tin"
assert package("3-Pack Blisters [A]") == "Multi-pack Blister"
assert package("Twilight Masquerade Booster Pack") == "Loose Booster Pack"
assert package("Evolving Skies Sleeved Booster Pack") == "Blister"
for title in ("151 Booster Bundle Display", "Booster Box Case", "Booster Pack Art Bundle [Set of 4]",
              "Mini Tin 4-Pack", "Booster Bundle + Surprise Box", "Half Booster Box", "Code Card - Elite Trainer Box"):
    assert not package(title), title

product = dict(groupId=23237, categoryId=3, productId=503313, name="151 Elite Trainer Box",
               extendedData=[], presaleInfo={"isPresale": False})
quote = dict(productId=503313, subTypeName="Normal", marketPrice=45.51, lowPrice=10)
def result(prices):
    return list(rows(23237, [product], prices))[0]

assert result([quote]) == dict(id=503313, name=product["name"], set="151", product="Elite Trainer Box",
                               market=4551, codes=["820650853159"])
for bad in (None, 0, -2, 4.001):
    assert result([dict(quote, marketPrice=bad)])["market"] is None
for bad in ([quote, quote], [dict(quote, productId=42)], [dict(quote, subTypeName="Holofoil")], []):
    assert result(bad)["market"] is None
product["presaleInfo"]["isPresale"] = True
assert result([quote])["market"] is None
product["extendedData"] = [{"name": "Number", "value": "42"}]
assert not list(rows(23237, [product], [quote]))
previous = {"updated": 1704067200, "items": []}
sync["refresh"].__globals__["fetch"] = lambda path: "2024-01-01T00:00:00+0000" if path == "last-updated.txt" else None
assert sync["refresh"](previous) is previous
print("Sealed TCGplayer import, barcode, packaging, price and reuse checks passed.")
