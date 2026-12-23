<script lang="ts">
	import { untrack } from 'svelte';
	import { afterNavigate, goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import ArrowLeftIcon from '@lucide/svelte/icons/arrow-left';
	import SendIcon from '@lucide/svelte/icons/send';
	import StarIcon from '@lucide/svelte/icons/star';
	import TrashIcon from '@lucide/svelte/icons/trash-2';
	import FileIcon from '@lucide/svelte/icons/file';
	import ImageIcon from '@lucide/svelte/icons/image';
	import VideoIcon from '@lucide/svelte/icons/video';
	import MusicIcon from '@lucide/svelte/icons/music';
	import * as Dialog from '$lib/components/ui/dialog/index.js';
	import { Skeleton } from '$lib/components/ui/skeleton/index.js';
	import StatusMessage from '$lib/components/app/status-message.svelte';
	import { ApiError } from '$lib/api/client';
	import {
		fmtSize,
		getCategories,
		getFileDetail,
		removeFile,
		resendFile,
		setFavorite
	} from '$lib/api/files';
	import { loadThumbnail, peekThumbnail } from '$lib/thumbnail-cache';
	import { previewDataUrl } from '$lib/preview';
	import { accentFor } from '$lib/colors';
	import { resendErrorMessage } from '$lib/file-list.svelte';
	import type { FileDetail } from '$lib/api/types';

	const TYPE_LABEL: Record<string, string> = {
		photo: 'Foto',
		video: 'Video',
		audio: 'Audio',
		document: 'Dokumen'
	};

	let file = $state<FileDetail | null>(null);
	let categoryName = $state<string | null>(null);
	let loading = $state(true);
	let notFound = $state(false);
	let error = $state<string | null>(null);
	let notice = $state<string | null>(null);

	// The web never downloads file bytes (PRD: Telegram holds the files, the server only metadata).
	// Photos show the same small thumbnail as their card; getting the file means "Kirim ke Telegram".
	let thumbUrl = $state<string | null>(null);
	let thumbLoading = $state(false);

	let resending = $state(false);
	let favoritePending = $state(false);
	let confirmOpen = $state(false);
	let deleting = $state(false);

	const id = $derived(page.params.id ?? '');
	const kind = $derived(file?.fileType ?? 'document');
	const isPhoto = $derived(kind === 'photo' && !!file?.hasThumbnail);
	const previewUrl = $derived(previewDataUrl(file?.preview ?? null));
	const accent = $derived(accentFor(file?.categoryId ?? file?.fileType));
	const Icon = $derived(
		kind === 'photo'
			? ImageIcon
			: kind === 'video'
				? VideoIcon
				: kind === 'audio'
					? MusicIcon
					: FileIcon
	);

	function fmtDate(value: string, withTime = false) {
		return new Date(value).toLocaleDateString('id-ID', {
			day: 'numeric',
			month: 'long',
			year: 'numeric',
			...(withTime ? { hour: '2-digit', minute: '2-digit' } : {})
		});
	}

	async function loadPhoto(current: string) {
		thumbUrl = peekThumbnail(current); // instant when coming from a card that already loaded it
		if (thumbUrl) return;
		thumbLoading = true;
		try {
			const url = await loadThumbnail(current);
			if (current === id) thumbUrl = url;
		} catch {
			// keep the ThumbHash blur / icon
		} finally {
			thumbLoading = false;
		}
	}

	// Re-runs only when the route id changes (e.g. browser back/forward between two files).
	$effect(() => {
		const current = id;
		let cancelled = false;
		loading = true;
		notFound = false;
		error = null;
		notice = null;
		file = null;
		thumbUrl = null;
		// untrack: the requests read auth.accessToken synchronously; tracking it would refetch the
		// page whenever the token refreshes (and on logout).
		untrack(() => {
			void (async () => {
				const [detail, cats] = await Promise.allSettled([getFileDetail(current), getCategories()]);
				if (cancelled) return;
				if (detail.status === 'rejected') {
					if (detail.reason instanceof ApiError && detail.reason.status === 404) notFound = true;
					else error = 'Gagal memuat file. Coba lagi.';
					loading = false;
					return;
				}
				file = detail.value;
				categoryName =
					cats.status === 'fulfilled'
						? (cats.value.find((c) => c.id === detail.value.categoryId)?.name ?? null)
						: null;
				loading = false;
				if (detail.value.hasThumbnail) void loadPhoto(current);
			})();
		});
		return () => {
			cancelled = true;
		};
	});

	async function resend() {
		if (!file || resending) return;
		resending = true;
		error = null;
		notice = null;
		try {
			await resendFile(file.id);
			notice = `"${file.fileName}" dikirim ulang ke Telegram.`;
		} catch (err) {
			error = resendErrorMessage(err, 'Gagal mengirim ulang ke Telegram. Coba lagi.');
		} finally {
			resending = false;
		}
	}

	async function toggleFavorite() {
		if (!file || favoritePending) return;
		favoritePending = true;
		const next = !file.isFavorite;
		file.isFavorite = next;
		try {
			await setFavorite(file.id, next);
		} catch {
			if (file) file.isFavorite = !next;
			error = 'Gagal mengubah favorit. Coba lagi.';
		} finally {
			favoritePending = false;
		}
	}

	// Only step back when we arrived from another page of this app; opened from a link or a fresh
	// tab, history.back() would leave the app (or do nothing), so fall back to the search page.
	let cameFromApp = false;
	afterNavigate(({ from }) => {
		cameFromApp = !!from;
	});

	function back() {
		if (cameFromApp) history.back();
		else void goto(resolve('/'));
	}

	async function confirmDelete(e: Event) {
		e.preventDefault();
		if (!file || deleting) return;
		deleting = true;
		try {
			await removeFile(file.id);
			confirmOpen = false;
			back();
		} catch (err) {
			confirmOpen = false;
			error =
				err instanceof ApiError && err.status === 404
					? 'File sudah tidak ada.'
					: 'Gagal menghapus file. Coba lagi.';
		} finally {
			deleting = false;
		}
	}

	const actionBtn =
		'inline-flex h-9 items-center gap-2 rounded-md border bg-card px-3 text-sm font-medium transition-colors duration-150 hover:bg-muted disabled:pointer-events-none disabled:opacity-60';
</script>

<div class="mx-auto flex w-full max-w-6xl flex-col gap-6">
	<button
		type="button"
		onclick={back}
		class="inline-flex w-fit items-center gap-1 text-sm font-medium text-muted-foreground transition-colors duration-150 hover:text-foreground"
	>
		<ArrowLeftIcon class="size-4" aria-hidden="true" />
		Kembali
	</button>

	{#if loading}
		<div class="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]" aria-busy="true">
			<Skeleton class="aspect-[4/3] w-full rounded-lg" />
			<div class="flex flex-col gap-3">
				<Skeleton class="h-8 w-3/4" />
				<Skeleton class="h-4 w-1/2" />
				<Skeleton class="h-32 w-full" />
			</div>
		</div>
	{:else if notFound}
		<h1 class="text-[28px] leading-[34px] font-bold tracking-tight">File tidak ditemukan</h1>
		<p class="text-sm text-muted-foreground">File ini mungkin sudah dihapus.</p>
	{:else if file}
		<div class="grid items-start gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
			<!-- Preview: the card thumbnail over its ThumbHash blur (no full-size bytes are fetched). -->
			<div class="relative overflow-hidden rounded-lg border bg-secondary">
				<div class="relative flex aspect-[4/3] w-full items-center justify-center">
					{#if isPhoto && previewUrl}
						<img
							src={previewUrl}
							alt=""
							aria-hidden="true"
							class="absolute inset-0 size-full scale-110 object-cover blur-xl"
						/>
					{/if}
					{#if isPhoto && thumbUrl}
						<img
							src={thumbUrl}
							alt={file.caption || file.fileName}
							class="relative size-full animate-in object-contain fade-in motion-reduce:animate-none"
						/>
					{:else if isPhoto && (previewUrl || thumbLoading)}
						<div
							class={['absolute inset-0', !previewUrl && 'animate-pulse bg-muted']}
							aria-hidden="true"
						></div>
					{:else}
						<Icon class={['size-16 opacity-80', accent.text]} aria-hidden="true" />
					{/if}
				</div>
			</div>

			<!-- Details -->
			<div class="flex min-w-0 flex-col gap-5">
				<header class="flex flex-col gap-1">
					<h1 class="text-2xl leading-tight font-bold tracking-tight break-words sm:text-3xl">
						{file.fileName}
					</h1>
					<p class="font-mono text-xs text-muted-foreground tabular-nums">
						{TYPE_LABEL[kind] ?? kind} · {fmtSize(file.fileSize)}
					</p>
				</header>

				<div class="flex flex-wrap gap-2">
					<button
						type="button"
						onclick={resend}
						disabled={resending}
						class="inline-flex h-9 items-center gap-2 rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary-hover disabled:pointer-events-none disabled:opacity-60 dark:hover:text-white"
					>
						<SendIcon class="size-4" aria-hidden="true" />
						{resending ? 'Mengirim...' : 'Kirim ke Telegram'}
					</button>
					<button
						type="button"
						class={[actionBtn, file.isFavorite && 'text-favorite']}
						onclick={toggleFavorite}
						aria-pressed={file.isFavorite}
					>
						<StarIcon class={['size-4', file.isFavorite && 'fill-current']} aria-hidden="true" />
						{file.isFavorite ? 'Favorit' : 'Tandai favorit'}
					</button>
					<button
						type="button"
						class={[actionBtn, 'hover:text-destructive']}
						onclick={() => (confirmOpen = true)}
					>
						<TrashIcon class="size-4" aria-hidden="true" />
						Hapus
					</button>
				</div>
				<p class="text-xs text-muted-foreground">
					File dikirim ke chat Telegram Anda dengan bot. Unduh atau putar dari sana.
				</p>

				<StatusMessage {error} {notice} />

				<dl
					class="grid grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-3 rounded-lg border bg-card p-4 text-sm"
				>
					<dt class="text-muted-foreground">Kategori</dt>
					<dd class="min-w-0">
						{#if file.categoryId && categoryName}
							<a
								href={resolve('/categories/[id]', { id: file.categoryId })}
								class="inline-flex max-w-full items-center gap-1.5 rounded-full bg-tonal px-2.5 py-0.5 text-xs font-medium text-tonal-foreground hover:underline"
							>
								<span class={['size-1.5 shrink-0 rounded-full', accent.dot]} aria-hidden="true"
								></span>
								<span class="truncate">{categoryName}</span>
							</a>
						{:else}
							<span class="text-muted-foreground">—</span>
						{/if}
					</dd>

					<dt class="text-muted-foreground">Tag</dt>
					<dd class="flex min-w-0 flex-wrap gap-1.5">
						{#each file.tags as tag (tag.id)}
							<a
								href="{resolve('/')}?tag={tag.id}"
								class="rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors duration-150 hover:bg-muted"
							>
								#{tag.name}
							</a>
						{:else}
							<span class="text-muted-foreground">—</span>
						{/each}
					</dd>

					<dt class="text-muted-foreground">Tanggal kejadian</dt>
					<dd>{file.eventDate ? fmtDate(file.eventDate) : '—'}</dd>

					<dt class="text-muted-foreground">Diunggah</dt>
					<dd class="tabular-nums">{fmtDate(file.createdAt, true)}</dd>

					<dt class="text-muted-foreground">Tipe MIME</dt>
					<dd class="truncate font-mono text-xs leading-5">{file.mimeType ?? '—'}</dd>
				</dl>

				{#if file.caption}
					<section class="flex flex-col gap-1.5">
						<h2 class="font-sans text-sm font-semibold">Caption</h2>
						<p class="text-sm break-words whitespace-pre-line text-muted-foreground">
							{file.caption}
						</p>
					</section>
				{/if}
			</div>
		</div>
	{:else if error}
		<StatusMessage {error} />
	{/if}
</div>

<Dialog.Root bind:open={confirmOpen}>
	<Dialog.Content class="sm:max-w-md">
		<form class="flex flex-col gap-4" onsubmit={confirmDelete}>
			<Dialog.Header>
				<Dialog.Title>Hapus file</Dialog.Title>
				<Dialog.Description>
					"{file?.fileName}" akan dihapus dari File Vault. Salinannya di grup storage Telegram tidak
					ikut terhapus.
				</Dialog.Description>
			</Dialog.Header>
			<Dialog.Footer>
				<Dialog.Close
					type="button"
					class="inline-flex h-9 items-center rounded-md border bg-card px-4 text-sm font-medium transition-colors duration-150 hover:bg-muted"
				>
					Batal
				</Dialog.Close>
				<button
					type="submit"
					disabled={deleting}
					class="inline-flex h-9 items-center rounded-md bg-destructive px-4 text-sm font-semibold text-white transition-colors duration-150 hover:opacity-90 disabled:pointer-events-none disabled:opacity-60 dark:text-[#690005]"
				>
					{deleting ? 'Menghapus...' : 'Hapus'}
				</button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
