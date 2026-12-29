import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
} from "react";
import { Eye, Loader2 } from "lucide-react";

import { cn } from "@components/lib/utils";
import { renderMarkdownPreview } from "../utils/preview";

const PREVIEW_DEBOUNCE_MS = 180;
const MERMAID_FONT_FAMILY =
  '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Source Han Sans CN", -apple-system, sans-serif';

type MermaidApi = typeof import("mermaid").default;
let mermaidPromise: Promise<MermaidApi> | undefined;

function loadMermaid(): Promise<MermaidApi> {
  if (!mermaidPromise) {
    mermaidPromise = import("mermaid")
      .then(({ default: mermaid }) => {
        mermaid.initialize({
          startOnLoad: false,
          theme: "dark",
          securityLevel: "strict",
          themeVariables: { fontFamily: MERMAID_FONT_FAMILY },
        });
        return mermaid;
      })
      .catch((error) => {
        mermaidPromise = undefined;
        throw error;
      });
  }
  return mermaidPromise;
}

function useDebouncedValue<T>(value: T, delay: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

function formatPreviewDateTime(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) {
    return "未设置发布时间";
  }
  return trimmed.replace("T", " ").replace(/(?:[+-]\d{2}:\d{2}|Z)$/, "");
}

export interface PostPreviewHandle {
  /** 按滚动比例同步预览区域滚动位置（0-1） */
  scrollToRatio: (ratio: number) => void;
}

export interface PostPreviewProps {
  body: string;
  title: string;
  description: string;
  /** datetime-local 格式，例如 2026-12-29T17:30 */
  pubDate: string;
  updatedDate?: string;
  tags: string[];
  draft: boolean;
  /** frontmatter 中的 heroImage 引用，例如 ./cover.png */
  heroImage?: string;
  /** hero 图片可访问地址；未上传/不存在时传 null */
  heroImageUrl?: string | null;
  /** 同目录图片表：ref → URL（或新上传图片的 data URL） */
  imageUrls: Record<string, string>;
  className?: string;
}

