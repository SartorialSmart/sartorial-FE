import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import PropTypes from "prop-types";
import { Lock, RefreshCw, RotateCcw, RotateCw, Unlock, X } from "lucide-react";

const MIN_CROP = 32;
const MIN_OUTPUT = 16;
const MAX_OUTPUT = 6000;
const OUTPUT_QUALITY = 0.9;

const HANDLES = ["nw", "ne", "sw", "se", "n", "e", "s", "w"];
const CORNER_HANDLES = ["nw", "ne", "sw", "se"];

const ASPECT_OPTIONS = [
  { label: "Free", value: null },
  { label: "1:1", value: 1 },
  { label: "4:3", value: 4 / 3 },
  { label: "3:4", value: 3 / 4 },
  { label: "16:9", value: 16 / 9 },
  { label: "9:16", value: 9 / 16 },
];

const HANDLE_STYLES = {
  nw: "left-0 top-0 -translate-x-1/2 -translate-y-1/2 cursor-nwse-resize",
  ne: "right-0 top-0 translate-x-1/2 -translate-y-1/2 cursor-nesw-resize",
  sw: "left-0 bottom-0 -translate-x-1/2 translate-y-1/2 cursor-nesw-resize",
  se: "right-0 bottom-0 translate-x-1/2 translate-y-1/2 cursor-nwse-resize",
  n: "left-1/2 top-0 -translate-x-1/2 -translate-y-1/2 cursor-ns-resize",
  s: "left-1/2 bottom-0 -translate-x-1/2 translate-y-1/2 cursor-ns-resize",
  w: "left-0 top-1/2 -translate-x-1/2 -translate-y-1/2 cursor-ew-resize",
  e: "right-0 top-1/2 translate-x-1/2 -translate-y-1/2 cursor-ew-resize",
};

const clamp = (value, min, max) => Math.min(Math.max(value, min), max);

const outputTypeFor = (mimeType) => {
  if (mimeType === "image/png") return "image/png";
  if (mimeType === "image/webp") return "image/webp";
  return "image/jpeg";
};

const extensionFor = (mimeType) => {
  if (mimeType === "image/png") return "png";
  if (mimeType === "image/webp") return "webp";
  return "jpg";
};

const renameForType = (name, mimeType) => {
  const baseName = name.replace(/\.[^.]+$/, "") || "image";
  return `${baseName}.${extensionFor(mimeType)}`;
};

const loadImageElement = (src) =>
  new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Unable to load image"));
    image.src = src;
  });

const canvasToBlob = (canvas, type, quality) =>
  new Promise((resolve) => canvas.toBlob(resolve, type, quality));

const cropFullImage = (width, height) => ({ x: 0, y: 0, w: width, h: height });

const clampCrop = (crop, displayWidth, displayHeight) => {
  const width = clamp(crop.w, MIN_CROP, displayWidth);
  const height = clamp(crop.h, MIN_CROP, displayHeight);
  return {
    x: clamp(crop.x, 0, displayWidth - width),
    y: clamp(crop.y, 0, displayHeight - height),
    w: width,
    h: height,
  };
};

const resizeCrop = (start, dx, dy, handle, ratio, displayWidth, displayHeight) => {
  if (ratio) {
    const anchorX = handle.includes("w") ? start.x + start.w : start.x;
    const anchorY = handle.includes("n") ? start.y + start.h : start.y;
    const pointerX = (handle.includes("w") ? start.x : start.x + start.w) + dx;
    const pointerY = (handle.includes("n") ? start.y : start.y + start.h) + dy;
    const availableX = handle.includes("w") ? anchorX : displayWidth - anchorX;
    const availableY = handle.includes("n") ? anchorY : displayHeight - anchorY;

    let width = Math.max(Math.abs(pointerX - anchorX), Math.abs(pointerY - anchorY) * ratio);
    width = clamp(width, MIN_CROP, Math.min(availableX, availableY * ratio));
    const height = width / ratio;

    return {
      x: handle.includes("w") ? anchorX - width : anchorX,
      y: handle.includes("n") ? anchorY - height : anchorY,
      w: width,
      h: height,
    };
  }

  let left = start.x;
  let top = start.y;
  let right = start.x + start.w;
  let bottom = start.y + start.h;

  if (handle.includes("w")) left = clamp(start.x + dx, 0, right - MIN_CROP);
  if (handle.includes("e")) right = clamp(start.x + start.w + dx, left + MIN_CROP, displayWidth);
  if (handle.includes("n")) top = clamp(start.y + dy, 0, bottom - MIN_CROP);
  if (handle.includes("s")) bottom = clamp(start.y + start.h + dy, top + MIN_CROP, displayHeight);

  return { x: left, y: top, w: right - left, h: bottom - top };
};

