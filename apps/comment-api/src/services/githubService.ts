export type GithubErrorKind =
  | "unauthorized"
  | "forbidden"
  | "not_found"
  | "rate_limited"
  | "conflict"
  | "validation_failed"
  | "unavailable";

export class GithubError extends Error {
  readonly kind: GithubErrorKind;
  readonly status?: number;
  readonly operation: string;

  constructor(
    kind: GithubErrorKind,
    message: string,
    options: { operation: string; status?: number },
  ) {
    super(message);
    this.name = "GithubError";
    this.kind = kind;
    this.operation = options.operation;
    this.status = options.status;
  }
}

export interface GithubTreeEntry {
  path: string;
  type: "blob" | "tree" | "commit";
  sha: string;
  size?: number;
}

export interface GithubFile {
  path: string;
  sha: string;
  size: number;
  text: string;
}

export interface GithubFileChange {
  path: string;
  /** UTF-8 text or raw binary content */
  content: string | Uint8Array;
}

export interface CommitChangesInput {
  message: string;
  changes: GithubFileChange[];
  /**
   * path -> expected current blob sha；null 表示文件必须不存在。
   * 不一致时抛出 kind="conflict" 且不产生提交。
   */
  expectedShas?: Record<string, string | null>;
}

export interface GithubCommitResult {
  commitSha: string;
  treeSha: string;
  files: Array<{ path: string; blobSha: string }>;
}

export interface GithubService {
  getTree(ref?: string): Promise<GithubTreeEntry[]>;
  getFile(path: string, ref?: string): Promise<GithubFile | null>;
  /**
   * 批量读取 blob 文本（GraphQL 单请求，按批分块）。
   * 返回 sha -> 文本；blob 不存在或非文本时为 null。
   * 用于避免逐文件调用 Contents API 触发 Worker 子请求上限。
   */
  getBlobTexts(shas: string[]): Promise<Map<string, string | null>>;
  commitChanges(input: CommitChangesInput): Promise<GithubCommitResult>;
}

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export interface GithubServiceOptions {
  token: string;
  repo: string;
  branch?: string;
  fetchImpl?: FetchLike;
  /** ref 更新冲突后的重试次数（不含首次），默认 3 */
  maxRetries?: number;
  apiBaseUrl?: string;
  userAgent?: string;
}

const GITHUB_API_VERSION = "2022-11-28";
const DEFAULT_API_BASE_URL = "https://api.github.com";
const DEFAULT_USER_AGENT = "abeltomato-content-admin";
const DEFAULT_MAX_RETRIES = 3;
const GRAPHQL_BATCH_SIZE = 50;
const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder();

interface RequestOptions {
  method?: "GET" | "POST" | "PATCH";
  body?: unknown;
}

interface ContentsResponse {
  type?: string;
  sha?: string;
  size?: number;
  encoding?: string;
  content?: string;
}

interface BlobResponse {
  sha?: string;
  size?: number;
  encoding?: string;
  content?: string;
}

