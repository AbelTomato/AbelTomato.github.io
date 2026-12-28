import { Plus, Trash2 } from "lucide-react";

import { Button } from "@components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@components/ui/card";
import { Input } from "@components/ui/input";
import type { ContentColumn } from "../types";
import { parseTags, type PostFormValues } from "../utils/frontmatter";
import ImageUpload from "./ImageUpload";

const inputClass =
  "h-9 rounded-lg border border-input bg-background px-3 text-sm outline-none transition-colors focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-input/30";
const textareaClass =
  "min-h-24 w-full resize-y rounded-lg border border-input bg-background px-3 py-2 text-sm leading-6 outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-input/30";
const selectClass =
  "h-9 w-full rounded-lg border border-input bg-background px-3 text-sm outline-none transition-colors focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-input/30";
const labelClass = "grid gap-1.5 text-sm font-medium";

export interface FrontmatterFormProps {
  values: PostFormValues;
  onChange: (patch: Partial<PostFormValues>) => void;
  columns: ContentColumn[];
  heroPreviewUrl?: string | null;
  heroUploading?: boolean;
  onUploadHero: (file: File) => Promise<string | null>;
  onRemoveHero: () => void;
  onError?: (message: string) => void;
  disabled?: boolean;
}

export default function FrontmatterForm({
  values,
  onChange,
  columns,
  heroPreviewUrl,
  heroUploading = false,
  onUploadHero,
  onRemoveHero,
  onError,
  disabled = false,
}: FrontmatterFormProps) {
  const parsedTags = parseTags(values.tagsInput);

  async function handleHeroFiles(files: File[]) {
    const file = files[0];
    if (!file) {
      return;
    }
    const ref = await onUploadHero(file);
    if (ref) {
      onChange({ heroImage: ref });
    }
  }

  function updateChangelog(index: number, patch: { date?: string; note?: string }) {
    onChange({
      changelog: values.changelog.map((entry, entryIndex) =>
        entryIndex === index ? { ...entry, ...patch } : entry,
      ),
    });
  }

  function addChangelog() {
    onChange({ changelog: [...values.changelog, { date: "", note: "" }] });
  }

  function removeChangelog(index: number) {
    onChange({
      changelog: values.changelog.filter((_, entryIndex) => entryIndex !== index),
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>文章信息</CardTitle>
        <CardDescription>对应文章 frontmatter 字段，最终以服务端校验为准</CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <label className={labelClass}>
          <span>
            标题 <span className="text-destructive">*</span>
          </span>
          <Input
            value={values.title}
            onChange={(event) => onChange({ title: event.target.value })}
            placeholder="文章标题"
            maxLength={200}
            disabled={disabled}
            className="h-9 px-3 text-sm"
          />
        </label>

        <label className={labelClass}>
          <span>
            摘要 <span className="text-destructive">*</span>
          </span>
          <textarea
            value={values.description}
            onChange={(event) => onChange({ description: event.target.value })}
            placeholder="用于列表与 SEO 的文章摘要"
            rows={3}
            maxLength={1000}
            disabled={disabled}
            className={textareaClass}
          />
        </label>

        <div className="grid gap-4 sm:grid-cols-2">
          <label className={labelClass}>
            <span>
              发布时间 <span className="text-destructive">*</span>
            </span>
            <Input
              type="datetime-local"
              value={values.pubDate}
              onChange={(event) => onChange({ pubDate: event.target.value })}
              disabled={disabled}
              className="h-9 px-3 text-sm"
            />
            <span className="text-xs font-normal text-muted-foreground">
              按上海时间（UTC+8）保存
            </span>
          </label>

          <label className={labelClass}>
            <span>更新时间</span>
            <Input
              type="date"
              value={values.updatedDate}
              onChange={(event) => onChange({ updatedDate: event.target.value })}
              disabled={disabled}
              className="h-9 px-3 text-sm"
            />
            <span className="text-xs font-normal text-muted-foreground">
              可选，已有更新时间不会自动改写，可手动调整
            </span>
          </label>
        </div>

        <div className={labelClass}>
          <label htmlFor="content-admin-tags">标签</label>
          <Input
            id="content-admin-tags"
            value={values.tagsInput}
            onChange={(event) => onChange({ tagsInput: event.target.value })}
            placeholder="用逗号或换行分隔，例如：前端, Astro"
            disabled={disabled}
            className="h-9 px-3 text-sm"
          />
          {parsedTags.length > 0 ? (
            <div className="flex flex-wrap gap-1.5 pt-0.5">
              {parsedTags.map((tag) => (
                <span
                  key={tag}
                  className="rounded-md bg-muted px-1.5 py-0.5 text-xs font-normal text-foreground/80"
                >
                  #{tag}
                </span>
              ))}
            </div>
          ) : null}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <label className={labelClass}>
            <span>专栏</span>
            <select
              value={values.columnSlug}
              onChange={(event) => {
                const nextSlug = event.target.value;
                onChange({
                  columnSlug: nextSlug,
                  ...(nextSlug ? {} : { columnOrder: "" }),
                });
              }}
              disabled={disabled}
              className={selectClass}
            >
              <option value="">不归入专栏</option>
              {columns.map((column) => (
                <option key={column.slug} value={column.slug}>
                  {column.title}
                </option>
              ))}
            </select>
            {columns.length === 0 ? (
              <span className="text-xs font-normal text-muted-foreground">
                暂未加载到专栏列表
              </span>
            ) : null}
          </label>

          <label className={labelClass}>
            <span>专栏顺序</span>
            <Input
              type="number"
              min={1}
              step={1}
              value={values.columnOrder}
              onChange={(event) => onChange({ columnOrder: event.target.value })}
              placeholder="正整数，同专栏内不重复"
              disabled={disabled || !values.columnSlug}
              className="h-9 px-3 text-sm"
            />
            <span className="text-xs font-normal text-muted-foreground">
              选择专栏后填写，同专栏内顺序不能重复
            </span>
          </label>
        </div>

        <div className="space-y-2">
          <div className="text-sm font-medium">Hero 图片</div>
          <ImageUpload
            dropZone
            onFiles={handleHeroFiles}
            uploading={heroUploading}
            disabled={disabled}
            label={values.heroImage ? "更换 hero 图片" : "上传 hero 图片"}
            hint="点击选择、拖拽或粘贴图片；上传后自动填入 heroImage 字段"
            onError={onError}
          >
            {heroPreviewUrl ? (
              <img
                src={heroPreviewUrl}
                alt="hero 图片预览"
                className="max-h-48 w-full rounded-lg border object-cover"
              />
            ) : null}
            <p className="break-all font-mono text-xs text-muted-foreground">
              {values.heroImage || "暂无 hero 图片"}
            </p>
          </ImageUpload>
          {values.heroImage ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={onRemoveHero}
              disabled={disabled || heroUploading}
            >
              <Trash2 />
              移除 hero 图片
            </Button>
          ) : null}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <label className={labelClass}>
            <span>作者</span>
            <Input
              value={values.author}
              onChange={(event) => onChange({ author: event.target.value })}
              placeholder="AbelTomato"
              maxLength={64}
              disabled={disabled}
              className="h-9 px-3 text-sm"
            />
          </label>

          <div className="flex flex-col justify-end gap-2 pb-1 text-sm">
            <label className="flex items-center gap-2 font-medium">
              <input
                type="checkbox"
                checked={values.draft}
                onChange={(event) => onChange({ draft: event.target.checked })}
                disabled={disabled}
                className="size-4 accent-primary"
              />
              草稿（不发布到站点）
            </label>
            <label className="flex items-center gap-2 font-medium">
              <input
                type="checkbox"
                checked={values.comments}
                onChange={(event) => onChange({ comments: event.target.checked })}
                disabled={disabled}
                className="size-4 accent-primary"
              />
              允许评论
            </label>
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-medium">
              更新记录（可选{values.changelog.length > 0 ? `，${values.changelog.length} 条` : ""}）
            </span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={addChangelog}
              disabled={disabled}
            >
              <Plus />
              添加更新记录
            </Button>
          </div>
          {values.changelog.length === 0 ? (
            <p className="text-xs text-muted-foreground">暂无更新记录</p>
          ) : (
            <div className="space-y-2">
              {values.changelog.map((entry, index) => (
                <div
                  key={index}
                  className="flex flex-col gap-2 sm:flex-row sm:items-center"
                >
                  <Input
                    type="date"
                    value={entry.date}
                    onChange={(event) =>
                      updateChangelog(index, { date: event.target.value })
                    }
                    disabled={disabled}
                    aria-label={`第 ${index + 1} 条更新记录日期`}
                    className="h-9 px-3 text-sm sm:w-44"
                  />
                  <Input
                    value={entry.note}
                    onChange={(event) =>
                      updateChangelog(index, { note: event.target.value })
                    }
                    placeholder="更新说明"
                    maxLength={500}
                    disabled={disabled}
                    aria-label={`第 ${index + 1} 条更新记录说明`}
                    className="h-9 flex-1 px-3 text-sm"
                  />
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="ghost"
                    onClick={() => removeChangelog(index)}
                    disabled={disabled}
                    aria-label={`删除第 ${index + 1} 条更新记录`}
                  >
                    <Trash2 />
                  </Button>
                </div>
              ))}
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
