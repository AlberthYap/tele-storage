<script lang="ts">
	import ArchiveIcon from '@lucide/svelte/icons/archive';
	import type { ClassValue } from 'svelte/elements';

	let { class: className, iconClass = 'size-5' }: { class?: ClassValue; iconClass?: string } =
		$props();
</script>

<div
	class={[
		'flex shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground',
		className
	]}
	aria-hidden="true"
>
	<ArchiveIcon class={iconClass} />
</div>
