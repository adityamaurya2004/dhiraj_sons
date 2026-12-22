import * as XLSX from "xlsx";
import type {
  CardLanguage,
  OfferProduct,
  ProductUnit,
  ProductValidationError,
} from "@/types/portal";

export const VALID_UNITS: ProductUnit[] = ["Ltr", "ml", "Kg", "gm", "Pcs"];

const ERP_ABBREVIATIONS: Record<string, string> = {
  CDR: "Conditioner",
  COND: "Conditioner",
  HON: "Honey",
  LEM: "Lemon",
  CLEANSI: "Cleansing",
  CLEANS: "Cleansing",
  MAYONAISE: "Mayonnaise",
  MAYO: "Mayonnaise",
  CAD: "Cadbury",
  PO: "Pouch",
  BTL: "Bottle",
  PKT: "Packet",
  SHAMP: "Shampoo",
  DET: "Detergent",
  LIQ: "Liquid",
  PWD: "Powder",
  PWDR: "Powder",
  CHOC: "Chocolate",
  BISC: "Biscuit",
  BISCUITS: "Biscuits",
  STRW: "Strawberry",
  VAN: "Vanilla",
  ORG: "Original",
  SPL: "Special",
  PREM: "Premium",
  CLSC: "Classic",
};

const PRESERVE_UPPER_WORDS = new Set([
  "MDH",
  "VIP",
  "SPF",
  "XL",
  "XXL",
  "XXXL",
  "LED",
  "USB",
  "MRP",
]);

export function formatRupee(amount: number, useGrouping = false): string {
  if (!Number.isFinite(amount)) return "₹0";
  const rounded = Math.round(amount * 100) / 100;
  const isWhole = Math.abs(rounded - Math.round(rounded)) < 0.005;
  if (!useGrouping) {
    return isWhole
      ? `₹${Math.round(rounded)}`
      : `₹${rounded.toFixed(2).replace(/\.00$/, "")}`;
  }
  const formatted = new Intl.NumberFormat("en-IN", {
    minimumFractionDigits: isWhole ? 0 : 2,
    maximumFractionDigits: isWhole ? 0 : 2,
  }).format(isWhole ? Math.round(rounded) : rounded);
  return `₹${formatted}`;
}

export function formatPackUnitForLang(
  qty: number,
  unit: ProductUnit,
  lang: CardLanguage
): string {
  const cleanQty = Number.isFinite(qty)
    ? Number.isInteger(qty)
      ? String(qty)
      : String(Math.round(qty * 1000) / 1000)
    : "";
  if (!cleanQty) return "";

  if (lang === "hi") {
    const map: Record<ProductUnit, string> = {
      Ltr: "लीटर",
      ml: "मिली",
      Kg: "किलो",
      gm: "ग्राम",
      Pcs: "पीस",
    };
    return `${cleanQty} ${map[unit]}`;
  }
  if (lang === "gu") {
    const map: Record<ProductUnit, string> = {
      Ltr: "લિટર",
      ml: "મિલી",
      Kg: "કિલો",
      gm: "ગ્રામ",
      Pcs: "નંગ",
    };
    return `${cleanQty} ${map[unit]}`;
  }
  const enMap: Record<ProductUnit, string> = {
    Ltr: "Ltr",
    ml: "ML",
    Kg: "Kg",
    gm: "GM",
    Pcs: "Pcs",
  };
  return `${cleanQty} ${enMap[unit]}`;
}

export interface CardCalculations {
  discountAmount: number;
  discountFormatted: string;
  discountPercentValue: number | null;
  unitPriceValue: number | null;
  unitPriceBadgeText: string | null;
  unitPriceLabel: string | null;
  packDisplay: string;
}

/**
 * Implements exact Dhiraj & Sons calculation rules:
 * - Discount = MRP - Offer Price (Dhiraj Price)
 * - Discount % = ((MRP - Offer Price) / MRP) * 100
 * - Price per litre = Offer Price / pack litres (ml converted via / 1000)
 * - Price per kilogram = Offer Price / pack kilograms (gm converted via / 1000)
 * - Honors optional customPricePerUnit when provided in Excel
 */
