"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Edit3,
  FileDown,
  FileSpreadsheet,
  Info,
  Languages,
  ListPlus,
  Plus,
  Printer,
  Search,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { useOfferProducts } from "@/context/OfferProductsContext";
import { toolsApi } from "@/lib/api";
import {
  VALID_UNITS,
  calculateOfferMetrics,
  chunkItems,
  createSampleProducts,
  downloadBulkPosterTemplate,
  downloadExcelTemplate,
  downloadSimpleExcelTemplate,
  formatRupee,
  parseOfferExcelFile,
  validateOfferProduct,
} from "@/lib/offerCardUtils";
import {
  downloadCombinedPosterPdf,
  downloadSinglePosterPdf,
  getPosterPageDimensions,
  type PdfProgress,
  type PosterOrientation,
  type PosterPaperSize,
} from "@/lib/posterPdfGenerator";
import { MonochromeOfferCard } from "@/components/MonochromeOfferCard";
import type {
  CardLanguage,
  OfferProduct,
  ProductUnit,
} from "@/types/portal";

const EMPTY_FORM: Omit<OfferProduct, "id" | "selected"> = {
  itemCode: "",
  nameEn: "",
  nameHi: "",
  nameGu: "",
  packQty: 1,
  unit: "Kg",
  mrp: 0,
  dhirajPrice: 0,
  discountPercent: null,
  customPricePerUnit: "",
  printCopies: 1,
  languages: ["hi", "en"],
};

function sanitizeFileSlug(text: string): string {
  return (
    text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 40) || "offer-poster"
  );
}

