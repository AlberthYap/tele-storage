export type FileInfo = {
  id: string;
  fileName: string;
  fileType: string | null;
  mimeType: string | null;
  fileSize: number;
  categoryId: string | null;
  caption: string | null;
  eventDate: string | null;
  isFavorite: boolean;
  createdAt: Date;
  preview: string | null; // ThumbHash (base64) for a blur-up placeholder; null if unavailable
  hasThumbnail: boolean; // GET /files/:id/thumbnail will serve an image (lets clients skip a 404)
};

export type FileDetail = FileInfo & {
  tags: { id: string; name: string }[];
};

export type ServiceError =
  | { code: "NOT_FOUND"; message: string }
  | { code: "TELEGRAM_ERROR"; message: string }
  | { code: "CONFLICT"; message: string }
  | { code: "RATE_LIMITED"; message: string }
  | { code: "INTERNAL"; message: string };

export type ServiceResult<T> = { ok: true; value: T } | { ok: false; error: ServiceError };
