<script lang="ts">
	import './layout.css';
	import favicon from '#lib/assets/favicon.svg';
	import type { LayoutProps } from './$types';
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import AppSidebar from '$lib/components/app/app-sidebar.svelte';
	import * as Sidebar from '$lib/components/ui/sidebar/index.js';
	import MobileTopBar from '$lib/components/app/mobile-top-bar.svelte';
	import { auth, AUTH_STORAGE_KEYS } from '$lib/api/auth.svelte';

	let { children }: LayoutProps = $props();

	let ready = $state(false);

	onMount(async () => {
		auth.hydrate();
		// Wait for the redirect so protected pages never mount (and fire 401 requests) when logged out.
		if (!auth.isAuthenticated && page.url.pathname !== '/login') {
			await goto(resolve('/login'));
		}
		ready = true;
	});

	// Keep tabs in sync: a login, token rotation or logout in another tab updates this one too
	// (a logout there makes isAuthenticated false here, and the effect below redirects).
	onMount(() => {
		const onStorage = (e: StorageEvent) => {
			if (e.key === null || AUTH_STORAGE_KEYS.includes(e.key)) auth.hydrate();
		};
		window.addEventListener('storage', onStorage);
		return () => window.removeEventListener('storage', onStorage);
	});

	const isLoginPage = $derived(page.url.pathname === '/login');

	// Redirect if the session expires (refresh token rejected) while using the app.
	$effect(() => {
		if (ready && !auth.isAuthenticated && !isLoginPage) {
			void goto(resolve('/login'));
		}
	});
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
</svelte:head>

{#if !ready}
	<div class="flex min-h-svh items-center justify-center"></div>
{:else if isLoginPage}
	{@render children()}
{:else}
	<Sidebar.Provider style="--sidebar-width: 15rem">
		<AppSidebar />
		<Sidebar.Inset class="min-w-0 bg-background">
			<MobileTopBar />
			<div class="flex flex-1 flex-col gap-6 p-4 pb-24 sm:p-6 lg:p-8">
				{@render children()}
			</div>
		</Sidebar.Inset>
	</Sidebar.Provider>
{/if}