export function calculateOfferMetrics(product: OfferProduct): CardCalculations {
  const discountAmount = Math.max(0, Math.round((product.mrp - product.dhirajPrice) * 100) / 100);
  const discountFormatted = formatRupee(discountAmount);
  const discountPercentValue =
    product.mrp > 0 && discountAmount > 0
      ? Math.round((discountAmount / product.mrp) * 1000) / 10
      : null;

  const packDisplay = formatPackUnitForLang(product.packQty, product.unit, "en");

  let unitPriceValue: number | null = null;
  let badgeText: string | null = null;
  let compactLabel: string | null = null;

  const customRaw = product.customPricePerUnit?.trim();
  if (customRaw) {
    // Format plain numbers into ₹..., or normalize existing text like "157 Per Ltr"
    const numericOnly = customRaw.replace(/[₹,\s]/g, "");
    if (/^\d+(?:\.\d+)?$/.test(numericOnly)) {
      const val = Number.parseFloat(numericOnly);
      const suffix =
        product.unit === "Ltr" || product.unit === "ml"
          ? "Per Ltr"
          : product.unit === "Kg" || product.unit === "gm"
          ? "Per Kg"
          : "Per Unit";
      badgeText = `${formatRupee(val)} ${suffix}`;
      compactLabel = `${formatRupee(val)}/${suffix.replace("Per ", "")}`;
    } else {
      badgeText = customRaw.startsWith("₹") ? customRaw : `₹${customRaw}`;
      compactLabel = badgeText;
    }
  } else if (product.packQty > 0 && product.dhirajPrice > 0) {
    switch (product.unit) {
      case "Ltr":
        unitPriceValue = product.dhirajPrice / product.packQty;
        badgeText = `${formatRupee(unitPriceValue)} Per Ltr`;
        compactLabel = `${formatRupee(unitPriceValue)}/Ltr`;
        break;
      case "ml":
        unitPriceValue = product.dhirajPrice / (product.packQty / 1000);
        badgeText = `${formatRupee(unitPriceValue)} Per Ltr`;
        compactLabel = `${formatRupee(unitPriceValue)}/Ltr`;
        break;
      case "Kg":
        unitPriceValue = product.dhirajPrice / product.packQty;
        badgeText = `${formatRupee(unitPriceValue)} Per Kg`;
        compactLabel = `${formatRupee(unitPriceValue)}/Kg`;
        break;
      case "gm":
        unitPriceValue = product.dhirajPrice / (product.packQty / 1000);
        badgeText = `${formatRupee(unitPriceValue)} Per Kg`;
        compactLabel = `${formatRupee(unitPriceValue)}/Kg`;
        break;
      case "Pcs":
        unitPriceValue = null;
        badgeText = null;
        compactLabel = null;
        break;
    }
  }

  return {
    discountAmount,
    discountFormatted,
    discountPercentValue,
    unitPriceValue,
    unitPriceBadgeText: badgeText,
    unitPriceLabel: compactLabel,
    packDisplay,
  };
}

