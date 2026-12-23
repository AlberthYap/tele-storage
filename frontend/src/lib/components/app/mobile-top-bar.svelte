<script lang="ts">
	import MenuIcon from '@lucide/svelte/icons/menu';
	import MoonIcon from '@lucide/svelte/icons/moon';
	import SunIcon from '@lucide/svelte/icons/sun';
	import * as Sidebar from '$lib/components/ui/sidebar/index.js';
	import BrandMark from '$lib/components/app/brand-mark.svelte';
	import { theme } from '$lib/theme.svelte';

	const sidebar = Sidebar.useSidebar();

	const iconBtn =
		'inline-flex size-9 items-center justify-center rounded-md border bg-card text-muted-foreground transition-colors duration-150 hover:bg-accent';
</script>

<header
	class="sticky top-0 z-30 flex items-center justify-between border-b bg-sidebar px-4 py-3 md:hidden"
>
	<div class="flex items-center gap-2">
		<BrandMark class="size-8" iconClass="size-[18px]" />
		<span class="font-heading text-base font-semibold">File Vault</span>
	</div>
	<div class="flex items-center gap-1">
		<button
			type="button"
			class={iconBtn}
			aria-label={theme.isDark ? 'Ganti ke light mode' : 'Ganti ke dark mode'}
			onclick={() => theme.toggle()}
		>
			{#if theme.isDark}<SunIcon class="size-[18px]" />{:else}<MoonIcon class="size-[18px]" />{/if}
		</button>
		<button
			type="button"
			class={iconBtn}
			aria-label="Buka menu navigasi"
			aria-expanded={sidebar.openMobile}
			onclick={() => sidebar.toggle()}
		>
			<MenuIcon class="size-5" />
		</button>
	</div>
</header>
