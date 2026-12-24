<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { onMount } from 'svelte';
	import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
	import SendIcon from '@lucide/svelte/icons/send';
	import MoonIcon from '@lucide/svelte/icons/moon';
	import SunIcon from '@lucide/svelte/icons/sun';
	import { login, ApiError } from '$lib/api/client';
	import BrandMark from '$lib/components/app/brand-mark.svelte';
	import OtpInput from '$lib/components/app/otp-input.svelte';
	import { theme } from '$lib/theme.svelte';

	const CODE_LENGTH = 8;
	// Optional: shows "@bot" and deep-links "Open Telegram" straight to the bot chat.
	const botUsername = (import.meta.env.PUBLIC_TELEGRAM_BOT_USERNAME as string | undefined)
		?.trim()
		.replace(/^@/, '');
	const telegramUrl = botUsername ? `https://t.me/${botUsername}` : 'https://t.me';

	let code = $state('');
	let error = $state<string | null>(null);
	let busy = $state(false);
	let verified = $state(false);
	let otp = $state<{ focus: () => void } | null>(null);

	onMount(() => otp?.focus());

	async function submit() {
		if (busy || code.length !== CODE_LENGTH) return;
		error = null;
		busy = true;
		try {
			await login(code);
			verified = true;
			await goto(resolve('/'));
		} catch (err) {
			if (err instanceof ApiError) {
				if (err.code === 'RATE_LIMITED') {
					error = 'Terlalu banyak percobaan. Coba lagi sebentar lagi.';
				} else if (err.status === 401) {
					error = 'Kode salah atau sudah kadaluarsa.';
				} else {
					error = 'Terjadi kesalahan server. Coba lagi.';
				}
			} else {
				error = 'Gagal menghubungi server.';
			}
			code = '';
			otp?.focus();
		} finally {
			busy = false;
		}
	}

	function handleSubmit(e: Event) {
		e.preventDefault();
		void submit();
	}
</script>

<div class="fixed top-4 right-4 z-30">
	<button
		type="button"
		onclick={() => theme.toggle()}
		class="inline-flex items-center gap-1 rounded-md border bg-card px-3 py-2 text-xs font-medium text-muted-foreground transition-colors duration-150 hover:bg-tonal"
	>
		{#if theme.isDark}
			<SunIcon class="size-[18px]" aria-hidden="true" />
			Light mode
		{:else}
			<MoonIcon class="size-[18px]" aria-hidden="true" />
			Dark mode
		{/if}
	</button>
</div>

<main class="flex min-h-svh flex-col items-center justify-center gap-6 p-4 sm:p-6">
	<article class="flex w-full max-w-md flex-col gap-6 rounded-lg border bg-card p-6 sm:p-8">
		<header class="flex flex-col items-center gap-2 text-center">
			<BrandMark class="size-12 rounded-lg" iconClass="size-[26px]" />
			<div class="flex flex-col gap-1">
				<h1 class="text-[26px] leading-8 font-bold tracking-tight text-balance">
					Masuk ke File Vault
				</h1>
				<p class="max-w-sm text-sm text-pretty text-muted-foreground">
					Kirim
					<code class="rounded-sm bg-secondary px-1.5 py-0.5 font-mono text-[13px] text-foreground">
						/login
					</code>
					ke bot Telegram, lalu masukkan kode 8 digit yang dikirimkan.
				</p>
			</div>
		</header>

		<form class="flex flex-col gap-6" onsubmit={handleSubmit}>
			<fieldset class="flex flex-col gap-2">
				<legend class="sr-only">Kode verifikasi 8 digit</legend>
				<div class="flex items-center justify-between">
					<span class="text-xs font-medium text-muted-foreground">Kode verifikasi</span>
					{#if botUsername}
						<span
							class="inline-flex items-center gap-1.5 rounded-full bg-tonal px-2.5 py-0.5 text-xs font-medium text-tonal-foreground"
						>
							<span class="size-1.5 rounded-full bg-primary" aria-hidden="true"></span>
							@{botUsername}
						</span>
					{/if}
				</div>
				<OtpInput
					bind:this={otp}
					bind:value={code}
					length={CODE_LENGTH}
					disabled={busy}
					invalid={!!error}
					oncomplete={() => void submit()}
				/>
			</fieldset>

			{#if error}
				<p class="-mt-3 text-sm text-destructive" role="alert">{error}</p>
			{/if}

			<button
				type="submit"
				disabled={busy || code.length !== CODE_LENGTH}
				class="inline-flex w-full items-center justify-center gap-2 rounded-md bg-primary px-6 py-3 text-sm font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card focus-visible:outline-none disabled:pointer-events-none disabled:opacity-60 dark:hover:text-white"
			>
				{busy ? 'Memeriksa...' : 'Masuk ke Vault'}
				{#if !busy}<ArrowRightIcon class="size-[18px]" aria-hidden="true" />{/if}
			</button>

			{#if verified}
				<div
					class="rounded-md bg-tonal p-2 text-center text-xs text-tonal-foreground"
					role="status"
				>
					Kode terverifikasi — membuka vault...
				</div>
			{/if}
		</form>

		<footer class="flex items-center justify-between gap-2 border-t border-secondary pt-4">
			<span class="text-xs text-muted-foreground">Kode berlaku 5 menit</span>
			<a
				href={telegramUrl}
				target="_blank"
				rel="noopener noreferrer"
				class="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
			>
				<SendIcon class="size-4" aria-hidden="true" />
				Buka Telegram
			</a>
		</footer>
	</article>

	<p class="text-center text-xs text-muted-foreground">
		File Vault · Arsip pribadi berbasis Telegram
	</p>
</main>
