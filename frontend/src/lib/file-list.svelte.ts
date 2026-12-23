import { SvelteSet } from 'svelte/reactivity';
import { ApiError } from '$lib/api/client';
import { resendFile, setFavorite, type FilePage } from '$lib/api/files';
import type { FileInfo } from '$lib/api/types';

export const PAGE_SIZE = 30;

/** Fetches one page of files starting at `offset`. */
export type PageFetcher = (offset: number, limit: number) => Promise<FilePage>;

// Shared state + actions for any page that shows a grid of files (search, recent, favorites,
// a category): paging, optimistic favorite toggles, resend to Telegram, and the status line.
export class FileList {
	items = $state<FileInfo[]>([]);
	/** Total matching files on the server; null until the first page arrives. */
	total = $state<number | null>(null);
	loading = $state(true);
	loadingMore = $state(false);
	error = $state<string | null>(null);
	notice = $state<string | null>(null);

	hasMore = $derived(this.total !== null && this.items.length < this.total);

	private pendingFavorite = new SvelteSet<string>();
	private fetchPage: PageFetcher | null = null;
	// Bumped by every reset(): a slow response for an older query must not land in a newer one.
	private seq = 0;

	/** @param removeOnUnfavorite drop a file once unfavorited (views that only list favorites) */
	constructor(private opts: { removeOnUnfavorite?: () => boolean } = {}) {}

	/** Starts over with a new query and loads its first page. */
	reset = async (fetchPage: PageFetcher, errorMessage = 'Gagal memuat file. Coba lagi.') => {
		const seq = ++this.seq;
		this.fetchPage = fetchPage;
		this.loading = true;
		this.loadingMore = false;
		this.error = null;
		try {
			const page = await fetchPage(0, PAGE_SIZE);
			if (seq !== this.seq) return;
			this.items = page.items;
			this.total = page.total ?? page.items.length;
		} catch {
			if (seq !== this.seq) return;
			this.items = [];
			this.total = null;
			this.error = errorMessage;
		} finally {
			if (seq === this.seq) this.loading = false;
		}
	};

	/** Appends the next page. Offset is the loaded count, so files removed locally don't shift it. */
	more = async () => {
		if (!this.fetchPage || this.loading || this.loadingMore || !this.hasMore) return;
		const seq = this.seq;
		this.loadingMore = true;
		try {
			const page = await this.fetchPage(this.items.length, PAGE_SIZE);
			if (seq !== this.seq) return;
			// A file uploaded meanwhile shifts the offsets by one; skip what we already show.
			// A local lookup, never stored or rendered, so it doesn't need to be reactive.
			// eslint-disable-next-line svelte/prefer-svelte-reactivity
			const seen = new Set(this.items.map((i) => i.id));
			this.items = [...this.items, ...page.items.filter((i) => !seen.has(i.id))];
			// The total is known from page one; an empty page means the server has fewer files than
			// we thought (some were deleted meanwhile), so stop asking.
			this.total = page.items.length ? (this.total ?? this.items.length) : this.items.length;
		} catch {
			if (seq === this.seq) this.error = 'Gagal memuat file berikutnya. Coba lagi.';
		} finally {
			if (seq === this.seq) this.loadingMore = false;
		}
	};

	/** Drops a file from the view (deleted, or no longer matching the filter). */
	remove = (id: string) => {
		const before = this.items.length;
		this.items = this.items.filter((i) => i.id !== id);
		if (this.total !== null && this.items.length < before) this.total -= 1;
	};

	toggleFavorite = async (file: FileInfo) => {
		if (this.pendingFavorite.has(file.id)) return;
		this.pendingFavorite.add(file.id);
		const prev = file.isFavorite;
		const next = !prev;
		this.patch(file.id, { isFavorite: next });
		try {
			await setFavorite(file.id, next);
			if (!next && this.opts.removeOnUnfavorite?.()) this.remove(file.id);
		} catch {
			this.patch(file.id, { isFavorite: prev });
			this.error = 'Gagal mengubah favorit. Coba lagi.';
		} finally {
			this.pendingFavorite.delete(file.id);
		}
	};

	resend = async (file: FileInfo) => {
		this.error = null;
		this.notice = null;
		try {
			await resendFile(file.id);
			this.notice = `"${file.fileName}" dikirim ulang ke Telegram.`;
		} catch (err) {
			this.error =
				err instanceof ApiError && err.code === 'TELEGRAM_ERROR'
					? 'Gagal mengirim ulang ke Telegram. Coba lagi.'
					: 'Gagal mengirim ulang file.';
		}
	};

	private patch(id: string, changes: Partial<FileInfo>) {
		this.items = this.items.map((i) => (i.id === id ? { ...i, ...changes } : i));
	}
}
