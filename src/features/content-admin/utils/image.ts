import {
  ALLOWED_IMAGE_TYPES,
  GIF_MAX_BYTES,
  IMAGE_MAX_BYTES,
  IMAGE_MAX_EDGE,
  IMAGE_QUALITY,
  IMAGE_TARGET_BYTES,
  type AllowedImageType,
} from "../constants";

export function normalizeImageType(value: string): string {
  return value.split(";")[0]?.trim().toLowerCase() ?? "";
}

export function isAllowedImageType(value: string): value is AllowedImageType {
  return (ALLOWED_IMAGE_TYPES as readonly string[]).includes(normalizeImageType(value));
}

const EXTENSION_TYPE_MAP: Record<string, AllowedImageType> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
};

/** 优先使用 MIME 类型，缺失时按扩展名兜底（部分拖拽来源没有 type） */
export function resolveImageType(file: { type?: string; name?: string }): AllowedImageType | null {
  const normalized = normalizeImageType(file.type ?? "");
  if (isAllowedImageType(normalized)) {
    return normalized;
  }
  const name = file.name ?? "";
  const dot = name.lastIndexOf(".");
  const ext = dot >= 0 ? name.slice(dot + 1).toLowerCase() : "";
  return EXTENSION_TYPE_MAP[ext] ?? null;
}

export function isSupportedImageFile(file: { type?: string; name?: string }): boolean {
  return resolveImageType(file) !== null;
}

export interface ImageFilePartition {
  accepted: File[];
  rejected: File[];
}

/** 把拖拽/粘贴/选择得到的文件列表分成支持的图片与不支持的文件 */
export function partitionImageFiles(files: Iterable<File>): ImageFilePartition {
  const accepted: File[] = [];
  const rejected: File[] = [];
  for (const file of files) {
    if (isSupportedImageFile(file)) {
      accepted.push(file);
    } else {
      rejected.push(file);
    }
  }
  return { accepted, rejected };
}

export function getExtensionForType(type: AllowedImageType): string {
  switch (type) {
    case "image/png":
      return "png";
    case "image/jpeg":
      return "jpg";
    case "image/webp":
      return "webp";
    case "image/gif":
      return "gif";
  }
}

/** 替换文件名扩展名，并去掉可能混入的目录部分 */
export function replaceExtension(filename: string, ext: string): string {
  const base = filename.replace(/\\/g, "/").split("/").pop()?.trim() || "image";
  const dot = base.lastIndexOf(".");
  const stem = (dot > 0 ? base.slice(0, dot) : base).trim() || "image";
  return `${stem}.${ext}`;
}

export interface TargetSize {
  width: number;
  height: number;
}

/** 等比缩放到最大边不超过 maxEdge，不放大原图 */
export function calculateTargetSize(
  width: number,
  height: number,
  maxEdge: number = IMAGE_MAX_EDGE,
): TargetSize {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new Error("图片尺寸无效");
  }
  if (!Number.isFinite(maxEdge) || maxEdge <= 0) {
    throw new Error("图片尺寸上限无效");
  }
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

export interface CompressionAttempt {
  maxEdge: number;
  quality: number;
}

/** 逐级降低质量与尺寸，尽量把图片压到目标体积以内 */
export function buildCompressionAttempts(
  options: { maxEdge?: number; quality?: number } = {},
): CompressionAttempt[] {
  const maxEdge = options.maxEdge ?? IMAGE_MAX_EDGE;
  const quality = options.quality ?? IMAGE_QUALITY;
  const lowerQuality = Math.max(0.5, Number((quality - 0.1).toFixed(2)));

  return [
    { maxEdge, quality },
    { maxEdge, quality: lowerQuality },
    { maxEdge: Math.max(1, Math.round(maxEdge * 0.8)), quality: lowerQuality },
    { maxEdge: Math.max(1, Math.round(maxEdge * 0.65)), quality: lowerQuality },
    { maxEdge: Math.max(1, Math.round(maxEdge * 0.5)), quality: lowerQuality },
  ];
}

/** PNG/WebP 输出 WebP（保留透明通道），JPEG 输出 JPEG */
export function getOutputImageType(sourceType: AllowedImageType): "image/webp" | "image/jpeg" {
  return sourceType === "image/jpeg" ? "image/jpeg" : "image/webp";
}

export function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = "";
  for (let index = 0; index < bytes.length; index += chunkSize) {
    const chunk = bytes.subarray(index, index + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

/* -------------------------------------------------------------------------- */
/* 浏览器依赖（测试时通过 options.deps 注入替身）                                */
/* -------------------------------------------------------------------------- */

export interface DecodedImage {
  source: unknown;
  width: number;
  height: number;
  close?: () => void;
}

export interface CanvasContext2DLike {
  drawImage(source: unknown, dx: number, dy: number, dw: number, dh: number): void;
}

export interface CanvasLike {
  getContext(contextId: "2d"): CanvasContext2DLike | null;
}

export interface ImageProcessingDeps {
  decode(file: Blob): Promise<DecodedImage>;
  createCanvas(width: number, height: number): CanvasLike;
  encode(canvas: CanvasLike, type: string, quality: number): Promise<Blob>;
}

async function decodeWithBrowser(file: Blob): Promise<DecodedImage> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file);
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        close: () => bitmap.close(),
      };
    } catch {
      throw new Error("图片解码失败，请更换图片后重试");
    }
  }

  if (typeof Image === "undefined" || typeof URL === "undefined") {
    throw new Error("当前环境不支持图片压缩");
  }

  const url = URL.createObjectURL(file);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error("图片解码失败，请更换图片后重试"));
      element.src = url;
    });
    return {
      source: image,
      width: image.naturalWidth,
      height: image.naturalHeight,
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}

