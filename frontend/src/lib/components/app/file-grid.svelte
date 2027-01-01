<script lang="ts">
	import FileCard from '$lib/components/app/file-card.svelte';
	import type { FileList } from '$lib/file-list.svelte';
	import type { FileInfo } from '$lib/api/types';

	let {
		files,
		list,
		categoryName
	}: {
		/** Files to show; defaults to all of `list.items` (pass a subset for grouped views). */
		files?: FileInfo[];
		list: FileList;
		categoryName?: (id: string | null) => string | undefined;
	} = $props();
</script>

<div class="grid grid-cols-1 items-stretch gap-4 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4">
	{#each files ?? list.items as file (file.id)}
		<FileCard
			{file}
			categoryName={categoryName?.(file.categoryId)}
			onToggleFavorite={list.toggleFavorite}
			onResend={list.resend}
			selecting={list.selecting}
			selected={list.selected.has(file.id)}
			onToggleSelect={() => list.toggleSelect(file.id)}
		/>
	{/each}
</div>
