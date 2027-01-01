<script lang="ts">
	import { untrack } from 'svelte';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import ArrowLeftIcon from '@lucide/svelte/icons/arrow-left';
	import FileGrid from '$lib/components/app/file-grid.svelte';
	import FileGridSkeleton from '$lib/components/app/file-grid-skeleton.svelte';
	import LoadMore from '$lib/components/app/load-more.svelte';
	import PageHeader from '$lib/components/app/page-header.svelte';
	import SelectButton from '$lib/components/app/select-button.svelte';
	import SelectionBar from '$lib/components/app/selection-bar.svelte';
	import StatusMessage from '$lib/components/app/status-message.svelte';
	import { getCategories, searchFiles } from '$lib/api/files';
	import { FileList } from '$lib/file-list.svelte';
	import type { CategoryInfo } from '$lib/api/types';

	const list = new FileList();
	let category = $state<CategoryInfo | null>(null);
	let notFound = $state(false);

	const id = $derived(page.params.id ?? '');

	// Re-runs when navigating between categories without leaving the route.
	$effect(() => {
		const current = id;
		let cancelled = false;
		notFound = false;
		// untrack: the requests read auth.accessToken synchronously; tracking it would refetch the
		// page whenever the token refreshes (and on logout).
		untrack(() => {
			void (async () => {
				const [cats] = await Promise.allSettled([
					getCategories(),
					list.reset(
						(offset, limit) => searchFiles({ categoryId: current, offset, limit }),
						'Gagal memuat file kategori ini. Coba lagi.'
					)
				]);
				if (cancelled || cats.status !== 'fulfilled') return;
				category = cats.value.find((c) => c.id === current) ?? null;
				notFound = !category;
			})();
		});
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
			count={list.loading ? undefined : (list.total ?? undefined)}
		>
			{#snippet actions()}
				<SelectButton {list} />
			{/snippet}
		</PageHeader>

		<StatusMessage error={list.error} notice={list.notice} />

		{#if list.loading}
			<FileGridSkeleton />
		{:else if list.items.length === 0 && !list.error}
			<p class="py-12 text-center text-sm text-muted-foreground">Kategori ini belum berisi file.</p>
		{:else}
			<FileGrid {list} categoryName={() => category?.name} />
			<LoadMore {list} />
		{/if}

		<SelectionBar {list} />
	{/if}
</div>
