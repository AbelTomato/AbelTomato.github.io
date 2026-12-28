const apiBase = import.meta.env.PUBLIC_COMMENT_API_URL ?? "";

interface ApiErrorResponse {
  error?: { message?: string };
}

export class AdminApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "AdminApiError";
    this.status = status;
  }
}

export function getAdminApiUrl(path: string) {
  return `${apiBase}${path}`;
}

export async function readJsonResponse<T = unknown>(response: Response): Promise<T> {
  const data = (await response.json().catch(() => ({}))) as ApiErrorResponse & T;

  if (!response.ok) {
    throw new AdminApiError(data.error?.message ?? "请求失败，请稍后重试", response.status);
  }

  return data;
}
