<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import FolderIcon from '@lucide/svelte/icons/folder';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import PencilIcon from '@lucide/svelte/icons/pencil';
	import TrashIcon from '@lucide/svelte/icons/trash-2';
	import * as Dialog from '$lib/components/ui/dialog/index.js';
	import { Skeleton } from '$lib/components/ui/skeleton/index.js';
	import PageHeader from '$lib/components/app/page-header.svelte';
	import StatusMessage from '$lib/components/app/status-message.svelte';
	import { ApiError } from '$lib/api/client';
	import { getCategories, createCategory, renameCategory, deleteCategory } from '$lib/api/files';
	import { accentFor } from '$lib/colors';
	import type { CategoryInfo } from '$lib/api/types';

	let categories = $state<CategoryInfo[]>([]);
	let loading = $state(true);
	let error = $state<string | null>(null);
	let notice = $state<string | null>(null);

	// One dialog drives create / rename / delete.
	type DialogMode = 'create' | 'rename' | 'delete';
	let dialogOpen = $state(false);
	let mode = $state<DialogMode>('create');
	let target = $state<CategoryInfo | null>(null);
	let name = $state('');
	let saving = $state(false);
	let dialogError = $state<string | null>(null);

	const sorted = $derived([...categories].sort((a, b) => a.name.localeCompare(b.name, 'id')));
	const trimmed = $derived(name.trim());

	async function load() {
		try {
			categories = await getCategories();
		} catch {
			error = 'Gagal memuat kategori. Coba lagi.';
		} finally {
			loading = false;
		}
	}

	function open(next: DialogMode, category: CategoryInfo | null = null) {
		mode = next;
		target = category;
		name = category?.name ?? '';
		dialogError = null;
		dialogOpen = true;
	}

	function messageFor(err: unknown, fallback: string) {
		// 409: name taken / still in use; 429: per-user topic quota reached
		if (err instanceof ApiError && (err.status === 409 || err.status === 429)) return err.message;
		if (err instanceof ApiError && err.status === 422) return 'Nama tidak valid (1–100 karakter).';
		return fallback;
	}

	async function submit(e: Event) {
		e.preventDefault();
		if (saving) return;
		dialogError = null;
		notice = null;
		error = null;
		saving = true;
		try {
			if (mode === 'create') {
				const created = await createCategory(trimmed);
				if (created.topic === 'failed') {
					error = `Kategori "${trimmed}" dibuat, tapi topic Telegram gagal dibuat. Pastikan bot admin dengan izin Manage Topics.`;
				} else {
					notice =
						created.topic === 'created'
							? `Kategori & topic Telegram "${trimmed}" dibuat.`
							: `Kategori "${trimmed}" dibuat.`;
				}
			} else if (mode === 'rename' && target) {
				await renameCategory(target.id, trimmed);
				notice = `Kategori diganti nama menjadi "${trimmed}".`;
			} else if (mode === 'delete' && target) {
				await deleteCategory(target.id);
				notice = `Kategori "${target.name}" dihapus.`;
			}
			dialogOpen = false;
			await load();
		} catch (err) {
			dialogError = messageFor(err, 'Gagal menyimpan. Coba lagi.');
		} finally {
			saving = false;
		}
	}

	const canSubmit = $derived(
		mode === 'delete'
			? (target?.fileCount ?? 0) === 0
			: trimmed.length > 0 && trimmed.length <= 100 && trimmed !== target?.name
	);

	const iconBtn =
		'relative z-10 flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors duration-150 hover:bg-muted hover:text-foreground';

	onMount(load);
</script>

