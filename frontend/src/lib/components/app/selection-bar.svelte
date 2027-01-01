<script lang="ts">
	import SendIcon from '@lucide/svelte/icons/send';
	import XIcon from '@lucide/svelte/icons/x';
	import { MAX_BULK_RESEND } from '$lib/api/files';
	import type { FileList } from '$lib/file-list.svelte';

	let { list }: { list: FileList } = $props();

	const count = $derived(list.selected.size);
	const allLoadedSelected = $derived(
		list.items.length > 0 && list.items.every((i) => list.selected.has(i.id))
	);
</script>

{#if list.selecting}
	<!-- Sticks to the bottom of the viewport while scrolling the grid. -->
	<div
		class="sticky bottom-4 z-30 mx-auto flex w-full max-w-2xl animate-in flex-wrap items-center justify-between gap-3 rounded-lg border bg-card px-4 py-3 shadow-lg fade-in slide-in-from-bottom-2 motion-reduce:animate-none"
		role="region"
		aria-label="File terpilih"
	>
		<div class="flex items-center gap-3 text-sm">
			<span class="font-semibold tabular-nums" aria-live="polite">{count} dipilih</span>
			{#if !allLoadedSelected && count < MAX_BULK_RESEND}
				<button
					type="button"
					class="font-medium text-primary hover:underline"
					onclick={list.selectAllLoaded}
				>
					Pilih semua yang tampil
				</button>
			{:else if count > 0}
				<button
					type="button"
					class="font-medium text-muted-foreground hover:underline"
					onclick={() => list.selected.clear()}
				>
					Kosongkan
				</button>
			{/if}
		</div>
		<div class="flex items-center gap-2">
			<button
				type="button"
				onclick={list.stopSelecting}
				class="inline-flex h-9 items-center gap-1.5 rounded-md border bg-card px-3 text-sm font-medium transition-colors duration-150 hover:bg-muted"
			>
				<XIcon class="size-4" aria-hidden="true" />
				Batal
			</button>
			<button
				type="button"
				onclick={list.sendSelected}
				disabled={count === 0 || list.sending}
				class="inline-flex h-9 items-center gap-2 rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary-hover disabled:pointer-events-none disabled:opacity-60 dark:hover:text-white"
			>
				<SendIcon class="size-4" aria-hidden="true" />
				{list.sending ? 'Mengirim...' : 'Kirim ke Telegram'}
			</button>
		</div>
	</div>
{/if}
