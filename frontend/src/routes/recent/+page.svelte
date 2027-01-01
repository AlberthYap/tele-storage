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
	import type { FileInfo } from '$lib/api/types';

	const list = new FileList();
	let categoryName = $state<(id: string | null) => string | undefined>(() => undefined);

	// Local calendar day (not UTC), so an upload at 01:00 WIB lands on the right day.
	function dayKey(iso: string) {
		const d = new Date(iso);
		return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
	}

	function dayLabel(iso: string) {
		const d = new Date(iso);
		const today = new Date();
		const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
		if (dayKey(iso) === dayKey(today.toISOString())) return 'Hari ini';
		if (dayKey(iso) === dayKey(yesterday.toISOString())) return 'Kemarin';
		return d.toLocaleDateString('id-ID', {
			weekday: 'long',
			day: 'numeric',
			month: 'long',
			year: 'numeric'
		});
	}

	// The API returns newest first, so groups come out in order.
	const groups = $derived.by(() => {
		const out: { key: string; label: string; files: FileInfo[] }[] = [];
		for (const file of list.items) {
			const key = dayKey(file.createdAt);
			const last = out.at(-1);
			if (last?.key === key) last.files.push(file);
			else out.push({ key, label: dayLabel(file.createdAt), files: [file] });
		}
		return out;
	});

	onMount(async () => {
		// An unfiltered file list is ordered newest first, exactly what this view needs, and pages.
		const [, names] = await Promise.all([
			list.reset(
				(offset, limit) => searchFiles({ offset, limit }),
				'Gagal memuat upload terbaru. Coba lagi.'
			),
			loadCategoryNames()
		]);
		categoryName = names;
	});
</script>

<div class="mx-auto flex w-full max-w-7xl flex-col gap-6">
	<PageHeader
		title="Recent"
		count={list.loading ? undefined : (list.total ?? undefined)}
		countLabel="file"
		description="Semua upload, terbaru di atas, dikelompokkan per hari."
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
			Belum ada upload. Kirim file ke bot Telegram dulu.
		</p>
	{:else}
		{#each groups as group (group.key)}
			<section class="flex flex-col gap-3" aria-label={group.label}>
				<h2 class="flex items-baseline gap-2 font-sans text-base font-semibold">
					{group.label}
					<span class="font-mono text-xs font-medium text-muted-foreground tabular-nums">
						{group.files.length} file
					</span>
				</h2>
				<FileGrid {list} files={group.files} {categoryName} />
			</section>
		{/each}
		<LoadMore {list} />
	{/if}

	<SelectionBar {list} />
</div>
