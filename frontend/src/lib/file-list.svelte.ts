import { SvelteSet } from 'svelte/reactivity';
import { ApiError } from '$lib/api/client';
import { resendFile, setFavorite } from '$lib/api/files';
import type { FileInfo } from '$lib/api/types';

// Shared state + actions for any page that shows a grid of files (search, recent, favorites,
// a category): optimistic favorite toggles, resend to Telegram, and the status line under them.
export class FileList {
	items = $state<FileInfo[]>([]);
	error = $state<string | null>(null);
	notice = $state<string | null>(null);

	private pendingFavorite = new SvelteSet<string>();

	/** @param removeOnUnfavorite drop a file once unfavorited (views that only list favorites) */
	constructor(private opts: { removeOnUnfavorite?: () => boolean } = {}) {}

	toggleFavorite = async (file: FileInfo) => {
		if (this.pendingFavorite.has(file.id)) return;
		this.pendingFavorite.add(file.id);
		const prev = file.isFavorite;
		const next = !prev;
		this.patch(file.id, { isFavorite: next });
		try {
			await setFavorite(file.id, next);
			if (!next && this.opts.removeOnUnfavorite?.()) {
				this.items = this.items.filter((i) => i.id !== file.id);
			}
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
