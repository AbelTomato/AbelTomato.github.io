import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type DragEvent,
} from "react";
import {
  Bold,
  Code,
  FileCode,
  Heading1,
  Heading2,
  Heading3,
  ImagePlus,
  Italic,
  Link,
  Sigma,
  Table,
  Workflow,
} from "lucide-react";

import { Button } from "@components/ui/button";
import { cn } from "@components/lib/utils";
import type { AdminPostImage } from "../types";
import {
  isSupportedImageFile,
  partitionImageFiles,
} from "../utils/image";
import {
  insertCodeBlock,
  insertImage,
  insertLink,
  insertMathBlock,
  insertMermaidBlock,
  insertTable,
  setHeading,
  wrapSelection,
  type MarkdownEditResult,
  type MarkdownSelection,
} from "../utils/markdown";

const IMAGE_ACCEPT = "image/png,image/jpeg,image/webp,image/gif";

function extractClipboardFiles(data: DataTransfer): File[] {
  if (data.files && data.files.length > 0) {
    return Array.from(data.files);
  }
  const files: File[] = [];
  for (const item of Array.from(data.items ?? [])) {
    if (item.kind === "file") {
      const file = item.getAsFile();
      if (file) {
        files.push(file);
      }
    }
  }
  return files;
}

export interface MarkdownEditorHandle {
  insertImage: (ref: string, alt?: string) => void;
  focus: () => void;
}

export interface MarkdownEditorProps {
  value: string;
  onChange: (next: string) => void;
  onUploadImage?: (file: File) => Promise<string | null>;
  uploading?: boolean;
  disabled?: boolean;
  images?: AdminPostImage[];
  onError?: (message: string) => void;
  /** 撑满父容器高度（双栏预览布局），textarea 内部滚动 */
  fillHeight?: boolean;
  /** 文本域滚动比例（0-1），用于驱动预览区同步滚动 */
  onScrollRatio?: (ratio: number) => void;
}