export function validateOfferProduct(product: OfferProduct): ProductValidationError[] {
  const errors: ProductValidationError[] = [];

  if (product.rawImportErrors && product.rawImportErrors.length > 0) {
    for (const msg of product.rawImportErrors) {
      errors.push({ field: "import", message: msg });
    }
  }

  const hasAnyName = Boolean(
    product.nameEn.trim() || product.nameHi.trim() || product.nameGu.trim()
  );
  if (!hasAnyName) {
    errors.push({
      field: "name",
      message: "Missing product name (enter English, Hindi, or Gujarati name).",
    });
  }

  if (product.languages.length === 0) {
    errors.push({
      field: "languages",
      message: "Select at least one language to display on this poster.",
    });
  } else {
    if (product.languages.includes("en") && !product.nameEn.trim()) {
      errors.push({
        field: "nameEn",
        message: "English is selected on this poster, but English name is missing.",
      });
    }
    if (product.languages.includes("hi") && !product.nameHi.trim()) {
      errors.push({
        field: "nameHi",
        message: "Hindi is selected on this poster, but Hindi name is missing.",
      });
    }
    if (product.languages.includes("gu") && !product.nameGu.trim()) {
      errors.push({
        field: "nameGu",
        message: "Gujarati is selected on this poster, but Gujarati name is missing.",
      });
    }
  }

  if (!Number.isFinite(product.packQty) || product.packQty <= 0) {
    errors.push({
      field: "packQty",
      message: "Product weight / pack quantity must be greater than 0.",
    });
  }

  if (!VALID_UNITS.includes(product.unit)) {
    errors.push({
      field: "unit",
      message: "Unit must be Ltr, ml, Kg, gm, or Pcs.",
    });
  }

  if (!Number.isFinite(product.mrp) || product.mrp <= 0) {
    errors.push({
      field: "mrp",
      message: "MRP must be a valid positive number.",
    });
  }

  if (!Number.isFinite(product.dhirajPrice) || product.dhirajPrice <= 0) {
    errors.push({
      field: "dhirajPrice",
      message: "Offer Price / Dhiraj Price must be a valid positive number.",
    });
  } else if (
    Number.isFinite(product.mrp) &&
    product.mrp > 0 &&
    product.dhirajPrice > product.mrp
  ) {
    errors.push({
      field: "dhirajPrice",
      message: `Offer Price (${formatRupee(product.dhirajPrice)}) cannot exceed MRP (${formatRupee(product.mrp)}).`,
    });
  }

  if (
    product.discountPercent !== undefined &&
    product.discountPercent !== null
  ) {
    if (
      !Number.isFinite(product.discountPercent) ||
      product.discountPercent < 0 ||
      product.discountPercent >= 100
    ) {
      errors.push({
        field: "discountPercent",
        message: "Discount Percentage must be between 0 and 99.99%.",
      });
    } else if (
      Number.isFinite(product.mrp) &&
      product.mrp > 0 &&
      Number.isFinite(product.dhirajPrice) &&
      product.dhirajPrice > 0
    ) {
      const expectedOffer =
        product.mrp * (1 - product.discountPercent / 100);
      const tolerance = Math.max(2, product.mrp * 0.015);
      if (Math.abs(expectedOffer - product.dhirajPrice) > tolerance) {
        errors.push({
          field: "discountPercent",
          message: `Discount % (${product.discountPercent}%) conflicts with Offer Price (${formatRupee(product.dhirajPrice)} vs expected ${formatRupee(Math.round(expectedOffer))}).`,
        });
      }
    }
  }

  if (
    !Number.isInteger(product.printCopies) ||
    product.printCopies < 1 ||
    product.printCopies > 500
  ) {
    errors.push({
      field: "printCopies",
      message: "Poster copies must be a whole number between 1 and 500.",
    });
  }

  return errors;
}

export function normalizeUnit(raw: string): ProductUnit | null {
  const cleaned = raw.trim().toLowerCase();
  if (["ltr", "ltrs", "l", "litre", "litres", "liter", "liters"].includes(cleaned))
    return "Ltr";
  if (
    ["ml", "mls", "m", "millilitre", "millilitres", "milliliter", "milliliters"].includes(
      cleaned
    )
  )
    return "ml";
  if (["kg", "kgs", "kilogram", "kilograms", "kilo"].includes(cleaned)) return "Kg";
  if (["gm", "gms", "g", "gram", "grams"].includes(cleaned)) return "gm";
  if (["pcs", "pc", "piece", "pieces", "pack", "unit", "units"].includes(cleaned))
    return "Pcs";
  return null;
}

export function parseWeightAndUnitString(
  raw: string
): { qty: number | null; unit: ProductUnit | null; error?: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { qty: null, unit: null };
  const m = trimmed.match(
    /^(\d+(?:\.\d+)?)\s*(KGS?|GMS?|GM|G|LTRS?|LTR|L|MLS?|ML|PCS?|PC|KILO|GRAMS?|LITRES?|LITERS?|UNITS?|PACK)?$/i
  );
  if (!m) {
    return {
      qty: null,
      unit: null,
      error: `Invalid weight/quantity "${trimmed}" (expected e.g. 500 GM, 5 KG, 5 LTR).`,
    };
  }
  const qty = Number.parseFloat(m[1]);
  const unit = m[2] ? normalizeUnit(m[2]) : null;
  return {
    qty: Number.isFinite(qty) && qty > 0 ? qty : null,
    unit,
    error: !Number.isFinite(qty) || qty <= 0 ? `Invalid weight quantity "${trimmed}".` : undefined,
  };
}

export function parseStrictNumberCell(
  raw: string,
  fieldLabel: string
): { value: number | null; error?: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { value: null };
  const cleaned = trimmed
    .replace(/₹/g, "")
    .replace(/rs\.?/gi, "")
    .replace(/%/g, "")
    .replace(/,/g, "")
    .trim();

  if (!/^-?\d+(?:\.\d+)?$/.test(cleaned)) {
    return {
      value: null,
      error: `Invalid numeric value "${trimmed}" in ${fieldLabel}.`,
    };
  }
  const parsed = Number.parseFloat(cleaned);
  if (!Number.isFinite(parsed)) {
    return {
      value: null,
      error: `Invalid numeric value "${trimmed}" in ${fieldLabel}.`,
    };
  }
  return { value: parsed };
}

