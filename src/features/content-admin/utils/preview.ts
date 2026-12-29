import rehypeKatex from "rehype-katex";
import rehypeStringify from "rehype-stringify";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import { unified } from "unified";

import rehypeCodeBlocks from "../../../utils/rehypeCodeBlocks";

/** 预览渲染的最小 hast 结构，避免在运行时依赖具体节点类型 */
interface MutableNode {
  type: string;
  tagName?: string;
  properties?: Record<string, unknown>;
  value?: string;
  children?: MutableNode[];
}

export interface RenderMarkdownPreviewOptions {
  /** 同目录图片表：`ref`（`./file.png` 或 `file.png`）→ 可访问 URL */
  imageUrls?: Record<string, string>;
}

export interface MarkdownPreviewResult {
  html: string;
  hasMermaid: boolean;
}

interface PreviewPluginOptions extends RenderMarkdownPreviewOptions {
  onMermaid?: () => void;
}

const SAFE_IMAGE_DATA_URL = /^data:image\/(?:png|jpeg|webp|gif);base64,/i;
const EXTERNAL_HREF = /^(?:https?:)?\/\//i;
const SCHEME_PATTERN = /^([a-z][a-z0-9+.-]*):/i;

function normalizeImageKey(source: string): string {
  return source.trim().replace(/^(?:\.\/|\/)+/, "");
}

function createImageLookup(imageUrls: Record<string, string>): Map<string, string> {
  const lookup = new Map<string, string>();
  for (const [key, url] of Object.entries(imageUrls)) {
    const normalized = normalizeImageKey(key);
    if (normalized) {
      lookup.set(normalized, url);
    }
  }
  return lookup;
}

/** 解析 Markdown 中的图片地址：本地相对路径按图片表映射，其余返回原地址 */
export function resolvePreviewImage(
  source: string,
  lookup: Map<string, string>,
): string | null {
  const trimmed = source.trim();
  if (!trimmed) {
    return null;
  }
  if (EXTERNAL_HREF.test(trimmed) || SAFE_IMAGE_DATA_URL.test(trimmed)) {
    return trimmed;
  }

  const scheme = SCHEME_PATTERN.exec(trimmed)?.[1]?.toLowerCase();
  if (scheme) {
    return null;
  }

  const key = normalizeImageKey(trimmed);
  const direct = lookup.get(key);
  if (direct) {
    return direct;
  }
  try {
    const decoded = decodeURIComponent(key);
    if (decoded !== key) {
      return lookup.get(decoded) ?? lookup.get(normalizeImageKey(decoded)) ?? null;
    }
  } catch {
    // 非法转义按未命中处理
  }
  return null;
}

export function slugifyHeading(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/[\s_]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function isSafeHref(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) {
    return false;
  }
  if (
    trimmed.startsWith("#") ||
    trimmed.startsWith("/") ||
    trimmed.startsWith("./") ||
    trimmed.startsWith("../") ||
    trimmed.startsWith("?")
  ) {
    return true;
  }
  const scheme = SCHEME_PATTERN.exec(trimmed)?.[1]?.toLowerCase();
  if (!scheme) {
    return true;
  }
  return scheme === "http" || scheme === "https" || scheme === "mailto" || scheme === "tel";
}

function getStringProperty(node: MutableNode, key: string): string {
  const value = node.properties?.[key];
  return typeof value === "string" ? value : "";
}

function getClassNames(node: MutableNode): string[] {
  const value = node.properties?.className;
  if (Array.isArray(value)) {
    return value.map((item) => String(item));
  }
  if (typeof value === "string") {
    return value.split(/\s+/).filter(Boolean);
  }
  return [];
}

function getTextContent(node: MutableNode): string {
  if (node.type === "text") {
    return node.value ?? "";
  }
  return (node.children ?? []).map(getTextContent).join("");
}

function createTextNode(value: string): MutableNode {
  return { type: "text", value };
}

