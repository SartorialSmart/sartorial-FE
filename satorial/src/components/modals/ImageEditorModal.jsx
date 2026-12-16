import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import PropTypes from "prop-types";
import { Lock, Minus, Plus, RefreshCw, RotateCcw, RotateCw, Unlock, X } from "lucide-react";

const MIN_CROP = 32;
const MIN_OUTPUT = 16;
const MAX_OUTPUT = 6000;
const MIN_ZOOM = 1;
const MAX_ZOOM = 6;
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

const cropBoundsFor = (offset, imageSize, container) => ({
  left: Math.max(0, offset.x),
  top: Math.max(0, offset.y),
  right: Math.min(container.width, offset.x + imageSize.width),
  bottom: Math.min(container.height, offset.y + imageSize.height),
});

const clampCropToBounds = (crop, bounds) => {
  const maxWidth = Math.max(1, bounds.right - bounds.left);
  const maxHeight = Math.max(1, bounds.bottom - bounds.top);
  const width = clamp(crop.w, Math.min(MIN_CROP, maxWidth), maxWidth);
  const height = clamp(crop.h, Math.min(MIN_CROP, maxHeight), maxHeight);
  return {
    x: clamp(crop.x, bounds.left, bounds.right - width),
    y: clamp(crop.y, bounds.top, bounds.bottom - height),
    w: width,
    h: height,
  };
};

