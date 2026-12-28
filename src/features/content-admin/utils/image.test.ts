import { describe, expect, it, vi } from "vitest";

import { GIF_MAX_BYTES, IMAGE_MAX_BYTES } from "../constants";
import {
  arrayBufferToBase64,
  buildCompressionAttempts,
  calculateTargetSize,
  getOutputImageType,
  isSupportedImageFile,
  partitionImageFiles,
  prepareImageForUpload,
  replaceExtension,
  resolveImageType,
  type CanvasLike,
  type ImageProcessingDeps,
} from "./image";

interface MockCanvas extends CanvasLike {
  width: number;
  height: number;
}

function createMockDeps(options: {
  width?: number;
  height?: number;
  encodeSizes?: number[];
  encodeType?: string;
  close?: () => void;
}) {
  const drawn: Array<{ source: unknown; width: number; height: number }> = [];
  const encoded: Array<{ width: number; height: number; type: string; quality: number }> = [];

  const deps: ImageProcessingDeps = {
    decode: async () => ({
      source: "bitmap",
      width: options.width ?? 3200,
      height: options.height ?? 1800,
      close: options.close,
    }),
    createCanvas: (width, height) =>
      ({
        width,
        height,
        getContext: () => ({
          drawImage: (source, _dx, _dy, dw, dh) => {
            drawn.push({ source, width: dw, height: dh });
          },
        }),
      }) as MockCanvas,
    encode: async (canvas, type, quality) => {
      const mockCanvas = canvas as MockCanvas;
      const sizes = options.encodeSizes ?? [1000];
      const size = sizes[Math.min(encoded.length, sizes.length - 1)] ?? 1000;
      encoded.push({
        width: mockCanvas.width,
        height: mockCanvas.height,
        type,
        quality,
      });
      const bytes = new Uint8Array(size);
      bytes[0] = 65;
      return new Blob([bytes], { type: options.encodeType ?? type });
    },
  };

  return { deps, drawn, encoded };
}

describe("图片类型与文件名", () => {
  it("识别支持的图片 MIME 类型", () => {
    expect(resolveImageType({ type: "image/png" })).toBe("image/png");
    expect(resolveImageType({ type: "IMAGE/JPEG; charset=binary" })).toBe("image/jpeg");
    expect(resolveImageType({ type: "image/webp" })).toBe("image/webp");
    expect(resolveImageType({ type: "image/gif" })).toBe("image/gif");
    expect(resolveImageType({ type: "image/svg+xml" })).toBeNull();
  });

  it("MIME 缺失时按扩展名兜底", () => {
    expect(resolveImageType({ type: "", name: "photo.JPG" })).toBe("image/jpeg");
    expect(resolveImageType({ name: "photo.webp" })).toBe("image/webp");
    expect(resolveImageType({ name: "notes.txt" })).toBeNull();
    expect(isSupportedImageFile({ type: "", name: "a.png" })).toBe(true);
    expect(isSupportedImageFile({ type: "application/pdf" })).toBe(false);
  });

  it("拆分拖拽/粘贴得到的图片与不支持的文件", () => {
    const png = new File(["a"], "a.png", { type: "image/png" });
    const txt = new File(["b"], "b.txt", { type: "text/plain" });
    const gif = new File(["c"], "c.gif", { type: "image/gif" });

    const result = partitionImageFiles([png, txt, gif]);

    expect(result.accepted).toEqual([png, gif]);
    expect(result.rejected).toEqual([txt]);
    expect(partitionImageFiles([])).toEqual({ accepted: [], rejected: [] });
  });

  it("替换扩展名并去掉路径", () => {
    expect(replaceExtension("photo.PNG", "webp")).toBe("photo.webp");
    expect(replaceExtension("C:\\fakepath\\a.jpeg", "jpg")).toBe("a.jpg");
    expect(replaceExtension("noext", "png")).toBe("noext.png");
  });

  it("选择输出类型：JPEG 保持 JPEG，其余转 WebP", () => {
    expect(getOutputImageType("image/jpeg")).toBe("image/jpeg");
    expect(getOutputImageType("image/png")).toBe("image/webp");
    expect(getOutputImageType("image/webp")).toBe("image/webp");
    expect(getOutputImageType("image/gif")).toBe("image/webp");
  });
});

