<script lang="ts">
	import FileIcon from '@lucide/svelte/icons/file';
	import ImageIcon from '@lucide/svelte/icons/image';
	import VideoIcon from '@lucide/svelte/icons/video';
	import MusicIcon from '@lucide/svelte/icons/music';
	import StarIcon from '@lucide/svelte/icons/star';
	import SendIcon from '@lucide/svelte/icons/send';
	import { Badge } from '$lib/components/ui/badge/index.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import * as Card from '$lib/components/ui/card/index.js';
	import { Skeleton } from '$lib/components/ui/skeleton/index.js';
	import { fmtSize } from '$lib/api/files';
	import { fetchBlobUrl } from '$lib/api/client';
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

	let thumbnailUrl = $state<string | null>(null);
	let thumbnailLoading = $state(false);

	// Depend on primitives, not the `file` object: toggling favorite replaces the
	// object and would otherwise refetch the thumbnail.
	const fileId = $derived(file.id);
	const isPhoto = $derived(file.fileType === 'photo');

	$effect(() => {
		if (!isPhoto) {
			thumbnailUrl = null;
			thumbnailLoading = false;
			return;
		}
		thumbnailLoading = true;
		let cancelled = false;
		let objectUrl: string | null = null;
		fetchBlobUrl(`/files/${fileId}/thumbnail`)
			.then((url) => {
				if (cancelled) {
					URL.revokeObjectURL(url);
					return;
				}
				objectUrl = url;
				thumbnailUrl = url;
				thumbnailLoading = false;
			})
			.catch(() => {
				// fall back to the generic icon
				thumbnailLoading = false;
			});
		return () => {
			cancelled = true;
			if (objectUrl) URL.revokeObjectURL(objectUrl);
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

<Card.Root class="gap-0 overflow-hidden rounded-xl p-0 shadow-none">
	<div
		class={[
			'aspect-square overflow-hidden',
			!thumbnailUrl && !thumbnailLoading && accent.bg,
			!thumbnailUrl && !thumbnailLoading && accent.dark
		]}
	>
		{#if thumbnailLoading}
			<Skeleton class="size-full rounded-none" />
		{:else if thumbnailUrl}
			<img src={thumbnailUrl} alt={file.fileName} class="size-full object-cover" />
		{:else}
			<div class="flex size-full items-center justify-center">
				<Icon class={['size-9', accent.text]} />
			</div>
		{/if}
	</div>

	<div class="border-t p-3">
		<p class="truncate text-sm font-medium">{file.fileName}</p>
		<p class="mt-0.5 text-xs text-muted-foreground">
			{fmtSize(file.fileSize)} · {new Date(file.createdAt).toLocaleDateString('id-ID')}
		</p>

		<div class="mt-2 flex items-center justify-between gap-1">
			{#if categoryName}
				<!-- min-w-0 + shrink: a long category name truncates instead of pushing the buttons out -->
				<Badge
					class={[
						'min-w-0 shrink gap-1 rounded-full font-normal',
						accent.bg,
						accent.text,
						accent.dark
					]}
					title={categoryName}
				>
					<span class={['size-1.5 shrink-0 rounded-full', accent.bar]}></span>
					<span class="truncate">{categoryName}</span>
				</Badge>
			{:else}
				<span></span>
			{/if}
			<div class="-mr-1.5 flex shrink-0 items-center">
				<Button
					variant="ghost"
					size="icon"
					class="size-7"
					onclick={() => onToggleFavorite(file)}
					aria-label={file.isFavorite ? 'Hapus dari favorit' : 'Tandai favorit'}
				>
					<StarIcon
						class={file.isFavorite ? 'size-3.5 fill-yellow-400 text-yellow-400' : 'size-3.5'}
					/>
				</Button>
				<Button
					variant="ghost"
					size="icon"
					class="size-7"
					onclick={handleResend}
					disabled={resending}
					aria-label="Kirim ulang"
					title="Kirim ulang ke Telegram"
				>
					<SendIcon class="size-3.5" />
				</Button>
			</div>
		</div>
	</div>
</Card.Root>
