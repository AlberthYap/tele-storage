<script lang="ts">
	import { onMount } from 'svelte';
	import FileGrid from '$lib/components/app/file-grid.svelte';
	import FileGridSkeleton from '$lib/components/app/file-grid-skeleton.svelte';
	import PageHeader from '$lib/components/app/page-header.svelte';
	import StatusMessage from '$lib/components/app/status-message.svelte';
	import { getFavorites } from '$lib/api/files';
	import { loadCategoryNames } from '$lib/file-page';
	import { FileList } from '$lib/file-list.svelte';

	const LIMIT = 100; // API page cap

	const list = new FileList({ removeOnUnfavorite: () => true });
	let categoryName = $state<(id: string | null) => string | undefined>(() => undefined);
	let loading = $state(true);

	onMount(async () => {
		const [files, names] = await Promise.allSettled([getFavorites(LIMIT), loadCategoryNames()]);
		if (names.status === 'fulfilled') categoryName = names.value;
		if (files.status === 'fulfilled') list.items = files.value.items;
		else list.error = 'Gagal memuat favorit. Coba lagi.';
		loading = false;
	});
</script>

<div class="mx-auto flex w-full max-w-7xl flex-col gap-6">
	<PageHeader
		title="Favorites"
		count={loading ? undefined : list.items.length}
		description="File yang Anda tandai bintang, terbaru di atas."
	/>

	<StatusMessage error={list.error} notice={list.notice} />

	{#if loading}
		<FileGridSkeleton />
	{:else if list.items.length === 0 && !list.error}
		<p class="py-12 text-center text-sm text-muted-foreground">
			Belum ada favorit. Tekan ikon bintang di kartu file untuk menandainya.
		</p>
	{:else}
		<FileGrid {list} {categoryName} />
	{/if}
</div>
