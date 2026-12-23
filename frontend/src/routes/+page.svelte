<script lang="ts">
	import SearchIcon from '@lucide/svelte/icons/search';
	import { onMount, onDestroy } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import * as Select from '$lib/components/ui/select/index.js';
	import { Skeleton } from '$lib/components/ui/skeleton/index.js';
	import FileCard from '$lib/components/app/file-card.svelte';
	import { searchFiles, getCategories, getTags, setFavorite, resendFile } from '$lib/api/files';
	import { ApiError } from '$lib/api/client';
	import type { CategoryInfo, FileInfo, TagInfo } from '$lib/api/types';

	let items = $state<FileInfo[]>([]);
	let categories = $state<CategoryInfo[]>([]);
	let tags = $state<TagInfo[]>([]);
	let q = $state('');
	let categoryId = $state<string>('');
	let tagId = $state<string>('');
	let quickFilter = $state<'all' | 'favorites'>('all');
	let searchInput = $state<HTMLInputElement | null>(null);
	let loading = $state(true);
	let error = $state<string | null>(null);
	let notice = $state<string | null>(null);
	let searchTimer: ReturnType<typeof setTimeout>;
	onDestroy(() => clearTimeout(searchTimer));

	const categoryName = $derived((id: string | null) => categories.find((c) => c.id === id)?.name);

	// Each load gets a sequence number; only the latest response may update state,
	// so a slow earlier search can't overwrite results of a newer one.
	let loadSeq = 0;

	async function load() {
		const seq = ++loadSeq;
		error = null;
		try {
			const data = await searchFiles({
				q: q || undefined,
				categoryId: categoryId || undefined,
				tagIds: tagId ? [tagId] : undefined,
				favorite: quickFilter === 'favorites' || undefined
			});
			if (seq === loadSeq) items = data.items;
		} catch {
			if (seq === loadSeq) error = 'Gagal memuat data. Coba lagi.';
		} finally {
			if (seq === loadSeq) loading = false;
		}
	}

	function onInput() {
		clearTimeout(searchTimer);
		searchTimer = setTimeout(() => void load(), 300);
	}

	function onFilterChange() {
		clearTimeout(searchTimer);
		void load();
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

	const pendingFavorite = new SvelteSet<string>();

	async function handleToggleFavorite(file: FileInfo) {
		if (pendingFavorite.has(file.id)) return;
		pendingFavorite.add(file.id);
		const prev = file.isFavorite;
		const next = !prev;
		items = items.map((i) => (i.id === file.id ? { ...i, isFavorite: next } : i));
		try {
			await setFavorite(file.id, next);
			// In the Favorites view an unfavorited file no longer matches the filter.
			if (!next && quickFilter === 'favorites') items = items.filter((i) => i.id !== file.id);
		} catch {
			items = items.map((i) => (i.id === file.id ? { ...i, isFavorite: prev } : i));
			error = 'Gagal mengubah favorit. Coba lagi.';
		} finally {
			pendingFavorite.delete(file.id);
		}
	}

	async function handleResend(file: FileInfo) {
		error = null;
		notice = null;
		try {
			await resendFile(file.id);
			notice = `"${file.fileName}" dikirim ulang ke Telegram.`;
		} catch (err) {
			error =
				err instanceof ApiError && err.code === 'TELEGRAM_ERROR'
					? 'Gagal mengirim ulang ke Telegram. Coba lagi.'
					: 'Gagal mengirim ulang file.';
		}
	}

	onMount(async () => {
		loading = true;
		// Load filters and files independently: a failing /tags must not hide the file list.
		const [c, t] = await Promise.allSettled([getCategories(), getTags()]);
		if (c.status === 'fulfilled') categories = c.value;
		if (t.status === 'fulfilled') tags = t.value;
		await load();
		if (c.status === 'rejected' || t.status === 'rejected') {
			error = 'Gagal memuat kategori/tag. Coba lagi.';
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
		<div class="flex flex-wrap items-center justify-between gap-2">
			<div class="flex items-baseline gap-2">
				<h1
					class="text-[28px] leading-[34px] font-bold tracking-tight sm:text-4xl sm:leading-[42px]"
				>
					Search Files
				</h1>
				{#if !loading}
					<span class="font-mono text-[13px] text-muted-foreground tabular-nums">
						{items.length} item
					</span>
				{/if}
			</div>

			<div class="flex flex-wrap items-center gap-2">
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
			</div>
		</div>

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
		</div>
	</section>

	{#if error}
		<p class="text-sm text-destructive" role="alert">{error}</p>
	{:else if notice}
		<p class="text-sm text-muted-foreground" role="status">{notice}</p>
	{/if}

	<section aria-label="Daftar file">
		{#if loading}
			<div class="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4">
				{#each Array(8) as _, i (i)}
					<div class="overflow-hidden rounded-lg border bg-card">
						<Skeleton class="aspect-[4/3] w-full rounded-none" />
						<div class="flex flex-col gap-2 p-4">
							<Skeleton class="h-5 w-3/4" />
							<Skeleton class="h-3 w-1/2" />
						</div>
					</div>
				{/each}
			</div>
		{:else if items.length === 0}
			<p class="py-12 text-center text-sm text-muted-foreground">
				{quickFilter === 'favorites'
					? 'Belum ada file favorit yang cocok.'
					: q || categoryId || tagId
						? 'Tidak ada file yang cocok dengan filter ini.'
						: 'Belum ada file. Kirim file ke bot Telegram dulu.'}
			</p>
		{:else}
			<div
				class="grid grid-cols-1 items-stretch gap-4 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4"
			>
				{#each items as file (file.id)}
					<FileCard
						{file}
						categoryName={categoryName(file.categoryId)}
						onToggleFavorite={handleToggleFavorite}
						onResend={handleResend}
					/>
				{/each}
			</div>
		{/if}
	</section>
</div>
