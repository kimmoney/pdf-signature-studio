export type SignatureAsset = {
  id: string;
  signerName: string;
  fileName: string;
  dataUrl: string;
  mimeType: string;
  width: number;
  height: number;
  createdAt: string;
};

export type SignaturePlacement = {
  id: string;
  signatureId: string;
  pageIndex: number;
  pageScale: number;
  x: number;
  y: number;
  width: number;
  height: number;
  opacity: number;
};

export type UsageRecord = {
  id: string;
  pdfFileName: string;
  outputFileName: string;
  signerNames: string[];
  placementCount: number;
  createdAt: string;
};

export type PageSize = {
  width: number;
  height: number;
  scale: number;
};
