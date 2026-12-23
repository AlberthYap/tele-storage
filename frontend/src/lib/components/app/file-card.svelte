<script lang="ts">
	import FileIcon from '@lucide/svelte/icons/file';
	import ImageIcon from '@lucide/svelte/icons/image';
	import VideoIcon from '@lucide/svelte/icons/video';
	import MusicIcon from '@lucide/svelte/icons/music';
	import StarIcon from '@lucide/svelte/icons/star';
	import SendIcon from '@lucide/svelte/icons/send';
	import { fmtSize } from '$lib/api/files';
	import { loadThumbnail, peekThumbnail } from '$lib/thumbnail-cache';
	import { thumbHashToDataURL } from 'thumbhash';
	import { accentFor } from '$lib/colors';
	import type { FileInfo } from '$lib/api/types';

	let {
		file,
		categoryName,
		onToggleFavorite,
		onResend
	}: {
		file: FileInfo;
		categoryName?: string;
		onToggleFavorite: (file: FileInfo) => void;
		onResend: (file: FileInfo) => Promise<void>;
	} = $props();

	const Icon = $derived(
		file.fileType === 'photo'
			? ImageIcon
			: file.fileType === 'video'
				? VideoIcon
				: file.fileType === 'audio'
					? MusicIcon
					: FileIcon
	);

	const accent = $derived(accentFor(file.categoryId ?? file.fileType));

	const meta = $derived(
		`${fmtSize(file.fileSize)} · ${new Date(file.createdAt).toLocaleDateString('id-ID', {
			day: 'numeric',
			month: 'short',
			year: 'numeric'
		})}`
	);

	// Blurred placeholder redrawn locally from the ~25-byte ThumbHash: no request, paints instantly.
	const previewUrl = $derived.by(() => {
		if (!file.preview) return null;
		try {
			return thumbHashToDataURL(Uint8Array.from(atob(file.preview), (c) => c.charCodeAt(0)));
		} catch {
			return null; // malformed hash: fall back to the plain placeholder
		}
	});

	let thumbnailUrl = $state<string | null>(null);
	let thumbnailLoading = $state(false);
	// true once the <img> has decoded its pixels; drives the fade-in
	let imageReady = $state(false);

	// Depend on primitives, not the `file` object: toggling favorite replaces the
	// object and would otherwise refetch the thumbnail.
	const fileId = $derived(file.id);
	const isPhoto = $derived(file.fileType === 'photo');

	// Lazy loading: thumbnails are fetched with an auth header (not a plain <img src>), so native
	// loading="lazy" can't defer them. Start the fetch only once the card nears the viewport.
	let mediaEl = $state<HTMLDivElement | null>(null);
	let nearViewport = $state(false);

	$effect(() => {
		if (!mediaEl || nearViewport) return;
		if (typeof IntersectionObserver === 'undefined') {
			nearViewport = true;
			return;
		}
		const observer = new IntersectionObserver(
			(entries) => {
				if (entries.some((e) => e.isIntersecting)) {
					nearViewport = true;
					observer.disconnect();
				}
			},
			{ rootMargin: '800px 0px' } // prefetch ~a screen ahead so photos are ready before they scroll in
		);
		observer.observe(mediaEl);
		return () => observer.disconnect();
	});

	$effect(() => {
		if (!isPhoto) {
			thumbnailUrl = null;
			thumbnailLoading = false;
			return;
		}
		// Seen before (e.g. navigating back): show it immediately, no fetch and no fade.
		const cached = peekThumbnail(fileId);
		if (cached) {
			thumbnailUrl = cached;
			imageReady = true;
			thumbnailLoading = false;
			return;
		}
		if (!nearViewport) return;

		thumbnailLoading = true;
		imageReady = false;
		let cancelled = false;
		loadThumbnail(fileId)
			.then((url) => {
				if (cancelled) return;
				thumbnailUrl = url; // mounts the <img> at opacity 0 ...
				thumbnailLoading = false;
				// ... then flip to visible on a later frame so the opacity transition actually runs.
				requestAnimationFrame(() =>
					requestAnimationFrame(() => {
						if (!cancelled) imageReady = true;
					})
				);
			})
			.catch(() => {
				// fall back to the generic icon
				if (!cancelled) thumbnailLoading = false;
			});
		return () => {
			cancelled = true;
		};
	});

	let resending = $state(false);

	async function handleResend() {
		resending = true;
		try {
			await onResend(file);
		} finally {
			resending = false;
		}
	}
