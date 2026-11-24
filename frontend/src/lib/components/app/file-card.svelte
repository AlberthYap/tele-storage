<script lang="ts">
	import FileIcon from '@lucide/svelte/icons/file';
	import ImageIcon from '@lucide/svelte/icons/image';
	import VideoIcon from '@lucide/svelte/icons/video';
	import MusicIcon from '@lucide/svelte/icons/music';
	import StarIcon from '@lucide/svelte/icons/star';
	import SendIcon from '@lucide/svelte/icons/send';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Badge } from '$lib/components/ui/badge/index.js';
	import * as Card from '$lib/components/ui/card/index.js';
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

	$effect(() => {
		if (file.fileType !== 'photo') {
			thumbnailUrl = null;
			return;
		}
		let cancelled = false;
		let objectUrl: string | null = null;
		fetchBlobUrl(`/files/${file.id}/thumbnail`)
			.then((url) => {
				if (cancelled) {
					URL.revokeObjectURL(url);
					return;
				}
				objectUrl = url;
				thumbnailUrl = url;
			})
			.catch(() => {
				// fall back to the generic icon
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

<Card.Root class="gap-3 rounded-2xl border-0 py-4 shadow-sm">
	<Card.Content class="flex items-start gap-3 px-4">
		<div
			class={[
				'flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-xl',
				!thumbnailUrl && accent.bg,
				!thumbnailUrl && accent.dark
			]}
		>
			{#if thumbnailUrl}
				<img src={thumbnailUrl} alt={file.fileName} class="size-full object-cover" />
			{:else}
				<Icon class={['size-5', accent.text]} />
			{/if}
		</div>
		<div class="min-w-0 flex-1">
			<div class="flex items-start justify-between gap-2">
				<p class="truncate text-sm font-medium">{file.fileName}</p>
				<Button
					variant="ghost"
					size="icon"
					class="size-7 shrink-0 rounded-full"
					onclick={() => onToggleFavorite(file)}
					aria-label={file.isFavorite ? 'Hapus dari favorit' : 'Tandai favorit'}
				>
					<StarIcon class={file.isFavorite ? 'size-4 fill-yellow-400 text-yellow-400' : 'size-4'} />
				</Button>
			</div>
			{#if file.caption}
				<p class="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{file.caption}</p>
			{/if}
			<div class="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
				<span>{fmtSize(file.fileSize)}</span>
				{#if categoryName}
					<Badge class={['gap-1 rounded-full font-normal', accent.bg, accent.text, accent.dark]}>
						<span class={['size-1.5 rounded-full', accent.bar]}></span>
						{categoryName}
					</Badge>
				{/if}
				{#if file.eventDate}
					<span>· {file.eventDate}</span>
				{/if}
				<span>· {new Date(file.createdAt).toLocaleDateString('id-ID')}</span>
			</div>
			<Button
				variant="outline"
				size="sm"
				class="mt-3 h-7 rounded-full text-xs"
				onclick={handleResend}
				disabled={resending}
			>
				<SendIcon class="size-3" />
				{resending ? 'Mengirim...' : 'Kirim ulang'}
			</Button>
		</div>
	</Card.Content>
</Card.Root>