describe("尺寸与压缩策略", () => {
  it("按最大边等比缩放且不放大", () => {
    expect(calculateTargetSize(3200, 1600, 1600)).toEqual({ width: 1600, height: 800 });
    expect(calculateTargetSize(1000, 2000, 1600)).toEqual({ width: 800, height: 1600 });
    expect(calculateTargetSize(800, 600, 1600)).toEqual({ width: 800, height: 600 });
  });

  it("非法尺寸抛出错误", () => {
    expect(() => calculateTargetSize(0, 100)).toThrow("图片尺寸无效");
    expect(() => calculateTargetSize(100, 100, 0)).toThrow("图片尺寸上限无效");
  });

  it("默认生成逐级降低质量与尺寸的压缩尝试", () => {
    const attempts = buildCompressionAttempts();
    expect(attempts).toHaveLength(5);
    expect(attempts[0]).toEqual({ maxEdge: 1600, quality: 0.82 });
    expect(attempts[1]).toEqual({ maxEdge: 1600, quality: 0.72 });
    expect(attempts[4]).toEqual({ maxEdge: 800, quality: 0.72 });
  });

  it("支持自定义压缩参数且质量不低于 0.5", () => {
    const attempts = buildCompressionAttempts({ maxEdge: 1000, quality: 0.6 });
    expect(attempts[0]).toEqual({ maxEdge: 1000, quality: 0.6 });
    expect(attempts[1]).toEqual({ maxEdge: 1000, quality: 0.5 });
    expect(attempts[2]).toEqual({ maxEdge: 800, quality: 0.5 });
  });
});

describe("arrayBufferToBase64", () => {
  it("编码小数据", () => {
    const bytes = new Uint8Array([0x48, 0x69]);
    expect(arrayBufferToBase64(bytes.buffer)).toBe("SGk=");
  });

  it("分块编码大数据与 Buffer 结果一致", () => {
    const bytes = new Uint8Array(70000);
    for (let index = 0; index < bytes.length; index += 1) {
      bytes[index] = index % 256;
    }
    const expected = Buffer.from(bytes).toString("base64");
    expect(arrayBufferToBase64(bytes.buffer)).toBe(expected);
  });
});