export function createGithubService({
  token,
  repo,
  branch = "main",
  fetchImpl = defaultFetch,
  maxRetries = DEFAULT_MAX_RETRIES,
  apiBaseUrl = DEFAULT_API_BASE_URL,
  userAgent = DEFAULT_USER_AGENT,
}: GithubServiceOptions): GithubService {
  if (!token.trim() || !repo.trim() || !branch.trim()) {
    throw new Error("Github service requires token, repo and branch");
  }

  const repoPath = `/repos/${repo}`;
  const retryLimit = Math.max(0, Math.floor(maxRetries));

  async function fetchGithub(
    operation: string,
    path: string,
    options: RequestOptions = {},
  ): Promise<Response> {
    const headers: Record<string, string> = {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "X-GitHub-Api-Version": GITHUB_API_VERSION,
      "User-Agent": userAgent,
    };

    if (options.body !== undefined) {
      headers["Content-Type"] = "application/json";
    }

    let response: Response;
    try {
      response = await fetchImpl(`${apiBaseUrl}${path}`, {
        method: options.method ?? "GET",
        headers,
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
      });
    } catch {
      throw new GithubError("unavailable", "无法连接 GitHub 服务，请稍后重试", {
        operation,
      });
    }

    if (!response.ok) {
      throw mapGithubError(operation, response);
    }

    return response;
  }

  async function readJson<T>(response: Response, operation: string): Promise<T> {
    try {
      return (await response.json()) as T;
    } catch {
      throw new GithubError("unavailable", "GitHub 返回了无法解析的响应", {
        operation,
        status: response.status,
      });
    }
  }

  async function requestJson<T>(
    operation: string,
    path: string,
    options?: RequestOptions,
  ): Promise<T> {
    const response = await fetchGithub(operation, path, options);
    return readJson<T>(response, operation);
  }

  async function getContents(path: string, ref: string): Promise<ContentsResponse | null> {
    let response: Response;
    try {
      response = await fetchGithub(
        "getFile",
        `${repoPath}/contents/${encodeRepoPath(path)}?ref=${encodeURIComponent(ref)}`,
      );
    } catch (error) {
      if (error instanceof GithubError && error.kind === "not_found") {
        return null;
      }
      throw error;
    }

    const data = await readJson<unknown>(response, "getFile");
    if (Array.isArray(data)) {
      throw new GithubError("validation_failed", "目标路径是目录，不是文件", {
        operation: "getFile",
      });
    }
    if (!isRecord(data)) {
      throw new GithubError("unavailable", "GitHub 返回的文件信息无效", {
        operation: "getFile",
      });
    }

    return data as ContentsResponse;
  }

  async function getFile(path: string, ref = branch): Promise<GithubFile | null> {
    assertSafeRepoPath(path, "getFile");
    const data = await getContents(path, ref);
    if (!data) {
      return null;
    }
    if (data.type !== undefined && data.type !== "file") {
      throw new GithubError("validation_failed", "目标路径不是普通文件", {
        operation: "getFile",
      });
    }
    if (typeof data.sha !== "string" || !data.sha) {
      throw new GithubError("unavailable", "GitHub 返回的文件信息无效", {
        operation: "getFile",
      });
    }

    let contentBase64: string | undefined;
    let size = typeof data.size === "number" ? data.size : undefined;

    if (data.encoding === "base64" && typeof data.content === "string") {
      contentBase64 = data.content;
    } else {
      const blob = await requestJson<BlobResponse>(
        "getBlob",
        `${repoPath}/git/blobs/${data.sha}`,
      );
      if (blob.encoding !== "base64" || typeof blob.content !== "string") {
        throw new GithubError("unavailable", "GitHub 返回的文件内容无效", {
          operation: "getBlob",
        });
      }
      contentBase64 = blob.content;
      if (typeof blob.size === "number") {
        size = blob.size;
      }
    }

    const bytes = base64ToBytes(contentBase64);
    return {
      path,
      sha: data.sha,
      size: size ?? bytes.byteLength,
      text: TEXT_DECODER.decode(bytes),
    };
  }

  async function getTree(ref = branch): Promise<GithubTreeEntry[]> {
    const data = await requestJson<{ tree?: unknown; truncated?: boolean }>(
      "getTree",
      `${repoPath}/git/trees/${encodeRef(ref)}?recursive=1`,
    );

    if (!Array.isArray(data.tree)) {
      throw new GithubError("unavailable", "GitHub 返回的目录树无效", {
        operation: "getTree",
      });
    }
    if (data.truncated) {
      throw new GithubError("unavailable", "仓库目录树过大，无法完整读取", {
        operation: "getTree",
      });
    }

    const entries: GithubTreeEntry[] = [];
    for (const item of data.tree) {
      if (
        !isRecord(item) ||
        typeof item.path !== "string" ||
        typeof item.sha !== "string" ||
        (item.type !== "blob" && item.type !== "tree" && item.type !== "commit")
      ) {
        throw new GithubError("unavailable", "GitHub 返回的目录树无效", {
          operation: "getTree",
        });
      }

      entries.push({
        path: item.path,
        type: item.type,
        sha: item.sha,
        ...(typeof item.size === "number" ? { size: item.size } : {}),
      });
    }

    return entries;
  }

  async function getBranchHead(): Promise<string> {
    const data = await requestJson<{ object?: { sha?: string } }>(
      "getRef",
      `${repoPath}/git/ref/heads/${encodeBranch(branch)}`,
    );
    const sha = data.object?.sha;
    if (typeof sha !== "string" || !sha) {
      throw new GithubError("unavailable", "GitHub 返回的分支信息无效", {
        operation: "getRef",
      });
    }
    return sha;
  }

  async function getCommitTreeSha(commitSha: string): Promise<string> {
    const data = await requestJson<{ tree?: { sha?: string } }>(
      "getCommit",
      `${repoPath}/git/commits/${commitSha}`,
    );
    const treeSha = data.tree?.sha;
    if (typeof treeSha !== "string" || !treeSha) {
      throw new GithubError("unavailable", "GitHub 返回的提交信息无效", {
        operation: "getCommit",
      });
    }
    return treeSha;
  }

  async function assertExpectedShas(
    expectedShas: Record<string, string | null>,
    ref: string,
  ) {
    for (const [path, expectedSha] of Object.entries(expectedShas)) {
      assertSafeRepoPath(path, "commitChanges");
      const current = await getContents(path, ref);
      const actualSha =
        current && typeof current.sha === "string" && current.type !== "dir"
          ? current.sha
          : null;

      if (actualSha !== expectedSha) {
        throw new GithubError(
          "conflict",
          expectedSha === null
            ? "目标文件已存在，请刷新后重试"
            : "文件已被其他提交修改，请刷新后重试",
          { operation: "commitChanges" },
        );
      }
    }
  }

  async function createBlobs(changes: GithubFileChange[]) {
    return Promise.all(
      changes.map(async (change) => {
        const blob = await requestJson<{ sha?: string }>(
          "createBlob",
          `${repoPath}/git/blobs`,
          {
            method: "POST",
            body: {
              content:
                typeof change.content === "string"
                  ? utf8ToBase64(change.content)
                  : bytesToBase64(change.content),
              encoding: "base64",
            },
          },
        );
        if (typeof blob.sha !== "string" || !blob.sha) {
          throw new GithubError("unavailable", "GitHub 返回的 blob 信息无效", {
            operation: "createBlob",
          });
        }
        return { path: change.path, blobSha: blob.sha };
      }),
    );
  }

  async function updateRef(commitSha: string): Promise<void> {
    await requestJson<unknown>(
      "updateRef",
      `${repoPath}/git/refs/heads/${encodeBranch(branch)}`,
      {
        method: "PATCH",
        body: { sha: commitSha, force: false },
      },
    );
  }

  async function getBlobTexts(shas: string[]): Promise<Map<string, string | null>> {
    const unique = [...new Set(shas)];
    const result = new Map<string, string | null>();
    if (unique.length === 0) {
      return result;
    }

    const segments = repo.split("/");
    const owner = segments[0];
    const name = segments[1];
    if (!owner || !name || segments.length !== 2) {
      throw new GithubError("validation_failed", "仓库配置不合法，应为 owner/repo", {
        operation: "getBlobTexts",
      });
    }

    for (let offset = 0; offset < unique.length; offset += GRAPHQL_BATCH_SIZE) {
      const chunk = unique.slice(offset, offset + GRAPHQL_BATCH_SIZE);
      const selection = chunk
        .map(
          (sha, index) =>
            `b${index}: object(oid: ${JSON.stringify(sha)}) { ... on Blob { oid text } }`,
        )
        .join("\n");
      const query = `query($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { ${selection} } }`;

      const data = await requestJson<{
        data?: { repository?: Record<string, unknown> | null };
        errors?: unknown[];
      }>("getBlobTexts", "/graphql", {
        method: "POST",
        body: { query, variables: { owner, name } },
      });

      if (Array.isArray(data.errors) && data.errors.length > 0) {
        throw mapGraphqlErrors("getBlobTexts", data.errors);
      }

      const repository = data.data?.repository;
      for (let index = 0; index < chunk.length; index += 1) {
        const item = isRecord(repository) ? repository[`b${index}`] : undefined;
        const text =
          isRecord(item) && typeof item.text === "string" ? item.text : null;
        result.set(chunk[index] as string, text);
      }
    }

    return result;
  }

  async function commitChanges({
    message,
    changes,
    expectedShas = {},
  }: CommitChangesInput): Promise<GithubCommitResult> {
    if (!message.trim()) {
      throw new GithubError("validation_failed", "提交信息不能为空", {
        operation: "commitChanges",
      });
    }
    if (changes.length === 0) {
      throw new GithubError("validation_failed", "没有需要提交的文件", {
        operation: "commitChanges",
      });
    }

    const seenPaths = new Set<string>();
    for (const change of changes) {
      assertSafeRepoPath(change.path, "commitChanges");
      if (seenPaths.has(change.path)) {
        throw new GithubError("validation_failed", "提交列表中存在重复路径", {
          operation: "commitChanges",
        });
      }
      seenPaths.add(change.path);
    }
    for (const path of Object.keys(expectedShas)) {
      assertSafeRepoPath(path, "commitChanges");
    }

    let files: Array<{ path: string; blobSha: string }> | undefined;

    for (let attempt = 0; attempt <= retryLimit; attempt += 1) {
      const headSha = await getBranchHead();
      const baseTreeSha = await getCommitTreeSha(headSha);
      await assertExpectedShas(expectedShas, headSha);

      if (!files) {
        files = await createBlobs(changes);
      }

      const tree = await requestJson<{ sha?: string }>(
        "createTree",
        `${repoPath}/git/trees`,
        {
          method: "POST",
          body: {
            base_tree: baseTreeSha,
            tree: files.map((file) => ({
              path: file.path,
              mode: "100644",
              type: "blob",
              sha: file.blobSha,
            })),
          },
        },
      );
      if (typeof tree.sha !== "string" || !tree.sha) {
        throw new GithubError("unavailable", "GitHub 返回的 tree 信息无效", {
          operation: "createTree",
        });
      }

      const commit = await requestJson<{ sha?: string }>(
        "createCommit",
        `${repoPath}/git/commits`,
        {
          method: "POST",
          body: {
            message,
            tree: tree.sha,
            parents: [headSha],
          },
        },
      );
      if (typeof commit.sha !== "string" || !commit.sha) {
        throw new GithubError("unavailable", "GitHub 返回的 commit 信息无效", {
          operation: "createCommit",
        });
      }

      try {
        await updateRef(commit.sha);
        return { commitSha: commit.sha, treeSha: tree.sha, files };
      } catch (error) {
        if (!isRefUpdateConflict(error)) {
          throw error;
        }
        if (attempt >= retryLimit) {
          throw new GithubError(
            "conflict",
            "分支持续被其他提交更新，请稍后重试",
            {
              operation: "updateRef",
              status: error instanceof GithubError ? error.status : undefined,
            },
          );
        }
      }
    }

    // 循环在 attempt <= retryLimit 内必定 return 或 throw
    throw new GithubError("conflict", "分支更新冲突，请稍后重试", {
      operation: "updateRef",
    });
  }

  return { getTree, getFile, getBlobTexts, commitChanges };
}

