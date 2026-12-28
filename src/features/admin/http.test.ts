import { afterEach, describe, expect, it, vi } from "vitest";

import { AdminApiError, getAdminApiUrl, readJsonResponse } from "./http";

describe("getAdminApiUrl", () => {
  it("拼接接口路径", () => {
    const base = import.meta.env.PUBLIC_COMMENT_API_URL ?? "";
    expect(getAdminApiUrl("/api/admin/login")).toBe(`${base}/api/admin/login`);
  });
});

describe("readJsonResponse", () => {
  it("返回解析后的 JSON", async () => {
    const response = new Response(JSON.stringify({ token: "abc" }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });

    await expect(readJsonResponse<{ token: string }>(response)).resolves.toEqual({ token: "abc" });
  });

  it("非 2xx 时抛出带状态码与服务端消息的 AdminApiError", async () => {
    const response = new Response(JSON.stringify({ error: { message: "密码错误" } }), {
      status: 401,
      headers: { "content-type": "application/json" },
    });

    await expect(readJsonResponse(response)).rejects.toMatchObject({
      name: "AdminApiError",
      message: "密码错误",
      status: 401,
    });
  });

  it("非 2xx 且响应体不是 JSON 时使用默认提示", async () => {
    const response = new Response("gateway error", { status: 502 });

    await expect(readJsonResponse(response)).rejects.toMatchObject({
      message: "请求失败，请稍后重试",
      status: 502,
    });
  });

  it("2xx 但响应体不是 JSON 时返回空对象", async () => {
    const response = new Response("", { status: 200 });

    await expect(readJsonResponse(response)).resolves.toEqual({});
  });

  it("AdminApiError 是 Error 子类", () => {
    const error = new AdminApiError("boom", 500);
    expect(error).toBeInstanceOf(Error);
    expect(error.message).toBe("boom");
    expect(error.status).toBe(500);
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});
