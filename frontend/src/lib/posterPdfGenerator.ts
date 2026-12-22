import html2canvas from "html2canvas";
import { jsPDF } from "jspdf";

export interface PdfProgress {
  current: number;
  total: number;
}

export type PosterOrientation = "portrait" | "landscape";
export type PosterPaperSize = "a4" | "a3" | "a5" | "letter" | "legal";

export interface PosterPdfSettings {
  orientation: PosterOrientation;
  paperSize: PosterPaperSize;
}

const PAPER_DIMENSIONS_MM: Record<PosterPaperSize, [number, number]> = {
  a3: [297, 420],
  a4: [210, 297],
  a5: [148, 210],
  letter: [215.9, 279.4],
  legal: [215.9, 355.6],
};

export function getPosterPageDimensions({
  orientation,
  paperSize,
}: PosterPdfSettings): { width: number; height: number } {
  const [shortSide, longSide] = PAPER_DIMENSIONS_MM[paperSize];
  return orientation === "portrait"
    ? { width: shortSide, height: longSide }
    : { width: longSide, height: shortSide };
}

async function captureElementToA4Png(element: HTMLElement): Promise<string> {
  const canvas = await html2canvas(element, {
    scale: Math.min(4, Math.max(2.5, window.devicePixelRatio * 2.5)),
    useCORS: true,
    backgroundColor: "#FFFFFF",
    logging: false,
    width: element.offsetWidth,
    height: element.offsetHeight,
  });
  return canvas.toDataURL("image/png", 1.0);
}

/**
 * Generates and downloads a single-page PDF for an individual product poster.
 */
export async function downloadSinglePosterPdf(
  element: HTMLElement,
  filename: string,
  settings: PosterPdfSettings = { orientation: "portrait", paperSize: "a4" }
): Promise<void> {
  const imgData = await captureElementToA4Png(element);
  const pdf = new jsPDF({
    orientation: settings.orientation,
    unit: "mm",
    format: settings.paperSize,
    compress: true,
  });
  const { width, height } = getPosterPageDimensions(settings);
  pdf.addImage(imgData, "PNG", 0, 0, width, height, undefined, "FAST");
  pdf.save(filename);
}

/**
 * Generates and downloads a combined multi-page PDF with one poster per page.
 */
export async function downloadCombinedPosterPdf(
  elements: HTMLElement[],
  filename: string,
  onProgress?: (progress: PdfProgress) => void,
  settings: PosterPdfSettings = { orientation: "portrait", paperSize: "a4" }
): Promise<void> {
  if (elements.length === 0) {
    throw new Error("No valid product posters to export.");
  }

  const pdf = new jsPDF({
    orientation: settings.orientation,
    unit: "mm",
    format: settings.paperSize,
    compress: true,
  });
  const { width, height } = getPosterPageDimensions(settings);

  for (let i = 0; i < elements.length; i++) {
    onProgress?.({ current: i + 1, total: elements.length });
    const imgData = await captureElementToA4Png(elements[i]);
    if (i > 0) {
      pdf.addPage(settings.paperSize, settings.orientation);
    }
    pdf.addImage(imgData, "PNG", 0, 0, width, height, undefined, "FAST");
    // Yield briefly to keep UI responsive on large batches (e.g., 50 pages)
    await new Promise((resolve) => setTimeout(resolve, 10));
  }

  pdf.save(filename);
}
