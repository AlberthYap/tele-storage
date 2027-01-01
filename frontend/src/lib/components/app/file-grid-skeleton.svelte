<script lang="ts">
	import { Skeleton } from '$lib/components/ui/skeleton/index.js';

	let { count = 8 }: { count?: number } = $props();
</script>

<div class="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4" aria-busy="true">
	{#each Array(count) as _, i (i)}
		<div class="overflow-hidden rounded-lg border bg-card">
			<Skeleton class="aspect-[4/3] w-full rounded-none" />
			<div class="flex flex-col gap-2 p-4">
				<Skeleton class="h-5 w-3/4" />
				<Skeleton class="h-3 w-1/2" />
			</div>
		</div>
	{/each}
</div>
