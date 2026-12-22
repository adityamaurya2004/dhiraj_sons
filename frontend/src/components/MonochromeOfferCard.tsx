"use client";

import React from "react";
import {
  calculateOfferMetrics,
  formatPackUnitForLang,
  formatRupee,
} from "@/lib/offerCardUtils";
import type { CardLanguage, OfferProduct, ProductUnit } from "@/types/portal";

interface MonochromeOfferCardProps {
  product: OfferProduct;
  compact?: boolean;
  orientation?: "portrait" | "landscape";
}

function buildLocalizedProductLine(
  name: string,
  packQty: number,
  unit: ProductUnit,
  lang: CardLanguage
): string {
  const trimmed = name.trim();
  if (!trimmed) return "";

  const formattedPack = formatPackUnitForLang(packQty, unit, lang);
  if (!formattedPack) return trimmed;

  const qtyRegex = new RegExp(
    `\\b${packQty}\\s*(ltr|ml|kg|gm|g|l|pcs|लीटर|किलो|ग्राम|લિટર|કિલો|ગ્રામ)`,
    "i"
  );
  if (qtyRegex.test(trimmed)) {
    return trimmed;
  }

  return `${trimmed} ${formattedPack}`;
}

/**
 * Full-page retail offer poster matching the
 * Dhiraj & Sons monochrome reference design:
 * - Thick rounded black border on pure white background
 * - Top-left angled per-unit price pill (e.g., ₹157 Per Ltr) when available
 * - Massive bold discount headline (₹305 off)
 * - Multilingual product name + weight/quantity (Hindi, English, Gujarati)
 * - Bottom row: smaller MRP on left, "Dhiraj Price" + large bold offer price on right
 */
