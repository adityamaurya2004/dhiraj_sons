"""Stateless English -> Hindi & Gujarati retail product name translator.

Zero product data is persisted to disk or database. Uses strict HTTPS connection
to translate.googleapis.com with an offline retail glossary + phonetic fallback.
"""
from concurrent.futures import ThreadPoolExecutor
import http.client
import json
import os
import re
import urllib.parse

# Common Indian retail / ERP abbreviations normalized before translation
ERP_ABBREVIATIONS: dict[str, str] = {
    "CDR": "Conditioner",
    "COND": "Conditioner",
    "HON": "Honey",
    "LEM": "Lemon",
    "CLEANSI": "Cleansing",
    "CLEANS": "Cleansing",
    "MAYONAISE": "Mayonnaise",
    "MAYO": "Mayonnaise",
    "CAD": "Cadbury",
    "PO": "Pouch",
    "BTL": "Bottle",
    "PKT": "Packet",
    "SHAMP": "Shampoo",
    "DET": "Detergent",
    "LIQ": "Liquid",
    "PWD": "Powder",  # nosec B105 - retail product abbreviation
    "PWDR": "Powder",  # nosec B105 - retail product abbreviation
    "CHOC": "Chocolate",
    "BISC": "Biscuit",
    "BISCUITS": "Biscuits",
    "STRW": "Strawberry",
    "VAN": "Vanilla",
    "ORG": "Original",
    "SPL": "Special",
    "PREM": "Premium",
    "CLSC": "Classic",
}

PRESERVE_UPPER_WORDS = {"MDH", "VIP", "SPF", "XL", "XXL", "XXXL", "LED", "USB", "MRP"}

OFFLINE_GLOSSARY: dict[str, tuple[str, str]] = {
    "oil": ("तेल", "તેલ"),
    "sunflower": ("सनफ्लावर", "સનફ્લાવર"),
    "groundnut": ("मूंगफली", "મગફળી"),
    "soap": ("साबुन", "સાબુ"),
    "shampoo": ("शैम्पू", "શેમ્પૂ"),
    "conditioner": ("कंडीशनर", "કન્ડીશનર"),
    "fabric": ("फैब्रिक", "ફેબ્રિક"),
    "comfort": ("कम्फर्ट", "કમ્ફર્ટ"),
    "blue": ("ब्लू", "બ્લુ"),
    "white": ("व्हाइट", "વ્હાઇટ"),
    "green": ("ग्रीन", "ગ્રીન"),
    "red": ("रेड", "રેડ"),
    "tea": ("चाय", "ચા"),
    "masala": ("मसाला", "મસાલા"),
    "box": ("बॉक्स", "બોક્સ"),
    "pouch": ("पाउच", "પાઉચ"),
    "honey": ("शहद", "મધ"),
    "lemon": ("नींबू", "લીંબુ"),
    "razor": ("रेज़र", "રેઝર"),
    "jasmine": ("चमेली", "જાસ્મીન"),
    "vinegar": ("सिरका", "સરકો"),
    "mayonnaise": ("मेयोनीज़", "મેયોનેઝ"),
    "classic": ("क्लासिक", "ક્લાસિક"),
    "intense": ("इंटेंस", "ઇન્ટેન્સ"),
    "pav": ("पाव", "પાવ"),
    "bhaji": ("भाजी", "ભાજી"),
    "cleansing": ("क्लींजिंग", "ક્લીન્ઝિંગ"),
    "micellar": ("मायसेलर", "માયસેલર"),
    "saver": ("सेवर", "સેવર"),
    "rice": ("चावल", "ચોખા"),
    "basmati": ("बासमती", "બાસમતી"),
    "ghee": ("घी", "ઘી"),
    "sugar": ("चीनी", "ખાંડ"),
    "salt": ("नमक", "મીઠું"),
    "milk": ("दूध", "દૂધ"),
    "butter": ("मक्खन", "માખણ"),
    "flour": ("आटा", "લોટ"),
    "atta": ("आटा", "લોટ"),
    "besan": ("बेसन", "બેસન"),
}

_DEVANAGARI_DIGRAPHS = [
    ("sh", "श"),
    ("ch", "च"),
    ("th", "थ"),
    ("ph", "फ"),
    ("bh", "भ"),
    ("kh", "ख"),
    ("gh", "घ"),
    ("dh", "ध"),
    ("jh", "झ"),
    ("oo", "ऊ"),
    ("ee", "ई"),
    ("ai", "ऐ"),
    ("au", "औ"),
]
_DEVANAGARI_CHARS = {
    "a": "अ", "b": "ब", "c": "क", "d": "द", "e": "ए", "f": "फ",
    "g": "ग", "h": "ह", "i": "इ", "j": "ज", "k": "क", "l": "ल",
    "m": "म", "n": "न", "o": "ओ", "p": "प", "q": "क", "r": "र",
    "s": "स", "t": "त", "u": "उ", "v": "व", "w": "व", "x": "क्स",
    "y": "य", "z": "ज",
}
_GUJARATI_OFFSET = 0x0A80 - 0x0900


