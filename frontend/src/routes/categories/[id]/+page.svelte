<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import ArrowLeftIcon from '@lucide/svelte/icons/arrow-left';
	import FileGrid from '$lib/components/app/file-grid.svelte';
	import FileGridSkeleton from '$lib/components/app/file-grid-skeleton.svelte';
	import PageHeader from '$lib/components/app/page-header.svelte';
	import StatusMessage from '$lib/components/app/status-message.svelte';
	import { getCategories, searchFiles } from '$lib/api/files';
	import { FileList } from '$lib/file-list.svelte';
	import type { CategoryInfo } from '$lib/api/types';

	const LIMIT = 100; // API page cap

	const list = new FileList();
	let category = $state<CategoryInfo | null>(null);
	let notFound = $state(false);
	let loading = $state(true);

	const id = $derived(page.params.id ?? '');

	// Re-runs when navigating between categories without leaving the route.
	$effect(() => {
		const current = id;
		let cancelled = false;
		loading = true;
		notFound = false;
		list.error = null;
		list.items = [];
		void (async () => {
			const [cats, files] = await Promise.allSettled([
				getCategories(),
				searchFiles({ categoryId: current, limit: LIMIT })
			]);
			if (cancelled) return;
			if (cats.status === 'fulfilled') {
				category = cats.value.find((c) => c.id === current) ?? null;
				notFound = !category;
			}
			if (files.status === 'fulfilled') list.items = files.value.items;
			else if (!notFound) list.error = 'Gagal memuat file kategori ini. Coba lagi.';
			loading = false;
		})();
		return () => {
			cancelled = true;
		};
	});
</script>

<div class="mx-auto flex w-full max-w-7xl flex-col gap-6">
	<a
		href={resolve('/categories')}
		class="inline-flex w-fit items-center gap-1 text-sm font-medium text-muted-foreground transition-colors duration-150 hover:text-foreground"
	>
		<ArrowLeftIcon class="size-4" aria-hidden="true" />
		Semua kategori
	</a>

	{#if notFound}
		<PageHeader title="Kategori tidak ditemukan" />
		<p class="text-sm text-muted-foreground">Kategori ini mungkin sudah dihapus.</p>
	{:else}
		<PageHeader
			title={category?.name ?? 'Kategori'}
			count={loading ? undefined : list.items.length}
			description={category && category.fileCount > LIMIT
				? `Menampilkan ${LIMIT} file terbaru dari ${category.fileCount}.`
				: undefined}
		/>

		<StatusMessage error={list.error} notice={list.notice} />

		{#if loading}
			<FileGridSkeleton />
		{:else if list.items.length === 0 && !list.error}
			<p class="py-12 text-center text-sm text-muted-foreground">Kategori ini belum berisi file.</p>
		{:else}
			<FileGrid {list} categoryName={() => category?.name} />
		{/if}
	{/if}
</div>
