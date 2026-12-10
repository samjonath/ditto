import type {
  ApiErrorBody,
  ChatDTO,
  ChatStreamEvent,
  DocumentDTO,
  MessageDTO,
} from "@app/shared";

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

async function parseError(res: Response): Promise<ApiError> {
  try {
    const body = (await res.json()) as ApiErrorBody;
    return new ApiError(res.status, body.error.code, body.error.message);
  } catch {
    return new ApiError(res.status, "http_error", `Request failed (${res.status}).`);
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, {
    ...init,
    credentials: "same-origin",
    headers: init?.body instanceof FormData ? init.headers : { "content-type": "application/json", ...init?.headers },
  });
  if (!res.ok) throw await parseError(res);
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export interface User {
  id: string;
  email: string;
}

export const api = {
  me: () => request<{ user: User }>("/auth/me"),
  signup: (email: string, password: string) =>
    request<{ user: User }>("/auth/signup", { method: "POST", body: JSON.stringify({ email, password }) }),
  login: (email: string, password: string) =>
    request<{ user: User }>("/auth/login", { method: "POST", body: JSON.stringify({ email, password }) }),
  logout: () => request<void>("/auth/logout", { method: "POST" }),
  deleteAccount: () => request<void>("/auth/account", { method: "DELETE" }),

  documents: () => request<{ documents: DocumentDTO[] }>("/documents"),
  document: (id: string) => request<{ document: DocumentDTO }>(`/documents/${id}`),
  upload: (file: File, documentId?: string) => {
    const form = new FormData();
    form.append("file", file);
    if (documentId) form.append("documentId", documentId);
    return request<{ document: DocumentDTO }>("/documents", { method: "POST", body: form });
  },
  renameDocument: (id: string, title: string) =>
    request<{ document: DocumentDTO }>(`/documents/${id}`, { method: "PATCH", body: JSON.stringify({ title }) }),
  deleteDocument: (id: string) => request<void>(`/documents/${id}`, { method: "DELETE" }),
  page: (documentId: string, versionId: string, page: number) =>
    request<{ page: number; markdown: string }>(`/documents/${documentId}/versions/${versionId}/pages/${page}`),
  fileUrl: (documentId: string, versionId: string, page?: number) =>
    `/api/documents/${documentId}/versions/${versionId}/file${page ? `#page=${page}` : ""}`,

  chats: () => request<{ chats: ChatDTO[] }>("/chats"),
  createChat: () => request<{ chat: ChatDTO }>("/chats", { method: "POST" }),
  chat: (id: string) => request<{ chat: ChatDTO; messages: MessageDTO[] }>(`/chats/${id}`),
  deleteChat: (id: string) => request<void>(`/chats/${id}`, { method: "DELETE" }),
};

/** POSTs a question and yields server-sent events as they arrive. */
export async function* ask(
  chatId: string,
  content: string,
  documentIds: string[] | undefined,
  signal: AbortSignal,
): AsyncGenerator<ChatStreamEvent> {
  const res = await fetch(`/api/chats/${chatId}/messages`, {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ content, documentIds }),
    signal,
  });
  if (!res.ok || !res.body) throw await parseError(res);
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += value;
    let idx;
    while ((idx = buffer.indexOf("\n\n")) !== -1) {
      const raw = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 2);
      const data = raw
        .split("\n")
        .filter((l) => l.startsWith("data: "))
        .map((l) => l.slice(6))
        .join("\n");
      if (data) yield JSON.parse(data) as ChatStreamEvent;
    }
  }
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