describe("prepareImageForUpload", () => {
  it("PNG 转 WebP 并按最大边缩放", async () => {
    const close = vi.fn();
    const { deps, drawn, encoded } = createMockDeps({ close });
    const file = new File([new Uint8Array(4096)], "photo.PNG", { type: "image/png" });

    const result = await prepareImageForUpload(file, { deps });

    expect(drawn).toEqual([{ source: "bitmap", width: 1600, height: 900 }]);
    expect(encoded).toEqual([
      { width: 1600, height: 900, type: "image/webp", quality: 0.82 },
    ]);
    expect(close).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({
      filename: "photo.webp",
      contentType: "image/webp",
      size: 1000,
      originalSize: 4096,
      width: 1600,
      height: 900,
      compressed: true,
    });
    expect(Buffer.from(result.dataBase64, "base64")[0]).toBe(65);
  });

  it("JPEG 保持 JPEG 输出", async () => {
    const { deps, encoded } = createMockDeps({
      width: 800,
      height: 600,
      encodeSizes: [800],
    });
    const file = new File([new Uint8Array(2048)], "pic.jpeg", { type: "image/jpeg" });

    const result = await prepareImageForUpload(file, { deps });

    expect(encoded[0]?.type).toBe("image/jpeg");
    expect(result.filename).toBe("pic.jpg");
    expect(result.contentType).toBe("image/jpeg");
    expect(result.width).toBe(800);
    expect(result.height).toBe(600);
  });

  it("超过目标体积时逐级降低质量与尺寸", async () => {
    const { deps, encoded } = createMockDeps({
      encodeSizes: [3000, 2000, 500],
    });
    const file = new File([new Uint8Array(2048)], "big.png", { type: "image/png" });

    const result = await prepareImageForUpload(file, { deps, targetBytes: 1000 });

    expect(encoded).toHaveLength(3);
    expect(encoded[0]).toMatchObject({ width: 1600, height: 900, quality: 0.82 });
    expect(encoded[1]).toMatchObject({ width: 1600, height: 900, quality: 0.72 });
    expect(encoded[2]).toMatchObject({ width: 1280, height: 720, quality: 0.72 });
    expect(result.size).toBe(500);
  });

  it("尝试全部失败但不超过 5 MB 时仍返回最后结果", async () => {
    const { deps, encoded } = createMockDeps({ encodeSizes: [5000] });
    const file = new File([new Uint8Array(2048)], "big.png", { type: "image/png" });

    const result = await prepareImageForUpload(file, { deps, targetBytes: 1000 });

    expect(encoded).toHaveLength(5);
    expect(result.size).toBe(5000);
    expect(result.width).toBe(800);
    expect(result.height).toBe(450);
  });

  it("压缩后仍超过 5 MB 时抛出错误", async () => {
    const { deps } = createMockDeps({ encodeSizes: [IMAGE_MAX_BYTES + 1] });
    const file = new File([new Uint8Array(2048)], "huge.png", { type: "image/png" });

    await expect(
      prepareImageForUpload(file, { deps, targetBytes: IMAGE_MAX_BYTES + 10 }),
    ).rejects.toThrow("图片压缩后仍超过 5 MB");
  });

  it("编码返回空 Blob 时抛出错误并释放解码资源", async () => {
    const close = vi.fn();
    const { deps } = createMockDeps({ close, encodeSizes: [0] });
    const file = new File([new Uint8Array(2048)], "bad.png", { type: "image/png" });

    await expect(prepareImageForUpload(file, { deps })).rejects.toThrow(
      "图片压缩失败，请更换图片后重试",
    );
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("编码结果类型不受支持时抛出错误", async () => {
    const { deps } = createMockDeps({ encodeType: "image/bmp" });
    const file = new File([new Uint8Array(2048)], "bad.png", { type: "image/png" });

    await expect(prepareImageForUpload(file, { deps })).rejects.toThrow(
      "不支持的图片类型",
    );
  });

  it("编码结果没有 type 时使用预期输出类型", async () => {
    const { deps } = createMockDeps({ encodeType: "" });
    const file = new File([new Uint8Array(2048)], "a.png", { type: "image/png" });

    const result = await prepareImageForUpload(file, { deps });

    expect(result.contentType).toBe("image/webp");
    expect(result.filename).toBe("a.webp");
  });

  it("GIF 保留原样且不触发解码压缩", async () => {
    const deps: ImageProcessingDeps = {
      decode: async () => {
        throw new Error("GIF 不应解码");
      },
      createCanvas: () => {
        throw new Error("GIF 不应创建画布");
      },
      encode: async () => {
        throw new Error("GIF 不应编码");
      },
    };
    const bytes = new Uint8Array([0x47, 0x49, 0x46, 0x38]);
    const file = new File([bytes], "anim.gif", { type: "image/gif" });

    const result = await prepareImageForUpload(file, { deps });

    expect(result).toMatchObject({
      filename: "anim.gif",
      contentType: "image/gif",
      size: 4,
      originalSize: 4,
      width: null,
      height: null,
      compressed: false,
    });
    expect(Buffer.from(result.dataBase64, "base64")).toEqual(Buffer.from(bytes));
  });

  it("GIF 超过 2 MB 时拒绝", async () => {
    const file = new File([new Uint8Array(GIF_MAX_BYTES + 1)], "big.gif", {
      type: "image/gif",
    });

    await expect(prepareImageForUpload(file)).rejects.toThrow(
      "GIF 图片不能超过 2 MB",
    );
  });

  it("拒绝不支持的图片类型与空文件", async () => {
    const textFile = new File(["hello"], "note.txt", { type: "text/plain" });
    await expect(prepareImageForUpload(textFile)).rejects.toThrow(
      "不支持的图片类型，仅支持 PNG、JPEG、WebP、GIF",
    );

    const emptyFile = new File([], "empty.png", { type: "image/png" });
    await expect(prepareImageForUpload(emptyFile)).rejects.toThrow("图片内容为空");
  });

  it("解码尺寸非法时抛出错误", async () => {
    const { deps } = createMockDeps({ width: 0, height: 100 });
    const file = new File([new Uint8Array(2048)], "a.png", { type: "image/png" });

    await expect(prepareImageForUpload(file, { deps })).rejects.toThrow("图片尺寸无效");
  });
});
