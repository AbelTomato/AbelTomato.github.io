import { useEffect, useMemo, useRef, useState } from "react";
import toast from "react-hot-toast";
import { ArrowLeft, Pencil, RefreshCw, Save, Send, X } from "lucide-react";

import { Button } from "@components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@components/ui/card";
import { Input } from "@components/ui/input";
import { SpinnerLoader } from "@components/ui/SpinnerLoader";
import { isAdminAuthError } from "../../admin/auth";
import { AdminApiError } from "../../admin/http";
import { fetchPost, savePost, uploadAsset } from "../api";
import type {
  AdminPostDetail,
  AdminPostImage,
  ContentMeta,
  SavePostInput,
} from "../types";
import {
  createEmptyFormValues,
  formValuesToFrontmatter,
  getYearFromPubDate,
  parseTags,
  postToFormValues,
  validateFrontmatterForm,
  type PostFormValues,
} from "../utils/frontmatter";
import { prepareImageForUpload } from "../utils/image";
import {
  buildPostPath,
  isValidYear,
  suggestSlugFromTitle,
  validateSlug,
} from "../utils/slug";
import FrontmatterForm from "./FrontmatterForm";
import MarkdownEditor, { type MarkdownEditorHandle } from "./MarkdownEditor";
import PostPreview, { type PostPreviewHandle } from "./PostPreview";

export interface PostEditorProps {
  token: string;
  /** 编辑已有文章时传入路径；新建文章时省略 */
  postPath?: string;
  meta: ContentMeta | null;
  onBack: () => void;
  onSaved?: () => void;
  onAuthError: () => void;
}