const fitCropToAspect = (crop, ratio, displayWidth, displayHeight) => {
  const centerX = crop.x + crop.w / 2;
  const centerY = crop.y + crop.h / 2;
  let width = crop.w;
  let height = width / ratio;
  if (height > displayHeight) {
    height = displayHeight;
    width = height * ratio;
  }
  if (width > displayWidth) {
    width = displayWidth;
    height = width / ratio;
  }
  return {
    x: clamp(centerX - width / 2, 0, displayWidth - width),
    y: clamp(centerY - height / 2, 0, displayHeight - height),
    w: width,
    h: height,
  };
};

const ImageEditorModal = ({
  file = null,
  open,
  onCancel,
  onApply,
  title = "Edit image",
  initialMaxDimension = 0,
}) => {
  const [imageUrl, setImageUrl] = useState("");
  const [natural, setNatural] = useState({ width: 0, height: 0 });
  const [container, setContainer] = useState({ width: 0, height: 0 });
  const [crop, setCrop] = useState(cropFullImage(0, 0));
  const [aspect, setAspect] = useState(null);
  const [outputWidth, setOutputWidth] = useState("");
  const [outputHeight, setOutputHeight] = useState("");
  const [lockOutput, setLockOutput] = useState(true);
  const [sessionKey, setSessionKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const containerRef = useRef(null);
  const dragRef = useRef(null);
  const urlsRef = useRef([]);

  useEffect(
    () => () => {
      urlsRef.current.forEach((url) => URL.revokeObjectURL(url));
      urlsRef.current = [];
    },
    []
  );

  const trackUrl = useCallback((url) => {
    urlsRef.current.push(url);
    return url;
  }, []);

  useEffect(() => {
    if (!file) return;
    const url = trackUrl(URL.createObjectURL(file));
    setImageUrl(url);
    setAspect(null);
    setError("");
    setSessionKey((key) => key + 1);
    loadImageElement(url)
      .then((image) => setNatural({ width: image.naturalWidth, height: image.naturalHeight }))
      .catch(() => setError("This image could not be loaded."));
  }, [file, trackUrl]);

  useEffect(() => {
    const node = containerRef.current;
    if (!node || !open) return;
    const update = () => setContainer({ width: node.clientWidth, height: node.clientHeight });
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, [open]);

  const display = useMemo(() => {
    if (!natural.width || !natural.height || !container.width || !container.height) {
      return { width: 0, height: 0, scale: 1 };
    }
    const scale = Math.min(
      1,
      container.width / natural.width,
      container.height / natural.height
    );
    return {
      width: Math.round(natural.width * scale),
      height: Math.round(natural.height * scale),
      scale,
    };
  }, [natural, container]);

  useEffect(() => {
    if (!display.width || !display.height) return;
    setCrop(cropFullImage(display.width, display.height));
  }, [display.width, display.height, sessionKey]);

  const naturalCrop = useMemo(() => {
    if (!display.scale || !crop.w || !crop.h) return { width: 0, height: 0 };
    return {
      width: Math.round(crop.w / display.scale),
      height: Math.round(crop.h / display.scale),
    };
  }, [crop, display.scale]);

  useEffect(() => {
    if (!naturalCrop.width || !naturalCrop.height) return;
    const largest = Math.max(naturalCrop.width, naturalCrop.height);
    const scale =
      initialMaxDimension > 0 && largest > initialMaxDimension
        ? initialMaxDimension / largest
        : 1;
    setOutputWidth(String(Math.max(1, Math.round(naturalCrop.width * scale))));
    setOutputHeight(String(Math.max(1, Math.round(naturalCrop.height * scale))));
  }, [naturalCrop.width, naturalCrop.height, initialMaxDimension]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event) => {
      if (event.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onCancel]);

  useEffect(() => {
    if (!open) return;
    const onPointerMove = (event) => {
      const drag = dragRef.current;
      if (!drag) return;
      const dx = event.clientX - drag.startX;
      const dy = event.clientY - drag.startY;
      if (drag.mode === "move") {
        setCrop(
          clampCrop(
            { ...drag.crop, x: drag.crop.x + dx, y: drag.crop.y + dy },
            display.width,
            display.height
          )
        );
      } else {
        setCrop(
          resizeCrop(drag.crop, dx, dy, drag.mode, aspect, display.width, display.height)
        );
      }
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
  }, [open, aspect, display.width, display.height]);

  const beginDrag = (event, mode) => {
    event.preventDefault();
    event.stopPropagation();
    dragRef.current = {
      mode,
      startX: event.clientX,
      startY: event.clientY,
      crop: { ...crop },
    };
  };

  const applyAspect = (value) => {
    setAspect(value);
    if (value) setCrop(fitCropToAspect(crop, value, display.width, display.height));
  };

  const rotate = async (clockwise) => {
    if (!imageUrl || busy || !natural.width) return;
    setBusy(true);
    setError("");
    try {
      const image = await loadImageElement(imageUrl);
      const canvas = document.createElement("canvas");
      canvas.width = image.naturalHeight;
      canvas.height = image.naturalWidth;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Canvas unavailable");
      if (clockwise) {
        context.translate(canvas.width, 0);
        context.rotate(Math.PI / 2);
      } else {
        context.translate(0, canvas.height);
        context.rotate(-Math.PI / 2);
      }
      context.drawImage(image, 0, 0);
      const mimeType = outputTypeFor(file.type);
      const blob = await canvasToBlob(canvas, mimeType, OUTPUT_QUALITY);
      if (!blob) throw new Error("Rotation failed");
      const rotatedUrl = trackUrl(URL.createObjectURL(blob));
      await loadImageElement(rotatedUrl);
      setImageUrl(rotatedUrl);
      setAspect(null);
      setSessionKey((key) => key + 1);
    } catch {
      setError("Could not rotate this image.");
    } finally {
      setBusy(false);
    }
  };

  const reset = () => {
    setAspect(null);
    setSessionKey((key) => key + 1);
  };

  const handleOutputWidth = (value) => {
    setOutputWidth(value);
    if (lockOutput && crop.w > 0 && crop.h > 0) {
      const numeric = Number(value);
      if (numeric > 0) {
        setOutputHeight(String(Math.max(MIN_OUTPUT, Math.round((numeric * crop.h) / crop.w))));
      }
    }
  };

  const handleOutputHeight = (value) => {
    setOutputHeight(value);
    if (lockOutput && crop.w > 0 && crop.h > 0) {
      const numeric = Number(value);
      if (numeric > 0) {
        setOutputWidth(String(Math.max(MIN_OUTPUT, Math.round((numeric * crop.w) / crop.h))));
      }
    }
  };

  const apply = async () => {
    if (!file || !imageUrl || !crop.w || !crop.h || busy) return;
    const targetWidth = clamp(Math.round(Number(outputWidth)) || 0, MIN_OUTPUT, MAX_OUTPUT);
    const targetHeight = clamp(Math.round(Number(outputHeight)) || 0, MIN_OUTPUT, MAX_OUTPUT);
    if (!targetWidth || !targetHeight) {
      setError("Enter valid output dimensions.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const image = await loadImageElement(imageUrl);
      const sourceScale = natural.width / display.width;
      const sourceX = Math.round(crop.x * sourceScale);
      const sourceY = Math.round(crop.y * sourceScale);
      const sourceWidth = Math.max(1, Math.round(crop.w * sourceScale));
      const sourceHeight = Math.max(1, Math.round(crop.h * sourceScale));

      const canvas = document.createElement("canvas");
      canvas.width = targetWidth;
      canvas.height = targetHeight;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Canvas unavailable");

      const mimeType = outputTypeFor(file.type);
      if (mimeType === "image/jpeg") {
        context.fillStyle = "#ffffff";
        context.fillRect(0, 0, targetWidth, targetHeight);
      }
      context.imageSmoothingEnabled = true;
      context.imageSmoothingQuality = "high";
      context.drawImage(
        image,
        sourceX,
        sourceY,
        sourceWidth,
        sourceHeight,
        0,
        0,
        targetWidth,
        targetHeight
      );

      const blob = await canvasToBlob(canvas, mimeType, OUTPUT_QUALITY);
      if (!blob) throw new Error("Export failed");
      onApply(
        new File([blob], renameForType(file.name, mimeType), {
          type: mimeType,
          lastModified: Date.now(),
        })
      );
    } catch {
      setError("Could not prepare the image. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  if (!open || !file) return null;

  const offsetX = Math.max(0, (container.width - display.width) / 2);
  const offsetY = Math.max(0, (container.height - display.height) / 2);
  const handles = aspect ? CORNER_HANDLES : HANDLES;

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-gray-200 px-5 py-3">
          <h2 className="text-base font-semibold text-gray-800">{title}</h2>
          <button
            type="button"
            onClick={onCancel}
            className="rounded-md p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-600"
            aria-label="Close"
          >
            <X size={18} />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          <div
            ref={containerRef}
            className="relative h-[320px] w-full touch-none select-none overflow-hidden rounded-lg bg-gray-900 sm:h-[380px]"
          >
            {display.width > 0 && (
              <div
                className="absolute"
                style={{
                  left: offsetX,
                  top: offsetY,
                  width: display.width,
                  height: display.height,
                }}
              >
                <img
                  src={imageUrl}
                  alt="Editing"
                  className="h-full w-full"
                  draggable={false}
                />
                <div
                  className="absolute cursor-move border border-white/90"
                  style={{
                    left: crop.x,
                    top: crop.y,
                    width: crop.w,
                    height: crop.h,
                    boxShadow: "0 0 0 9999px rgba(0, 0, 0, 0.55)",
                  }}
                  onPointerDown={(event) => beginDrag(event, "move")}
                >
                  <div className="pointer-events-none absolute inset-0">
                    <div className="absolute left-1/3 top-0 h-full w-px bg-white/30" />
                    <div className="absolute left-2/3 top-0 h-full w-px bg-white/30" />
                    <div className="absolute left-0 top-1/3 h-px w-full bg-white/30" />
                    <div className="absolute left-0 top-2/3 h-px w-full bg-white/30" />
                  </div>
                  {handles.map((handle) => (
                    <span
                      key={handle}
                      onPointerDown={(event) => beginDrag(event, handle)}
                      className={`absolute h-3 w-3 rounded-sm border border-gray-500 bg-white ${HANDLE_STYLES[handle]}`}
                    />
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-gray-500">Aspect</span>
            {ASPECT_OPTIONS.map((option) => (
              <button
                key={option.label}
                type="button"
                onClick={() => applyAspect(option.value)}
                className={`rounded-md border px-2.5 py-1 text-xs font-medium ${
                  aspect === option.value
                    ? "border-blue-600 bg-blue-50 text-blue-700"
                    : "border-gray-200 text-gray-600 hover:bg-gray-50"
                }`}
              >
                {option.label}
              </button>
            ))}
            <div className="ml-auto flex items-center gap-2">
              <button
                type="button"
                onClick={() => rotate(false)}
                disabled={busy}
                className="flex items-center gap-1 rounded-md border border-gray-200 px-2.5 py-1 text-xs font-medium text-gray-600 hover:bg-gray-50 disabled:opacity-50"
              >
                <RotateCcw size={13} /> Left
              </button>
              <button
                type="button"
                onClick={() => rotate(true)}
                disabled={busy}
                className="flex items-center gap-1 rounded-md border border-gray-200 px-2.5 py-1 text-xs font-medium text-gray-600 hover:bg-gray-50 disabled:opacity-50"
              >
                <RotateCw size={13} /> Right
              </button>
              <button
                type="button"
                onClick={reset}
                disabled={busy}
                className="flex items-center gap-1 rounded-md border border-gray-200 px-2.5 py-1 text-xs font-medium text-gray-600 hover:bg-gray-50 disabled:opacity-50"
              >
                <RefreshCw size={13} /> Reset
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label htmlFor="editor-width" className="mb-1 block text-xs font-medium text-gray-500">
                Width (px)
              </label>
              <input
                id="editor-width"
                type="number"
                min={MIN_OUTPUT}
                max={MAX_OUTPUT}
                value={outputWidth}
                onChange={(event) => handleOutputWidth(event.target.value)}
                className="w-28 rounded-md border border-gray-300 px-3 py-1.5 text-sm focus:border-blue-500 focus:outline-none"
              />
            </div>
            <button
              type="button"
              onClick={() => setLockOutput((value) => !value)}
              title={lockOutput ? "Unlock aspect ratio" : "Lock aspect ratio"}
              className={`mb-1 rounded-md border p-1.5 ${
                lockOutput
                  ? "border-blue-600 bg-blue-50 text-blue-600"
                  : "border-gray-200 text-gray-400 hover:bg-gray-50"
              }`}
            >
              {lockOutput ? <Lock size={14} /> : <Unlock size={14} />}
            </button>
            <div>
              <label htmlFor="editor-height" className="mb-1 block text-xs font-medium text-gray-500">
                Height (px)
              </label>
              <input
                id="editor-height"
                type="number"
                min={MIN_OUTPUT}
                max={MAX_OUTPUT}
                value={outputHeight}
                onChange={(event) => handleOutputHeight(event.target.value)}
                className="w-28 rounded-md border border-gray-300 px-3 py-1.5 text-sm focus:border-blue-500 focus:outline-none"
              />
            </div>
            <p className="mb-1.5 text-xs text-gray-400">
              Selection: {naturalCrop.width}×{naturalCrop.height}px · original {natural.width}×
              {natural.height}px
            </p>
          </div>

          {error && <p className="text-sm text-red-600">{error}</p>}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-gray-200 px-5 py-3">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-md border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={apply}
            disabled={busy || !crop.w || !!error}
            className="rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {busy ? "Preparing..." : "Apply"}
          </button>
        </div>
      </div>
    </div>
  );
};

ImageEditorModal.propTypes = {
  file: PropTypes.instanceOf(File),
  open: PropTypes.bool.isRequired,
  onCancel: PropTypes.func.isRequired,
  onApply: PropTypes.func.isRequired,
  title: PropTypes.string,
  initialMaxDimension: PropTypes.number,
};

export default ImageEditorModal;