function createMissingImageNode(source: string, alt: string): MutableNode {
  const suffix = alt.trim() ? `（${alt.trim()}）` : "";
  return {
    type: "element",
    tagName: "span",
    properties: {
      className: ["preview-missing-image"],
      dataPreviewSrc: source,
    },
    children: [createTextNode(`图片未上传：${source}${suffix}`)],
  };
}

function createMermaidNode(source: string): MutableNode {
  return {
    type: "element",
    tagName: "div",
    properties: {
      className: ["preview-mermaid"],
      dataMermaidSource: source,
    },
    children: [
      {
        type: "element",
        tagName: "div",
        properties: { className: ["preview-mermaid__placeholder"] },
        children: [createTextNode("Mermaid 渲染中…")],
      },
    ],
  };
}

function getMermaidSource(preNode: MutableNode): string | null {
  const codeNode = (preNode.children ?? []).find(
    (child) => child.type === "element" && child.tagName === "code",
  );
  if (!codeNode) {
    return null;
  }
  const classes = getClassNames(codeNode);
  if (!classes.includes("language-mermaid")) {
    return null;
  }
  const source = getTextContent(codeNode).trim();
  return source || null;
}

function rehypePreviewEnhancements(options: PreviewPluginOptions = {}) {
  return (tree: MutableNode): void => {
    const lookup = createImageLookup(options.imageUrls ?? {});
    const headingIds = new Map<string, number>();

    const assignHeadingId = (node: MutableNode): void => {
      const text = getTextContent(node);
      const base = slugifyHeading(text) || "section";
      const count = headingIds.get(base) ?? 0;
      headingIds.set(base, count + 1);
      node.properties = {
        ...node.properties,
        id: count === 0 ? base : `${base}-${count}`,
      };
    };

    const transformChildren = (parent: MutableNode): void => {
      const children = parent.children;
      if (!children) {
        return;
      }

      for (let index = 0; index < children.length; index += 1) {
        const child = children[index];
        if (child.type !== "element") {
          continue;
        }

        if (child.tagName === "pre") {
          const mermaidSource = getMermaidSource(child);
          if (mermaidSource) {
            options.onMermaid?.();
            children[index] = createMermaidNode(mermaidSource);
            continue;
          }
          transformChildren(child);
          continue;
        }

        if (child.tagName === "img") {
          const source = getStringProperty(child, "src");
          const resolved = resolvePreviewImage(source, lookup);
          if (resolved) {
            child.properties = {
              ...child.properties,
              src: resolved,
              loading: "lazy",
              decoding: "async",
            };
            continue;
          }
          children[index] = createMissingImageNode(
            source,
            getStringProperty(child, "alt"),
          );
          continue;
        }

        if (child.tagName === "a") {
          const href = getStringProperty(child, "href");
          if (href && !isSafeHref(href)) {
            if (child.properties) {
              delete child.properties.href;
            }
          } else if (href && EXTERNAL_HREF.test(href.trim())) {
            child.properties = {
              ...child.properties,
              target: "_blank",
              rel: ["noopener", "noreferrer"],
            };
          }
        }

        if (/^h[1-6]$/.test(child.tagName ?? "")) {
          assignHeadingId(child);
        }

        transformChildren(child);
      }
    };

    transformChildren(tree as unknown as MutableNode);
  };
}

/**
 * 把 Markdown 正文渲染为预览 HTML。
 * 纯函数、同步执行；不解析原始 HTML（防止内容注入后台页面）。
 */
export function renderMarkdownPreview(
  markdown: string,
  options: RenderMarkdownPreviewOptions = {},
): MarkdownPreviewResult {
  const source = markdown ?? "";
  if (!source.trim()) {
    return { html: "", hasMermaid: false };
  }

  let hasMermaid = false;
  const file = unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkMath)
    .use(remarkRehype)
    .use(rehypeKatex, { strict: false, throwOnError: false })
    .use(rehypePreviewEnhancements, {
      imageUrls: options.imageUrls,
      onMermaid: () => {
        hasMermaid = true;
      },
    })
    .use(rehypeCodeBlocks)
    .use(rehypeStringify)
    .processSync(source);

  return { html: String(file), hasMermaid };
}