function mapGraphqlErrors(operation: string, errors: unknown[]): GithubError {
  const first = isRecord(errors[0]) ? errors[0] : undefined;
  const type = typeof first?.type === "string" ? first.type : "";

  if (type === "RATE_LIMITED") {
    return new GithubError(
      "rate_limited",
      "GitHub API 请求频率超限，请稍后重试",
      { operation },
    );
  }
  if (type === "FORBIDDEN") {
    return new GithubError(
      "forbidden",
      "GitHub 凭据权限不足，请检查 token 的 Contents 读写权限",
      { operation },
    );
  }
  if (type === "NOT_FOUND") {
    return new GithubError(
      "not_found",
      "GitHub 上未找到目标资源，请检查仓库与分支配置",
      { operation },
    );
  }
  return new GithubError("unavailable", "GitHub 返回了无法解析的响应", {
    operation,
  });
}

function mapGithubError(operation: string, response: Response): GithubError {
  const { status, headers } = response;

  if (status === 401) {
    return new GithubError(
      "unauthorized",
      "GitHub 凭据无效或已过期，请检查 GITHUB_TOKEN",
      { operation, status },
    );
  }

  if (status === 403) {
    if (headers.get("x-ratelimit-remaining") === "0") {
      return new GithubError(
        "rate_limited",
        "GitHub API 请求频率超限，请稍后重试",
        { operation, status },
      );
    }
    return new GithubError(
      "forbidden",
      "GitHub 凭据权限不足，请检查 token 的 Contents 读写权限",
      { operation, status },
    );
  }

  if (status === 429) {
    return new GithubError(
      "rate_limited",
      "GitHub API 请求频率超限，请稍后重试",
      { operation, status },
    );
  }

  if (status === 404) {
    return new GithubError(
      "not_found",
      "GitHub 上未找到目标资源，请检查仓库与分支配置",
      { operation, status },
    );
  }

  if (status === 409) {
    return new GithubError("conflict", "GitHub 分支状态冲突，请稍后重试", {
      operation,
      status,
    });
  }

  if (status === 422) {
    return new GithubError(
      "validation_failed",
      "GitHub 拒绝了本次请求，请检查提交内容",
      { operation, status },
    );
  }

  if (status >= 500) {
    return new GithubError(
      "unavailable",
      "GitHub 服务暂时不可用，请稍后重试",
      { operation, status },
    );
  }

  return new GithubError("unavailable", "GitHub 请求失败，请稍后重试", {
    operation,
    status,
  });
}

