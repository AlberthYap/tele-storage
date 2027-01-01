<script lang="ts">
	import FileGridSkeleton from '$lib/components/app/file-grid-skeleton.svelte';
	import { PAGE_SIZE, type FileList } from '$lib/file-list.svelte';

	let { list }: { list: FileList } = $props();

	// Infinite scroll: fetch the next page as the sentinel nears the viewport. The button stays as a
	// fallback (no IntersectionObserver, keyboard users, or after a failed page).
	let sentinel = $state<HTMLDivElement | null>(null);

	$effect(() => {
		// Re-observe after each page: an observer only reports changes, so a sentinel that is still
		// on screen once a short page lands would otherwise never trigger the next one.
		void list.items.length;
		if (!sentinel || list.loadingMore || typeof IntersectionObserver === 'undefined') return;
		const observer = new IntersectionObserver(
			(entries) => {
				if (entries.some((e) => e.isIntersecting) && !list.error) void list.more();
			},
			{ rootMargin: '600px 0px' }
		);
		observer.observe(sentinel);
		return () => observer.disconnect();
	});
</script>

{#if list.loadingMore}
	<FileGridSkeleton count={4} />
{/if}

{#if list.hasMore}
	<div bind:this={sentinel} class="flex justify-center py-2">
		{#if !list.loadingMore}
			<button
				type="button"
				onclick={() => {
					list.error = null;
					void list.more();
				}}
				class="inline-flex h-9 items-center rounded-md border bg-card px-4 text-sm font-medium transition-colors duration-150 hover:bg-muted"
			>
				Muat lebih banyak
				<span class="ml-2 font-mono text-xs text-muted-foreground tabular-nums">
					{list.items.length}/{list.total}
				</span>
			</button>
		{/if}
	</div>
{:else if list.items.length > PAGE_SIZE}
	<p class="py-2 text-center text-xs text-muted-foreground">
		Semua {list.items.length} file sudah ditampilkan.
	</p>
{/if}
