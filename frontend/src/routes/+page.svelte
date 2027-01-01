<script lang="ts">
	import SearchIcon from '@lucide/svelte/icons/search';
	import SlidersIcon from '@lucide/svelte/icons/sliders-horizontal';
	import RotateCcwIcon from '@lucide/svelte/icons/rotate-ccw';
	import { onMount, onDestroy } from 'svelte';
	import { page } from '$app/state';
	import * as Select from '$lib/components/ui/select/index.js';
	import FileGrid from '$lib/components/app/file-grid.svelte';
	import FileGridSkeleton from '$lib/components/app/file-grid-skeleton.svelte';
	import LoadMore from '$lib/components/app/load-more.svelte';
	import PageHeader from '$lib/components/app/page-header.svelte';
	import SelectButton from '$lib/components/app/select-button.svelte';
	import SelectionBar from '$lib/components/app/selection-bar.svelte';
	import StatusMessage from '$lib/components/app/status-message.svelte';
	import { searchFiles, getCategories, getTags } from '$lib/api/files';
	import { FileList } from '$lib/file-list.svelte';
	import type { CategoryInfo, TagInfo } from '$lib/api/types';

	let categories = $state<CategoryInfo[]>([]);
	let tags = $state<TagInfo[]>([]);
	let q = $state('');
	let categoryId = $state<string>('');
	let tagId = $state<string>('');
	let quickFilter = $state<'all' | 'favorites'>('all');
	// Advanced filters (collapsed by default). Dates are YYYY-MM-DD from <input type="date">.
	let showFilters = $state(false);
	let fileType = $state('');
	let eventFrom = $state('');
	let eventTo = $state('');
	let uploadFrom = $state('');
	let uploadTo = $state('');
	const advancedCount = $derived(
		[fileType, eventFrom || eventTo, uploadFrom || uploadTo].filter(Boolean).length
	);
	let searchInput = $state<HTMLInputElement | null>(null);
	// In the Favorites view an unfavorited file no longer matches the filter.
	const list = new FileList({ removeOnUnfavorite: () => quickFilter === 'favorites' });
	let searchTimer: ReturnType<typeof setTimeout>;
	onDestroy(() => clearTimeout(searchTimer));

	const categoryName = $derived((id: string | null) => categories.find((c) => c.id === id)?.name);

	const dateInput =
		'h-9 w-full min-w-0 rounded-md border bg-card px-2 text-sm tabular-nums transition-colors duration-150 focus:border-primary focus:ring-2 focus:ring-tonal focus:outline-none';

	const FILE_TYPES = [
		{ value: '', label: 'Semua tipe' },
		{ value: 'photo', label: 'Foto' },
		{ value: 'video', label: 'Video' },
		{ value: 'document', label: 'Dokumen' },
		{ value: 'audio', label: 'Audio' }
	] as const;

	// Upload time is a timestamp: send the user's local day bounds, so "until 23 Dec" includes
	// files uploaded on the evening of the 23rd (a bare date would mean 00:00 UTC).
	function localDayBound(date: string, end: boolean): string | undefined {
		if (!date) return undefined;
		const [y, m, d] = date.split('-').map(Number);
		return (end ? new Date(y, m - 1, d, 23, 59, 59, 999) : new Date(y, m - 1, d)).toISOString();
	}

	// FileList.reset() ignores responses for an older query, so a slow earlier search can't
	// overwrite the results of a newer one.
	function load() {
		const filter = {
			q: q || undefined,
			categoryId: categoryId || undefined,
			tagIds: tagId ? [tagId] : undefined,
			favorite: quickFilter === 'favorites' || undefined,
			fileType: fileType || undefined,
			eventDateFrom: eventFrom || undefined,
			eventDateTo: eventTo || undefined,
			uploadDateFrom: localDayBound(uploadFrom, false),
			uploadDateTo: localDayBound(uploadTo, true)
		};
		return list.reset(
			(offset, limit) => searchFiles({ ...filter, offset, limit }),
			'Gagal memuat data. Coba lagi.'
		);
	}

	function onInput() {
		clearTimeout(searchTimer);
		searchTimer = setTimeout(() => void load(), 300);
	}

	function onFilterChange() {
		clearTimeout(searchTimer);
		void load();
	}

	function resetAdvanced() {
		fileType = '';
		eventFrom = '';
		eventTo = '';
		uploadFrom = '';
		uploadTo = '';
		onFilterChange();
	}

	function setQuickFilter(next: 'all' | 'favorites') {
		if (quickFilter === next) return;
		quickFilter = next;
		onFilterChange();
	}

	// "/" focuses search (as hinted by the kbd badge), unless the user is already typing somewhere.
	function onGlobalKeydown(e: KeyboardEvent) {
		if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
		const el = e.target as HTMLElement | null;
		if (el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)))
			return;
		e.preventDefault();
		searchInput?.focus();
	}

	onMount(async () => {
		// A tag chip elsewhere (e.g. the file detail page) links here as /?tag=<id>.
		tagId = page.url.searchParams.get('tag') ?? '';
		// Load filters and files independently: a failing /tags must not hide the file list.
		const [c, t] = await Promise.allSettled([getCategories(), getTags()]);
		if (c.status === 'fulfilled') categories = c.value;
		if (t.status === 'fulfilled') tags = t.value;
		await load();
		if (c.status === 'rejected' || t.status === 'rejected') {
			list.error = 'Gagal memuat kategori/tag. Coba lagi.';
		}
	});