function isRefUpdateConflict(error: unknown) {
  return (
    error instanceof GithubError &&
    (error.kind === "conflict" ||
      error.kind === "validation_failed" ||
      error.status === 409 ||
      error.status === 422)
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function assertSafeRepoPath(path: string, operation: string) {
  if (!path || path.startsWith("/") || path.includes("\\")) {
    throw new GithubError("validation_failed", "文件路径不合法", { operation });
  }
  const segments = path.split("/");
  if (
    segments.some(
      (segment) => segment === "" || segment === "." || segment === "..",
    )
  ) {
    throw new GithubError("validation_failed", "文件路径不合法", { operation });
  }
}

function encodeRepoPath(path: string) {
  return path.split("/").map(encodeURIComponent).join("/");
}

function encodeRef(ref: string) {
  return ref.split("/").map(encodeURIComponent).join("/");
}

function encodeBranch(branch: string) {
  return branch.split("/").map(encodeURIComponent).join("/");
}

function utf8ToBase64(value: string) {
  return bytesToBase64(TEXT_ENCODER.encode(value));
}

function bytesToBase64(bytes: Uint8Array) {
  let binary = "";
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(
      ...bytes.subarray(offset, offset + chunkSize),
    );
  }
  return btoa(binary);
}

function base64ToBytes(value: string) {
  const binary = atob(value.replace(/\s+/g, ""));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

function defaultFetch(url: string, init: RequestInit) {
  return fetch(url, init);
}
