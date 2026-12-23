<script lang="ts">
	import SearchIcon from '@lucide/svelte/icons/search';
	import { onMount, onDestroy } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import { Input } from '$lib/components/ui/input/index.js';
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
				tagIds: tagId ? [tagId] : undefined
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

	const pendingFavorite = new SvelteSet<string>();

	async function handleToggleFavorite(file: FileInfo) {
		if (pendingFavorite.has(file.id)) return;
		pendingFavorite.add(file.id);
		const prev = file.isFavorite;
		const next = !prev;
		items = items.map((i) => (i.id === file.id ? { ...i, isFavorite: next } : i));
		try {
			await setFavorite(file.id, next);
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

<div class="mx-auto flex w-full max-w-6xl flex-col gap-4">
	<div class="relative">
		<SearchIcon class="absolute top-1/2 left-4 size-4 -translate-y-1/2 text-muted-foreground" />
		<Input
			bind:value={q}
			oninput={onInput}
			aria-label="Cari file"
			placeholder="Cari nama file atau caption..."
			class="h-11 rounded-full pl-11"
		/>
	</div>

	<div>
		<h1 class="text-xl font-semibold">Search Files</h1>
	</div>

	<div class="flex flex-wrap gap-2">
		<Select.Root type="single" bind:value={categoryId} onValueChange={onFilterChange}>
			<Select.Trigger class="w-[180px] rounded-full">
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
			<Select.Trigger class="w-[180px] rounded-full">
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

	{#if error}
		<p class="text-sm text-destructive" role="alert">{error}</p>
	{:else if notice}
		<p class="text-sm text-muted-foreground" role="status">{notice}</p>
	{/if}

	{#if loading}
		<div class="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
			{#each Array(10) as _, i (i)}
				<Skeleton class="aspect-square w-full rounded-2xl" />
			{/each}
		</div>
	{:else if items.length === 0}
		<p class="py-12 text-center text-sm text-muted-foreground">
			Belum ada hasil. Kirim file ke bot Telegram dulu.
		</p>
	{:else}
		<div class="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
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
</div>