</script>

<svelte:window onkeydown={onGlobalKeydown} />

<div class="mx-auto flex w-full max-w-7xl flex-col gap-6">
	<div class="mx-auto w-full max-w-2xl">
		<label class="relative flex w-full items-center">
			<span class="sr-only">Cari file</span>
			<SearchIcon
				class="pointer-events-none absolute left-4 size-5 text-muted-foreground"
				aria-hidden="true"
			/>
			<input
				bind:this={searchInput}
				bind:value={q}
				oninput={onInput}
				type="search"
				placeholder="Cari nama file atau caption..."
				class="w-full rounded-full border bg-card py-2.5 pr-12 pl-11 text-sm transition-colors duration-150 placeholder:text-placeholder focus:border-primary focus:ring-2 focus:ring-tonal focus:outline-none"
			/>
			<kbd
				class="pointer-events-none absolute right-3 hidden items-center justify-center rounded-sm bg-secondary px-2 py-0.5 font-mono text-xs text-muted-foreground sm:inline-flex"
				aria-hidden="true"
			>
				/
			</kbd>
		</label>
	</div>

	<section class="flex flex-col gap-4">
		<PageHeader title="Search Files" count={list.loading ? undefined : (list.total ?? undefined)}>
			{#snippet actions()}
				<Select.Root type="single" bind:value={categoryId} onValueChange={onFilterChange}>
					<Select.Trigger class="h-9 min-w-[150px] rounded-md bg-card" aria-label="Filter kategori">
						{categories.find((c) => c.id === categoryId)?.name ?? 'Semua kategori'}
					</Select.Trigger>
					<Select.Content>
						<Select.Item value="">Semua kategori</Select.Item>
						{#each categories as c (c.id)}
							<Select.Item value={c.id}>{c.name} ({c.fileCount})</Select.Item>
						{/each}
					</Select.Content>
				</Select.Root>

				<Select.Root type="single" bind:value={tagId} onValueChange={onFilterChange}>
					<Select.Trigger class="h-9 min-w-[130px] rounded-md bg-card" aria-label="Filter tag">
						{tags.find((t) => t.id === tagId)
							? `#${tags.find((t) => t.id === tagId)?.name}`
							: 'Semua tag'}
					</Select.Trigger>
					<Select.Content>
						<Select.Item value="">Semua tag</Select.Item>
						{#each tags as t (t.id)}
							<Select.Item value={t.id}>#{t.name} ({t.fileCount})</Select.Item>
						{/each}
					</Select.Content>
				</Select.Root>

				<SelectButton {list} />
			{/snippet}
		</PageHeader>

		<div class="flex flex-wrap items-center gap-2" role="group" aria-label="Filter cepat">
			{#each [{ key: 'all', label: 'Semua file' }, { key: 'favorites', label: 'Favorit' }] as const as chip (chip.key)}
				<button
					type="button"
					aria-pressed={quickFilter === chip.key}
					onclick={() => setQuickFilter(chip.key)}
					class={[
						'inline-flex items-center rounded-full px-3 py-1.5 text-xs font-medium transition-colors duration-150',
						quickFilter === chip.key
							? 'bg-primary text-primary-foreground'
							: 'border bg-card text-muted-foreground hover:bg-muted'
					]}
				>
					{chip.label}
				</button>
			{/each}
			<button
				type="button"
				aria-expanded={showFilters}
				aria-controls="advanced-filters"
				onclick={() => (showFilters = !showFilters)}
				class={[
					'inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition-colors duration-150',
					advancedCount > 0
						? 'bg-tonal text-tonal-foreground'
						: 'border bg-card text-muted-foreground hover:bg-muted'
				]}
			>
				<SlidersIcon class="size-3.5" aria-hidden="true" />
				Filter lainnya
				{#if advancedCount > 0}
					<span class="font-mono tabular-nums">· {advancedCount}</span>
				{/if}
			</button>
		</div>

		{#if showFilters}
			<div
				id="advanced-filters"
				class="grid animate-in gap-4 rounded-lg border bg-card p-4 fade-in motion-reduce:animate-none sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_minmax(0,2fr)_auto]"
			>
				<div class="flex flex-col gap-1.5">
					<span class="text-xs font-medium text-muted-foreground" id="filter-type-label">
						Tipe file
					</span>
					<Select.Root type="single" bind:value={fileType} onValueChange={onFilterChange}>
						<Select.Trigger
							class="h-9 w-full rounded-md bg-card"
							aria-labelledby="filter-type-label"
						>
							{FILE_TYPES.find((t) => t.value === fileType)?.label ?? 'Semua tipe'}
						</Select.Trigger>
						<Select.Content>
							{#each FILE_TYPES as t (t.value)}
								<Select.Item value={t.value}>{t.label}</Select.Item>
							{/each}
						</Select.Content>
					</Select.Root>
				</div>

				{#each [{ label: 'Tanggal kejadian', key: 'event' }, { label: 'Tanggal upload', key: 'upload' }] as const as range (range.key)}
					<fieldset class="flex min-w-0 flex-col gap-1.5">
						<legend class="mb-1.5 text-xs font-medium text-muted-foreground">{range.label}</legend>
						<div class="flex items-center gap-2">
							{#if range.key === 'event'}
								<input
									type="date"
									bind:value={eventFrom}
									max={eventTo || undefined}
									onchange={onFilterChange}
									aria-label="Tanggal kejadian dari"
									class={dateInput}
								/>
								<span class="text-xs text-muted-foreground">s/d</span>
								<input
									type="date"
									bind:value={eventTo}
									min={eventFrom || undefined}
									onchange={onFilterChange}
									aria-label="Tanggal kejadian sampai"
									class={dateInput}
								/>
							{:else}
								<input
									type="date"
									bind:value={uploadFrom}
									max={uploadTo || undefined}
									onchange={onFilterChange}
									aria-label="Tanggal upload dari"
									class={dateInput}
								/>
								<span class="text-xs text-muted-foreground">s/d</span>
								<input
									type="date"
									bind:value={uploadTo}
									min={uploadFrom || undefined}
									onchange={onFilterChange}
									aria-label="Tanggal upload sampai"
									class={dateInput}
								/>
							{/if}
						</div>
					</fieldset>
				{/each}

				<div class="flex items-end">
					<button
						type="button"
						onclick={resetAdvanced}
						disabled={advancedCount === 0}
						class="inline-flex h-9 items-center gap-1.5 rounded-md px-3 text-sm font-medium text-muted-foreground transition-colors duration-150 hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-50"
					>
						<RotateCcwIcon class="size-4" aria-hidden="true" />
						Reset
					</button>
				</div>
			</div>
		{/if}
	</section>

	<StatusMessage error={list.error} notice={list.notice} />

	<section aria-label="Daftar file">
		{#if list.loading}
			<FileGridSkeleton />
		{:else if list.items.length === 0}
			<p class="py-12 text-center text-sm text-muted-foreground">
				{quickFilter === 'favorites'
					? 'Belum ada file favorit yang cocok.'
					: q || categoryId || tagId || advancedCount > 0
						? 'Tidak ada file yang cocok dengan filter ini.'
						: 'Belum ada file. Kirim file ke bot Telegram dulu.'}
			</p>
		{:else}
			<div class="flex flex-col gap-4">
				<FileGrid {list} {categoryName} />
				<LoadMore {list} />
			</div>
		{/if}
	</section>

	<SelectionBar {list} />
</div>