const clampOffset = (offset, imageSize, container, crop) => {
  let x;
  let y;
  if (imageSize.width >= container.width) {
    x = clamp(offset.x, container.width - imageSize.width, 0);
  } else {
    x = (container.width - imageSize.width) / 2;
  }
  if (imageSize.height >= container.height) {
    y = clamp(offset.y, container.height - imageSize.height, 0);
  } else {
    y = (container.height - imageSize.height) / 2;
  }
  // Keep the crop selection inside the image.
  x = clamp(x, crop.x + crop.w - imageSize.width, crop.x);
  y = clamp(y, crop.y + crop.h - imageSize.height, crop.y);
  return { x, y };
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
    width = clamp(width, Math.min(MIN_CROP, availableX, availableY * ratio), Math.min(availableX, availableY * ratio));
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

const resizeCropWithinBounds = (start, dx, dy, handle, ratio, bounds) => {
  const displayWidth = bounds.right - bounds.left;
  const displayHeight = bounds.bottom - bounds.top;
  const local = { x: start.x - bounds.left, y: start.y - bounds.top, w: start.w, h: start.h };
  const resized = resizeCrop(local, dx, dy, handle, ratio, displayWidth, displayHeight);
  return { x: resized.x + bounds.left, y: resized.y + bounds.top, w: resized.w, h: resized.h };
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

const fitCropToAspectWithinBounds = (crop, ratio, bounds) => {
  const displayWidth = bounds.right - bounds.left;
  const displayHeight = bounds.bottom - bounds.top;
  const local = { x: crop.x - bounds.left, y: crop.y - bounds.top, w: crop.w, h: crop.h };
  const fitted = fitCropToAspect(local, ratio, displayWidth, displayHeight);
  return { x: fitted.x + bounds.left, y: fitted.y + bounds.top, w: fitted.w, h: fitted.h };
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
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [crop, setCrop] = useState({ x: 0, y: 0, w: 0, h: 0 });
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
  const stateRef = useRef({});
  const zoomHandlerRef = useRef(null);

  const baseScale = useMemo(() => {
    if (!natural.width || !natural.height || !container.width || !container.height) return 1;
    return Math.min(container.width / natural.width, container.height / natural.height);
  }, [natural, container]);

  const displayScale = baseScale * zoom;

  const imageSize = useMemo(
    () => ({ width: natural.width * displayScale, height: natural.height * displayScale }),
    [natural, displayScale]
  );

  stateRef.current = { offset, crop, imageSize, container };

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
    const update = () =>
      setContainer({
        width: node.clientWidth || 640,
        height: node.clientHeight || 360,
      });
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, [open]);

  useEffect(() => {
    if (!natural.width || !natural.height || !container.width || !container.height) return;
    const scale = Math.min(container.width / natural.width, container.height / natural.height);
    const fitted = { width: natural.width * scale, height: natural.height * scale };
    const nextOffset = {
      x: (container.width - fitted.width) / 2,
      y: (container.height - fitted.height) / 2,
    };
    // Inset the initial selection so the crop handles are fully visible and grabbable.
    const insetX = Math.min(fitted.width * 0.08, 48);
    const insetY = Math.min(fitted.height * 0.08, 48);
    setZoom(1);
    setOffset(nextOffset);
    setCrop({
      x: Math.max(0, nextOffset.x) + insetX,
      y: Math.max(0, nextOffset.y) + insetY,
      w: Math.max(1, fitted.width - insetX * 2),
      h: Math.max(1, fitted.height - insetY * 2),
    });
  }, [natural.width, natural.height, container.width, container.height, sessionKey]);

  const naturalCrop = useMemo(() => {
    if (!displayScale || !crop.w || !crop.h) return { width: 0, height: 0 };
    return {
      width: Math.round(crop.w / displayScale),
      height: Math.round(crop.h / displayScale),
    };
  }, [crop, displayScale]);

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

  const applyZoom = (nextZoom, anchor) => {
    if (!natural.width) return;
    const clamped = clamp(nextZoom, MIN_ZOOM, MAX_ZOOM);
    if (Math.abs(clamped - zoom) < 0.001) return;
    const ratio = clamped / zoom;
    const nextImageSize = {
      width: natural.width * baseScale * clamped,
      height: natural.height * baseScale * clamped,
    };
    const anchorPoint = anchor ?? { x: crop.x + crop.w / 2, y: crop.y + crop.h / 2 };
    const nextOffset = {
      x: anchorPoint.x - (anchorPoint.x - offset.x) * ratio,
      y: anchorPoint.y - (anchorPoint.y - offset.y) * ratio,
    };
    const bounds = cropBoundsFor(nextOffset, nextImageSize, container);
    const nextCrop = clampCropToBounds(crop, bounds);
    setZoom(clamped);
    setOffset(clampOffset(nextOffset, nextImageSize, container, nextCrop));
    setCrop(nextCrop);
  };

  zoomHandlerRef.current = applyZoom;

  useEffect(() => {
    const node = containerRef.current;
    if (!node || !open) return;
    const onWheel = (event) => {
      event.preventDefault();
      const rect = node.getBoundingClientRect();
      zoomHandlerRef.current?.(zoom * Math.exp(-event.deltaY * 0.0015), {
        x: event.clientX - rect.left,
        y: event.clientY - rect.top,
      });
    };
    node.addEventListener("wheel", onWheel, { passive: false });
    return () => node.removeEventListener("wheel", onWheel);
  }, [open, zoom]);

  useEffect(() => {
    if (!open) return;
    const onPointerMove = (event) => {
      const drag = dragRef.current;
      if (!drag) return;
      const dx = event.clientX - drag.startX;
      const dy = event.clientY - drag.startY;
      const current = stateRef.current;
      if (drag.mode === "pan") {
        setOffset(
          clampOffset(
            { x: drag.offset.x + dx, y: drag.offset.y + dy },
            current.imageSize,
            current.container,
            current.crop
          )
        );
      } else if (drag.mode === "move") {
        const bounds = cropBoundsFor(current.offset, current.imageSize, current.container);
        setCrop(
          clampCropToBounds(
            { ...drag.crop, x: drag.crop.x + dx, y: drag.crop.y + dy },
            bounds
          )
        );
      } else {
        const bounds = cropBoundsFor(current.offset, current.imageSize, current.container);
        setCrop(resizeCropWithinBounds(drag.crop, dx, dy, drag.mode, aspect, bounds));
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
  }, [open, aspect]);

  const beginPan = (event) => {
    event.preventDefault();
    dragRef.current = {
      mode: "pan",
      startX: event.clientX,
      startY: event.clientY,
      offset: { ...offset },
    };
  };

  const beginMove = (event) => {
    event.preventDefault();
    event.stopPropagation();
    dragRef.current = {
      mode: "move",
      startX: event.clientX,
      startY: event.clientY,
      crop: { ...crop },
      offset: { ...offset },
    };
  };

  const beginResize = (event, handle) => {
    event.preventDefault();
    event.stopPropagation();
    dragRef.current = {
      mode: handle,
      startX: event.clientX,
      startY: event.clientY,
      crop: { ...crop },
    };
  };

  const applyAspect = (value) => {
    setAspect(value);
    if (!value) return;
    const bounds = cropBoundsFor(offset, imageSize, container);
    setCrop(fitCropToAspectWithinBounds(crop, value, bounds));
  };

  const rotate = async (clockwise) => {
    if (!file || !imageUrl || busy || !natural.width) return;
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
      const sourceX = clamp(Math.round((crop.x - offset.x) / displayScale), 0, natural.width - 1);
      const sourceY = clamp(Math.round((crop.y - offset.y) / displayScale), 0, natural.height - 1);
      const sourceWidth = Math.max(
        1,
        Math.min(Math.round(crop.w / displayScale), natural.width - sourceX)
      );
      const sourceHeight = Math.max(
        1,
        Math.min(Math.round(crop.h / displayScale), natural.height - sourceY)
      );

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

  const handles = aspect ? CORNER_HANDLES : HANDLES;

  const editor = (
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
            {imageUrl && (
              <img
                src={imageUrl}
                alt="Editing"
                className="pointer-events-none absolute max-w-none"
                style={{
                  left: offset.x,
                  top: offset.y,
                  width: imageSize.width,
                  height: imageSize.height,
                }}
                draggable={false}
              />
            )}
            <div className="absolute inset-0 cursor-move" onPointerDown={beginPan} />
            {crop.w > 0 && (
              <div
                className="absolute cursor-move border-2 border-white/90"
                style={{
                  left: crop.x,
                  top: crop.y,
                  width: crop.w,
                  height: crop.h,
                  boxShadow: "0 0 0 9999px rgba(0, 0, 0, 0.55)",
                }}
                onPointerDown={beginMove}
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
                    onPointerDown={(event) => beginResize(event, handle)}
                    className={`absolute h-4 w-4 rounded-sm border-2 border-blue-600 bg-white shadow-md ${HANDLE_STYLES[handle]}`}
                  />
                ))}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => applyZoom(zoom - 0.5)}
                disabled={zoom <= MIN_ZOOM}
                className="rounded-md border border-gray-200 p-1.5 text-gray-600 hover:bg-gray-50 disabled:opacity-40"
                aria-label="Zoom out"
              >
                <Minus size={14} />
              </button>
              <input
                type="range"
                min={MIN_ZOOM}
                max={MAX_ZOOM}
                step={0.05}
                value={zoom}
                onChange={(event) => applyZoom(Number(event.target.value))}
                className="w-28 accent-blue-600"
                aria-label="Zoom"
              />
              <button
                type="button"
                onClick={() => applyZoom(zoom + 0.5)}
                disabled={zoom >= MAX_ZOOM}
                className="rounded-md border border-gray-200 p-1.5 text-gray-600 hover:bg-gray-50 disabled:opacity-40"
                aria-label="Zoom in"
              >
                <Plus size={14} />
              </button>
              <span className="w-10 text-xs tabular-nums text-gray-500">
                {Math.round(zoom * 100)}%
              </span>
            </div>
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
              <label
                htmlFor="editor-height"
                className="mb-1 block text-xs font-medium text-gray-500"
              >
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

  return createPortal(editor, document.body);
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
