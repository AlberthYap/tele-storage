import { SvelteSet } from 'svelte/reactivity';
import { ApiError } from '$lib/api/client';
import {
	MAX_BULK_RESEND,
	resendFile,
	resendFiles,
	setFavorite,
	type FilePage
} from '$lib/api/files';
import type { FileInfo } from '$lib/api/types';

export const PAGE_SIZE = 30;

/** The server's per-user resend quota message (429) is shown as is; anything else gets `fallback`. */
export function resendErrorMessage(err: unknown, fallback: string): string {
	return err instanceof ApiError && err.code === 'RATE_LIMITED' ? err.message : fallback;
}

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

	/** Selection mode: cards toggle selection instead of opening, for a bulk send to Telegram. */
	selecting = $state(false);
	selected = new SvelteSet<string>();
	sending = $state(false);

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
		// A new query hides the old results; never bulk-send files that are no longer on screen.
		this.selected.clear();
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

	startSelecting = () => {
		this.selecting = true;
		this.notice = null;
		this.error = null;
	};

	stopSelecting = () => {
		this.selecting = false;
		this.selected.clear();
	};

	toggleSelect = (id: string) => {
		if (this.selected.has(id)) {
			this.selected.delete(id);
		} else if (this.selected.size >= MAX_BULK_RESEND) {
			this.error = `Maksimal ${MAX_BULK_RESEND} file sekali kirim.`;
		} else {
			this.selected.add(id);
		}
	};

	/** Selects every loaded file, up to the bulk limit. */
	selectAllLoaded = () => {
		for (const item of this.items) {
			if (this.selected.size >= MAX_BULK_RESEND) break;
			this.selected.add(item.id);
		}
	};

	sendSelected = async () => {
		if (this.sending || this.selected.size === 0) return;
		this.sending = true;
		this.error = null;
		this.notice = null;
		try {
			const r = await resendFiles([...this.selected]);
			const skipped = r.requested - r.sent;
			this.notice =
				skipped > 0
					? `${r.sent} dari ${r.requested} file dikirim ke Telegram; ${skipped} tidak bisa dikirim.`
					: `${r.sent} file dikirim ke Telegram.`;
			this.stopSelecting();
		} catch (err) {
			this.error = resendErrorMessage(err, 'Gagal mengirim file ke Telegram. Coba lagi.');
		} finally {
			this.sending = false;
		}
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
			this.error = resendErrorMessage(
				err,
				err instanceof ApiError && err.code === 'TELEGRAM_ERROR'
					? 'Gagal mengirim ulang ke Telegram. Coba lagi.'
					: 'Gagal mengirim ulang file.'
			);
		}
	};

	private patch(id: string, changes: Partial<FileInfo>) {
		this.items = this.items.map((i) => (i.id === id ? { ...i, ...changes } : i));
	}
}