const MarkdownEditor = forwardRef<MarkdownEditorHandle, MarkdownEditorProps>(
  function MarkdownEditor(
    {
      value,
      onChange,
      onUploadImage,
      uploading = false,
      disabled = false,
      images,
      onError,
      fillHeight = false,
      onScrollRatio,
    },
    ref,
  ) {
    const textareaRef = useRef<HTMLTextAreaElement>(null);
    const inputRef = useRef<HTMLInputElement>(null);
    const pendingSelectionRef = useRef<MarkdownSelection | null>(null);
    const valueRef = useRef(value);
    const [dragging, setDragging] = useState(false);

    useEffect(() => {
      valueRef.current = value;
    }, [value]);

    useEffect(() => {
      const pending = pendingSelectionRef.current;
      const element = textareaRef.current;
      if (!pending || !element) {
        return;
      }
      pendingSelectionRef.current = null;
      element.focus();
      element.setSelectionRange(pending.start, pending.end);
    }, [value]);

    function getSelection(): MarkdownSelection {
      const element = textareaRef.current;
      if (!element) {
        const end = valueRef.current.length;
        return { start: end, end };
      }
      return { start: element.selectionStart, end: element.selectionEnd };
    }

    function applyResult(result: MarkdownEditResult) {
      valueRef.current = result.value;
      if (result.value === value) {
        const element = textareaRef.current;
        if (element) {
          element.focus();
          element.setSelectionRange(result.selection.start, result.selection.end);
        }
        return;
      }
      pendingSelectionRef.current = result.selection;
      onChange(result.value);
    }

    function insertImageRef(imageRef: string, alt?: string) {
      applyResult(insertImage(valueRef.current, getSelection(), imageRef, alt));
    }

    useImperativeHandle(ref, () => ({
      insertImage: (imageRef: string, alt?: string) => insertImageRef(imageRef, alt),
      focus: () => textareaRef.current?.focus(),
    }));

    async function uploadFiles(files: File[]) {
      if (!onUploadImage || files.length === 0) {
        return;
      }

      let workingValue = valueRef.current;
      let selection = getSelection();
      let changed = false;

      for (const file of files) {
        const imageRef = await onUploadImage(file);
        if (!imageRef) {
          continue;
        }
        const result = insertImage(workingValue, selection, imageRef);
        workingValue = result.value;
        selection = result.selection;
        changed = true;
      }

      if (changed) {
        valueRef.current = workingValue;
        pendingSelectionRef.current = selection;
        onChange(workingValue);
      }
    }

    function handleFileInputChange(event: ChangeEvent<HTMLInputElement>) {
      const files = Array.from(event.target.files ?? []);
      event.target.value = "";
      if (files.length === 0) {
        return;
      }
      const { accepted, rejected } = partitionImageFiles(files);
      if (rejected.length > 0) {
        onError?.("仅支持 PNG、JPEG、WebP、GIF 图片");
      }
      if (accepted.length > 0) {
        void uploadFiles(accepted);
      }
    }

    function handlePaste(event: ClipboardEvent<HTMLTextAreaElement>) {
      if (disabled || !onUploadImage) {
        return;
      }
      const images = extractClipboardFiles(event.clipboardData).filter(isSupportedImageFile);
      if (images.length === 0) {
        return;
      }
      event.preventDefault();
      void uploadFiles(images);
    }

    function handleDragOver(event: DragEvent<HTMLTextAreaElement>) {
      if (disabled || !onUploadImage) {
        return;
      }
      if (event.dataTransfer.types.includes("Files")) {
        event.preventDefault();
        setDragging(true);
      }
    }

    function handleDrop(event: DragEvent<HTMLTextAreaElement>) {
      event.preventDefault();
      setDragging(false);
      if (disabled || !onUploadImage) {
        return;
      }
      const files = Array.from(event.dataTransfer.files);
      if (files.length === 0) {
        return;
      }
      const { accepted, rejected } = partitionImageFiles(files);
      if (rejected.length > 0) {
        onError?.("仅支持 PNG、JPEG、WebP、GIF 图片");
      }
      if (accepted.length > 0) {
        void uploadFiles(accepted);
      }
    }

    const toolbarDisabled = disabled || uploading;

    return (
      <div
        className={cn(
          "flex flex-col gap-3",
          fillHeight && "min-h-0 flex-1",
        )}
      >
        <div
          className="flex shrink-0 flex-wrap items-center gap-1.5"
          aria-label="Markdown 工具栏"
        >
          <div className="flex items-center gap-0.5 rounded-lg border bg-muted/30 p-0.5">
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              title="一级标题"
              aria-label="一级标题"
              onClick={() =>
                applyResult(setHeading(valueRef.current, getSelection(), 1))
              }
              disabled={disabled}
            >
              <Heading1 />
            </Button>
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              title="二级标题"
              aria-label="二级标题"
              onClick={() =>
                applyResult(setHeading(valueRef.current, getSelection(), 2))
              }
              disabled={disabled}
            >
              <Heading2 />
            </Button>
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              title="三级标题"
              aria-label="三级标题"
              onClick={() =>
                applyResult(setHeading(valueRef.current, getSelection(), 3))
              }
              disabled={disabled}
            >
              <Heading3 />
            </Button>
          </div>

          <span className="mx-0.5 h-5 w-px bg-border" aria-hidden="true" />

          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            title="加粗"
            aria-label="加粗"
            onClick={() =>
              applyResult(
                wrapSelection(valueRef.current, getSelection(), "**", "**", "加粗文本"),
              )
            }
            disabled={disabled}
          >
            <Bold />
          </Button>
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            title="斜体"
            aria-label="斜体"
            onClick={() =>
              applyResult(
                wrapSelection(valueRef.current, getSelection(), "*", "*", "斜体文本"),
              )
            }
            disabled={disabled}
          >
            <Italic />
          </Button>
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            title="链接"
            aria-label="链接"
            onClick={() => applyResult(insertLink(valueRef.current, getSelection()))}
            disabled={disabled}
          >
            <Link />
          </Button>
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            title="行内代码"
            aria-label="行内代码"
            onClick={() =>
              applyResult(
                wrapSelection(valueRef.current, getSelection(), "`", "`", "code"),
              )
            }
            disabled={disabled}
          >
            <Code />
          </Button>

          <span className="mx-0.5 h-5 w-px bg-border" aria-hidden="true" />

          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            title="代码块"
            aria-label="代码块"
            onClick={() =>
              applyResult(insertCodeBlock(valueRef.current, getSelection()))
            }
            disabled={disabled}
          >
            <FileCode />
          </Button>
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            title="公式块"
            aria-label="公式块"
            onClick={() =>
              applyResult(insertMathBlock(valueRef.current, getSelection()))
            }
            disabled={disabled}
          >
            <Sigma />
          </Button>
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            title="Mermaid 图表块"
            aria-label="Mermaid 图表块"
            onClick={() =>
              applyResult(insertMermaidBlock(valueRef.current, getSelection()))
            }
            disabled={disabled}
          >
            <Workflow />
          </Button>
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            title="表格"
            aria-label="表格"
            onClick={() =>
              applyResult(insertTable(valueRef.current, getSelection()))
            }
            disabled={disabled}
          >
            <Table />
          </Button>

          <span className="mx-0.5 h-5 w-px bg-border" aria-hidden="true" />

          <Button
            type="button"
            size="sm"
            variant="outline"
            title="插入图片"
            aria-label="插入图片"
            onClick={() => inputRef.current?.click()}
            disabled={toolbarDisabled || !onUploadImage}
          >
            <ImagePlus />
            {uploading ? "上传中..." : "插入图片"}
          </Button>
          {uploading ? (
            <span className="text-xs text-muted-foreground">图片压缩并上传中...</span>
          ) : null}
        </div>

        <textarea
          ref={textareaRef}
          value={value}
          onChange={(event) => {
            valueRef.current = event.target.value;
            onChange(event.target.value);
          }}
          onPaste={handlePaste}
          onDragOver={handleDragOver}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
          onScroll={(event) => {
            if (!onScrollRatio) {
              return;
            }
            const element = event.currentTarget;
            const maxScroll = element.scrollHeight - element.clientHeight;
            onScrollRatio(maxScroll > 0 ? element.scrollTop / maxScroll : 0);
          }}
          disabled={disabled || uploading}
          spellCheck={false}
          rows={18}
          placeholder="在这里编写 Markdown 正文，可直接粘贴或拖拽图片上传..."
          className={cn(
            "w-full rounded-lg border border-input bg-background px-3 py-2 font-mono text-sm leading-6 outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-input/30",
            fillHeight
              ? "min-h-[420px] flex-1 resize-none lg:min-h-0"
              : "min-h-[420px] resize-y",
            dragging && "border-primary ring-3 ring-primary/20",
          )}
        />

        {images && images.length > 0 ? (
          <div
            className={cn(
              "shrink-0 space-y-2",
              fillHeight && "max-h-36 overflow-y-auto pr-1",
            )}
          >
            <p className="text-xs text-muted-foreground">
              同目录图片（点击缩略图插入正文）
            </p>
            <div className="flex flex-wrap gap-2">
              {images.map((image) => (
                <button
                  key={image.ref}
                  type="button"
                  title={image.filename}
                  aria-label={`插入图片 ${image.filename}`}
                  onClick={() => insertImageRef(image.ref)}
                  disabled={disabled || uploading}
                  className="overflow-hidden rounded-md border bg-muted/30 transition-colors hover:border-ring focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <img
                    src={image.url}
                    alt={image.filename}
                    loading="lazy"
                    className="h-16 w-16 object-cover"
                  />
                </button>
              ))}
            </div>
          </div>
        ) : null}

        <input
          ref={inputRef}
          type="file"
          accept={IMAGE_ACCEPT}
          multiple
          className="hidden"
          disabled={toolbarDisabled || !onUploadImage}
          onChange={handleFileInputChange}
        />
      </div>
    );
  },
);

export default MarkdownEditor;
