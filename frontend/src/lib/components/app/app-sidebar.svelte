<script lang="ts">
	import SearchIcon from '@lucide/svelte/icons/search';
	import FolderIcon from '@lucide/svelte/icons/folder';
	import HashIcon from '@lucide/svelte/icons/hash';
	import ClockIcon from '@lucide/svelte/icons/clock';
	import StarIcon from '@lucide/svelte/icons/star';
	import BarChartIcon from '@lucide/svelte/icons/chart-no-axes-column';
	import LogOutIcon from '@lucide/svelte/icons/log-out';
	import MoonIcon from '@lucide/svelte/icons/moon';
	import SunIcon from '@lucide/svelte/icons/sun';
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import * as Sidebar from '$lib/components/ui/sidebar/index.js';
	import BrandMark from '$lib/components/app/brand-mark.svelte';
	import { logout } from '$lib/api/client';
	import { checkHealth } from '$lib/api/health';
	import { clearThumbnails } from '$lib/thumbnail-cache';
	import { theme } from '$lib/theme.svelte';

	const sidebar = Sidebar.useSidebar();

	async function handleLogout() {
		await logout();
		clearThumbnails();
		await goto(resolve('/login'));
	}

	const items = [
		{ title: 'Search', url: '/', icon: SearchIcon },
		{ title: 'Categories', url: '/categories', icon: FolderIcon },
		{ title: 'Tags', url: '/tags', icon: HashIcon },
		{ title: 'Recent', url: '/recent', icon: ClockIcon },
		{ title: 'Favorites', url: '/favorites', icon: StarIcon },
		{ title: 'Statistics', url: '/stats', icon: BarChartIcon }
	] as const;

	// null = not checked yet
	let online = $state<boolean | null>(null);

	onMount(() => {
		const poll = async () => (online = await checkHealth());
		void poll();
		const timer = setInterval(() => void poll(), 60_000);
		return () => clearInterval(timer);
	});

	const itemClass =
		'h-10 gap-3 rounded-md px-3 text-sm font-semibold text-sidebar-foreground transition-colors duration-150 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground data-active:bg-tonal data-active:font-semibold data-active:text-sidebar-primary [&_svg]:size-5';
</script>

<Sidebar.Root collapsible="offcanvas" class="border-sidebar-border">
	<Sidebar.Header class="p-4 pb-2">
		<div class="flex items-center gap-2 px-2 py-1">
			<BrandMark class="size-9" />
			<div class="flex min-w-0 flex-col">
				<span class="font-heading text-base leading-tight font-semibold text-foreground">
					File Vault
				</span>
				<span class="text-xs text-muted-foreground">Telegram storage</span>
			</div>
		</div>
	</Sidebar.Header>

	<Sidebar.Content class="px-4 pt-4">
		<nav aria-label="Navigasi vault">
			<Sidebar.Menu class="gap-1">
				{#each items as item (item.title)}
					{@const active =
						item.url === '/'
							? page.url.pathname === '/'
							: page.url.pathname === item.url || page.url.pathname.startsWith(`${item.url}/`)}
					<Sidebar.MenuItem>
						<Sidebar.MenuButton isActive={active} class={itemClass}>
							{#snippet child({ props })}
								<a
									href={resolve(item.url)}
									aria-current={active ? 'page' : undefined}
									onclick={() => sidebar.setOpenMobile(false)}
									{...props}
								>
									<item.icon />
									<span>{item.title}</span>
								</a>
							{/snippet}
						</Sidebar.MenuButton>
					</Sidebar.MenuItem>
				{/each}
			</Sidebar.Menu>
		</nav>
	</Sidebar.Content>

	<Sidebar.Footer class="p-4">
		<div class="flex flex-col gap-1 border-t border-sidebar-border pt-4">
			<div class="flex items-center justify-between rounded-md bg-accent px-3 py-2">
				<span class="text-xs text-muted-foreground">Bot sync</span>
				<span
					class={[
						'inline-flex items-center gap-1 text-xs font-medium',
						online === false ? 'text-destructive' : 'text-primary'
					]}
					role="status"
				>
					<span
						class={[
							'size-1.5 rounded-full',
							online === false ? 'bg-destructive' : 'bg-primary',
							online === null && 'animate-pulse'
						]}
						aria-hidden="true"
					></span>
					{online === null ? 'Memeriksa' : online ? 'Online' : 'Offline'}
				</span>
			</div>
			<Sidebar.Menu class="gap-1">
				<Sidebar.MenuItem>
					<Sidebar.MenuButton class={itemClass} onclick={() => theme.toggle()}>
						{#if theme.isDark}
							<SunIcon />
							<span>Light mode</span>
						{:else}
							<MoonIcon />
							<span>Dark mode</span>
						{/if}
					</Sidebar.MenuButton>
				</Sidebar.MenuItem>
				<Sidebar.MenuItem>
					<Sidebar.MenuButton class={itemClass} onclick={handleLogout}>
						<LogOutIcon />
						<span>Sign out</span>
					</Sidebar.MenuButton>
				</Sidebar.MenuItem>
			</Sidebar.Menu>
		</div>
	</Sidebar.Footer>
</Sidebar.Root>