export function cleanErpProductName(raw: string): string {
  const tokens = raw
    .trim()
    .replace(/\s+/g, " ")
    .split(" ")
    .filter(Boolean);

  return tokens
    .map((tok) => {
      const upper = tok.toUpperCase();
      if (ERP_ABBREVIATIONS[upper]) return ERP_ABBREVIATIONS[upper];
      if (PRESERVE_UPPER_WORDS.has(upper)) return upper;
      if (tok === upper || tok === tok.toLowerCase()) {
        return tok.charAt(0).toUpperCase() + tok.slice(1).toLowerCase();
      }
      return tok;
    })
    .join(" ");
}

export interface ExtractedPackInfo {
  cleanName: string;
  packQty: number | null;
  unit: ProductUnit | null;
}

export function extractPackFromProductName(rawName: string): ExtractedPackInfo {
  const trimmed = rawName.trim().replace(/\s+/g, " ");
  if (!trimmed) {
    return { cleanName: "", packQty: null, unit: null };
  }

  const multiForward =
    /\b(\d+(?:\.\d+)?)\s*(KGS?|GMS?|GM|G|LTRS?|LTR|L|MLS?|ML|PCS?|PC)\s*[X×*]\s*(\d+)\s*(?:P|PC|PCS)?\b/i;
  const fwdMatch = trimmed.match(multiForward);
  if (fwdMatch) {
    const perUnitQty = Number.parseFloat(fwdMatch[1]);
    const unit = normalizeUnit(fwdMatch[2]);
    const count = Number.parseInt(fwdMatch[3], 10);
    if (unit && Number.isFinite(perUnitQty) && count > 0) {
      const cleaned = cleanErpProductName(
        trimmed.replace(fwdMatch[0], " ").replace(/\s+/g, " ")
      );
      return {
        cleanName: cleaned || cleanErpProductName(trimmed),
        packQty: Math.round(perUnitQty * count * 1000) / 1000,
        unit,
      };
    }
  }

  const multiReverse =
    /\b(\d+)\s*[X×*]\s*(\d+(?:\.\d+)?)\s*(KGS?|GMS?|GM|G|LTRS?|LTR|L|MLS?|ML|PCS?|PC)\b/i;
  const revMatch = trimmed.match(multiReverse);
  if (revMatch) {
    const count = Number.parseInt(revMatch[1], 10);
    const perUnitQty = Number.parseFloat(revMatch[2]);
    const unit = normalizeUnit(revMatch[3]);
    if (unit && Number.isFinite(perUnitQty) && count > 0) {
      const cleaned = cleanErpProductName(
        trimmed.replace(revMatch[0], " ").replace(/\s+/g, " ")
      );
      return {
        cleanName: cleaned || cleanErpProductName(trimmed),
        packQty: Math.round(perUnitQty * count * 1000) / 1000,
        unit,
      };
    }
  }

  const singlePattern =
    /\b(\d+(?:\.\d+)?)\s*(KGS?|GMS?|GM|G|LTRS?|LTR|L|MLS?|ML|PCS?|PC|M)\b/gi;
  const matches = Array.from(trimmed.matchAll(singlePattern));
  if (matches.length > 0) {
    const last = matches[matches.length - 1];
    const qty = Number.parseFloat(last[1]);
    const unit = normalizeUnit(last[2]);
    if (unit && Number.isFinite(qty) && qty > 0) {
      const idx = last.index ?? 0;
      const withoutPack = `${trimmed.slice(0, idx)} ${trimmed.slice(
        idx + last[0].length
      )}`.replace(/\s+/g, " ");
      const cleaned = cleanErpProductName(withoutPack);
      return {
        cleanName: cleaned || cleanErpProductName(trimmed),
        packQty: qty,
        unit,
      };
    }
  }

  return {
    cleanName: cleanErpProductName(trimmed),
    packQty: null,
    unit: null,
  };
}