def _devanagari_to_gujarati(text: str) -> str:
    out = []
    for ch in text:
        code = ord(ch)
        if 0x0901 <= code <= 0x097F:
            out.append(chr(code + _GUJARATI_OFFSET))
        else:
            out.append(ch)
    return "".join(out)


def _offline_translate_word(word: str, target: str) -> str:
    lower = word.lower()
    if lower in OFFLINE_GLOSSARY:
        return OFFLINE_GLOSSARY[lower][0 if target == "hi" else 1]

    if not re.search(r"[a-z]", lower):
        return word

    res = lower
    for dig, dev in _DEVANAGARI_DIGRAPHS:
        res = res.replace(dig, dev)
    mapped = "".join(_DEVANAGARI_CHARS.get(ch, ch) for ch in res)
    return mapped if target == "hi" else _devanagari_to_gujarati(mapped)


def offline_translate(text: str, target: str) -> str:
    words = text.split()
    return " ".join(_offline_translate_word(w, target) for w in words)


def normalize_retail_english(text: str) -> str:
    sanitized = re.sub(r"[\x00-\x1f\x7f]", " ", text).strip()[:200]
    tokens = re.split(r"(\s+)", sanitized)
    normalized: list[str] = []
    for tok in tokens:
        if not tok or tok.isspace():
            normalized.append(tok)
            continue
        upper = tok.upper()
        if upper in ERP_ABBREVIATIONS:
            normalized.append(ERP_ABBREVIATIONS[upper])
        elif upper in PRESERVE_UPPER_WORDS:
            normalized.append(upper)
        elif tok.isupper() or tok.islower():
            normalized.append(tok.capitalize())
        else:
            normalized.append(tok)
    return "".join(normalized).strip()


def _google_translate_single(text: str, target: str) -> str:
    if target not in {"hi", "gu"}:
        return text
    if os.getenv("DISABLE_EXTERNAL_TRANSLATE", "").lower() in {"1", "true", "yes"}:
        return offline_translate(text, target)

    query = urllib.parse.quote(text)
    path = f"/translate_a/single?client=gtx&sl=en&tl={target}&dt=t&q={query}"
    conn: http.client.HTTPSConnection | None = None
    try:
        conn = http.client.HTTPSConnection("translate.googleapis.com", timeout=5)
        conn.request("GET", path, headers={"User-Agent": "Mozilla/5.0"})
        resp = conn.getresponse()
        if resp.status != 200:
            return offline_translate(text, target)
        payload = json.loads(resp.read().decode("utf-8"))
        segments = payload[0] if isinstance(payload, list) and payload else []
        translated = "".join(
            seg[0] for seg in segments if isinstance(seg, list) and seg and seg[0]
        )
        return translated.strip() or offline_translate(text, target)
    except Exception:
        return offline_translate(text, target)
    finally:
        if conn is not None:
            conn.close()


def translate_product_names(items: list[str]) -> dict[str, dict[str, str]]:
    """Translate unique English product strings into Hindi ('hi') and Gujarati ('gu')."""
    unique_inputs: list[str] = []
    seen: set[str] = set()
    for raw in items:
        cleaned = re.sub(r"[\x00-\x1f\x7f]", " ", str(raw or "")).strip()[:200]
        if cleaned and cleaned not in seen:
            seen.add(cleaned)
            unique_inputs.append(cleaned)

    tasks: list[tuple[str, str, str]] = []
    for raw in unique_inputs:
        prepared = normalize_retail_english(raw)
        tasks.append((raw, "hi", prepared))
        tasks.append((raw, "gu", prepared))

    results: dict[str, dict[str, str]] = {
        raw: {"en": normalize_retail_english(raw), "hi": "", "gu": ""}
        for raw in unique_inputs
    }

    if not tasks:
        return results

    with ThreadPoolExecutor(max_workers=8) as pool:
        futures = [
            (raw, lang, pool.submit(_google_translate_single, prepared, lang))
            for raw, lang, prepared in tasks
        ]
        for raw, lang, fut in futures:
            results[raw][lang] = fut.result()

    return results
