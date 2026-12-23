<script lang="ts">
	import type { Snippet } from 'svelte';

	let {
		title,
		count,
		countLabel = 'item',
		description,
		actions
	}: {
		title: string;
		/** Shown in mono next to the title once known (undefined while loading). */
		count?: number;
		countLabel?: string;
		description?: string;
		actions?: Snippet;
	} = $props();
</script>

<div class="flex flex-wrap items-center justify-between gap-2">
	<div class="flex min-w-0 flex-col gap-1">
		<div class="flex items-baseline gap-2">
			<h1
				class="truncate text-[28px] leading-[34px] font-bold tracking-tight sm:text-4xl sm:leading-[42px]"
			>
				{title}
			</h1>
			{#if count !== undefined}
				<span class="shrink-0 font-mono text-[13px] text-muted-foreground tabular-nums">
					{count}
					{countLabel}
				</span>
			{/if}
		</div>
		{#if description}
			<p class="text-sm text-muted-foreground">{description}</p>
		{/if}
	</div>
	{#if actions}
		<div class="flex flex-wrap items-center gap-2">{@render actions()}</div>
	{/if}
</div>
