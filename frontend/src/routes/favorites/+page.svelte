<script lang="ts">
	import { onMount } from 'svelte';
	import FileGrid from '$lib/components/app/file-grid.svelte';
	import FileGridSkeleton from '$lib/components/app/file-grid-skeleton.svelte';
	import LoadMore from '$lib/components/app/load-more.svelte';
	import PageHeader from '$lib/components/app/page-header.svelte';
	import SelectButton from '$lib/components/app/select-button.svelte';
	import SelectionBar from '$lib/components/app/selection-bar.svelte';
	import StatusMessage from '$lib/components/app/status-message.svelte';
	import { searchFiles } from '$lib/api/files';
	import { loadCategoryNames } from '$lib/file-page';
	import { FileList } from '$lib/file-list.svelte';

	const list = new FileList({ removeOnUnfavorite: () => true });
	let categoryName = $state<(id: string | null) => string | undefined>(() => undefined);

	onMount(async () => {
		const [, names] = await Promise.all([
			list.reset(
				(offset, limit) => searchFiles({ favorite: true, offset, limit }),
				'Gagal memuat favorit. Coba lagi.'
			),
			loadCategoryNames()
		]);
		categoryName = names;
	});
</script>

<div class="mx-auto flex w-full max-w-7xl flex-col gap-6">
	<PageHeader
		title="Favorites"
		count={list.loading ? undefined : (list.total ?? undefined)}
		description="File yang Anda tandai bintang, terbaru di atas."
	>
		{#snippet actions()}
			<SelectButton {list} />
		{/snippet}
	</PageHeader>

	<StatusMessage error={list.error} notice={list.notice} />

	{#if list.loading}
		<FileGridSkeleton />
	{:else if list.items.length === 0 && !list.error}
		<p class="py-12 text-center text-sm text-muted-foreground">
			Belum ada favorit. Tekan ikon bintang di kartu file untuk menandainya.
		</p>
	{:else}
		<FileGrid {list} {categoryName} />
		<LoadMore {list} />
	{/if}

	<SelectionBar {list} />
</div>
