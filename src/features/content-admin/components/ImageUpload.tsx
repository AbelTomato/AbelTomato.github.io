import {
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { Upload } from "lucide-react";

import { Button } from "@components/ui/button";
import { cn } from "@components/lib/utils";
import { isSupportedImageFile, partitionImageFiles } from "../utils/image";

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

export interface ImageUploadProps {
  onFiles: (files: File[]) => void | Promise<void>;
  uploading?: boolean;
  disabled?: boolean;
  label?: string;
  hint?: string;
  variant?: "default" | "outline" | "ghost" | "secondary";
  size?: "default" | "sm";
  /** 为 true 时渲染为可点击/拖拽/粘贴的上传区域，children 显示在区域内（如预览图） */
  dropZone?: boolean;
  className?: string;
  onError?: (message: string) => void;
  children?: ReactNode;
}

export default function ImageUpload({
  onFiles,
  uploading = false,
  disabled = false,
  label,
  hint,
  variant = "outline",
  size = "sm",
  dropZone = false,
  className,
  onError,
  children,
}: ImageUploadProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const blocked = disabled || uploading;

  function openPicker() {
    if (blocked) {
      return;
    }
    inputRef.current?.click();
  }

  function handleFileList(fileList: FileList | File[] | null | undefined) {
    if (!fileList) {
      return;
    }
    const files = Array.from(fileList);
    if (files.length === 0) {
      return;
    }
    const { accepted, rejected } = partitionImageFiles(files);
    if (rejected.length > 0) {
      onError?.("仅支持 PNG、JPEG、WebP、GIF 图片");
    }
    if (accepted.length > 0) {
      void onFiles(accepted);
    }
  }

  function handleInputChange(event: ChangeEvent<HTMLInputElement>) {
    handleFileList(event.target.files);
    event.target.value = "";
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    if (blocked) {
      return;
    }
    handleFileList(event.dataTransfer.files);
  }

  function handleDragOver(event: DragEvent<HTMLDivElement>) {
    if (blocked) {
      return;
    }
    event.preventDefault();
    setDragging(true);
  }

  function handlePaste(event: ClipboardEvent<HTMLDivElement>) {
    if (blocked) {
      return;
    }
    const images = extractClipboardFiles(event.clipboardData).filter(isSupportedImageFile);
    if (images.length > 0) {
      event.preventDefault();
      handleFileList(images);
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (blocked) {
      return;
    }
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      openPicker();
    }
  }

  const input = (
    <input
      ref={inputRef}
      type="file"
      accept={IMAGE_ACCEPT}
      multiple
      className="hidden"
      disabled={blocked}
      onChange={handleInputChange}
      onClick={(event) => event.stopPropagation()}
    />
  );

  if (dropZone) {
    return (
      <div
        role="button"
        tabIndex={blocked ? -1 : 0}
        aria-disabled={blocked}
        onClick={openPicker}
        onKeyDown={handleKeyDown}
        onDragOver={handleDragOver}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        onPaste={handlePaste}
        className={cn(
          "flex cursor-pointer flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-input bg-muted/20 p-4 text-center outline-none transition-colors hover:border-ring/60 hover:bg-muted/40 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50",
          dragging && "border-primary bg-primary/5",
          blocked && "pointer-events-none opacity-60",
          className,
        )}
      >
        {children}
        <div className="space-y-1">
          <p className="inline-flex items-center gap-1.5 text-sm font-medium text-foreground">
            <Upload className="size-4" />
            {uploading ? "图片上传中..." : label ?? "点击选择图片"}
          </p>
          <p className="text-xs text-muted-foreground">
            {hint ?? "支持点击选择、拖拽或粘贴 PNG / JPEG / WebP / GIF"}
          </p>
        </div>
        {input}
      </div>
    );
  }

  return (
    <div className={cn("inline-flex", className)}>
      <Button
        type="button"
        variant={variant}
        size={size}
        onClick={openPicker}
        disabled={blocked}
      >
        <Upload />
        {uploading ? "上传中..." : label ?? "选择图片"}
      </Button>
      {input}
    </div>
  );
}