export default function PostEditor({
  token,
  postPath,
  meta,
  onBack,
  onSaved,
  onAuthError,
}: PostEditorProps) {
  const [currentPath, setCurrentPath] = useState<string | undefined>(postPath);
  const [baseSha, setBaseSha] = useState<string | undefined>(undefined);
  const [editYear, setEditYear] = useState("");
  const [slug, setSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const [formValues, setFormValues] = useState<PostFormValues>(() =>
    createEmptyFormValues(),
  );
  const [body, setBody] = useState("");
  const [images, setImages] = useState<AdminPostImage[]>([]);
  const [imageUrls, setImageUrls] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(Boolean(postPath));
  const [loadError, setLoadError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [error, setError] = useState("");
  const [issues, setIssues] = useState<string[]>([]);
  const [notice, setNotice] = useState("");
  const [conflict, setConflict] = useState(false);
  const [savingMode, setSavingMode] = useState<"draft" | "publish" | null>(null);
  const [uploadingCount, setUploadingCount] = useState(0);
  const [syncScroll, setSyncScroll] = useState(true);
  const editorRef = useRef<MarkdownEditorHandle>(null);
  const previewRef = useRef<PostPreviewHandle>(null);
  const alertRef = useRef<HTMLDivElement>(null);

  function reportError(message: string) {
    setError(message);
    toast.error(message, { duration: 6000 });
  }

  useEffect(() => {
    if ((error || issues.length > 0) && alertRef.current) {
      alertRef.current.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [error, issues]);

  const isNew = !currentPath;
  const saving = savingMode !== null;
  const uploading = uploadingCount > 0;
  const busy = saving || uploading;

  useEffect(() => {
    if (!postPath) {
      return;
    }

    let cancelled = false;
    setLoading(true);
    setLoadError("");
    setError("");
    setIssues([]);
    setNotice("");
    setConflict(false);

    fetchPost(token, postPath)
      .then((detail: AdminPostDetail) => {
        if (cancelled) {
          return;
        }
        setCurrentPath(detail.path);
        setBaseSha(detail.sha);
        setEditYear(detail.year);
        setSlug(detail.slug);
        setSlugTouched(true);
        setFormValues(postToFormValues(detail.frontmatter));
        setBody(detail.body);
        setImages(detail.images);
        const urls: Record<string, string> = {};
        for (const image of detail.images) {
          urls[image.ref] = image.url;
        }
        setImageUrls(urls);
      })
      .catch((caught) => {
        if (cancelled) {
          return;
        }
        if (isAdminAuthError(caught)) {
          onAuthError();
          return;
        }
        setLoadError(caught instanceof Error ? caught.message : "文章加载失败");
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [token, postPath, reloadKey]);

  const year = isNew
    ? getYearFromPubDate(formValues.pubDate)
    : editYear || getYearFromPubDate(formValues.pubDate);
  const slugValidation = validateSlug(slug);
  const showSlugError = slug.length > 0 || slugTouched;
  const displaySlug = slugValidation.ok
    ? slugValidation.slug
    : slugValidation.suggested || slug || "<slug>";
  const heroPreviewUrl = formValues.heroImage
    ? imageUrls[formValues.heroImage] ?? null
    : null;
  const previewTags = useMemo(
    () => parseTags(formValues.tagsInput),
    [formValues.tagsInput],
  );

  function updateFormValues(patch: Partial<PostFormValues>) {
    setFormValues((prev) => ({ ...prev, ...patch }));
    if (isNew && !slugTouched && patch.title !== undefined) {
      setSlug(suggestSlugFromTitle(patch.title));
    }
  }

  function getUploadPath(): string | null {
    if (currentPath) {
      return currentPath;
    }
    const validation = validateSlug(slug);
    if (!validation.ok) {
      return null;
    }
    return buildPostPath(year, validation.slug);
  }

  async function uploadImage(file: File): Promise<string | null> {
    const targetPath = getUploadPath();
    if (!targetPath) {
      reportError("请先填写合法的 slug 再上传图片");
      setIssues([]);
      return null;
    }

    setError("");
    setUploadingCount((count) => count + 1);
    try {
      const prepared = await prepareImageForUpload(file);
      const result = await uploadAsset(token, {
        path: targetPath,
        filename: prepared.filename,
        contentType: prepared.contentType,
        dataBase64: prepared.dataBase64,
      });
      const previewUrl = `data:${prepared.contentType};base64,${prepared.dataBase64}`;
      setImageUrls((prev) => ({ ...prev, [result.ref]: previewUrl }));
      setImages((prev) =>
        prev.some((image) => image.ref === result.ref)
          ? prev
          : [
              ...prev,
              {
                filename: result.filename,
                ref: result.ref,
                path: result.path,
                url: previewUrl,
              },
            ],
      );
      return result.ref;
    } catch (caught) {
      if (isAdminAuthError(caught)) {
        onAuthError();
        return null;
      }
      reportError(
        caught instanceof Error ? caught.message : "图片上传失败，请稍后重试",
      );
      return null;
    } finally {
      setUploadingCount((count) => Math.max(0, count - 1));
    }
  }

  async function handleSave(mode: "draft" | "publish") {
    if (savingMode) {
      return;
    }
    setError("");
    setIssues([]);
    setNotice("");
    setConflict(false);

    const validationIssues: string[] = [];
    const currentSlugValidation = validateSlug(slug);
    if (isNew) {
      if (!currentSlugValidation.ok) {
        validationIssues.push(currentSlugValidation.message ?? "slug 不合法");
      }
      if (!isValidYear(year)) {
        validationIssues.push("年份必须是四位数字，例如 2026");
      }
    }
    validationIssues.push(
      ...validateFrontmatterForm(formValues, { columns: meta?.columns }),
    );

    const heroImage = formValues.heroImage.trim();
    if (heroImage && !images.some((image) => image.ref === heroImage)) {
      validationIssues.push(`heroImage 引用的图片不存在，请先上传：${heroImage}`);
    }

    if (validationIssues.length > 0) {
      setIssues(validationIssues);
      toast.error(validationIssues[0] ?? "请先修正表单中的问题", {
        duration: 6000,
      });
      return;
    }

    const draft = mode === "draft";
    const frontmatter = {
      ...formValuesToFrontmatter({ ...formValues, draft }),
      draft,
    };
    const payload: SavePostInput = {
      slug: isNew ? currentSlugValidation.slug : slug,
      year,
      frontmatter,
      body,
      ...(currentPath ? { path: currentPath, baseSha } : {}),
    };

    setSavingMode(mode);
    try {
      const result = await savePost(token, payload);
      setCurrentPath(result.path);
      setBaseSha(result.sha);
      setEditYear(result.year);
      setSlug(result.slug);
      setSlugTouched(true);
      setFormValues((prev) => ({ ...prev, draft }));
      setNotice(draft ? "草稿已保存" : "已提交，等待自动构建");
      toast.success(draft ? "草稿已保存" : "已提交，等待自动构建");
      onSaved?.();
    } catch (caught) {
      if (isAdminAuthError(caught)) {
        onAuthError();
        return;
      }
      if (caught instanceof AdminApiError && caught.status === 409) {
        setConflict(true);
        reportError(
          currentPath
            ? `${caught.message}（文章可能已被外部更新，请重新加载后再保存）`
            : `${caught.message}（目标文章可能已存在，请返回列表刷新后重试）`,
        );
      } else {
        reportError(
          caught instanceof Error ? caught.message : "保存失败，请稍后重试",
        );
      }
    } finally {
      setSavingMode(null);
    }
  }

  function handleReload() {
    if (!currentPath) {
      return;
    }
    setReloadKey((key) => key + 1);
  }

  if (loading) {
    return <SpinnerLoader label="正在加载文章..." />;
  }

  if (loadError) {
    return (
      <Card className="mx-auto max-w-xl">
        <CardHeader>
          <CardTitle>文章加载失败</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm text-destructive">{loadError}</p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="outline" onClick={onBack}>
              <ArrowLeft />
              返回列表
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => setReloadKey((key) => key + 1)}
            >
              <RefreshCw />
              重试
            </Button>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onBack}
            disabled={saving}
          >
            <ArrowLeft />
            返回列表
          </Button>
          <h2 className="text-lg font-semibold">
            {isNew ? "新建文章" : "编辑文章"}
          </h2>
        </div>
        {currentPath ? (
          <span className="break-all font-mono text-xs text-muted-foreground">
            {currentPath}
          </span>
        ) : null}
      </div>

      {notice ? (
        <div
          role="status"
          className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-3 text-sm text-emerald-700 dark:text-emerald-400"
        >
          {notice}
        </div>
      ) : null}

      <div ref={alertRef} className="space-y-3">
        {error ? (
          <div
            role="alert"
            className="space-y-3 rounded-xl border border-destructive/20 bg-destructive/5 p-4 text-sm text-destructive"
          >
            <p>{error}</p>
            {conflict && currentPath ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={handleReload}
                disabled={saving}
              >
                <RefreshCw />
                重新加载文章
              </Button>
            ) : null}
          </div>
        ) : null}

        {issues.length > 0 ? (
          <div
            role="alert"
            className="rounded-xl border border-destructive/20 bg-destructive/5 p-4 text-sm text-destructive"
          >
            <p className="font-medium">请先修正以下问题：</p>
            <ul className="mt-2 list-disc space-y-1 pl-5">
              {issues.map((issue, index) => (
                <li key={`${issue}-${index}`}>{issue}</li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>

      <div className="mx-auto max-w-4xl space-y-5">
        <Card>
          <CardHeader>
            <CardTitle>文章路径</CardTitle>
          <CardDescription>
            {isNew
              ? "新建文章目录为 src/content/blog/<年份>/<slug>/index.md"
              : "已有文章的年份与 slug 暂不支持修改"}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {isNew ? (
            <div className="grid gap-4 sm:grid-cols-[1fr_auto]">
              <label className="grid gap-1.5 text-sm font-medium">
                <span>
                  slug <span className="text-destructive">*</span>
                </span>
                <Input
                  value={slug}
                  onChange={(event) => {
                    setSlug(event.target.value);
                    setSlugTouched(true);
                  }}
                  placeholder="默认取标题，可手动修改"
                  disabled={saving}
                  className="h-9 px-3 font-mono text-sm"
                />
                {showSlugError && slugValidation.message ? (
                  <span className="text-xs font-normal text-destructive">
                    {slugValidation.message}
                  </span>
                ) : (
                  <span className="text-xs font-normal text-muted-foreground">
                    会清理非法字符 / \ : * ? &quot; &lt; &gt; | 与首尾空白、点号，长度不超过 80
                  </span>
                )}
              </label>
              <label className="grid gap-1.5 text-sm font-medium">
                <span>年份</span>
                <Input
                  value={year}
                  readOnly
                  disabled
                  className="h-9 w-24 px-3 font-mono text-sm"
                />
                <span className="text-xs font-normal text-muted-foreground">
                  由发布时间决定
                </span>
              </label>
            </div>
          ) : (
            <div className="grid gap-2 text-sm sm:grid-cols-3">
              <div>
                <span className="text-muted-foreground">年份：</span>
                <span className="font-mono">{year}</span>
              </div>
              <div>
                <span className="text-muted-foreground">slug：</span>
                <span className="break-all font-mono">{slug}</span>
              </div>
              <div>
                <span className="text-muted-foreground">格式：</span>
                <span className="font-mono">
                  {currentPath?.endsWith(".mdx") ? "mdx" : "md"}
                </span>
              </div>
            </div>
          )}

          {isNew &&
          slugValidation.suggested &&
          slugValidation.suggested !== slug ? (
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <span>
                建议 slug：
                <code className="rounded bg-muted px-1.5 py-0.5 font-mono">
                  {slugValidation.suggested}
                </code>
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  setSlug(slugValidation.suggested ?? "");
                  setSlugTouched(true);
                }}
                disabled={saving}
              >
                使用建议
              </Button>
            </div>
          ) : null}

          <p className="break-all rounded-lg bg-muted/50 px-3 py-2 font-mono text-xs text-muted-foreground">
            保存路径：{currentPath ?? buildPostPath(year, displaySlug)}
          </p>
        </CardContent>
      </Card>

        <FrontmatterForm
          values={formValues}
          onChange={updateFormValues}
          columns={meta?.columns ?? []}
          heroPreviewUrl={heroPreviewUrl}
          heroUploading={uploading}
          onUploadHero={uploadImage}
          onRemoveHero={() => updateFormValues({ heroImage: "" })}
          onError={reportError}
          disabled={saving}
        />
      </div>

      <Card className="overflow-hidden">
        <CardHeader className="border-b border-border">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle>正文</CardTitle>
              <CardDescription>
                左侧编辑 Markdown，右侧实时预览；支持粘贴、拖拽或点击「插入图片」上传并自动插入 ./文件名
              </CardDescription>
            </div>
            <label className="flex cursor-pointer items-center gap-1.5 text-xs text-muted-foreground">
              <input
                type="checkbox"
                checked={syncScroll}
                onChange={(event) => setSyncScroll(event.target.checked)}
                disabled={saving}
                className="size-3.5 accent-primary"
              />
              同步滚动
            </label>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          <div className="grid divide-y divide-border lg:h-[calc(100vh-11rem)] lg:min-h-[560px] lg:grid-cols-2 lg:divide-x lg:divide-y-0">
            <div className="flex min-w-0 flex-col lg:h-full lg:min-h-0">
              <div className="flex shrink-0 items-center justify-between border-b border-border px-4 py-2 text-xs text-muted-foreground">
                <span className="flex items-center gap-1.5">
                  <Pencil className="size-3.5" />
                  Markdown 编辑
                </span>
                <span>{body.length} 字符</span>
              </div>
              <div className="flex min-h-0 flex-1 flex-col p-4">
                <MarkdownEditor
                  ref={editorRef}
                  value={body}
                  onChange={setBody}
                  onUploadImage={uploadImage}
                  uploading={uploading}
                  disabled={saving}
                  images={images}
                  onError={reportError}
                  fillHeight
                  onScrollRatio={
                    syncScroll
                      ? (ratio) => previewRef.current?.scrollToRatio(ratio)
                      : undefined
                  }
                />
              </div>
            </div>
            <div className="flex max-h-[70vh] min-w-0 flex-col overflow-hidden lg:max-h-none lg:h-full lg:min-h-0">
              <PostPreview
                ref={previewRef}
                body={body}
                title={formValues.title}
                description={formValues.description}
                pubDate={formValues.pubDate}
                updatedDate={formValues.updatedDate}
                tags={previewTags}
                draft={formValues.draft}
                heroImage={formValues.heroImage}
                heroImageUrl={heroPreviewUrl}
                imageUrls={imageUrls}
              />
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onBack} disabled={saving}>
          <X />
          取消
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={() => void handleSave("draft")}
          disabled={busy}
        >
          <Save />
          {savingMode === "draft" ? "保存中..." : "保存草稿"}
        </Button>
        <Button
          type="button"
          onClick={() => void handleSave("publish")}
          disabled={busy}
        >
          <Send />
          {savingMode === "publish" ? "提交中..." : "发布"}
        </Button>
      </div>
    </div>
  );
}
