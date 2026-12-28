import { AdminApiError, getAdminApiUrl, readJsonResponse } from "../admin/http";
import { CONTENT_ADMIN_API_PREFIX } from "./constants";
import type {
  AdminPostDetail,
  AdminPostSummary,
  ContentMeta,
  SavePostInput,
  SavePostResult,
  UploadAssetInput,
  UploadAssetResult,
} from "./types";
import { encodePostPathForUrl } from "./utils/slug";

function buildHeaders(token: string, withJsonBody = false): Record<string, string> {
  const headers: Record<string, string> = {
    authorization: `Bearer ${token}`,
  };
  if (withJsonBody) {
    headers["content-type"] = "application/json";
  }
  return headers;
}

export async function fetchMeta(token: string): Promise<ContentMeta> {
  const response = await fetch(getAdminApiUrl(`${CONTENT_ADMIN_API_PREFIX}/meta`), {
    headers: buildHeaders(token),
  });
  const data = await readJsonResponse<Partial<ContentMeta>>(response);
  return {
    years: Array.isArray(data.years) ? data.years : [],
    columns: Array.isArray(data.columns) ? data.columns : [],
  };
}

export async function fetchPosts(token: string): Promise<AdminPostSummary[]> {
  const response = await fetch(getAdminApiUrl(`${CONTENT_ADMIN_API_PREFIX}/posts`), {
    headers: buildHeaders(token),
  });
  const data = await readJsonResponse<{ posts?: AdminPostSummary[] }>(response);
  return Array.isArray(data.posts) ? data.posts : [];
}

export async function fetchPost(token: string, path: string): Promise<AdminPostDetail> {
  const encodedPath = encodePostPathForUrl(path);
  const response = await fetch(
    getAdminApiUrl(`${CONTENT_ADMIN_API_PREFIX}/posts/${encodedPath}`),
    { headers: buildHeaders(token) },
  );
  const data = await readJsonResponse<AdminPostDetail>(response);
  if (!data || typeof data.path !== "string" || typeof data.body !== "string") {
    throw new AdminApiError("文章详情响应无效", 502);
  }
  return data;
}

export async function savePost(token: string, input: SavePostInput): Promise<SavePostResult> {
  const response = await fetch(getAdminApiUrl(`${CONTENT_ADMIN_API_PREFIX}/posts`), {
    method: "PUT",
    headers: buildHeaders(token, true),
    body: JSON.stringify(input),
  });
  const data = await readJsonResponse<SavePostResult>(response);
  if (!data || typeof data.path !== "string") {
    throw new AdminApiError("保存响应无效", 502);
  }
  return data;
}

export async function uploadAsset(
  token: string,
  input: UploadAssetInput,
): Promise<UploadAssetResult> {
  const response = await fetch(getAdminApiUrl(`${CONTENT_ADMIN_API_PREFIX}/assets`), {
    method: "POST",
    headers: buildHeaders(token, true),
    body: JSON.stringify(input),
  });
  const data = await readJsonResponse<UploadAssetResult>(response);
  if (!data || typeof data.ref !== "string") {
    throw new AdminApiError("上传响应无效", 502);
  }
  return data;
}