<div class="mx-auto flex w-full max-w-7xl flex-col gap-6">
	<PageHeader
		title="Categories"
		count={loading ? undefined : categories.length}
		countLabel="kategori"
		description="Kelompokkan file. Kategori baru juga bisa dibuat lewat bot dengan /newcategory."
	>
		{#snippet actions()}
			<button
				type="button"
				onclick={() => open('create')}
				class="inline-flex h-9 items-center gap-2 rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary-hover dark:hover:text-white"
			>
				<PlusIcon class="size-4" aria-hidden="true" />
				Kategori baru
			</button>
		{/snippet}
	</PageHeader>

	<StatusMessage {error} {notice} />

	{#if loading}
		<div class="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
			{#each Array(6) as _, i (i)}
				<Skeleton class="h-[88px] rounded-lg" />
			{/each}
		</div>
	{:else if categories.length === 0 && !error}
		<p class="py-12 text-center text-sm text-muted-foreground">
			Belum ada kategori. Buat satu dengan tombol "Kategori baru".
		</p>
	{:else}
		<div class="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
			{#each sorted as category (category.id)}
				{@const accent = accentFor(category.id)}
				<!-- The link's ::after covers the card so the whole card is clickable, while the action
				     buttons sit above it (z-10) instead of being nested inside the <a>. -->
				<article
					class="relative flex animate-in items-center gap-3 rounded-lg border bg-card p-4 transition-colors duration-150 fade-in hover:border-border-strong motion-reduce:animate-none"
				>
					<div
						class="flex size-10 shrink-0 items-center justify-center rounded-md bg-tonal"
						aria-hidden="true"
					>
						<FolderIcon class={['size-5', accent.text]} />
					</div>
					<div class="flex min-w-0 flex-1 flex-col">
						<a
							href={resolve('/categories/[id]', { id: category.id })}
							class="truncate font-semibold after:absolute after:inset-0 after:rounded-lg focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-ring"
							title={category.name}
						>
							{category.name}
						</a>
						<span class="font-mono text-xs text-muted-foreground tabular-nums">
							{category.fileCount} file
						</span>
					</div>
					<div class="flex shrink-0 items-center">
						<button
							type="button"
							class={iconBtn}
							onclick={() => open('rename', category)}
							aria-label="Ubah nama {category.name}"
							title="Ubah nama"
						>
							<PencilIcon class="size-4" />
						</button>
						<button
							type="button"
							class={[iconBtn, 'hover:text-destructive']}
							onclick={() => open('delete', category)}
							aria-label="Hapus {category.name}"
							title="Hapus"
						>
							<TrashIcon class="size-4" />
						</button>
					</div>
				</article>
			{/each}
		</div>
	{/if}
</div>

<Dialog.Root bind:open={dialogOpen}>
	<Dialog.Content class="sm:max-w-md">
		<form class="flex flex-col gap-4" onsubmit={submit}>
			<Dialog.Header>
				<Dialog.Title>
					{#if mode === 'create'}Kategori baru{:else if mode === 'rename'}Ubah nama kategori{:else}Hapus
						kategori{/if}
				</Dialog.Title>
				<Dialog.Description>
					{#if mode === 'delete' && target}
						{#if target.fileCount > 0}
							"{target.name}" masih berisi {target.fileCount} file. Pindahkan atau hapus file-nya dulu
							sebelum menghapus kategori ini.
						{:else}
							"{target.name}" akan dihapus. Tindakan ini tidak bisa dibatalkan.
						{/if}
					{:else}
						Nama maksimal 100 karakter.
					{/if}
				</Dialog.Description>
			</Dialog.Header>

			{#if mode !== 'delete'}
				<!-- svelte-ignore a11y_autofocus -->
				<input
					bind:value={name}
					maxlength={100}
					autofocus
					aria-label="Nama kategori"
					placeholder="mis. Dokumen kantor"
					class="w-full rounded-md border bg-card px-3 py-2 text-sm transition-colors duration-150 placeholder:text-placeholder focus:border-primary focus:ring-2 focus:ring-tonal focus:outline-none"
				/>
			{/if}

			{#if dialogError}
				<p class="text-sm text-destructive" role="alert">{dialogError}</p>
			{/if}

			<Dialog.Footer>
				<Dialog.Close
					type="button"
					class="inline-flex h-9 items-center rounded-md border bg-card px-4 text-sm font-medium transition-colors duration-150 hover:bg-muted"
				>
					{mode === 'delete' && (target?.fileCount ?? 0) > 0 ? 'Tutup' : 'Batal'}
				</Dialog.Close>
				{#if !(mode === 'delete' && (target?.fileCount ?? 0) > 0)}
					<button
						type="submit"
						disabled={!canSubmit || saving}
						class={[
							'inline-flex h-9 items-center rounded-md px-4 text-sm font-semibold transition-colors duration-150 disabled:pointer-events-none disabled:opacity-60',
							mode === 'delete'
								? 'bg-destructive text-white hover:opacity-90 dark:text-[#690005]'
								: 'bg-primary text-primary-foreground hover:bg-primary-hover dark:hover:text-white'
						]}
					>
						{#if saving}Menyimpan...{:else if mode === 'delete'}Hapus{:else}Simpan{/if}
					</button>
				{/if}
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
