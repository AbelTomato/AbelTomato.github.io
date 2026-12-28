import type { AdminComment, AdminCommentStatus } from "./adminTypes";
import { getAdminApiUrl, readJsonResponse } from "@features/admin/http";

export async function fetchAdminComments(
  token: string,
  status: AdminCommentStatus,
): Promise<AdminComment[]> {
  const response = await fetch(getAdminApiUrl(`/api/admin/comments?status=${status}`), {
    headers: { authorization: `Bearer ${token}` },
  });
  const data = await readJsonResponse<{ comments?: AdminComment[] }>(response);
  return data.comments ?? [];
}

export async function updateAdminCommentStatus(
  token: string,
  id: string,
  status: AdminCommentStatus,
): Promise<void> {
  const response = await fetch(getAdminApiUrl(`/api/admin/comments/${id}/status`), {
    method: "PATCH",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ status }),
  });

  await readJsonResponse(response);
}
