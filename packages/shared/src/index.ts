/** API contract shared by apps/api and apps/web. */

export type VersionStatus = "queued" | "parsing" | "embedding" | "summarizing" | "ready" | "failed";

export interface VersionDTO {
  id: string;
  versionNo: number;
  filename: string;
  mime: string;
  sizeBytes: number;
  pageCount: number | null;
  status: VersionStatus;
  /** 0-100 within the current stage pipeline */
  progress: number;
  error: string | null;
  createdAt: string;
  readyAt: string | null;
}

export interface DocumentDTO {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  /** The live version used for answers; null until the first version is ready. */
  current: (VersionDTO & { summary: string | null; suggestedQuestions: string[] }) | null;
  /** A newer version still processing (or failed), if any. */
  pending: VersionDTO | null;
}

export interface Citation {
  /** 1-based number shown in the UI, stable within one answer */
  n: number;
  documentId: string;
  versionId: string;
  documentTitle: string;
  page: number;
  /** Exact quoted text; emptied if the source document is deleted. */
  quote: string;
  /** The source document was deleted after this answer was written (D-010). */
  deleted?: boolean;
}

export interface AnswerSegment {
  text: string;
  /** indices into AssistantPayload.citations */
  cites: number[];
}

export interface Passage {
  documentId: string;
  versionId: string;
  documentTitle: string;
  pageStart: number;
  pageEnd: number;
  text: string;
  score: number;
}

/** "redacted" only appears on answers from before D-010 was revised; kept for old rows. */
export type AssistantStatus = "answered" | "not_found" | "error" | "redacted";

export interface AssistantPayload {
  status: AssistantStatus;
  segments?: AnswerSegment[];
  citations?: Citation[];
  /** For not_found: the closest passages we did find, so the user can judge. */
  closest?: Passage[];
  /** The standalone question that was searched, when a follow-up was rewritten (differs from what the user typed). */
  searchedFor?: string;
  /** The answer read the documents in full rather than the top passages (small documents, D-018). */
  readWhole?: boolean;
}

/** Which documents a question searched. `all` = the user didn't narrow it; ids are what was searchable then. */
export interface QuestionScope {
  all: boolean;
  documentIds: string[];
}

export interface UserPayload {
  scope?: QuestionScope;
}

export interface MessageDTO {
  id: string;
  role: "user" | "assistant";
  content: string;
  payload: AssistantPayload | UserPayload;
  createdAt: string;
}

export interface ChatDTO {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
}

/** Server-sent events emitted by POST /chats/:id/messages */
export type ChatStreamEvent =
  | { type: "user_message"; message: MessageDTO }
  | { type: "stage"; stage: "rewriting" | "searching" | "answering" }
  | { type: "delta"; text: string }
  | { type: "done"; message: MessageDTO }
  | { type: "error"; code: string; message: string };

export interface ApiErrorBody {
  error: { code: string; message: string };
}