export function createSampleProducts(): OfferProduct[] {
  return [
    {
      id: crypto.randomUUID(),
      itemCode: "DS-OIL-05",
      nameEn: "Tirupati Cottonseed Oil",
      nameHi: "तिरुपति कॉटनसीड ऑयल",
      nameGu: "તિરુપતિ કપાસિયા તેલ",
      packQty: 5,
      unit: "Ltr",
      mrp: 1090,
      dhirajPrice: 785,
      printCopies: 1,
      languages: ["hi", "en"],
      selected: true,
    },
    {
      id: crypto.randomUUID(),
      itemCode: "DS-BUT-500",
      nameEn: "Amul Butter",
      nameHi: "अमूल बटर",
      nameGu: "અમૂલ બટર",
      packQty: 500,
      unit: "gm",
      mrp: 340,
      dhirajPrice: 320,
      printCopies: 1,
      languages: ["hi", "en"],
      selected: true,
    },
    {
      id: crypto.randomUUID(),
      itemCode: "DS-VIM-02",
      nameEn: "Vim Lemon Liquid Pouch",
      nameHi: "विम लेमन लिक्विड पाउच",
      nameGu: "વિમ લેમન લિક્વિડ પાઉચ",
      packQty: 2,
      unit: "Ltr",
      mrp: 445,
      dhirajPrice: 310,
      printCopies: 1,
      languages: ["hi", "en"],
      selected: true,
    },
    {
      id: crypto.randomUUID(),
      itemCode: "DS-ATTA-05",
      nameEn: "Aashirvaad Atta",
      nameHi: "आशीर्वाद आटा",
      nameGu: "આશીર્વાદ આટા",
      packQty: 5,
      unit: "Kg",
      mrp: 470,
      dhirajPrice: 390,
      printCopies: 1,
      languages: ["hi", "en"],
      selected: true,
    },
  ];
}

/**
 * Downloads the Bulk A4 Poster Excel template with columns:
 * Product Name | Product Weight / Quantity | MRP | Discount Percentage | Offer Price / Selling Price | Price Per Unit
 */
export function downloadBulkPosterTemplate(): void {
  const rows = [
    {
      "Product Name": "Tirupati Cottonseed Oil",
      "Product Weight / Quantity": "5 LTR",
      MRP: 1090,
      "Discount Percentage": "",
      "Offer Price": 785,
      "Price Per Unit": "₹157 Per Ltr",
    },
    {
      "Product Name": "Amul Butter",
      "Product Weight / Quantity": "500 GM",
      MRP: 340,
      "Discount Percentage": "",
      "Offer Price": 320,
      "Price Per Unit": "",
    },
    {
      "Product Name": "Vim Lemon Liquid Pouch",
      "Product Weight / Quantity": "2 LTR",
      MRP: 445,
      "Discount Percentage": "",
      "Offer Price": 310,
      "Price Per Unit": "₹155 Per Ltr",
    },
    {
      "Product Name": "Aashirvaad Atta",
      "Product Weight / Quantity": "5 KG",
      MRP: 470,
      "Discount Percentage": "",
      "Offer Price": 390,
      "Price Per Unit": "₹78 Per Kg",
    },
  ];

  const worksheet = XLSX.utils.json_to_sheet(rows);
  worksheet["!cols"] = [
    { wch: 30 },
    { wch: 24 },
    { wch: 12 },
    { wch: 20 },
    { wch: 14 },
    { wch: 18 },
  ];
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "BulkOfferPosters");
  XLSX.writeFile(workbook, "Dhiraj_Sons_Bulk_Offer_Poster_Template.xlsx");
}

/**
 * Downloads the Store ERP Format template:
 * P_NAME | Mrp. | Sale Rate. | OFF
 */
export function downloadSimpleExcelTemplate(): void {
  const aoa: Array<Array<string | number | { f: string }>> = [
    [],
    ["P_NAME", "Mrp.", "Sale Rate.", "OFF"],
    ["COMFORT FABRIC CDR BLUE 2L PO", 465, 433, { f: "B3-C3" }],
    ["SURF EXCEL SOAP 200GX4P SAVER", 155, 140, { f: "B4-C4" }],
    ["JIVRAJ 9 MASALA TEA BOX 250G", 160, 153, { f: "B5-C5" }],
    ["PARACHUTE JASMINE 200ML", 100, 96, { f: "B6-C6" }],
    ["MDH PAV BHAJI MASALA 100GM", 98, 93, { f: "B7-C7" }],
  ];
  const worksheet = XLSX.utils.aoa_to_sheet(aoa);
  worksheet["!cols"] = [{ wch: 36 }, { wch: 12 }, { wch: 14 }, { wch: 12 }];
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "OfferList");
  XLSX.writeFile(workbook, "Dhiraj_Sons_Simple_Format_Template.xlsx");
}

/**
 * Downloads the Detailed Multilingual template.
 */