function createBrowserCanvas(width: number, height: number): CanvasLike {
  if (typeof document !== "undefined") {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    return canvas as unknown as CanvasLike;
  }
  if (typeof OffscreenCanvas !== "undefined") {
    return new OffscreenCanvas(width, height) as unknown as CanvasLike;
  }
  throw new Error("当前浏览器不支持图片压缩");
}

async function encodeWithBrowser(
  canvas: CanvasLike,
  type: string,
  quality: number,
): Promise<Blob> {
  const target = canvas as unknown as {
    convertToBlob?: (options: { type: string; quality: number }) => Promise<Blob>;
    toBlob?: (
      callback: (blob: Blob | null) => void,
      type?: string,
      quality?: number,
    ) => void;
  };

  if (typeof target.convertToBlob === "function") {
    return target.convertToBlob({ type, quality });
  }
  if (typeof target.toBlob === "function") {
    return new Promise<Blob>((resolve, reject) => {
      target.toBlob?.(
        (blob) => {
          if (blob) {
            resolve(blob);
          } else {
            reject(new Error("图片压缩失败，请更换图片后重试"));
          }
        },
        type,
        quality,
      );
    });
  }
  throw new Error("当前浏览器不支持图片压缩");
}

const defaultImageProcessingDeps: ImageProcessingDeps = {
  decode: decodeWithBrowser,
  createCanvas: createBrowserCanvas,
  encode: encodeWithBrowser,
};

/* -------------------------------------------------------------------------- */
/* 上传前处理                                                                  */
/* -------------------------------------------------------------------------- */

export interface PreparedImage {
  filename: string;
  contentType: AllowedImageType;
  dataBase64: string;
  /** 实际上传字节数 */
  size: number;
  originalSize: number;
  /** GIF 不压缩，宽高为 null */
  width: number | null;
  height: number | null;
  compressed: boolean;
}

export interface PrepareImageOptions {
  maxEdge?: number;
  quality?: number;
  targetBytes?: number;
  deps?: ImageProcessingDeps;
}

/**
 * 上传前处理：
 * - GIF 保留原样，限制 2 MB
 * - 其他图片解码后按最大边 1600px、质量 0.82 转成 WebP/JPEG，超过目标体积时逐级压缩
 * - 最终不超过 5 MB，返回 base64 供 `/assets` 接口提交
 */
export async function prepareImageForUpload(
  file: File,
  options: PrepareImageOptions = {},
): Promise<PreparedImage> {
  const sourceType = resolveImageType(file);
  if (!sourceType) {
    throw new Error("不支持的图片类型，仅支持 PNG、JPEG、WebP、GIF");
  }
  if (file.size === 0) {
    throw new Error("图片内容为空");
  }

  if (sourceType === "image/gif") {
    if (file.size > GIF_MAX_BYTES) {
      throw new Error("GIF 图片不能超过 2 MB，请先压缩或转换为 PNG/JPEG/WebP 后上传");
    }
    const buffer = await file.arrayBuffer();
    return {
      filename: replaceExtension(file.name || "image.gif", "gif"),
      contentType: "image/gif",
      dataBase64: arrayBufferToBase64(buffer),
      size: file.size,
      originalSize: file.size,
      width: null,
      height: null,
      compressed: false,
    };
  }

  const deps = options.deps ?? defaultImageProcessingDeps;
  const outputType = getOutputImageType(sourceType);
  const targetBytes = options.targetBytes ?? IMAGE_TARGET_BYTES;
  const attempts = buildCompressionAttempts({
    maxEdge: options.maxEdge,
    quality: options.quality,
  });

  let decoded: DecodedImage | null = null;
  try {
    decoded = await deps.decode(file);
    if (!decoded || decoded.width <= 0 || decoded.height <= 0) {
      throw new Error("图片尺寸无效");
    }

    let best: { blob: Blob; width: number; height: number } | null = null;
    for (const attempt of attempts) {
      const size = calculateTargetSize(decoded.width, decoded.height, attempt.maxEdge);
      const canvas = deps.createCanvas(size.width, size.height);
      const context = canvas.getContext("2d");
      if (!context) {
        throw new Error("无法创建图片画布");
      }
      context.drawImage(decoded.source, 0, 0, size.width, size.height);
      const blob = await deps.encode(canvas, outputType, attempt.quality);
      if (blob.size === 0) {
        throw new Error("图片压缩失败，请更换图片后重试");
      }
      best = { blob, width: size.width, height: size.height };
      if (blob.size <= targetBytes) {
        break;
      }
    }

    if (!best) {
      throw new Error("图片压缩失败，请更换图片后重试");
    }
    if (best.blob.size > IMAGE_MAX_BYTES) {
      throw new Error(
        `图片压缩后仍超过 ${IMAGE_MAX_BYTES / 1024 / 1024} MB，请更换图片后重试`,
      );
    }

    const contentType = normalizeImageType(best.blob.type) || outputType;
    if (!isAllowedImageType(contentType)) {
      throw new Error("不支持的图片类型，仅支持 PNG、JPEG、WebP、GIF");
    }

    const buffer = await best.blob.arrayBuffer();
    const ext = getExtensionForType(contentType);
    return {
      filename: replaceExtension(file.name || `image.${ext}`, ext),
      contentType,
      dataBase64: arrayBufferToBase64(buffer),
      size: best.blob.size,
      originalSize: file.size,
      width: best.width,
      height: best.height,
      compressed: true,
    };
  } finally {
    decoded?.close?.();
  }
}
