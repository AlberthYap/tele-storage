import { api } from './client';
import type { CategoryInfo, FileDetail, FileInfo, Stats, TagInfo } from './types';

export type SearchParams = {
	q?: string;
	categoryId?: string;
	tagIds?: string[];
	fileType?: string;
	favorite?: boolean;
	/** Event date range, YYYY-MM-DD (inclusive). */
	eventDateFrom?: string;
	eventDateTo?: string;
	/** Upload time range as ISO date-times (callers pass local start/end of day). */
	uploadDateFrom?: string;
	uploadDateTo?: string;
	limit?: number;
	offset?: number;
};

/** `total` comes only with the first page (offset 0); later pages skip the COUNT query. */
export type FilePage = { items: FileInfo[]; total?: number };

export function searchFiles(params: SearchParams): Promise<FilePage> {
	const qs = new URLSearchParams();
	if (params.q) qs.set('q', params.q);
	if (params.categoryId) qs.set('categoryId', params.categoryId);
	if (params.tagIds?.length) qs.set('tagIds', params.tagIds.join(','));
	if (params.fileType) qs.set('fileType', params.fileType);
	if (params.favorite) qs.set('favorite', 'true');
	if (params.eventDateFrom) qs.set('eventDateFrom', params.eventDateFrom);
	if (params.eventDateTo) qs.set('eventDateTo', params.eventDateTo);
	if (params.uploadDateFrom) qs.set('uploadDateFrom', params.uploadDateFrom);
	if (params.uploadDateTo) qs.set('uploadDateTo', params.uploadDateTo);
	qs.set('limit', String(params.limit ?? 20));
	qs.set('offset', String(params.offset ?? 0));
	return api.get(`/files?${qs.toString()}`);
}

export function getFileDetail(id: string): Promise<FileDetail> {
	return api.get(`/files/${id}`);
}

export function resendFile(id: string): Promise<void> {
	return api.post(`/files/${id}/resend`);
}

/** The most files one bulk resend accepts (Telegram's copyMessages limit). */
export const MAX_BULK_RESEND = 100;

export type BulkResendResult = { requested: number; sent: number; notFound: number };

/** Sends several files to the user's Telegram chat in one request, in upload order. */
export function resendFiles(ids: string[]): Promise<BulkResendResult> {
	return api.post('/files/resend', { ids });
}

export function setFavorite(id: string, isFavorite: boolean): Promise<void> {
	return api.patch(`/files/${id}/favorite`, { isFavorite });
}

export function removeFile(id: string): Promise<void> {
	return api.delete(`/files/${id}`);
}

export function getCategories(): Promise<CategoryInfo[]> {
	return api.get('/categories');
}

// `topic` reports the matching forum topic in the Telegram storage group: "disabled" when the
// backend has no storage group configured, "failed" when the bot could not create it.
export type CreatedCategory = {
	id: string;
	threadId: number | null;
	topic: 'created' | 'failed' | 'disabled';
};

export function createCategory(name: string): Promise<CreatedCategory> {
	return api.post('/categories', { name });
}

export function renameCategory(id: string, name: string): Promise<void> {
	return api.patch(`/categories/${id}`, { name });
}

export function deleteCategory(id: string): Promise<void> {
	return api.delete(`/categories/${id}`);
}

export function getTags(): Promise<TagInfo[]> {
	return api.get('/tags');
}

export function createTag(name: string): Promise<{ id: string }> {
	return api.post('/tags', { name });
}

export function renameTag(id: string, name: string): Promise<void> {
	return api.patch(`/tags/${id}`, { name });
}

export function deleteTag(id: string): Promise<void> {
	return api.delete(`/tags/${id}`);
}

export function getStats(): Promise<Stats> {
	return api.get('/stats');
}

export function fmtSize(bytes: number): string {
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
	return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
