import { PDFDocument, type PDFImage } from "pdf-lib";
import * as pdfjsLib from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import type { PageSize, SignatureAsset, SignaturePlacement } from "./types";

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

type PdfDocumentProxy = {
  numPages: number;
  getPage: (pageNumber: number) => Promise<PdfPageProxy>;
  destroy?: () => Promise<void>;
};

type PdfPageProxy = {
  getViewport: (options: { scale: number }) => { width: number; height: number };
  render: (options: {
    canvasContext: CanvasRenderingContext2D;
    viewport: { width: number; height: number };
  }) => { promise: Promise<void> };
};

export async function loadPdfDocument(bytes: Uint8Array) {
  const task = pdfjsLib.getDocument({ data: bytes.slice() });
  return task.promise as unknown as Promise<PdfDocumentProxy>;
}

export async function renderPdfPage(
  document: PdfDocumentProxy,
  pageNumber: number,
  canvas: HTMLCanvasElement,
  scale: number,
) {
  const page = await document.getPage(pageNumber);
  const viewport = page.getViewport({ scale });
  const context = canvas.getContext("2d");

  if (!context) {
    throw new Error("Canvas를 초기화할 수 없습니다.");
  }

  canvas.width = Math.floor(viewport.width);
  canvas.height = Math.floor(viewport.height);
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);

  await page.render({ canvasContext: context, viewport }).promise;

  return {
    width: canvas.width,
    height: canvas.height,
    scale,
  } satisfies PageSize;
}

export async function createSignedPdf(
  originalBytes: Uint8Array,
  placements: SignaturePlacement[],
  signatures: SignatureAsset[],
) {
  const pdfDoc = await PDFDocument.load(originalBytes.slice());
  const pages = pdfDoc.getPages();
  const signatureById = new Map(signatures.map((signature) => [signature.id, signature]));
  const embeddedImages = new Map<string, PDFImage>();

  for (const placement of placements) {
    const signature = signatureById.get(placement.signatureId);
    const page = pages[placement.pageIndex];
    if (!signature || !page) {
      continue;
    }

    let image = embeddedImages.get(signature.id);
    if (!image) {
      const bytes = await imageDataUrlToPngBytes(signature.dataUrl);
      image = await pdfDoc.embedPng(bytes);
      embeddedImages.set(signature.id, image);
    }

    const { height: pageHeight } = page.getSize();
    const x = placement.x / placement.pageScale;
    const width = placement.width / placement.pageScale;
    const height = placement.height / placement.pageScale;
    const y = pageHeight - placement.y / placement.pageScale - height;

    page.drawImage(image, {
      x,
      y,
      width,
      height,
      opacity: placement.opacity,
    });
  }

  return pdfDoc.save();
}

export async function imageDataUrlToPngBytes(dataUrl: string) {
  const image = await loadImage(dataUrl);
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const context = canvas.getContext("2d");

  if (!context) {
    throw new Error("서명 이미지를 변환할 수 없습니다.");
  }

  context.clearRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0);

  const pngDataUrl = canvas.toDataURL("image/png");
  const response = await fetch(pngDataUrl);
  return new Uint8Array(await response.arrayBuffer());
}

export async function loadImageDimensions(dataUrl: string) {
  const image = await loadImage(dataUrl);
  return {
    width: image.naturalWidth,
    height: image.naturalHeight,
  };
}

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("이미지를 읽을 수 없습니다."));
    image.src = src;
  });
}

export function downloadBytes(bytes: Uint8Array, fileName: string, mimeType: string) {
  const arrayBuffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(arrayBuffer).set(bytes);
  const blob = new Blob([arrayBuffer], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