export function MonochromeOfferCard({
  product,
  compact = false,
  orientation = "portrait",
}: MonochromeOfferCardProps) {
  const metrics = calculateOfferMetrics(product);

  const lines: Array<{ lang: CardLanguage; text: string; fontClass: string }> = [];
  if (product.languages.includes("hi") && product.nameHi.trim()) {
    lines.push({
      lang: "hi",
      text: buildLocalizedProductLine(product.nameHi, product.packQty, product.unit, "hi"),
      fontClass: "font-card-hi",
    });
  }
  if (product.languages.includes("en") && product.nameEn.trim()) {
    lines.push({
      lang: "en",
      text: buildLocalizedProductLine(product.nameEn, product.packQty, product.unit, "en"),
      fontClass: "font-card-en",
    });
  }
  if (product.languages.includes("gu") && product.nameGu.trim()) {
    lines.push({
      lang: "gu",
      text: buildLocalizedProductLine(product.nameGu, product.packQty, product.unit, "gu"),
      fontClass: "font-card-gu",
    });
  }

  if (lines.length === 0) {
    const fallbackName =
      product.nameEn.trim() || product.nameHi.trim() || product.nameGu.trim();
    if (fallbackName) {
      lines.push({
        lang: "en",
        text: buildLocalizedProductLine(fallbackName, product.packQty, product.unit, "en"),
        fontClass: "font-card-en",
      });
    }
  }

  // Compact vertical A4 aspect preview used inside the Add/Edit modal
  if (compact) {
    return (
      <article className="flex h-full w-full flex-col justify-between rounded-xl border-[3px] border-black bg-white p-3 text-black select-none">
        <div className="flex min-h-[26px] items-start justify-between gap-1.5">
          {metrics.unitPriceBadgeText ? (
            <span className="inline-flex -rotate-6 items-center justify-center rounded-md border-2 border-black bg-white px-2 py-1 text-[10px] font-extrabold leading-none">
              {metrics.unitPriceBadgeText}
            </span>
          ) : (
            <span />
          )}
          {product.discountPercent != null && (
            <span className="inline-flex items-center justify-center rounded border border-black px-1.5 py-0.5 text-[9px] font-extrabold leading-none">
              {product.discountPercent}% OFF
            </span>
          )}
        </div>

        <div className="my-auto py-2 text-center">
          <p className="font-black leading-none tracking-tight text-4xl">
            {metrics.discountAmount > 0 ? (
              <>
                <span>{metrics.discountFormatted}</span>
                <span className="ml-1 text-2xl font-black">off</span>
              </>
            ) : (
              <span className="text-xl">SPECIAL OFFER</span>
            )}
          </p>

          <div className="mt-3 space-y-1 text-center">
            {lines.map((line) => (
              <p
                key={line.lang}
                className={`${line.fontClass} text-[11px] font-extrabold leading-snug text-black break-words`}
              >
                {line.text}
              </p>
            ))}
          </div>
        </div>

        <div className="flex items-end justify-between gap-1 pt-1">
          <div className="whitespace-nowrap text-[10px] font-bold">
            <span>MRP </span>
            <span className="text-xs font-extrabold">{formatRupee(product.mrp)}</span>
          </div>
          <div className="flex items-center gap-1">
            <div className="text-right text-[8px] font-bold leading-tight">
              <div>Dhiraj</div>
              <div>Price</div>
            </div>
            <div className="text-2xl font-black leading-none tracking-tight">
              {formatRupee(product.dhirajPrice)}
            </div>
          </div>
        </div>
      </article>
    );
  }

  // Full A4 Portrait (210 x 297 mm) bold retail typography sizing
  const discountChars = metrics.discountFormatted.length;
  const discountNumSize =
    discountChars >= 6
      ? "text-[118px]"
      : discountChars === 5
      ? "text-[148px]"
      : "text-[182px]";
  const discountOffSize = discountChars >= 6 ? "text-[66px]" : "text-[88px]";

  const offerPriceFormatted = formatRupee(product.dhirajPrice);
  const offerPriceSize =
    offerPriceFormatted.length >= 6
      ? "text-[82px]"
      : offerPriceFormatted.length === 5
      ? "text-[104px]"
      : "text-[124px]";
  const productNameSize =
    lines.length >= 3
      ? "text-[35px] leading-[1.28]"
      : lines.length === 2
      ? "text-[42px] leading-[1.26]"
      : "text-[50px] leading-[1.22]";
  const landscapeDiscountSize =
    discountChars >= 6
      ? "text-[82px]"
      : discountChars === 5
      ? "text-[104px]"
      : "text-[128px]";
  const landscapeOffSize = discountChars >= 6 ? "text-[44px]" : "text-[58px]";
  const landscapeProductNameSize =
    lines.length >= 3
      ? "text-[26px] leading-[1.2]"
      : lines.length === 2
      ? "text-[32px] leading-[1.2]"
      : "text-[38px] leading-[1.2]";
  const landscapeOfferPriceSize =
    offerPriceFormatted.length >= 6
      ? "text-[58px]"
      : offerPriceFormatted.length === 5
      ? "text-[72px]"
      : "text-[86px]";

  if (orientation === "landscape") {
    return (
      <article
        className="grid h-full w-full grid-cols-[1.7fr_1fr] gap-8 rounded-[24px] border-[5px] border-black bg-white p-[10mm] text-black"
        style={{ boxSizing: "border-box" }}
      >
        <div className="flex min-w-0 flex-col justify-between">
          <div className="flex min-h-[22mm] items-start justify-between gap-4">
            {metrics.unitPriceBadgeText ? (
              <span className="rounded-xl border-[3px] border-black px-4 py-2 text-xl font-extrabold">
                {metrics.unitPriceBadgeText}
              </span>
            ) : <span />}
            {product.discountPercent != null && (
              <span className="rounded-xl border-[3px] border-black px-4 py-2 text-xl font-black">
                {product.discountPercent}% OFF
              </span>
            )}
          </div>
          <div className="py-2 text-center">
            <div className="flex flex-wrap items-baseline justify-center">
              {metrics.discountAmount > 0 ? (
                <>
                  <span className={`font-black leading-[0.88] tracking-tighter ${landscapeDiscountSize}`}>
                    {metrics.discountFormatted}
                  </span>
                  <span className={`ml-3 font-black leading-none ${landscapeOffSize}`}>off</span>
                </>
              ) : (
                <span className="text-[72px] font-black uppercase">SPECIAL OFFER</span>
              )}
            </div>
            <div className="mt-5 space-y-2">
              {lines.map((line) => (
                <p
                  key={line.lang}
                  className={`${line.fontClass} ${landscapeProductNameSize} font-extrabold text-black break-words`}
                >
                  {line.text}
                </p>
              ))}
            </div>
          </div>
        </div>
        <div className="flex min-w-0 flex-col items-center justify-center border-l-[3px] border-black pl-8 text-center">
          <p className="text-3xl font-bold">MRP</p>
          <p className="mt-2 text-5xl font-extrabold">{formatRupee(product.mrp)}</p>
          <p className="mt-10 text-3xl font-bold leading-tight">Dhiraj Price</p>
          <p className={`mt-3 font-black leading-none tracking-tight ${landscapeOfferPriceSize}`}>
            {offerPriceFormatted}
          </p>
        </div>
      </article>
    );
  }

  return (
    <article
      className="flex h-full w-full flex-col justify-between rounded-[24px] border-[5px] border-black bg-white px-[11mm] py-[13mm] text-black"
      style={{ boxSizing: "border-box" }}
    >
      {/* Top Row: Tilted Per-Unit Price Badge (left) & Optional Discount % (right) */}
      <div className="flex min-h-[28mm] items-start justify-between gap-4">
        {metrics.unitPriceBadgeText ? (
          <div className="mt-1 inline-block -rotate-[7deg]">
            <svg
              width="270"
              height="68"
              viewBox="0 0 270 68"
              className="overflow-visible"
              aria-label={metrics.unitPriceBadgeText}
            >
              <rect
                x="2"
                y="2"
                width="266"
                height="64"
                rx="16"
                ry="16"
                fill="#FFFFFF"
                stroke="#000000"
                strokeWidth="3.5"
              />
              <text
                x="135"
                y="35"
                textAnchor="middle"
                dominantBaseline="central"
                fill="#000000"
                fontSize="27"
                fontWeight="800"
                fontFamily="DM Sans, Lato, Arial, sans-serif"
              >
                {metrics.unitPriceBadgeText}
              </text>
            </svg>
          </div>
        ) : (
          <div />
        )}

        {product.discountPercent != null && (
          <div className="mt-2 inline-flex items-center justify-center rounded-xl border-[3px] border-black bg-white px-5 py-2.5">
            <span className="text-[24px] font-black uppercase leading-none tracking-wide text-black whitespace-nowrap">
              {product.discountPercent}% OFF
            </span>
          </div>
        )}
      </div>

      {/* Center Hero: Huge Discount + Multilingual Product Names & Pack Weight */}
      <div className="my-auto flex flex-col items-center justify-center px-2 text-center">
        <div className="flex flex-wrap items-baseline justify-center">
          {metrics.discountAmount > 0 ? (
            <>
              <span
                className={`font-black leading-[0.88] tracking-tighter text-black ${discountNumSize}`}
              >
                {metrics.discountFormatted}
              </span>
              <span
                className={`ml-4 font-black leading-none tracking-tight text-black ${discountOffSize}`}
              >
                off
              </span>
            </>
          ) : (
            <span className="text-[82px] font-black uppercase leading-tight tracking-tight text-black">
              SPECIAL OFFER
            </span>
          )}
        </div>

        <div className="mt-[18mm] w-full space-y-[7mm]">
          {lines.map((line) => (
            <p
              key={line.lang}
              className={`${line.fontClass} ${productNameSize} font-extrabold text-black break-words`}
            >
              {line.text}
            </p>
          ))}
        </div>
      </div>

      {/* Bottom Row: Smaller MRP on left + "Dhiraj Price" & Large Bold Offer Price on right */}
      <div className="flex items-end justify-between gap-4 pt-[10mm]">
        <div className="pb-2 whitespace-nowrap">
          <span className="text-[30px] font-bold tracking-tight text-black">MRP </span>
          <span className="text-[48px] font-extrabold tracking-tight text-black">
            {formatRupee(product.mrp)}
          </span>
        </div>

        <div className="flex items-center gap-4">
          <div className="text-right text-[30px] font-bold leading-[1.06] text-black">
            <div>Dhiraj</div>
            <div>Price</div>
          </div>
          <div
            className={`font-black leading-[0.88] tracking-tight text-black whitespace-nowrap ${offerPriceSize}`}
          >
            {offerPriceFormatted}
          </div>
        </div>
      </div>
    </article>
  );
}
