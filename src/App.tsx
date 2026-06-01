import {
  ArrowDownToLine,
  ChevronLeft,
  ChevronRight,
  FileText,
  ImagePlus,
  Layers,
  ListChecks,
  MousePointer2,
  Plus,
  Save,
  Trash2,
  Upload,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  createSignedPdf,
  downloadBytes,
  loadImageDimensions,
  loadPdfDocument,
  renderPdfPage,
} from "./pdfTools";
import {
  clearUsageLogs,
  deleteSignature,
  getSignatures,
  getUsageLogs,
  saveSignature,
  saveUsageLog,
} from "./storage";
import type { PageSize, SignatureAsset, SignaturePlacement, UsageRecord } from "./types";

const RENDER_SCALE = 1.5;
const MIN_SIGNATURE_WIDTH = 48;

type DragState = {
  id: string;
  mode: "move" | "resize";
  startClientX: number;
  startClientY: number;
  initial: SignaturePlacement;
};

type PdfDocumentProxy = Awaited<ReturnType<typeof loadPdfDocument>>;

function App() {
  const [signatures, setSignatures] = useState<SignatureAsset[]>([]);
  const [usageLogs, setUsageLogs] = useState<UsageRecord[]>([]);
  const [selectedSignatureId, setSelectedSignatureId] = useState<string>("");
  const [signerName, setSignerName] = useState("");
  const [signatureFile, setSignatureFile] = useState<File | null>(null);
  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null);
  const [pdfFileName, setPdfFileName] = useState("");
  const [pdfDocument, setPdfDocument] = useState<PdfDocumentProxy | null>(null);
  const [pageNumber, setPageNumber] = useState(1);
  const [pageSize, setPageSize] = useState<PageSize | null>(null);
  const [placements, setPlacements] = useState<SignaturePlacement[]>([]);
  const [selectedPlacementId, setSelectedPlacementId] = useState("");
  const [status, setStatus] = useState("PDF와 서명 이미지를 준비해 주세요.");
  const [isRendering, setIsRendering] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const signatureInputRef = useRef<HTMLInputElement | null>(null);
  const dragRef = useRef<DragState | null>(null);

  const selectedSignature = signatures.find((item) => item.id === selectedSignatureId) ?? null;
  const selectedPlacement = placements.find((item) => item.id === selectedPlacementId) ?? null;
  const placementsOnPage = placements.filter((item) => item.pageIndex === pageNumber - 1);
  const signatureById = useMemo(
    () => new Map(signatures.map((signature) => [signature.id, signature])),
    [signatures],
  );

  useEffect(() => {
    void refreshStoredData();
  }, []);

  useEffect(() => {
    if (!pdfDocument || !canvasRef.current) {
      return;
    }

    let cancelled = false;
    setIsRendering(true);

    renderPdfPage(pdfDocument, pageNumber, canvasRef.current, RENDER_SCALE)
      .then((size) => {
        if (!cancelled) {
          setPageSize(size);
          setStatus(`${pageNumber}페이지를 불러왔습니다.`);
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setStatus(error instanceof Error ? error.message : "PDF 페이지를 표시하지 못했습니다.");
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsRendering(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [pdfDocument, pageNumber]);

  useEffect(() => {
    const onPointerMove = (event: PointerEvent) => {
      const drag = dragRef.current;
      const size = pageSize;
      const stage = stageRef.current;
      if (!drag || !size || !stage) {
        return;
      }

      const rect = stage.getBoundingClientRect();
      const scaleX = size.width / rect.width;
      const scaleY = size.height / rect.height;
      const dx = (event.clientX - drag.startClientX) * scaleX;
      const dy = (event.clientY - drag.startClientY) * scaleY;

      setPlacements((current) =>
        current.map((placement) => {
          if (placement.id !== drag.id) {
            return placement;
          }

          if (drag.mode === "move") {
            return clampPlacement(
              {
                ...placement,
                x: drag.initial.x + dx,
                y: drag.initial.y + dy,
              },
              size,
            );
          }

          const ratio = drag.initial.height > 0 ? drag.initial.width / drag.initial.height : 2.6;
          const nextWidth = Math.max(MIN_SIGNATURE_WIDTH, drag.initial.width + dx);
          const nextHeight = nextWidth / ratio;

          return clampPlacement(
            {
              ...placement,
              width: nextWidth,
              height: nextHeight,
            },
            size,
          );
        }),
      );
    };

    const onPointerUp = () => {
      dragRef.current = null;
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);

    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
    };
  }, [pageSize]);

  async function refreshStoredData() {
    const [storedSignatures, storedLogs] = await Promise.all([getSignatures(), getUsageLogs()]);
    setSignatures(storedSignatures);
    setUsageLogs(storedLogs);
    setSelectedSignatureId((current) => current || storedSignatures[0]?.id || "");
  }

  async function handleSignatureSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const cleanName = signerName.trim();
    if (!cleanName || !signatureFile) {
      setStatus("이름과 서명 이미지가 모두 필요합니다.");
      return;
    }

    const dataUrl = await readFileAsDataUrl(signatureFile);
    const dimensions = await loadImageDimensions(dataUrl);
    const signature: SignatureAsset = {
      id: crypto.randomUUID(),
      signerName: cleanName,
      fileName: signatureFile.name,
      dataUrl,
      mimeType: signatureFile.type || "image/png",
      width: dimensions.width,
      height: dimensions.height,
      createdAt: new Date().toISOString(),
    };

    await saveSignature(signature);
    setSignatures((current) =>
      [...current, signature].sort((a, b) => a.signerName.localeCompare(b.signerName, "ko")),
    );
    setSelectedSignatureId(signature.id);
    setSignerName("");
    setSignatureFile(null);
    if (signatureInputRef.current) {
      signatureInputRef.current.value = "";
    }
    setStatus(`${signature.signerName} 서명을 저장했습니다.`);
  }

  async function handlePdfUpload(file: File | null) {
    if (!file) {
      return;
    }

    if (pdfDocument?.destroy) {
      void pdfDocument.destroy();
    }

    try {
      const buffer = await file.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      const document = await loadPdfDocument(bytes);
      setPdfDocument(document);
      setPdfBytes(bytes);
      setPdfFileName(file.name);
      setPageNumber(1);
      setPageSize(null);
      setPlacements([]);
      setSelectedPlacementId("");
      setStatus(`${file.name} 파일을 열었습니다.`);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "PDF 파일을 열 수 없습니다.");
    }
  }

  async function handleDeleteSignature(id: string) {
    const signature = signatureById.get(id);
    if (!signature) {
      return;
    }

    const confirmed = window.confirm(`${signature.signerName} 서명을 삭제할까요?`);
    if (!confirmed) {
      return;
    }

    await deleteSignature(id);
    setSignatures((current) => current.filter((item) => item.id !== id));
    setPlacements((current) => current.filter((item) => item.signatureId !== id));
    setSelectedSignatureId((current) =>
      current === id ? signatures.find((item) => item.id !== id)?.id || "" : current,
    );
    setStatus(`${signature.signerName} 서명을 삭제했습니다.`);
  }

  function handleStagePointerDown(event: React.PointerEvent<HTMLDivElement>) {
    if (!selectedSignature || !pageSize) {
      return;
    }

    if (event.target !== canvasRef.current && event.target !== stageRef.current) {
      return;
    }

    const stage = stageRef.current;
    if (!stage) {
      return;
    }

    const rect = stage.getBoundingClientRect();
    const x = ((event.clientX - rect.left) * pageSize.width) / rect.width;
    const y = ((event.clientY - rect.top) * pageSize.height) / rect.height;
    const imageRatio =
      selectedSignature.width > 0 && selectedSignature.height > 0
        ? selectedSignature.width / selectedSignature.height
        : 2.6;
    const width = Math.min(210, pageSize.width * 0.32);
    const height = width / imageRatio;
    const placement = clampPlacement(
      {
        id: crypto.randomUUID(),
        signatureId: selectedSignature.id,
        pageIndex: pageNumber - 1,
        pageScale: pageSize.scale,
        x: x - width / 2,
        y: y - height / 2,
        width,
        height,
        opacity: 1,
      },
      pageSize,
    );

    setPlacements((current) => [...current, placement]);
    setSelectedPlacementId(placement.id);
    setStatus(`${selectedSignature.signerName} 서명을 ${pageNumber}페이지에 배치했습니다.`);
  }

  function startDrag(
    event: React.PointerEvent<HTMLElement>,
    placement: SignaturePlacement,
    mode: "move" | "resize",
  ) {
    event.stopPropagation();
    event.preventDefault();
    setSelectedPlacementId(placement.id);
    dragRef.current = {
      id: placement.id,
      mode,
      startClientX: event.clientX,
      startClientY: event.clientY,
      initial: placement,
    };
  }

  function removeSelectedPlacement() {
    if (!selectedPlacementId) {
      return;
    }
    setPlacements((current) => current.filter((placement) => placement.id !== selectedPlacementId));
    setSelectedPlacementId("");
    setStatus("선택한 서명 배치를 삭제했습니다.");
  }

  function updateSelectedPlacement(patch: Partial<SignaturePlacement>) {
    setPlacements((current) =>
      current.map((placement) =>
        placement.id === selectedPlacementId ? { ...placement, ...patch } : placement,
      ),
    );
  }

  async function handleDownload() {
    if (!pdfBytes || placements.length === 0) {
      setStatus("PDF와 서명 배치를 먼저 준비해 주세요.");
      return;
    }

    setIsSaving(true);
    try {
      const outputBytes = await createSignedPdf(pdfBytes, placements, signatures);
      const outputFileName = `${stripPdfExtension(pdfFileName)}_signed_${formatStamp(new Date())}.pdf`;
      downloadBytes(outputBytes, outputFileName, "application/pdf");

      const signerNames = Array.from(
        new Set(
          placements
            .map((placement) => signatureById.get(placement.signatureId)?.signerName)
            .filter(Boolean) as string[],
        ),
      );
      const record: UsageRecord = {
        id: crypto.randomUUID(),
        pdfFileName,
        outputFileName,
        signerNames,
        placementCount: placements.length,
        createdAt: new Date().toISOString(),
      };
      await saveUsageLog(record);
      setUsageLogs((current) => [record, ...current].slice(0, 30));
      setStatus(`${outputFileName} 파일로 저장했습니다.`);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "서명 PDF 저장에 실패했습니다.");
    } finally {
      setIsSaving(false);
    }
  }

  async function handleClearLogs() {
    const confirmed = window.confirm("사용 기록을 모두 삭제할까요?");
    if (!confirmed) {
      return;
    }
    await clearUsageLogs();
    setUsageLogs([]);
    setStatus("사용 기록을 비웠습니다.");
  }

  return (
    <main className="app-shell">
      <header className="topbar">
        <div>
          <p className="eyebrow">로컬 PDF 작업</p>
          <h1>PDF 서명 도구</h1>
        </div>
        <div className="status-pill">
          <ListChecks size={16} aria-hidden="true" />
          <span>{status}</span>
        </div>
      </header>

      <div className="workspace-grid">
        <aside className="side-panel">
          <section className="panel-section">
            <div className="section-heading">
              <ImagePlus size={18} aria-hidden="true" />
              <h2>서명 등록</h2>
            </div>
            <form className="signature-form" onSubmit={handleSignatureSubmit}>
              <label>
                이름
                <input
                  value={signerName}
                  onChange={(event) => setSignerName(event.target.value)}
                  placeholder="예: 홍길동"
                />
              </label>
              <label>
                이미지
                <input
                  ref={signatureInputRef}
                  type="file"
                  accept="image/*"
                  onChange={(event) => setSignatureFile(event.target.files?.[0] ?? null)}
                />
              </label>
              <button className="button primary" type="submit">
                <Plus size={16} aria-hidden="true" />
                저장
              </button>
            </form>
          </section>

          <section className="panel-section fill">
            <div className="section-heading">
              <Layers size={18} aria-hidden="true" />
              <h2>서명 보관함</h2>
            </div>
            <div className="signature-list">
              {signatures.length === 0 ? (
                <p className="empty-text">저장된 서명이 없습니다.</p>
              ) : (
                signatures.map((signature) => (
                  <div
                    key={signature.id}
                    className={`signature-item ${
                      selectedSignatureId === signature.id ? "selected" : ""
                    }`}
                  >
                    <button
                      className="signature-select"
                      onClick={() => setSelectedSignatureId(signature.id)}
                      type="button"
                    >
                      <span className="signature-thumb">
                        <img src={signature.dataUrl} alt={`${signature.signerName} 서명`} />
                      </span>
                      <span className="signature-meta">
                        <strong>{signature.signerName}</strong>
                        <span>{signature.fileName}</span>
                      </span>
                    </button>
                    <button
                      className="icon-button danger"
                      onClick={(event) => {
                        event.stopPropagation();
                        void handleDeleteSignature(signature.id);
                      }}
                      title="서명 삭제"
                      type="button"
                    >
                      <Trash2 size={15} aria-hidden="true" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </section>
        </aside>

        <section className="document-panel">
          <div className="document-toolbar">
            <label className="button primary file-button">
              <Upload size={16} aria-hidden="true" />
              PDF 열기
              <input
                type="file"
                accept="application/pdf"
                onChange={(event) => void handlePdfUpload(event.target.files?.[0] ?? null)}
              />
            </label>
            <div className="file-name">
              <FileText size={16} aria-hidden="true" />
              <span>{pdfFileName || "PDF 파일 없음"}</span>
            </div>
            <div className="page-controls">
              <button
                className="icon-button"
                type="button"
                disabled={!pdfDocument || pageNumber <= 1}
                onClick={() => setPageNumber((current) => Math.max(1, current - 1))}
                title="이전 페이지"
              >
                <ChevronLeft size={18} aria-hidden="true" />
              </button>
              <input
                aria-label="현재 페이지"
                disabled={!pdfDocument}
                max={pdfDocument?.numPages || 1}
                min={1}
                onChange={(event) => {
                  const next = Number(event.target.value);
                  if (Number.isFinite(next) && pdfDocument) {
                    setPageNumber(Math.max(1, Math.min(pdfDocument.numPages, next)));
                  }
                }}
                type="number"
                value={pageNumber}
              />
              <span>/ {pdfDocument?.numPages || 0}</span>
              <button
                className="icon-button"
                type="button"
                disabled={!pdfDocument || pageNumber >= (pdfDocument?.numPages || 1)}
                onClick={() =>
                  setPageNumber((current) =>
                    pdfDocument ? Math.min(pdfDocument.numPages, current + 1) : current,
                  )
                }
                title="다음 페이지"
              >
                <ChevronRight size={18} aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="canvas-zone">
            {!pdfDocument ? (
              <label className="drop-area">
                <Upload size={34} aria-hidden="true" />
                <strong>PDF 파일 선택</strong>
                <input
                  type="file"
                  accept="application/pdf"
                  onChange={(event) => void handlePdfUpload(event.target.files?.[0] ?? null)}
                />
              </label>
            ) : (
              <div className="pdf-scroll">
                <div
                  ref={stageRef}
                  className={`pdf-stage ${selectedSignature ? "ready-to-place" : ""}`}
                  onPointerDown={handleStagePointerDown}
                  style={{
                    width: pageSize?.width || 720,
                    height: pageSize?.height || 960,
                  }}
                >
                  <canvas ref={canvasRef} />
                  {isRendering && <div className="loading-cover">페이지 표시 중</div>}
                  {placementsOnPage.map((placement) => {
                    const signature = signatureById.get(placement.signatureId);
                    if (!signature) {
                      return null;
                    }
                    const isSelected = selectedPlacementId === placement.id;
                    return (
                      <div
                        key={placement.id}
                        className={`placement ${isSelected ? "selected" : ""}`}
                        onPointerDown={(event) => startDrag(event, placement, "move")}
                        style={{
                          left: placement.x,
                          top: placement.y,
                          width: placement.width,
                          height: placement.height,
                          opacity: placement.opacity,
                        }}
                      >
                        <img src={signature.dataUrl} alt={`${signature.signerName} 서명 배치`} />
                        <span className="placement-label">{signature.signerName}</span>
                        <span
                          className="resize-handle"
                          onPointerDown={(event) => startDrag(event, placement, "resize")}
                          role="button"
                          tabIndex={0}
                          title="크기 조정"
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </section>

        <aside className="side-panel action-panel">
          <section className="panel-section">
            <div className="section-heading">
              <MousePointer2 size={18} aria-hidden="true" />
              <h2>배치</h2>
            </div>
            <div className="selected-summary">
              {selectedSignature ? (
                <>
                  <img src={selectedSignature.dataUrl} alt={`${selectedSignature.signerName} 미리보기`} />
                  <div>
                    <strong>{selectedSignature.signerName}</strong>
                    <span>{selectedSignature.width} x {selectedSignature.height}px</span>
                  </div>
                </>
              ) : (
                <p className="empty-text">서명을 하나 선택하세요.</p>
              )}
            </div>
            <div className="metric-row">
              <span>전체 배치</span>
              <strong>{placements.length}</strong>
            </div>
            <div className="metric-row">
              <span>현재 페이지</span>
              <strong>{placementsOnPage.length}</strong>
            </div>
            <label className="range-control">
              투명도
              <input
                disabled={!selectedPlacement}
                max={1}
                min={0.1}
                onChange={(event) => updateSelectedPlacement({ opacity: Number(event.target.value) })}
                step={0.05}
                type="range"
                value={selectedPlacement?.opacity ?? 1}
              />
            </label>
            <button
              className="button"
              disabled={!selectedPlacement}
              onClick={removeSelectedPlacement}
              type="button"
            >
              <Trash2 size={16} aria-hidden="true" />
              배치 삭제
            </button>
          </section>

          <section className="panel-section">
            <div className="section-heading">
              <Save size={18} aria-hidden="true" />
              <h2>PDF 저장</h2>
            </div>
            <button
              className="button primary wide"
              disabled={!pdfBytes || placements.length === 0 || isSaving}
              onClick={() => void handleDownload()}
              type="button"
            >
              <ArrowDownToLine size={16} aria-hidden="true" />
              {isSaving ? "저장 중" : "서명 PDF 다운로드"}
            </button>
          </section>

          <section className="panel-section fill">
            <div className="section-heading with-action">
              <div>
                <ListChecks size={18} aria-hidden="true" />
                <h2>사용 기록</h2>
              </div>
              <button
                className="icon-button"
                disabled={usageLogs.length === 0}
                onClick={() => void handleClearLogs()}
                title="기록 삭제"
                type="button"
              >
                <Trash2 size={15} aria-hidden="true" />
              </button>
            </div>
            <div className="log-list">
              {usageLogs.length === 0 ? (
                <p className="empty-text">아직 기록이 없습니다.</p>
              ) : (
                usageLogs.map((log) => (
                  <article className="log-item" key={log.id}>
                    <strong>{log.outputFileName}</strong>
                    <span>{log.signerNames.join(", ") || "서명자 없음"}</span>
                    <small>
                      {formatDateTime(log.createdAt)} · {log.placementCount}개
                    </small>
                  </article>
                ))
              )}
            </div>
          </section>
        </aside>
      </div>
    </main>
  );
}

function clampPlacement(placement: SignaturePlacement, pageSize: PageSize) {
  const width = Math.min(Math.max(placement.width, MIN_SIGNATURE_WIDTH), pageSize.width);
  const height = Math.min(Math.max(placement.height, 18), pageSize.height);
  return {
    ...placement,
    width,
    height,
    x: clamp(placement.x, 0, Math.max(0, pageSize.width - width)),
    y: clamp(placement.y, 0, Math.max(0, pageSize.height - height)),
  };
}

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}

function readFileAsDataUrl(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

function stripPdfExtension(fileName: string) {
  return fileName.replace(/\.pdf$/i, "") || "signed-document";
}

function formatStamp(date: Date) {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}_${pad(
    date.getHours(),
  )}${pad(date.getMinutes())}`;
}

function formatDateTime(value: string) {
  return new Intl.DateTimeFormat("ko-KR", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(new Date(value));
}

export default App;