export function downloadExcelTemplate(): void {
  const rows = [
    {
      "Item Code": "DS-OIL-05",
      "Product Name (English)": "Tirupati Cottonseed Oil",
      "Product Name (Hindi)": "तिरुपति कॉटनसीड ऑयल",
      "Product Name (Gujarati)": "તિરુપતિ કપાસિયા તેલ",
      "Pack Quantity": 5,
      Unit: "Ltr",
      MRP: 1090,
      "Dhiraj Price": 785,
      "Print Copies": 1,
      Languages: "hi, en",
    },
    {
      "Item Code": "DS-ATTA-05",
      "Product Name (English)": "Aashirvaad Atta",
      "Product Name (Hindi)": "आशीर्वाद आटा",
      "Product Name (Gujarati)": "આશીર્વાદ આટા",
      "Pack Quantity": 5,
      Unit: "Kg",
      MRP: 470,
      "Dhiraj Price": 390,
      "Print Copies": 1,
      Languages: "hi, en",
    },
  ];

  const worksheet = XLSX.utils.json_to_sheet(rows);
  worksheet["!cols"] = [
    { wch: 14 },
    { wch: 28 },
    { wch: 26 },
    { wch: 28 },
    { wch: 14 },
    { wch: 10 },
    { wch: 12 },
    { wch: 14 },
    { wch: 13 },
    { wch: 16 },
  ];
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "OfferCards");
  XLSX.writeFile(workbook, "Dhiraj_Sons_Detailed_Template.xlsx");
}

function normalizeHeaderKey(key: string): string {
  return key.toLowerCase().replace(/[^a-z0-9]/g, "");
}

const NAME_HEADER_KEYS = [
  "productname",
  "pname",
  "productnameenglish",
  "nameenglish",
  "nameen",
  "englishname",
  "english",
  "itemname",
  "particulars",
  "description",
];

const MRP_HEADER_KEYS = ["mrp", "maxretailprice", "maximumretailprice"];
const SALE_PRICE_HEADER_KEYS = [
  "offerprice",
  "sellingprice",
  "offerpricesellingprice",
  "dhirajprice",
  "salerate",
  "finalprice",
  "rate",
  "price",
];
const DISCOUNT_PERCENT_HEADER_KEYS = [
  "discountpercentage",
  "discountpercent",
  "discountpct",
  "discpercentage",
  "discpercent",
  "discount",
];
const WEIGHT_QTY_HEADER_KEYS = [
  "productweightquantity",
  "weightquantity",
  "packweight",
  "packquantity",
  "packqty",
  "quantity",
  "weight",
  "qty",
  "packsize",
];
const UNIT_HEADER_KEYS = ["unit", "uom", "packunit"];
const PRICE_PER_UNIT_HEADER_KEYS = ["priceperunit", "unitprice", "perunitprice"];

function getCellByCandidateKeys(
  row: unknown[],
  headerIndexMap: Map<string, number>,
  candidateKeys: string[]
): string {
  for (const cand of candidateKeys) {
    const colIdx = headerIndexMap.get(cand);
    if (colIdx !== undefined) {
      const val = row[colIdx];
      return val === undefined || val === null ? "" : String(val).trim();
    }
  }
  return "";
}

