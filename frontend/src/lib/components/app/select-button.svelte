<script lang="ts">
	import ListChecksIcon from '@lucide/svelte/icons/list-checks';
	import type { FileList } from '$lib/file-list.svelte';

	let { list }: { list: FileList } = $props();
</script>

<button
	type="button"
	onclick={() => (list.selecting ? list.stopSelecting() : list.startSelecting())}
	aria-pressed={list.selecting}
	disabled={list.items.length === 0}
	class={[
		'inline-flex h-9 items-center gap-2 rounded-md border px-3 text-sm font-medium transition-colors duration-150 disabled:pointer-events-none disabled:opacity-50',
		list.selecting ? 'border-primary bg-tonal text-tonal-foreground' : 'bg-card hover:bg-muted'
	]}
>
	<ListChecksIcon class="size-4" aria-hidden="true" />
	{list.selecting ? 'Selesai memilih' : 'Pilih file'}
</button>
