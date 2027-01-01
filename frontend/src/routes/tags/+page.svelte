<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import HashIcon from '@lucide/svelte/icons/hash';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import PencilIcon from '@lucide/svelte/icons/pencil';
	import TrashIcon from '@lucide/svelte/icons/trash-2';
	import * as Dialog from '$lib/components/ui/dialog/index.js';
	import { Skeleton } from '$lib/components/ui/skeleton/index.js';
	import PageHeader from '$lib/components/app/page-header.svelte';
	import StatusMessage from '$lib/components/app/status-message.svelte';
	import { ApiError } from '$lib/api/client';
	import { getTags, createTag, renameTag, deleteTag } from '$lib/api/files';
	import type { TagInfo } from '$lib/api/types';

	let tags = $state<TagInfo[]>([]);
	let loading = $state(true);
	let error = $state<string | null>(null);
	let notice = $state<string | null>(null);

	// One dialog drives create / rename / delete.
	type DialogMode = 'create' | 'rename' | 'delete';
	let dialogOpen = $state(false);
	let mode = $state<DialogMode>('create');
	let target = $state<TagInfo | null>(null);
	let name = $state('');
	let saving = $state(false);
	let dialogError = $state<string | null>(null);

	// The server stores tags in lower case; mirror that so the preview and "unchanged" check match.
	const normalized = $derived(name.trim().replace(/^#+/, '').toLowerCase());

	async function load() {
		try {
			tags = await getTags();
		} catch {
			error = 'Gagal memuat tag. Coba lagi.';
		} finally {
			loading = false;
		}
	}

	function open(next: DialogMode, tag: TagInfo | null = null) {
		mode = next;
		target = tag;
		name = tag?.name ?? '';
		dialogError = null;
		dialogOpen = true;
	}

	function messageFor(err: unknown, fallback: string) {
		if (err instanceof ApiError && err.status === 409) return err.message; // name taken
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
				await createTag(normalized);
				notice = `Tag #${normalized} dibuat.`;
			} else if (mode === 'rename' && target) {
				await renameTag(target.id, normalized);
				notice = `Tag diganti nama menjadi #${normalized}.`;
			} else if (mode === 'delete' && target) {
				await deleteTag(target.id);
				notice = `Tag #${target.name} dihapus.`;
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
		mode === 'delete' ||
			(normalized.length > 0 && normalized.length <= 100 && normalized !== target?.name)
	);

	const iconBtn =
		'relative z-10 flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors duration-150 hover:bg-muted hover:text-foreground';

	onMount(load);
</script>

<div class="mx-auto flex w-full max-w-7xl flex-col gap-6">
	<PageHeader
		title="Tags"
		count={loading ? undefined : tags.length}
		countLabel="tag"
		description="Label bebas untuk file. Klik tag untuk melihat file-nya."
	>
		{#snippet actions()}
			<button
				type="button"
				onclick={() => open('create')}
				class="inline-flex h-9 items-center gap-2 rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary-hover dark:hover:text-white"
			>
				<PlusIcon class="size-4" aria-hidden="true" />
				Tag baru
			</button>
		{/snippet}
	</PageHeader>

	<StatusMessage {error} {notice} />

	{#if loading}
		<div class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
			{#each Array(8) as _, i (i)}
				<Skeleton class="h-[60px] rounded-lg" />
			{/each}
		</div>
	{:else if tags.length === 0 && !error}
		<p class="py-12 text-center text-sm text-muted-foreground">
			Belum ada tag. Buat satu dengan tombol "Tag baru", atau tambahkan tag saat menyimpan file
			lewat bot.
		</p>
	{:else}
		<div class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
			{#each tags as tag (tag.id)}
				<!-- Same pattern as category cards: the link's ::after makes the whole card clickable,
				     the action buttons sit above it. -->
				<article
					class="relative flex animate-in items-center gap-3 rounded-lg border bg-card px-4 py-3 transition-colors duration-150 fade-in hover:border-border-strong motion-reduce:animate-none"
				>
					<HashIcon class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
					<div class="flex min-w-0 flex-1 items-baseline gap-2">
						<a
							href="{resolve('/')}?tag={tag.id}"
							class="truncate font-semibold after:absolute after:inset-0 after:rounded-lg focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-ring"
							title="#{tag.name}"
						>
							{tag.name}
						</a>
						<span class="shrink-0 font-mono text-xs text-muted-foreground tabular-nums">
							{tag.fileCount}
						</span>
					</div>
					<div class="flex shrink-0 items-center">
						<button
							type="button"
							class={iconBtn}
							onclick={() => open('rename', tag)}
							aria-label="Ubah nama tag {tag.name}"
							title="Ubah nama"
						>
							<PencilIcon class="size-4" />
						</button>
						<button
							type="button"
							class={[iconBtn, 'hover:text-destructive']}
							onclick={() => open('delete', tag)}
							aria-label="Hapus tag {tag.name}"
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
					{#if mode === 'create'}Tag baru{:else if mode === 'rename'}Ubah nama tag{:else}Hapus tag{/if}
				</Dialog.Title>
				<Dialog.Description>
					{#if mode === 'delete' && target}
						{#if target.fileCount > 0}
							#{target.name} akan dilepas dari {target.fileCount} file lalu dihapus. File-nya sendiri
							tidak ikut terhapus.
						{:else}
							#{target.name} akan dihapus.
						{/if}
					{:else}
						Huruf kecil, maksimal 100 karakter.
					{/if}
				</Dialog.Description>
			</Dialog.Header>

			{#if mode !== 'delete'}
				<div class="flex flex-col gap-1.5">
					<!-- svelte-ignore a11y_autofocus -->
					<input
						bind:value={name}
						maxlength={100}
						autofocus
						aria-label="Nama tag"
						placeholder="mis. kantor"
						class="w-full rounded-md border bg-card px-3 py-2 text-sm transition-colors duration-150 placeholder:text-placeholder focus:border-primary focus:ring-2 focus:ring-tonal focus:outline-none"
					/>
					{#if normalized && normalized !== name.trim()}
						<p class="text-xs text-muted-foreground">Disimpan sebagai #{normalized}</p>
					{/if}
				</div>
			{/if}

			{#if dialogError}
				<p class="text-sm text-destructive" role="alert">{dialogError}</p>
			{/if}

			<Dialog.Footer>
				<Dialog.Close
					type="button"
					class="inline-flex h-9 items-center rounded-md border bg-card px-4 text-sm font-medium transition-colors duration-150 hover:bg-muted"
				>
					Batal
				</Dialog.Close>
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
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