export function OfferCardWorkbench() {
  const searchParams = useSearchParams();
  const { products, setProducts, clearProducts } = useOfferProducts();

  const [activeTab, setActiveTab] = useState<"editor" | "preview">("editor");
  const [offersGenerated, setOffersGenerated] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [isDragging, setIsDragging] = useState(false);
  const [importFeedback, setImportFeedback] = useState<{
    type: "success" | "warning" | "error";
    title: string;
    details?: string[];
  } | null>(null);

  // Add / Edit modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formState, setFormState] = useState<Omit<OfferProduct, "id" | "selected">>(
    EMPTY_FORM
  );
  const [formError, setFormError] = useState<string | null>(null);

  // Translation state
  const [autoTranslateOnImport, setAutoTranslateOnImport] = useState(true);
  const [translating, setTranslating] = useState(false);
  const [translatingModal, setTranslatingModal] = useState(false);

  // PDF output settings: one product per page.
  const [paperSize, setPaperSize] = useState<PosterPaperSize>("a4");
  const [orientation, setOrientation] = useState<PosterOrientation>("portrait");
  const [posterScope, setPosterScope] = useState<"selected" | "all">("selected");
  const [previewMode, setPreviewMode] = useState<"single" | "all">("single");
  const [focusedPosterIdx, setFocusedPosterIdx] = useState(0);
  const [previewZoom, setPreviewZoom] = useState<number>(0.55);
  const [viewportWidth, setViewportWidth] = useState<number>(1024);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [pdfProgress, setPdfProgress] = useState<PdfProgress | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const exportPosterRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const handledActionRef = useRef<string | null>(null);

  useEffect(() => {
    const syncViewport = () => {
      setViewportWidth(window.innerWidth);
    };
    syncViewport();
    window.addEventListener("resize", syncViewport);
    return () => window.removeEventListener("resize", syncViewport);
  }, []);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setModalOpen(false);
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, []);

  const effectiveZoom =
    viewportWidth < 560
      ? Math.min(previewZoom, Math.max(0.28, (viewportWidth - 56) / 794))
      : previewZoom;

  useEffect(() => {
    const action = searchParams.get("action");
    if (!action || handledActionRef.current === action) return;
    handledActionRef.current = action;
    if (action === "sample" && products.length === 0) {
      setProducts(createSampleProducts());
      setOffersGenerated(true);
      setActiveTab("preview");
    } else if (action === "import") {
      setTimeout(() => fileInputRef.current?.click(), 150);
    }
  }, [searchParams, products.length, setProducts]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (p) =>
        p.itemCode.toLowerCase().includes(q) ||
        p.nameEn.toLowerCase().includes(q) ||
        p.nameHi.toLowerCase().includes(q) ||
        p.nameGu.toLowerCase().includes(q)
    );
  }, [products, searchQuery]);

  const validationMap = useMemo(() => {
    const map = new Map<string, ReturnType<typeof validateOfferProduct>>();
    for (const p of products) {
      map.set(p.id, validateOfferProduct(p));
    }
    return map;
  }, [products]);

  const invalidRows = useMemo(() => {
    return products
      .map((p, idx) => ({
        product: p,
        rowLabel: p.sourceRowNumber ? `Excel Row ${p.sourceRowNumber}` : `Item #${idx + 1}`,
        errors: validationMap.get(p.id) ?? [],
      }))
      .filter((entry) => entry.errors.length > 0);
  }, [products, validationMap]);

  const selectedCount = useMemo(
    () => products.filter((p) => p.selected).length,
    [products]
  );

  const scopedProducts = useMemo(() => {
    return posterScope === "selected"
      ? products.filter((p) => p.selected)
      : products;
  }, [products, posterScope]);

  const validPosters = useMemo(() => {
    const items: Array<{ key: string; product: OfferProduct; pageNumber: number }> = [];
    let pageNumber = 1;
    for (const p of scopedProducts) {
      if ((validationMap.get(p.id)?.length ?? 0) > 0) continue;
      items.push({ key: p.id, product: p, pageNumber });
      pageNumber += 1;
    }
    return items;
  }, [scopedProducts, validationMap]);

  const blockedInScopeCount = useMemo(() => {
    return scopedProducts.filter((p) => (validationMap.get(p.id)?.length ?? 0) > 0)
      .length;
  }, [scopedProducts, validationMap]);

  useEffect(() => {
    if (focusedPosterIdx >= validPosters.length) {
      setFocusedPosterIdx(Math.max(0, validPosters.length - 1));
    }
  }, [validPosters.length, focusedPosterIdx]);

  const runBatchTranslation = async (
    targetRows: OfferProduct[],
    enableTrilingualWhenAuto: boolean
  ): Promise<{ updated: OfferProduct[]; translatedCount: number; failed: boolean }> => {
    const missingNames = Array.from(
      new Set(
        targetRows
          .filter(
            (p) => p.nameEn.trim() && (!p.nameHi.trim() || !p.nameGu.trim())
          )
          .map((p) => p.nameEn.trim())
      )
    );

    if (missingNames.length === 0) {
      return { updated: targetRows, translatedCount: 0, failed: false };
    }

    const mergedMap: Record<string, { en: string; hi: string; gu: string }> = {};
    let failed = false;

    for (const batch of chunkItems(missingNames, 80)) {
      try {
        const res = await toolsApi.translateProductNames(batch);
        Object.assign(mergedMap, res.translations);
      } catch {
        failed = true;
      }
    }

    let translatedCount = 0;
    const updated = targetRows.map((p) => {
      const key = p.nameEn.trim();
      const hit = mergedMap[key];
      if (!hit) return p;

      const nextHi = p.nameHi.trim() || hit.hi || "";
      const nextGu = p.nameGu.trim() || hit.gu || "";
      if (nextHi !== p.nameHi || nextGu !== p.nameGu) {
        translatedCount += 1;
      }
      const nextLangs: CardLanguage[] = enableTrilingualWhenAuto
        ? Array.from(
            new Set<CardLanguage>([
              ...(nextHi ? (["hi"] as CardLanguage[]) : []),
              ...p.languages,
              ...(nextGu ? (["gu"] as CardLanguage[]) : []),
            ])
          )
        : p.languages;

      return {
        ...p,
        nameHi: nextHi,
        nameGu: nextGu,
        languages: nextLangs,
      };
    });

    return { updated, translatedCount, failed };
  };

  const processUploadedFile = async (file: File) => {
    try {
      const result = await parseOfferExcelFile(file);
      let importedProducts = result.products;
      let translatedCount = 0;
      let translationFailed = false;

      if (autoTranslateOnImport) {
        setTranslating(true);
        const tr = await runBatchTranslation(
          importedProducts,
          !result.hasExplicitLanguagesColumn
        );
        importedProducts = tr.updated;
        translatedCount = tr.translatedCount;
        translationFailed = tr.failed;
        setTranslating(false);
      }

      setProducts((prev) => [...prev, ...importedProducts]);
      setOffersGenerated(false);

      const postWarnings: string[] = [];
      importedProducts.forEach((p) => {
        const errs = validateOfferProduct(p);
        if (errs.length > 0) {
          const rowTag = p.sourceRowNumber ? `Excel Row ${p.sourceRowNumber}` : "Row";
          postWarnings.push(
            `${rowTag} (${p.nameEn || "Unnamed"}): ${errs.map((x) => x.message).join(" ")}`
          );
        }
      });

      const formatLabel =
        result.detectedFormat === "simple"
          ? "Store ERP Format"
          : result.detectedFormat === "bulk"
          ? "Bulk Offer Poster Format"
          : "Detailed Multilingual Format";
      const trSummary =
        translatedCount > 0
          ? ` Translated ${translatedCount} product(s) to Hindi & Gujarati.`
          : translationFailed
          ? " Auto-translation unavailable; you can translate or edit rows manually."
          : "";

      if (postWarnings.length > 0) {
        setImportFeedback({
          type: "warning",
          title: `Detected ${importedProducts.length} product(s) (${formatLabel}) from ${file.name}. ${postWarnings.length} invalid row(s) blocked until fixed.${trSummary}`,
          details: postWarnings,
        });
      } else {
        setImportFeedback({
          type: "success",
          title: `Detected ${importedProducts.length} valid product(s) (${formatLabel}) from ${file.name}.${trSummary} Click "Generate Offers" to preview posters.`,
        });
      }
    } catch (err) {
      setTranslating(false);
      setImportFeedback({
        type: "error",
        title:
          err instanceof Error
            ? err.message
            : "Could not read the selected Excel file.",
      });
    }
  };

  const handleExcelUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    await processUploadedFile(file);
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      await processUploadedFile(file);
    }
  };

  const handleTranslateAllMissing = async () => {
    setTranslating(true);
    const { updated, translatedCount, failed } = await runBatchTranslation(
      products,
      true
    );
    setProducts(updated);
    setTranslating(false);

    if (failed) {
      setImportFeedback({
        type: "warning",
        title: "Some products could not be translated automatically right now.",
      });
    } else if (translatedCount === 0) {
      setImportFeedback({
        type: "success",
        title: "All products already have Hindi and Gujarati names.",
      });
    } else {
      setImportFeedback({
        type: "success",
        title: `Translated ${translatedCount} product(s) into Hindi and Gujarati.`,
      });
    }
  };

  const handleTranslateModalItem = async () => {
    const query = formState.nameEn.trim();
    if (!query) {
      setFormError("Enter an English product name first to translate.");
      return;
    }
    setFormError(null);
    setTranslatingModal(true);
    try {
      const res = await toolsApi.translateProductNames([query]);
      const entry = res.translations[query];
      if (entry) {
        setFormState((s) => ({
          ...s,
          nameHi: entry.hi || s.nameHi,
          nameGu: entry.gu || s.nameGu,
          languages: Array.from(
            new Set<CardLanguage>([
              ...(entry.hi ? (["hi"] as CardLanguage[]) : []),
              ...s.languages,
              ...(entry.gu ? (["gu"] as CardLanguage[]) : []),
            ])
          ),
        }));
      }
    } catch {
      setFormError(
        "Could not auto-translate right now. You can enter Hindi/Gujarati manually."
      );
    } finally {
      setTranslatingModal(false);
    }
  };

  const openAddModal = () => {
    setEditingId(null);
    setFormState({ ...EMPTY_FORM });
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (product: OfferProduct) => {
    setEditingId(product.id);
    setFormState({
      sourceRowNumber: product.sourceRowNumber,
      itemCode: product.itemCode,
      nameEn: product.nameEn,
      nameHi: product.nameHi,
      nameGu: product.nameGu,
      packQty: product.packQty,
      unit: product.unit,
      mrp: product.mrp,
      dhirajPrice: product.dhirajPrice,
      discountPercent: product.discountPercent ?? null,
      customPricePerUnit: product.customPricePerUnit ?? "",
      printCopies: product.printCopies,
      languages: [...product.languages],
    });
    setFormError(null);
    setModalOpen(true);
  };

  const toggleFormLanguage = (lang: CardLanguage) => {
    setFormState((prev) => {
      const exists = prev.languages.includes(lang);
      const next = exists
        ? prev.languages.filter((l) => l !== lang)
        : [...prev.languages, lang];
      return { ...prev, languages: next };
    });
  };

  const handleSaveProduct = (e: React.FormEvent) => {
    e.preventDefault();
    const candidate: OfferProduct = {
      id: editingId ?? crypto.randomUUID(),
      ...formState,
      rawImportErrors: undefined,
      selected: true,
    };
    const errs = validateOfferProduct(candidate);
    if (errs.length > 0) {
      setFormError(errs[0].message);
      return;
    }

    if (editingId) {
      setProducts((prev) =>
        prev.map((p) =>
          p.id === editingId ? { ...candidate, selected: p.selected } : p
        )
      );
    } else {
      setProducts((prev) => [...prev, candidate]);
    }
    setModalOpen(false);
  };

  const toggleRowSelection = (id: string) => {
    setProducts((prev) =>
      prev.map((p) => (p.id === id ? { ...p, selected: !p.selected } : p))
    );
  };

  const toggleSelectAllFiltered = (checked: boolean) => {
    const visibleIds = new Set(filteredProducts.map((p) => p.id));
    setProducts((prev) =>
      prev.map((p) => (visibleIds.has(p.id) ? { ...p, selected: checked } : p))
    );
  };

  const toggleCardLanguage = (id: string, lang: CardLanguage) => {
    setProducts((prev) =>
      prev.map((p) => {
        if (p.id !== id) return p;
        const exists = p.languages.includes(lang);
        const next = exists
          ? p.languages.filter((l) => l !== lang)
          : [...p.languages, lang];
        return { ...p, languages: next };
      })
    );
  };

  const duplicateRow = (product: OfferProduct) => {
    const copy: OfferProduct = {
      ...product,
      id: crypto.randomUUID(),
      sourceRowNumber: undefined,
      languages: [...product.languages],
    };
    setProducts((prev) => [...prev, copy]);
  };

  const deleteRow = (id: string) => {
    setProducts((prev) => prev.filter((p) => p.id !== id));
  };

  const deleteSelected = () => {
    if (selectedCount === 0) return;
    if (!window.confirm(`Remove ${selectedCount} selected product(s) from the list?`)) {
      return;
    }
    setProducts((prev) => prev.filter((p) => !p.selected));
  };

  const handleGenerateOffers = () => {
    if (validPosters.length === 0) return;
    setOffersGenerated(true);
    setFocusedPosterIdx(0);
    setActiveTab("preview");
  };

  const handleDownloadCombinedPdf = async () => {
    if (validPosters.length === 0) return;
    const elements = validPosters
      .map((entry) => exportPosterRefs.current[entry.key])
      .filter((el): el is HTMLDivElement => el !== null);

    if (elements.length === 0) return;

    setExportingPdf(true);
    setPdfProgress({ current: 0, total: elements.length });
    try {
      await downloadCombinedPosterPdf(
        elements,
        `Dhiraj_Sons_${paperSize.toUpperCase()}_${orientation}_Offer_Posters.pdf`,
        (prog) => setPdfProgress(prog),
        { paperSize, orientation }
      );
    } catch {
      setImportFeedback({
        type: "error",
        title: "PDF export encountered an error. You can also use Print / Save as PDF.",
      });
    } finally {
      setExportingPdf(false);
      setPdfProgress(null);
    }
  };

  const handleDownloadSinglePdf = async (product: OfferProduct) => {
    const el = exportPosterRefs.current[product.id];
    if (!el) return;
    setExportingPdf(true);
    setPdfProgress({ current: 1, total: 1 });
    try {
      const slug = sanitizeFileSlug(
        product.nameEn || product.nameHi || product.nameGu || "offer"
      );
      await downloadSinglePosterPdf(
        el,
        `Dhiraj_Sons_${paperSize.toUpperCase()}_${orientation}_Offer_${slug}.pdf`,
        { paperSize, orientation }
      );
    } catch {
      setImportFeedback({
        type: "error",
        title: "Could not export single poster PDF.",
      });
    } finally {
      setExportingPdf(false);
      setPdfProgress(null);
    }
  };

  const handlePrint = () => {
    if (validPosters.length === 0) return;
    window.print();
  };

  const allFilteredSelected =
    filteredProducts.length > 0 && filteredProducts.every((p) => p.selected);

  const focusedPoster = validPosters[focusedPosterIdx] ?? validPosters[0] ?? null;
  const pageDimensions = getPosterPageDimensions({ paperSize, orientation });
  const pageWidthPx = Math.round((pageDimensions.width * 96) / 25.4);
  const pageHeightPx = Math.round((pageDimensions.height * 96) / 25.4);
  const pageLabel = `${paperSize.toUpperCase()} ${orientation}`;

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      {/* One product per selected paper-size and orientation page. */}
      <style>{`@page { size: ${paperSize.toUpperCase()} ${orientation}; margin: 0; }`}</style>

      {/* Non-printing Portal UI */}
      <div className="no-print space-y-5">
        {/* 4-Step Workflow Header + Temporary Storage Reminder */}
        <div className="rounded-2xl border border-[#DCE5F0] bg-white p-4 shadow-sm space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 ${
                  products.length > 0
                    ? "bg-emerald-50 text-emerald-700"
                    : "bg-[#E1EFFF] text-[#1A54EB]"
                }`}
              >
                <span>1. Upload Excel</span>
              </span>
              <span className="text-[#DCE5F0]">→</span>
              <button
                type="button"
                onClick={() => setActiveTab("editor")}
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 transition ${
                  activeTab === "editor"
                    ? "bg-[#1A54EB] text-white"
                    : "bg-[#F5F8FC] text-[#071C26] hover:bg-[#E1EFFF]"
                }`}
              >
                <span>2. Review Products ({products.length})</span>
              </button>
              <span className="text-[#DCE5F0]">→</span>
              <button
                type="button"
                onClick={handleGenerateOffers}
                disabled={validPosters.length === 0}
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 transition disabled:opacity-50 ${
                  activeTab === "preview" && offersGenerated
                    ? "bg-[#1A54EB] text-white"
                    : "bg-[#E1EFFF] text-[#1A54EB] hover:bg-[#d2e6ff]"
                }`}
              >
                <span>3. Generate Offers ({validPosters.length} Pages)</span>
              </button>
              <span className="text-[#DCE5F0]">→</span>
              <button
                type="button"
                onClick={handleDownloadCombinedPdf}
                disabled={validPosters.length === 0 || exportingPdf}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#F5F8FC] px-3 py-1 text-[#071C26] hover:bg-[#E1EFFF] hover:text-[#1A54EB] disabled:opacity-50"
              >
                <FileDown className="h-3.5 w-3.5" />
                <span>4. Download Final PDF</span>
              </button>
            </div>

            {products.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
                <span className="rounded-lg bg-[#F5F8FC] px-2.5 py-1 text-[#071C26]">
                  Detected: {products.length}
                </span>
                <span className="rounded-lg bg-emerald-50 px-2.5 py-1 text-emerald-700">
                  Valid Posters: {validPosters.length}
                </span>
                {invalidRows.length > 0 && (
                  <span className="rounded-lg bg-red-50 px-2.5 py-1 text-red-700">
                    Invalid Rows: {invalidRows.length}
                  </span>
                )}
              </div>
            )}
          </div>

          <div className="flex items-start gap-2.5 rounded-xl bg-[#E1EFFF]/60 px-3.5 py-2.5 text-xs text-[#071C26]">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#1A54EB]" />
            <p>
              <span className="font-bold">1 Product = 1 Full Page:</span>{" "}
              Product lists stay in browser memory only and are not saved on the server.
              Refreshing or signing out will clear your current list.
            </p>
          </div>
        </div>

        {/* Hidden Excel File Input */}
        <input
          ref={fileInputRef}
          type="file"
          accept=".xlsx,.xls,.csv"
          onChange={handleExcelUpload}
          className="hidden"
        />

        {importFeedback && (
          <div
            className={`rounded-2xl border p-4 text-sm ${
              importFeedback.type === "success"
                ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                : importFeedback.type === "warning"
                ? "border-amber-200 bg-amber-50 text-amber-900"
                : "border-red-200 bg-red-50 text-red-800"
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-semibold">{importFeedback.title}</p>
                {importFeedback.details && importFeedback.details.length > 0 && (
                  <ul className="mt-2 list-disc space-y-0.5 pl-5 text-xs">
                    {importFeedback.details.map((msg, idx) => (
                      <li key={idx}>{msg}</li>
                    ))}
                  </ul>
                )}
              </div>
              <button
                type="button"
                onClick={() => setImportFeedback(null)}
                className="rounded-lg p-1 hover:bg-black/5"
                aria-label="Dismiss message"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        {/* Validation Error Summary Banner (shows exact Excel row numbers) */}
        {invalidRows.length > 0 && (
          <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-xs text-red-900">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
              <div className="flex-1">
                <p className="font-bold">
                  {invalidRows.length} invalid record(s) excluded from poster generation:
                </p>
                <ul className="mt-1.5 list-disc space-y-0.5 pl-4">
                  {invalidRows.slice(0, 8).map(({ product, rowLabel, errors }) => (
                    <li key={product.id}>
                      <span className="font-bold">{rowLabel}</span>
                      {product.nameEn ? ` (${product.nameEn})` : ""}:{" "}
                      {errors.map((e) => e.message).join(" ")}
                    </li>
                  ))}
                  {invalidRows.length > 8 && (
                    <li className="font-semibold">
                      ...and {invalidRows.length - 8} more invalid row(s) shown in the table below.
                    </li>
                  )}
                </ul>
              </div>
            </div>
          </div>
        )}

        {/* TAB 1: PRODUCTS EDITOR & EXCEL UPLOAD */}
        {activeTab === "editor" && (
          <>
            {/* Action Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#DCE5F0] bg-white p-4 shadow-sm">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={translating}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#1A54EB] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1546C7] disabled:opacity-60"
                >
                  <Upload className="h-4 w-4" />
                  <span>{translating ? "Importing & Translating..." : "Upload Excel (.xlsx)"}</span>
                </button>

                <button
                  type="button"
                  onClick={openAddModal}
                  className="inline-flex items-center gap-2 rounded-xl border border-[#DCE5F0] bg-white px-3.5 py-2 text-xs font-semibold text-[#071C26] hover:bg-[#E1EFFF] hover:text-[#1A54EB]"
                >
                  <Plus className="h-4 w-4 text-[#1A54EB]" />
                  <span>Add Product</span>
                </button>

                <button
                  type="button"
                  onClick={downloadBulkPosterTemplate}
                  className="inline-flex items-center gap-2 rounded-xl border border-[#DCE5F0] bg-white px-3 py-2 text-xs font-semibold text-[#071C26] hover:bg-[#F5F8FC]"
                  title="Product Name, Product Weight / Quantity, MRP, Discount Percentage, Offer Price, Price Per Unit"
                >
                  <Download className="h-4 w-4 text-[#1A54EB]" />
                  <span>Poster Excel Template</span>
                </button>

                <button
                  type="button"
                  onClick={downloadSimpleExcelTemplate}
                  className="inline-flex items-center gap-2 rounded-xl border border-[#DCE5F0] bg-white px-3 py-2 text-xs font-semibold text-[#071C26] hover:bg-[#F5F8FC]"
                  title="P_NAME, Mrp., Sale Rate., OFF format"
                >
                  <Download className="h-4 w-4 text-[#1A54EB]" />
                  <span>Store ERP Template</span>
                </button>

                {products.length > 0 && (
                  <button
                    type="button"
                    onClick={handleTranslateAllMissing}
                    disabled={translating}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#DCE5F0] bg-[#E1EFFF]/70 px-3 py-2 text-xs font-semibold text-[#1A54EB] hover:bg-[#E1EFFF] disabled:opacity-60"
                  >
                    <Languages className="h-3.5 w-3.5" />
                    <span>{translating ? "Translating..." : "Translate Missing (HI / GU)"}</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setProducts((prev) => [...prev, ...createSampleProducts()])}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#DCE5F0] bg-[#F5F8FC] px-3 py-2 text-xs font-semibold text-[#071C26] hover:bg-[#E1EFFF] hover:text-[#1A54EB]"
                >
                  <ListPlus className="h-3.5 w-3.5 text-[#1A54EB]" />
                  <span>Load Sample Products</span>
                </button>

                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#DCE5F0] bg-[#F5F8FC] px-3 py-2 text-xs font-medium text-[#071C26]">
                  <input
                    type="checkbox"
                    checked={autoTranslateOnImport}
                    onChange={(e) => setAutoTranslateOnImport(e.target.checked)}
                    className="h-3.5 w-3.5 accent-[#1A54EB]"
                  />
                  <span>Auto-translate HI &amp; GU</span>
                </label>
              </div>

              <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
                <div className="relative w-full sm:w-auto">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#546B7A]" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search product..."
                    aria-label="Search products"
                    className="w-full rounded-xl border border-[#DCE5F0] bg-[#F5F8FC] py-2 pl-8 pr-3 text-xs text-[#071C26] outline-none focus:border-[#1A54EB] focus:bg-white sm:w-48"
                  />
                </div>

                {selectedCount > 0 && (
                  <button
                    type="button"
                    onClick={deleteSelected}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Remove ({selectedCount})</span>
                  </button>
                )}

                {products.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      if (window.confirm("Clear all products from the current list?")) {
                        clearProducts();
                        setOffersGenerated(false);
                      }
                    }}
                    className="rounded-xl border border-[#DCE5F0] px-3 py-2 text-xs font-semibold text-[#546B7A] hover:bg-red-50 hover:text-red-700"
                  >
                    Clear All
                  </button>
                )}
              </div>
            </div>

            {/* Drag & Drop Empty State or Product Table */}
            {products.length === 0 ? (
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={handleDrop}
                className={`rounded-2xl border-2 border-dashed p-12 text-center shadow-sm transition ${
                  isDragging
                    ? "border-[#1A54EB] bg-[#E1EFFF]/50"
                    : "border-[#DCE5F0] bg-white"
                }`}
              >
                <FileSpreadsheet className="mx-auto h-12 w-12 text-[#1A54EB]" />
                <h2 className="mt-4 text-lg font-bold text-[#071C26]">
                  Upload Excel File to Generate Offer Posters
                </h2>
                <p className="mx-auto mt-1.5 max-w-xl text-sm text-[#546B7A]">
                  Drag &amp; drop an <code className="rounded bg-[#F5F8FC] px-1 text-xs">.xlsx</code>{" "}
                  sheet here or click Upload Excel. Supports{" "}
                  <span className="font-semibold text-[#071C26]">
                    Product Name, Product Weight / Quantity, MRP, Discount Percentage, Offer Price, Price Per Unit
                  </span>{" "}
                  as well as Store ERP (<code className="rounded bg-[#F5F8FC] px-1 text-xs">P_NAME / Mrp. / Sale Rate.</code>) exports.
                </p>
                <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={translating}
                    className="inline-flex items-center gap-2 rounded-xl bg-[#1A54EB] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#1546C7] disabled:opacity-60"
                  >
                    <Upload className="h-4 w-4" />
                    <span>{translating ? "Importing & Translating..." : "Upload Excel (.xlsx)"}</span>
                  </button>
                  <button
                    type="button"
                    onClick={downloadBulkPosterTemplate}
                    className="inline-flex items-center gap-2 rounded-xl border border-[#DCE5F0] bg-[#F5F8FC] px-4 py-2.5 text-sm font-semibold text-[#071C26] hover:bg-[#E1EFFF]"
                  >
                    <Download className="h-4 w-4 text-[#1A54EB]" />
                    <span>Download Poster Template</span>
                  </button>
                  <button
                    type="button"
                    onClick={downloadExcelTemplate}
                    className="inline-flex items-center gap-2 rounded-xl border border-[#DCE5F0] bg-white px-4 py-2.5 text-sm font-semibold text-[#071C26] hover:bg-[#F5F8FC]"
                  >
                    <Download className="h-4 w-4 text-[#1A54EB]" />
                    <span>Multilingual Template</span>
                  </button>
                  <button
                    type="button"
                    onClick={openAddModal}
                    className="inline-flex items-center gap-2 rounded-xl border border-[#DCE5F0] bg-white px-4 py-2.5 text-sm font-semibold text-[#071C26] hover:bg-[#F5F8FC]"
                  >
                    <Plus className="h-4 w-4 text-[#1A54EB]" />
                    <span>Add Manually</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="overflow-hidden rounded-2xl border border-[#DCE5F0] bg-white shadow-sm">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-[#DCE5F0] bg-[#F5F8FC] font-bold uppercase tracking-wider text-[#546B7A]">
                      <tr>
                        <th className="w-10 px-4 py-3">
                          <input
                            type="checkbox"
                            checked={allFilteredSelected}
                            onChange={(e) => toggleSelectAllFiltered(e.target.checked)}
                            aria-label="Select all visible products"
                            className="h-4 w-4 accent-[#1A54EB]"
                          />
                        </th>
                        <th className="px-4 py-3">Row / Product Name</th>
                        <th className="px-4 py-3">Poster Languages</th>
                        <th className="px-4 py-3">Weight / Qty</th>
                        <th className="px-4 py-3">MRP → Offer Price</th>
                        <th className="px-4 py-3">Discount &amp; Per Unit</th>
                        <th className="px-4 py-3">Status</th>
                        <th className="px-4 py-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#DCE5F0]">
                      {filteredProducts.map((p, idx) => {
                        const metrics = calculateOfferMetrics(p);
                        const errs = validationMap.get(p.id) ?? [];
                        return (
                          <tr
                            key={p.id}
                            className={`transition hover:bg-[#F5F8FC]/70 ${
                              errs.length > 0 ? "bg-red-50/40" : ""
                            }`}
                          >
                            <td className="px-4 py-3.5 align-top">
                              <input
                                type="checkbox"
                                checked={p.selected}
                                onChange={() => toggleRowSelection(p.id)}
                                aria-label={`Select ${p.nameEn || p.nameHi || p.nameGu}`}
                                className="mt-1 h-4 w-4 accent-[#1A54EB]"
                              />
                            </td>
                            <td className="min-w-[220px] px-4 py-3.5 align-top">
                              <div className="mb-1 flex flex-wrap items-center gap-1.5">
                                <span className="rounded bg-[#E1EFFF] px-1.5 py-0.5 text-[10px] font-bold text-[#1A54EB]">
                                  {p.sourceRowNumber
                                    ? `Excel Row ${p.sourceRowNumber}`
                                    : `#${idx + 1}`}
                                </span>
                                {p.itemCode && (
                                  <span className="rounded bg-[#F5F8FC] px-1.5 py-0.5 text-[10px] font-semibold text-[#546B7A]">
                                    {p.itemCode}
                                  </span>
                                )}
                              </div>
                              {p.nameHi && (
                                <p className="font-card-hi font-bold text-[#071C26]">
                                  {p.nameHi}
                                </p>
                              )}
                              {p.nameEn && (
                                <p className="font-semibold text-[#071C26]">{p.nameEn}</p>
                              )}
                              {p.nameGu && (
                                <p className="font-card-gu text-[11px] text-[#546B7A]">
                                  {p.nameGu}
                                </p>
                              )}
                            </td>

                            <td className="px-4 py-3.5 align-top">
                              <div className="flex items-center gap-1">
                                {(
                                  [
                                    { code: "hi", label: "HI" },
                                    { code: "en", label: "EN" },
                                    { code: "gu", label: "GU" },
                                  ] as const
                                ).map(({ code, label }) => {
                                  const active = p.languages.includes(code);
                                  return (
                                    <button
                                      key={code}
                                      type="button"
                                      onClick={() => toggleCardLanguage(p.id, code)}
                                      className={`rounded-md px-2 py-1 text-[11px] font-bold transition ${
                                        active
                                          ? "bg-[#1A54EB] text-white"
                                          : "border border-[#DCE5F0] bg-white text-[#546B7A] hover:bg-[#E1EFFF]"
                                      }`}
                                      title={`Toggle ${label} on this poster`}
                                    >
                                      {label}
                                    </button>
                                  );
                                })}
                              </div>
                            </td>

                            <td className="whitespace-nowrap px-4 py-3.5 align-top font-semibold text-[#071C26]">
                              {metrics.packDisplay || "—"}
                            </td>

                            <td className="whitespace-nowrap px-4 py-3.5 align-top">
                              <p className="text-[#546B7A]">
                                MRP {formatRupee(p.mrp)}
                              </p>
                              <p className="text-sm font-bold text-[#071C26]">
                                {formatRupee(p.dhirajPrice)}
                              </p>
                            </td>

                            <td className="whitespace-nowrap px-4 py-3.5 align-top">
                              <p className="font-bold text-emerald-700">
                                {metrics.discountFormatted} off
                                {metrics.discountPercentValue != null
                                  ? ` (${metrics.discountPercentValue}%)`
                                  : ""}
                              </p>
                              <p className="text-[#546B7A]">
                                {metrics.unitPriceBadgeText || "—"}
                              </p>
                            </td>

                            <td className="min-w-[180px] px-4 py-3.5 align-top">
                              {errs.length === 0 ? (
                                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                                  <CheckCircle2 className="h-3 w-3" />
                                  <span>Ready (1 Page)</span>
                                </span>
                              ) : (
                                <div className="space-y-1 text-[11px] font-medium text-red-700">
                                  {errs.map((err, i) => (
                                    <p key={i} className="flex items-start gap-1">
                                      <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
                                      <span>{err.message}</span>
                                    </p>
                                  ))}
                                </div>
                              )}
                            </td>

                            <td className="px-4 py-3.5 text-right align-top">
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => openEditModal(p)}
                                  className="rounded-lg border border-[#DCE5F0] p-1.5 text-[#071C26] hover:bg-[#E1EFFF] hover:text-[#1A54EB]"
                                  title="Edit product"
                                >
                                  <Edit3 className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => duplicateRow(p)}
                                  className="rounded-lg border border-[#DCE5F0] p-1.5 text-[#071C26] hover:bg-[#E1EFFF] hover:text-[#1A54EB]"
                                  title="Duplicate product"
                                >
                                  <Copy className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => deleteRow(p.id)}
                                  className="rounded-lg border border-red-200 p-1.5 text-red-600 hover:bg-red-50"
                                  title="Delete product"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Bottom Generate Offers Action Bar */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#DCE5F0] bg-[#F5F8FC] px-5 py-4">
                  <div className="text-xs text-[#546B7A]">
                    Showing {filteredProducts.length} of {products.length} product(s) •{" "}
                    <span className="font-semibold text-[#071C26]">
                      {validPosters.length} valid poster(s) ready
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleGenerateOffers}
                    disabled={validPosters.length === 0}
                    className="inline-flex items-center gap-2 rounded-xl bg-[#1A54EB] px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-[#1546C7] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Printer className="h-4 w-4" />
                    <span>
                      Generate Offers ({validPosters.length}{" "}
                      {validPosters.length === 1 ? "Page" : "Pages"})
                    </span>
                  </button>
                </div>
              </div>
            )}
          </>
        )}

        {/* TAB 2: POSTER PREVIEW & PDF EXPORT */}
        {activeTab === "preview" && (
          <div className="rounded-2xl border border-[#DCE5F0] bg-white p-5 shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#DCE5F0] pb-4">
              <div>
                <h2 className="text-base font-bold text-[#071C26]">
                  {pageLabel} Offer Posters ({validPosters.length}{" "}
                  {validPosters.length === 1 ? "Page" : "Pages"} — 1 Product Per Page)
                </h2>
                <p className="text-xs text-[#546B7A]">
                  Monochrome retail poster layout • {pageDimensions.width} × {pageDimensions.height} mm • 1 product per page
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleDownloadCombinedPdf}
                  disabled={validPosters.length === 0 || exportingPdf}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#1A54EB] px-4 py-2.5 text-xs font-semibold text-white shadow-sm hover:bg-[#1546C7] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <FileDown className="h-4 w-4" />
                  <span>
                    {exportingPdf && pdfProgress
                      ? `Generating PDF (${pdfProgress.current}/${pdfProgress.total})...`
                      : `Download Combined PDF (${validPosters.length} Pages)`}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={handlePrint}
                  disabled={validPosters.length === 0}
                  className="inline-flex items-center gap-2 rounded-xl border border-[#DCE5F0] bg-white px-4 py-2.5 text-xs font-semibold text-[#071C26] hover:bg-[#F5F8FC] disabled:opacity-50"
                >
                  <Printer className="h-4 w-4 text-[#1A54EB]" />
                  <span>Print All {paperSize.toUpperCase()} Posters</span>
                </button>
              </div>
            </div>

            {blockedInScopeCount > 0 && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-900">
                {blockedInScopeCount} invalid row(s) were skipped from poster generation.{" "}
                <button
                  type="button"
                  onClick={() => setActiveTab("editor")}
                  className="font-bold underline"
                >
                  Review rows in step 2
                </button>{" "}
                to correct missing or invalid values.
              </div>
            )}

            <div className="flex flex-wrap items-end gap-3 rounded-xl border border-[#DCE5F0] bg-[#F5F8FC] p-3">
              <div>
                <label
                  htmlFor="poster-paper-size"
                  className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#546B7A]"
                >
                  Paper size
                </label>
                <select
                  id="poster-paper-size"
                  value={paperSize}
                  onChange={(e) => setPaperSize(e.target.value as PosterPaperSize)}
                  className="rounded-lg border border-[#DCE5F0] bg-white px-3 py-2 text-xs font-semibold"
                >
                  <option value="a4">A4 (210 × 297 mm)</option>
                  <option value="a3">A3 (297 × 420 mm)</option>
                  <option value="a5">A5 (148 × 210 mm)</option>
                  <option value="letter">Letter (8.5 × 11 in)</option>
                  <option value="legal">Legal (8.5 × 14 in)</option>
                </select>
              </div>
              <div>
                <label
                  htmlFor="poster-orientation"
                  className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#546B7A]"
                >
                  Orientation
                </label>
                <select
                  id="poster-orientation"
                  value={orientation}
                  onChange={(e) => setOrientation(e.target.value as PosterOrientation)}
                  className="rounded-lg border border-[#DCE5F0] bg-white px-3 py-2 text-xs font-semibold"
                >
                  <option value="portrait">Portrait</option>
                  <option value="landscape">Landscape</option>
                </select>
              </div>
              <div className="rounded-lg bg-white px-3 py-2 text-xs text-[#546B7A]">
                Layout: <strong className="text-[#071C26]">1 product per page</strong>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-[#546B7A]">
                  Scope:
                </span>
                <button
                  type="button"
                  onClick={() => setPosterScope("selected")}
                  className={`rounded-xl border px-3 py-1.5 text-xs font-semibold ${
                    posterScope === "selected"
                      ? "border-[#1A54EB] bg-[#E1EFFF] text-[#1A54EB]"
                      : "border-[#DCE5F0] bg-white text-[#071C26]"
                  }`}
                >
                  Selected ({selectedCount})
                </button>
                <button
                  type="button"
                  onClick={() => setPosterScope("all")}
                  className={`rounded-xl border px-3 py-1.5 text-xs font-semibold ${
                    posterScope === "all"
                      ? "border-[#1A54EB] bg-[#E1EFFF] text-[#1A54EB]"
                      : "border-[#DCE5F0] bg-white text-[#071C26]"
                  }`}
                >
                  All Valid ({products.length})
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPreviewMode("single")}
                  className={`rounded-xl border px-3 py-1.5 text-xs font-semibold ${
                    previewMode === "single"
                      ? "border-[#1A54EB] bg-[#E1EFFF] text-[#1A54EB]"
                      : "border-[#DCE5F0] bg-white text-[#071C26]"
                  }`}
                >
                  Single Poster View
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewMode("all")}
                  className={`rounded-xl border px-3 py-1.5 text-xs font-semibold ${
                    previewMode === "all"
                      ? "border-[#1A54EB] bg-[#E1EFFF] text-[#1A54EB]"
                      : "border-[#DCE5F0] bg-white text-[#071C26]"
                  }`}
                >
                  Show All ({validPosters.length})
                </button>

                <select
                  value={previewZoom}
                  onChange={(e) => setPreviewZoom(Number(e.target.value))}
                  aria-label="Preview zoom"
                  className="rounded-xl border border-[#DCE5F0] bg-[#F5F8FC] px-2.5 py-1.5 text-xs font-semibold"
                >
                  <option value={0.4}>40% Zoom</option>
                  <option value={0.55}>55% Zoom</option>
                  <option value={0.75}>75% Zoom</option>
                  <option value={1}>100% Zoom</option>
                </select>
              </div>
            </div>

            {previewMode === "single" && focusedPoster && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#DCE5F0] bg-[#F5F8FC] px-4 py-2.5">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={focusedPosterIdx <= 0}
                    onClick={() => setFocusedPosterIdx((i) => Math.max(0, i - 1))}
                    className="rounded-lg border border-[#DCE5F0] bg-white p-1.5 text-[#071C26] hover:bg-[#E1EFFF] disabled:opacity-40"
                    aria-label="Previous poster"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <span className="text-xs font-bold text-[#071C26]">
                    Poster {focusedPosterIdx + 1} of {validPosters.length}:{" "}
                    <span className="text-[#1A54EB]">
                      {focusedPoster.product.nameEn ||
                        focusedPoster.product.nameHi ||
                        focusedPoster.product.nameGu}
                    </span>
                  </span>
                  <button
                    type="button"
                    disabled={focusedPosterIdx >= validPosters.length - 1}
                    onClick={() =>
                      setFocusedPosterIdx((i) =>
                        Math.min(validPosters.length - 1, i + 1)
                      )
                    }
                    className="rounded-lg border border-[#DCE5F0] bg-white p-1.5 text-[#071C26] hover:bg-[#E1EFFF] disabled:opacity-40"
                    aria-label="Next poster"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => handleDownloadSinglePdf(focusedPoster.product)}
                  disabled={exportingPdf}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#1A54EB] bg-white px-3 py-1.5 text-xs font-semibold text-[#1A54EB] hover:bg-[#E1EFFF] disabled:opacity-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Download This Poster PDF</span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Screen Preview Area (only visible when Preview Tab active) */}
      {activeTab === "preview" && (
        <div className="no-print">
          {validPosters.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#DCE5F0] bg-white p-12 text-center">
              <Printer className="mx-auto h-10 w-10 text-[#546B7A]" />
              <h3 className="mt-3 text-base font-bold text-[#071C26]">
                No Valid Product Posters Ready
              </h3>
              <p className="mt-1 text-sm text-[#546B7A]">
                Upload an Excel sheet or add valid products in step 2, then click Generate Offers.
              </p>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-8">
              {(previewMode === "single" && focusedPoster
                ? [focusedPoster]
                : validPosters
              ).map((entry) => (
                <div key={entry.key} className="flex flex-col items-center">
                  <div className="mb-2 flex items-center gap-3">
                    <p className="text-xs font-bold uppercase tracking-wider text-[#546B7A]">
                      {pageLabel} Page {entry.pageNumber} of {validPosters.length} •{" "}
                      {entry.product.nameEn || entry.product.nameHi}
                    </p>
                    {previewMode === "all" && (
                      <button
                        type="button"
                        onClick={() => handleDownloadSinglePdf(entry.product)}
                        disabled={exportingPdf}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#DCE5F0] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#1A54EB] hover:bg-[#E1EFFF] disabled:opacity-50"
                      >
                        <Download className="h-3 w-3" />
                        <span>Download PDF</span>
                      </button>
                    )}
                  </div>

                  <div className="flex w-full max-w-full justify-center overflow-x-auto pb-2">
                    <div
                      className="shrink-0"
                      style={{
                        width: `${pageDimensions.width * effectiveZoom}mm`,
                        height: `${pageDimensions.height * effectiveZoom}mm`,
                      }}
                    >
                      <div
                        className="origin-top-left border border-[#DCE5F0] bg-white p-[10mm] shadow-md"
                        style={{
                          width: `${pageDimensions.width}mm`,
                          height: `${pageDimensions.height}mm`,
                          transform: `scale(${effectiveZoom})`,
                          boxSizing: "border-box",
                        }}
                      >
                        <MonochromeOfferCard
                          product={entry.product}
                          orientation={orientation}
                        />
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Unscaled Off-Screen Capture Stage for Crisp High-Res jsPDF Generation */}
      <div
        aria-hidden="true"
        className="no-print pointer-events-none fixed left-[-99999px] top-0 opacity-100"
      >
        {validPosters.map((entry) => (
          <div
            key={`export-${entry.key}`}
            ref={(el) => {
              exportPosterRefs.current[entry.key] = el;
            }}
            style={{
              width: `${pageWidthPx}px`,
              height: `${pageHeightPx}px`,
              padding: "10mm",
              backgroundColor: "#FFFFFF",
              boxSizing: "border-box",
            }}
          >
            <MonochromeOfferCard
              product={entry.product}
              orientation={orientation}
            />
          </div>
        ))}
      </div>

      {/* Print-Only Output Root: one product per selected sheet */}
      <div className="hidden print:block print-only-root">
        {validPosters.map((entry) => (
          <div
            key={`print-${entry.key}`}
            className="paper-sheet bg-white"
            style={{
              width: `${pageDimensions.width}mm`,
              height: `${pageDimensions.height}mm`,
              padding: "10mm",
              boxSizing: "border-box",
            }}
          >
            <MonochromeOfferCard
              product={entry.product}
              orientation={orientation}
            />
          </div>
        ))}
      </div>

      {/* Add / Edit Product Modal */}
      {modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="offer-modal-title"
          className="no-print fixed inset-0 z-50 flex items-center justify-center bg-[#071C26]/40 p-3 sm:p-4"
        >
          <div className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-[#DCE5F0] bg-white p-4 sm:p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-[#DCE5F0] pb-3">
              <h3 id="offer-modal-title" className="text-lg font-bold text-[#071C26]">
                {editingId ? "Edit Product Offer" : "Add Product Offer"}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close product dialog"
                className="rounded-lg p-1.5 text-[#546B7A] hover:bg-[#F5F8FC]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {formError && (
              <div
                role="alert"
                className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-700"
              >
                {formError}
              </div>
            )}

            <form onSubmit={handleSaveProduct} className="mt-4 grid gap-6 lg:grid-cols-12">
              <div className="space-y-4 lg:col-span-7">
                <div>
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <label htmlFor="offer-name-en" className="block text-xs font-semibold text-[#071C26]">
                      Product Name (English)
                    </label>
                    <button
                      type="button"
                      onClick={handleTranslateModalItem}
                      disabled={translatingModal || !formState.nameEn.trim()}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#E1EFFF] px-2.5 py-1 text-[11px] font-semibold text-[#1A54EB] hover:bg-[#d3e6ff] disabled:opacity-50"
                    >
                      <Languages className="h-3 w-3" />
                      <span>
                        {translatingModal ? "Translating..." : "Auto-Translate HI & GU"}
                      </span>
                    </button>
                  </div>
                  <input
                    id="offer-name-en"
                    type="text"
                    value={formState.nameEn}
                    onChange={(e) =>
                      setFormState((s) => ({ ...s, nameEn: e.target.value }))
                    }
                    placeholder="e.g. Tirupati Cottonseed Oil"
                    className="w-full rounded-xl border border-[#DCE5F0] bg-[#F5F8FC] px-3 py-2 text-xs outline-none focus:border-[#1A54EB] focus:bg-white"
                  />
                </div>

                <div>
                  <label htmlFor="offer-name-hi" className="mb-1 block text-xs font-semibold text-[#071C26]">
                    Product Name (Hindi)
                  </label>
                  <input
                    id="offer-name-hi"
                    type="text"
                    value={formState.nameHi}
                    onChange={(e) =>
                      setFormState((s) => ({ ...s, nameHi: e.target.value }))
                    }
                    placeholder="e.g. तिरुपति कॉटनसीड ऑयल"
                    className="font-card-hi w-full rounded-xl border border-[#DCE5F0] bg-[#F5F8FC] px-3 py-2 text-xs outline-none focus:border-[#1A54EB] focus:bg-white"
                  />
                </div>

                <div>
                  <label htmlFor="offer-name-gu" className="mb-1 block text-xs font-semibold text-[#071C26]">
                    Product Name (Gujarati)
                  </label>
                  <input
                    id="offer-name-gu"
                    type="text"
                    value={formState.nameGu}
                    onChange={(e) =>
                      setFormState((s) => ({ ...s, nameGu: e.target.value }))
                    }
                    placeholder="e.g. તિરુપતિ કપાસિયા તેલ"
                    className="font-card-gu w-full rounded-xl border border-[#DCE5F0] bg-[#F5F8FC] px-3 py-2 text-xs outline-none focus:border-[#1A54EB] focus:bg-white"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div>
                    <label htmlFor="offer-pack-qty" className="mb-1 block text-xs font-semibold text-[#071C26]">
                      Weight / Qty
                    </label>
                    <input
                      id="offer-pack-qty"
                      type="number"
                      step="any"
                      min="0.001"
                      required
                      value={formState.packQty || ""}
                      onChange={(e) =>
                        setFormState((s) => ({
                          ...s,
                          packQty: Number.parseFloat(e.target.value || "0"),
                        }))
                      }
                      className="w-full rounded-xl border border-[#DCE5F0] bg-[#F5F8FC] px-3 py-2 text-xs outline-none focus:border-[#1A54EB] focus:bg-white"
                    />
                  </div>

                  <div>
                    <label htmlFor="offer-unit" className="mb-1 block text-xs font-semibold text-[#071C26]">
                      Unit
                    </label>
                    <select
                      id="offer-unit"
                      value={formState.unit}
                      onChange={(e) =>
                        setFormState((s) => ({
                          ...s,
                          unit: e.target.value as ProductUnit,
                        }))
                      }
                      className="w-full rounded-xl border border-[#DCE5F0] bg-[#F5F8FC] px-2.5 py-2 text-xs outline-none focus:border-[#1A54EB] focus:bg-white"
                    >
                      {VALID_UNITS.map((u) => (
                        <option key={u} value={u}>
                          {u}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="offer-mrp" className="mb-1 block text-xs font-semibold text-[#071C26]">
                      MRP (₹)
                    </label>
                    <input
                      id="offer-mrp"
                      type="number"
                      step="any"
                      min="0.01"
                      required
                      value={formState.mrp || ""}
                      onChange={(e) =>
                        setFormState((s) => ({
                          ...s,
                          mrp: Number.parseFloat(e.target.value || "0"),
                        }))
                      }
                      className="w-full rounded-xl border border-[#DCE5F0] bg-[#F5F8FC] px-3 py-2 text-xs outline-none focus:border-[#1A54EB] focus:bg-white"
                    />
                  </div>

                  <div>
                    <label htmlFor="offer-price" className="mb-1 block text-xs font-semibold text-[#071C26]">
                      Offer Price (₹)
                    </label>
                    <input
                      id="offer-price"
                      type="number"
                      step="any"
                      min="0.01"
                      required
                      value={formState.dhirajPrice || ""}
                      onChange={(e) =>
                        setFormState((s) => ({
                          ...s,
                          dhirajPrice: Number.parseFloat(e.target.value || "0"),
                        }))
                      }
                      className="w-full rounded-xl border border-[#DCE5F0] bg-[#F5F8FC] px-3 py-2 text-xs outline-none focus:border-[#1A54EB] focus:bg-white"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="offer-discount-pct" className="mb-1 block text-xs font-semibold text-[#071C26]">
                      Discount % (Optional)
                    </label>
                    <input
                      id="offer-discount-pct"
                      type="number"
                      step="any"
                      min="0"
                      max="99.99"
                      value={formState.discountPercent ?? ""}
                      onChange={(e) => {
                        const raw = e.target.value;
                        setFormState((s) => ({
                          ...s,
                          discountPercent: raw === "" ? null : Number.parseFloat(raw),
                        }));
                      }}
                      placeholder="Auto-calculated if blank"
                      className="w-full rounded-xl border border-[#DCE5F0] bg-[#F5F8FC] px-3 py-2 text-xs outline-none focus:border-[#1A54EB] focus:bg-white"
                    />
                  </div>

                  <div>
                    <label htmlFor="offer-unit-price" className="mb-1 block text-xs font-semibold text-[#071C26]">
                      Price Per Unit Override (Optional)
                    </label>
                    <input
                      id="offer-unit-price"
                      type="text"
                      value={formState.customPricePerUnit ?? ""}
                      onChange={(e) =>
                        setFormState((s) => ({
                          ...s,
                          customPricePerUnit: e.target.value,
                        }))
                      }
                      placeholder="e.g. ₹157 Per Ltr"
                      className="w-full rounded-xl border border-[#DCE5F0] bg-[#F5F8FC] px-3 py-2 text-xs outline-none focus:border-[#1A54EB] focus:bg-white"
                    />
                  </div>
                </div>

                <div>
                  <p className="mb-1.5 text-xs font-semibold text-[#071C26]">
                    Languages Shown on This Poster
                  </p>
                  <div className="flex gap-2">
                    {(
                      [
                        { code: "hi", label: "Hindi" },
                        { code: "en", label: "English" },
                        { code: "gu", label: "Gujarati" },
                      ] as const
                    ).map(({ code, label }) => {
                      const active = formState.languages.includes(code);
                      return (
                        <button
                          key={code}
                          type="button"
                          onClick={() => toggleFormLanguage(code)}
                          className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                            active
                              ? "bg-[#1A54EB] text-white"
                              : "border border-[#DCE5F0] bg-[#F5F8FC] text-[#071C26]"
                          }`}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setModalOpen(false)}
                    className="rounded-xl border border-[#DCE5F0] px-4 py-2 text-xs font-semibold text-[#071C26] hover:bg-[#F5F8FC]"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="rounded-xl bg-[#1A54EB] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1546C7]"
                  >
                    {editingId ? "Save Changes" : "Add to Poster List"}
                  </button>
                </div>
              </div>

              {/* Live Vertical A4 Portrait Preview matching Reference */}
              <div className="flex flex-col justify-between rounded-2xl border border-[#DCE5F0] bg-[#F5F8FC] p-4 lg:col-span-5">
                <div>
                  <p className="text-center text-xs font-bold uppercase tracking-wider text-[#546B7A]">
                    Vertical A4 Poster Preview
                  </p>
                  <div className="mx-auto mt-3 aspect-[210/297] w-52">
                    <MonochromeOfferCard
                      compact
                      product={{
                        id: "preview",
                        ...formState,
                        selected: true,
                      }}
                    />
                  </div>
                </div>
                <div className="mt-4 rounded-xl border border-[#DCE5F0] bg-white p-3 text-xs text-[#546B7A]">
                  {(() => {
                    const m = calculateOfferMetrics({
                      id: "preview",
                      ...formState,
                      selected: true,
                    });
                    return (
                      <div className="space-y-1">
                        <p>
                          Calculated Discount:{" "}
                          <span className="font-bold text-[#071C26]">
                            {m.discountFormatted} off
                            {m.discountPercentValue != null
                              ? ` (${m.discountPercentValue}%)`
                              : ""}
                          </span>
                        </p>
                        <p>
                          Per-Unit Badge:{" "}
                          <span className="font-bold text-[#071C26]">
                            {m.unitPriceBadgeText || "Not applicable / blank"}
                          </span>
                        </p>
                      </div>
                    );
                  })()}
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