const PostPreview = forwardRef<PostPreviewHandle, PostPreviewProps>(
  function PostPreview(
    {
      body,
      title,
      description,
      pubDate,
      updatedDate,
      tags,
      draft,
      heroImage,
      heroImageUrl,
      imageUrls,
      className,
    },
    ref,
  ) {
    const scrollRef = useRef<HTMLDivElement>(null);
    const contentRef = useRef<HTMLDivElement>(null);
    const mermaidSequenceRef = useRef(0);

    const debouncedBody = useDebouncedValue(body, PREVIEW_DEBOUNCE_MS);
    const isUpdating = debouncedBody !== body;

    const { html, hasMermaid } = useMemo(
      () => renderMarkdownPreview(debouncedBody, { imageUrls }),
      [debouncedBody, imageUrls],
    );

    useImperativeHandle(
      ref,
      () => ({
        scrollToRatio: (ratio: number) => {
          const container = scrollRef.current;
          if (!container) {
            return;
          }
          const clamped = Math.min(1, Math.max(0, Number.isFinite(ratio) ? ratio : 0));
          const maxScroll = container.scrollHeight - container.clientHeight;
          container.scrollTop = clamped * Math.max(0, maxScroll);
        },
      }),
      [],
    );

    useEffect(() => {
      const container = contentRef.current;
      if (!container || !html) {
        return;
      }
      const blocks = Array.from(
        container.querySelectorAll<HTMLElement>(
          ".preview-mermaid:not([data-mermaid-rendered])",
        ),
      );
      if (blocks.length === 0) {
        return;
      }

      let cancelled = false;
      const sequence = mermaidSequenceRef.current + 1;
      mermaidSequenceRef.current = sequence;

      void (async () => {
        let mermaid: MermaidApi;
        try {
          mermaid = await loadMermaid();
        } catch (error) {
          if (cancelled) {
            return;
          }
          for (const block of blocks) {
            if (block.isConnected) {
              markMermaidError(block, "Mermaid 加载失败，请稍后重试", block.dataset.mermaidSource ?? "");
            }
          }
          console.error("Mermaid 加载失败：", error);
          return;
        }

        for (let index = 0; index < blocks.length; index += 1) {
          if (cancelled) {
            return;
          }
          const block = blocks[index];
          if (!block.isConnected) {
            continue;
          }
          const source = block.dataset.mermaidSource?.trim() ?? "";
          if (!source) {
            markMermaidError(block, "Mermaid 图表内容为空", "");
            continue;
          }
          try {
            const id = `content-preview-mermaid-${sequence}-${index}`;
            const { svg } = await mermaid.render(id, source);
            if (cancelled || !block.isConnected) {
              return;
            }
            block.innerHTML = svg;
            block.classList.add("preview-mermaid--rendered");
            block.dataset.mermaidRendered = "true";
          } catch (error) {
            if (cancelled || !block.isConnected) {
              return;
            }
            markMermaidError(block, "Mermaid 渲染失败，请检查语法", source);
            console.error("Mermaid 渲染失败：", error);
          }
        }
      })();

      return () => {
        cancelled = true;
      };
    }, [html, hasMermaid]);

    async function copyCode(code: string, button: HTMLButtonElement) {
      if (!button.dataset.originalLabel) {
        button.dataset.originalLabel = button.textContent?.trim() || "复制";
      }
      try {
        await navigator.clipboard.writeText(code);
        button.textContent = "已复制";
      } catch {
        button.textContent = "复制失败";
      }
      window.setTimeout(() => {
        if (button.isConnected) {
          button.textContent = button.dataset.originalLabel ?? "复制";
        }
      }, 1600);
    }

    function handleContentClick(event: MouseEvent<HTMLDivElement>) {
      const target = event.target as HTMLElement | null;
      if (!target) {
        return;
      }

      const copyButton = target.closest<HTMLButtonElement>(".code-block__copy");
      if (copyButton) {
        const code =
          copyButton.closest(".code-block")?.querySelector("pre code")?.textContent ?? "";
        void copyCode(code, copyButton);
        return;
      }

      const toggleButton = target.closest<HTMLButtonElement>(".code-block__toggle");
      if (toggleButton) {
        const codeBlock = toggleButton.closest<HTMLElement>(".code-block");
        if (!codeBlock) {
          return;
        }
        const collapsed = codeBlock.dataset.collapsed === "true";
        const nextCollapsed = !collapsed;
        codeBlock.dataset.collapsed = String(nextCollapsed);
        toggleButton.setAttribute("aria-expanded", String(!nextCollapsed));
        toggleButton.setAttribute("aria-label", nextCollapsed ? "展开代码块" : "收起代码块");
        const label = toggleButton.querySelector<HTMLElement>(".code-block__toggle-text");
        if (label) {
          label.textContent = nextCollapsed ? "展开" : "收起";
        }
        return;
      }

      const anchor = target.closest<HTMLAnchorElement>("a");
      if (anchor) {
        const href = anchor.getAttribute("href") ?? "";
        if (href.startsWith("#")) {
          return;
        }
        event.preventDefault();
        if (href) {
          window.open(href, "_blank", "noopener,noreferrer");
        }
      }
    }

    const displayTitle = title.trim() || "未命名文章";
    const displayDescription = description.trim();
    const displayUpdatedDate = updatedDate?.trim() ?? "";
    const hasBody = debouncedBody.trim().length > 0;
    const showHeroPlaceholder = Boolean(heroImage?.trim()) && !heroImageUrl;

    return (
      <div
        ref={scrollRef}
        className={cn(
          "post-preview flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto bg-background/40",
          className,
        )}
      >
        <div className="sticky top-0 z-10 flex shrink-0 items-center justify-between gap-2 border-b border-border bg-card/95 px-4 py-2 text-xs text-muted-foreground backdrop-blur">
          <span className="flex items-center gap-1.5">
            <Eye className="size-3.5" />
            实时预览
          </span>
          {isUpdating ? (
            <span className="flex items-center gap-1">
              <Loader2 className="size-3 animate-spin" />
              更新中…
            </span>
          ) : (
            <span>已同步</span>
          )}
        </div>

        <article className="mx-auto w-full max-w-none px-5 py-6 sm:px-6">
          <header className="space-y-3 border-b border-border pb-6">
            {heroImageUrl ? (
              <img
                src={heroImageUrl}
                alt={displayTitle}
                className="aspect-[2/1] w-full rounded-xl border border-border object-cover shadow-sm"
              />
            ) : null}
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <span
                className={cn(
                  "rounded-full border px-2 py-0.5 text-[11px] font-medium",
                  draft
                    ? "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400"
                    : "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
                )}
              >
                {draft ? "草稿" : "已发布"}
              </span>
              <span>{formatPreviewDateTime(pubDate)}</span>
              {displayUpdatedDate ? (
                <span>更新于 {formatPreviewDateTime(displayUpdatedDate)}</span>
              ) : null}
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
              {displayTitle}
            </h1>
            {displayDescription ? (
              <p className="text-sm leading-relaxed text-muted-foreground">
                {displayDescription}
              </p>
            ) : null}
            {showHeroPlaceholder ? (
              <p className="inline-flex rounded-md border border-dashed border-destructive/40 bg-destructive/5 px-2 py-1 font-mono text-xs text-destructive">
                Hero 图片尚未上传：{heroImage}
              </p>
            ) : null}
            {tags.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {tags.map((tag) => (
                  <span
                    key={tag}
                    className="rounded-full border border-border bg-muted/40 px-2 py-0.5 text-xs text-muted-foreground"
                  >
                    #{tag}
                  </span>
                ))}
              </div>
            ) : null}
          </header>

          {hasBody ? (
            <div
              ref={contentRef}
              className="post-preview-content prose prose-slate prose-base dark:prose-invert mt-6 max-w-none"
              onClick={handleContentClick}
              dangerouslySetInnerHTML={{ __html: html }}
            />
          ) : (
            <div
              ref={contentRef}
              className="mt-6 flex min-h-48 items-center justify-center rounded-xl border border-dashed border-border bg-muted/20 px-4 text-center text-sm text-muted-foreground"
            >
              正文为空，开始输入 Markdown 后这里会实时显示预览
            </div>
          )}
        </article>
      </div>
    );
  },
);

function markMermaidError(block: HTMLElement, message: string, source: string) {
  block.dataset.mermaidRendered = "true";
  block.classList.add("preview-mermaid--error");
  block.textContent = "";
  const paragraph = document.createElement("p");
  paragraph.textContent = message;
  block.appendChild(paragraph);
  if (source) {
    const pre = document.createElement("pre");
    const code = document.createElement("code");
    code.textContent = source;
    pre.appendChild(code);
    block.appendChild(pre);
  }
}

export default PostPreview;