function parseLanguagesField(
  rawLangs: string,
  nameEn: string,
  nameHi: string,
  nameGu: string
): CardLanguage[] {
  if (rawLangs.trim()) {
    const tokens = rawLangs
      .toLowerCase()
      .split(/[,;/|\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const result: CardLanguage[] = [];
    for (const tok of tokens) {
      if (["en", "eng", "english"].includes(tok) && !result.includes("en")) result.push("en");
      if (["hi", "hin", "hindi"].includes(tok) && !result.includes("hi")) result.push("hi");
      if (["gu", "guj", "gujarati"].includes(tok) && !result.includes("gu")) result.push("gu");
    }
    if (result.length > 0) return result;
  }

  const auto: CardLanguage[] = [];
  if (nameHi) auto.push("hi");
  if (nameEn) auto.push("en");
  if (nameGu) auto.push("gu");
  return auto.length > 0 ? auto : ["en"];
}

export interface ExcelParseResult {
  products: OfferProduct[];
  rowWarnings: Array<{ rowNumber: number; errors: string[] }>;
  detectedFormat: "bulk" | "simple" | "detailed";
  hasExplicitLanguagesColumn: boolean;
}

export const MAX_EXCEL_FILE_BYTES = 5 * 1024 * 1024;
export const MAX_EXCEL_ROWS = 1000;

export async function parseOfferExcelFile(file: File): Promise<ExcelParseResult> {
  if (file.size > MAX_EXCEL_FILE_BYTES) {
    throw new Error(
      "Excel file exceeds the 5 MB safety limit. Please split large sheets into smaller batches."
    );
  }
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: "array" });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    throw new Error("The uploaded Excel workbook contains no sheets.");
  }

  const worksheet = workbook.Sheets[firstSheetName];
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(worksheet, {
    header: 1,
    defval: "",
  });

  if (matrix.length === 0) {
    throw new Error("The uploaded Excel sheet is empty.");
  }
  if (matrix.length > MAX_EXCEL_ROWS + 20) {
    throw new Error(
      `Excel sheet has ${matrix.length} rows (maximum supported per upload is ${MAX_EXCEL_ROWS} products).`
    );
  }

  let headerRowIdx = -1;
  let headerIndexMap = new Map<string, number>();

  const scanLimit = Math.min(matrix.length, 15);
  for (let r = 0; r < scanLimit; r++) {
    const row = matrix[r] || [];
    const candidateMap = new Map<string, number>();
    row.forEach((cell, cIdx) => {
      const norm = normalizeHeaderKey(String(cell ?? ""));
      if (norm && !candidateMap.has(norm)) {
        candidateMap.set(norm, cIdx);
      }
    });

    const hasNameCol = NAME_HEADER_KEYS.some((k) => candidateMap.has(k));
    const hasPriceCol =
      MRP_HEADER_KEYS.some((k) => candidateMap.has(k)) ||
      SALE_PRICE_HEADER_KEYS.some((k) => candidateMap.has(k));

    if (hasNameCol && hasPriceCol) {
      headerRowIdx = r;
      headerIndexMap = candidateMap;
      break;
    }
  }

  if (headerRowIdx === -1) {
    throw new Error(
      "Could not detect Excel headers. Expected columns such as (Product Name, Product Weight / Quantity, MRP, Offer Price) or (P_NAME, Mrp., Sale Rate.)."
    );
  }

  const hasExplicitLanguagesColumn = ["languages", "language", "lang"].some((k) =>
    headerIndexMap.has(k)
  );
  const detectedFormat: "bulk" | "simple" | "detailed" = headerIndexMap.has("pname")
    ? "simple"
    : headerIndexMap.has("productnamehindi") || headerIndexMap.has("productnamegujarati")
    ? "detailed"
    : "bulk";

  const products: OfferProduct[] = [];
  const rowWarnings: Array<{ rowNumber: number; errors: string[] }> = [];

  for (let r = headerRowIdx + 1; r < matrix.length; r++) {
    const row = matrix[r] || [];
    const hasAnyNonEmpty = row.some((c) => String(c ?? "").trim() !== "");
    if (!hasAnyNonEmpty) continue;

    const rowNumber = r + 1;
    const rawImportErrors: string[] = [];

    const itemCode = getCellByCandidateKeys(row, headerIndexMap, [
      "itemcode",
      "code",
      "sku",
      "productcode",
    ]);
    const rawNameEn = getCellByCandidateKeys(row, headerIndexMap, NAME_HEADER_KEYS);
    const nameHi = getCellByCandidateKeys(row, headerIndexMap, [
      "productnamehindi",
      "namehindi",
      "namehi",
      "hindiname",
      "hindi",
    ]);
    const nameGu = getCellByCandidateKeys(row, headerIndexMap, [
      "productnamegujarati",
      "namegujarati",
      "namegu",
      "gujaratiname",
      "gujarati",
    ]);

    const packQtyRaw = getCellByCandidateKeys(row, headerIndexMap, WEIGHT_QTY_HEADER_KEYS);
    const unitRaw = getCellByCandidateKeys(row, headerIndexMap, UNIT_HEADER_KEYS);
    const mrpRaw = getCellByCandidateKeys(row, headerIndexMap, MRP_HEADER_KEYS);
    const dhirajPriceRaw = getCellByCandidateKeys(
      row,
      headerIndexMap,
      SALE_PRICE_HEADER_KEYS
    );
    const discountPctRaw = getCellByCandidateKeys(
      row,
      headerIndexMap,
      DISCOUNT_PERCENT_HEADER_KEYS
    );
    const pricePerUnitRaw = getCellByCandidateKeys(
      row,
      headerIndexMap,
      PRICE_PER_UNIT_HEADER_KEYS
    );
    const copiesRaw = getCellByCandidateKeys(row, headerIndexMap, [
      "printcopies",
      "copies",
      "count",
    ]);
    const langsRaw = getCellByCandidateKeys(row, headerIndexMap, [
      "languages",
      "language",
      "lang",
    ]);

    let nameEn = rawNameEn;
    let packQty = 0;
    let parsedUnit: ProductUnit | null = unitRaw ? normalizeUnit(unitRaw) : null;

    if (unitRaw && !parsedUnit) {
      rawImportErrors.push(`Unrecognized unit "${unitRaw}".`);
    }

    if (packQtyRaw) {
      const weightParsed = parseWeightAndUnitString(packQtyRaw);
      if (weightParsed.error) {
        rawImportErrors.push(weightParsed.error);
      }
      if (weightParsed.qty !== null) {
        packQty = weightParsed.qty;
      }
      if (!parsedUnit && weightParsed.unit) {
        parsedUnit = weightParsed.unit;
      }
    }

    if ((!packQty || !parsedUnit) && rawNameEn) {
      const extracted = extractPackFromProductName(rawNameEn);
      if (detectedFormat === "simple") {
        nameEn = extracted.cleanName;
      }
      if (!packQty && extracted.packQty !== null) {
        packQty = extracted.packQty;
      }
      if (!parsedUnit && extracted.unit !== null) {
        parsedUnit = extracted.unit;
      }
    } else if (detectedFormat === "simple" && rawNameEn) {
      nameEn = cleanErpProductName(rawNameEn);
    }

    if (detectedFormat === "simple" && (!packQty || !parsedUnit)) {
      packQty = packQty > 0 ? packQty : 1;
      parsedUnit = parsedUnit ?? "Pcs";
    }

    const mrpParsed = parseStrictNumberCell(mrpRaw, "MRP");
    if (mrpParsed.error) rawImportErrors.push(mrpParsed.error);
    if (!mrpRaw) rawImportErrors.push("Missing MRP.");

    const offerParsed = parseStrictNumberCell(dhirajPriceRaw, "Offer Price");
    if (offerParsed.error) rawImportErrors.push(offerParsed.error);

    const discPctParsed = parseStrictNumberCell(discountPctRaw, "Discount Percentage");
    if (discPctParsed.error) rawImportErrors.push(discPctParsed.error);

    const mrpVal = mrpParsed.value ?? 0;
    let offerVal = offerParsed.value ?? 0;
    const discPctVal = discPctParsed.value;

    // If Offer Price was omitted but MRP + Discount % were given, compute Offer Price
    if (!dhirajPriceRaw && mrpVal > 0 && discPctVal !== null && discPctVal >= 0 && discPctVal < 100) {
      offerVal = Math.round(mrpVal * (1 - discPctVal / 100) * 100) / 100;
    } else if (!dhirajPriceRaw) {
      rawImportErrors.push("Missing Offer Price / Selling Price.");
    }

    let printCopies = 1;
    if (copiesRaw) {
      const copiesParsed = parseStrictNumberCell(copiesRaw, "Print Copies");
      if (copiesParsed.error || copiesParsed.value === null || !Number.isInteger(copiesParsed.value)) {
        rawImportErrors.push(`Invalid Print Copies "${copiesRaw}".`);
        printCopies = 0;
      } else {
        printCopies = copiesParsed.value;
      }
    }

    const product: OfferProduct = {
      id: crypto.randomUUID(),
      sourceRowNumber: rowNumber,
      itemCode,
      nameEn,
      nameHi,
      nameGu,
      packQty: Number.isFinite(packQty) ? packQty : 0,
      unit: parsedUnit ?? ("Kg" as ProductUnit),
      mrp: mrpVal,
      dhirajPrice: offerVal,
      discountPercent: discPctVal,
      customPricePerUnit: pricePerUnitRaw,
      printCopies,
      languages: parseLanguagesField(langsRaw, nameEn, nameHi, nameGu),
      selected: true,
      rawImportErrors: rawImportErrors.length > 0 ? rawImportErrors : undefined,
    };

    const rowErrors = validateOfferProduct(product).map((e) => e.message);
    if (rowErrors.length > 0) {
      rowWarnings.push({ rowNumber, errors: rowErrors });
    }

    products.push(product);
  }

  if (products.length === 0) {
    throw new Error("No product rows were found beneath the header row.");
  }

  return {
    products,
    rowWarnings,
    detectedFormat,
    hasExplicitLanguagesColumn,
  };
}

export function chunkItems<T>(items: T[], chunkSize: number): T[][] {
  if (chunkSize <= 0) return [items];
  const pages: T[][] = [];
  for (let i = 0; i < items.length; i += chunkSize) {
    pages.push(items.slice(i, i + chunkSize));
  }
  return pages;
}