</script>

<article
	class="group flex h-full animate-in flex-col overflow-hidden rounded-lg border bg-card transition-colors duration-150 ease-out fade-in hover:border-border-strong motion-reduce:animate-none"
>
	<div bind:this={mediaEl} class="relative aspect-[4/3] w-full overflow-hidden bg-secondary">
		{#if isPhoto}
			<!-- Placeholder stays underneath and fades out as the photo fades in, so the swap from the
			     placeholder to a (often much brighter) photo is a crossfade, not a hard cut. -->
			<div
				class={[
					'absolute inset-0 bg-muted transition-opacity duration-700 ease-out motion-reduce:transition-none',
					!previewUrl && !imageReady && thumbnailLoading && 'animate-pulse',
					imageReady && 'opacity-0'
				]}
				aria-hidden="true"
			></div>
			{#if previewUrl}
				<!-- Blur-up: the ThumbHash preview paints instantly (no request), so the card already
				     shows the photo's colours and shapes; the sharp image then fades in on top. -->
				<img
					src={previewUrl}
					alt=""
					aria-hidden="true"
					class={[
						'absolute inset-0 size-full scale-110 object-cover blur-md transition-opacity duration-700 ease-out motion-reduce:transition-none',
						imageReady && 'opacity-0'
					]}
				/>
			{/if}
			{#if thumbnailUrl}
				<img
					src={thumbnailUrl}
					alt={file.caption || file.fileName}
					decoding="async"
					onerror={() => (thumbnailUrl = null)}
					class={[
						'relative size-full object-cover transition-[opacity,scale] duration-700 ease-out group-hover:scale-[1.02] motion-reduce:transition-none',
						imageReady ? 'opacity-100' : 'opacity-0'
					]}
				/>
			{:else if !thumbnailLoading && nearViewport}
				<div class="relative flex size-full items-center justify-center bg-secondary">
					<Icon class={['size-10 opacity-80', accent.text]} />
				</div>
			{/if}
		{:else}
			<div class="flex size-full items-center justify-center">
				<Icon class={['size-10 opacity-80', accent.text]} />
			</div>
		{/if}
	</div>

	<div class="flex flex-1 flex-col justify-between gap-2 p-4">
		<header class="flex min-w-0 flex-col gap-1">
			<h2 class="truncate font-sans text-base font-semibold" title={file.fileName}>
				{file.fileName}
			</h2>
			<p class="font-mono text-xs text-muted-foreground tabular-nums">{meta}</p>
		</header>

		<footer class="flex items-center justify-between gap-2 border-t border-secondary pt-2">
			{#if categoryName}
				<!-- min-w-0 + truncate: a long category name shrinks instead of pushing the buttons out -->
				<span
					class="inline-flex min-w-0 items-center gap-1.5 rounded-full bg-tonal px-2.5 py-0.5 text-xs font-medium text-tonal-foreground"
					title={categoryName}
				>
					<span class={['size-1.5 shrink-0 rounded-full', accent.dot]} aria-hidden="true"></span>
					<span class="truncate">{categoryName}</span>
				</span>
			{:else}
				<span></span>
			{/if}
			<div class="flex shrink-0 items-center gap-1">
				<button
					type="button"
					class={[
						'flex size-7 items-center justify-center rounded-md transition-colors duration-150 hover:bg-muted',
						file.isFavorite ? 'text-favorite' : 'text-muted-foreground'
					]}
					onclick={() => onToggleFavorite(file)}
					aria-pressed={file.isFavorite}
					aria-label={file.isFavorite ? 'Hapus dari favorit' : 'Tandai favorit'}
					title={file.isFavorite ? 'Hapus dari favorit' : 'Tandai favorit'}
				>
					<StarIcon class={['size-4', file.isFavorite && 'fill-current']} />
				</button>
				<button
					type="button"
					class="flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors duration-150 hover:bg-muted disabled:opacity-50"
					onclick={handleResend}
					disabled={resending}
					aria-label="Kirim ulang ke Telegram"
					title="Kirim ulang ke Telegram"
				>
					<SendIcon class="size-4" />
				</button>
			</div>
		</footer>
	</div>
</article>
