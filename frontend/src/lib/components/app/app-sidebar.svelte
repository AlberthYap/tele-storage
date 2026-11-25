<script lang="ts">
	import SearchIcon from '@lucide/svelte/icons/search';
	import FolderIcon from '@lucide/svelte/icons/folder';
	import ClockIcon from '@lucide/svelte/icons/clock';
	import StarIcon from '@lucide/svelte/icons/star';
	import BarChartIcon from '@lucide/svelte/icons/bar-chart-3';
	import VaultIcon from '@lucide/svelte/icons/vault';
	import LogOutIcon from '@lucide/svelte/icons/log-out';
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import * as Sidebar from '$lib/components/ui/sidebar/index.js';
	import { logout } from '$lib/api/client';

	async function handleLogout() {
		await logout();
		await goto(resolve('/login'));
	}

	const items = [
		{ title: 'Search', url: '/', icon: SearchIcon },
		{ title: 'Categories', url: '/categories', icon: FolderIcon },
		{ title: 'Recent', url: '/recent', icon: ClockIcon },
		{ title: 'Favorites', url: '/favorites', icon: StarIcon },
		{ title: 'Statistics', url: '/stats', icon: BarChartIcon }
	] as const;
</script>

<Sidebar.Root collapsible="icon">
	<Sidebar.Header>
		<Sidebar.Menu>
			<Sidebar.MenuItem>
				<Sidebar.MenuButton size="lg" class="pointer-events-none">
					{#snippet child({ props })}
						<div {...props}>
							<div
								class="flex aspect-square size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground"
							>
								<VaultIcon class="size-4" />
							</div>
							<div class="grid flex-1 text-left text-sm leading-tight">
								<span class="truncate font-semibold">File Vault</span>
								<span class="truncate text-xs text-muted-foreground">Telegram-backed storage</span>
							</div>
						</div>
					{/snippet}
				</Sidebar.MenuButton>
			</Sidebar.MenuItem>
		</Sidebar.Menu>
	</Sidebar.Header>
	<Sidebar.Content>
		<Sidebar.Group>
			<Sidebar.GroupContent>
				<Sidebar.Menu>
					{#each items as item (item.title)}
						<Sidebar.MenuItem>
							<Sidebar.MenuButton
								size="lg"
								isActive={page.url.pathname === item.url}
								tooltipContent={item.title}
							>
								{#snippet child({ props })}
									<a href={resolve(item.url)} {...props}>
										<item.icon />
										<span>{item.title}</span>
									</a>
								{/snippet}
							</Sidebar.MenuButton>
						</Sidebar.MenuItem>
					{/each}
				</Sidebar.Menu>
			</Sidebar.GroupContent>
		</Sidebar.Group>
	</Sidebar.Content>
	<Sidebar.Footer>
		<Sidebar.Menu>
			<Sidebar.MenuItem>
				<Sidebar.MenuButton size="lg" tooltipContent="Keluar" onclick={handleLogout}>
					<LogOutIcon />
					<span>Keluar</span>
				</Sidebar.MenuButton>
			</Sidebar.MenuItem>
		</Sidebar.Menu>
	</Sidebar.Footer>
</Sidebar.Root>
