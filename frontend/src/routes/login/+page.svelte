<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import VaultIcon from '@lucide/svelte/icons/vault';
	import { login, ApiError } from '$lib/api/client';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Input } from '$lib/components/ui/input/index.js';
	import * as Card from '$lib/components/ui/card/index.js';

	let code = $state('');
	let error = $state<string | null>(null);
	let busy = $state(false);

	async function handleSubmit(e: Event) {
		e.preventDefault();
		error = null;
		busy = true;
		try {
			await login(code.trim());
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
		} finally {
			busy = false;
		}
	}
</script>

<div class="flex min-h-svh w-full items-center justify-center p-4">
	<Card.Root class="w-full max-w-sm">
		<Card.Header class="items-center text-center">
			<div
				class="mb-2 flex size-10 items-center justify-center rounded-lg bg-primary text-primary-foreground"
			>
				<VaultIcon class="size-5" />
			</div>
			<Card.Title>Masuk ke File Vault</Card.Title>
			<Card.Description>
				Kirim perintah <code class="rounded bg-muted px-1 py-0.5 text-xs">/login</code> ke bot Telegram,
				lalu masukkan kode 6 digit yang dikirimkan.
			</Card.Description>
		</Card.Header>
		<Card.Content>
			<form class="flex flex-col gap-4" onsubmit={handleSubmit}>
				<Input
					bind:value={code}
					inputmode="numeric"
					autocomplete="one-time-code"
					aria-label="Kode login 6 digit"
					maxlength={6}
					placeholder="123456"
					autofocus
					class="text-center text-lg tracking-[0.3em]"
				/>
				{#if error}
					<p class="text-sm text-destructive">{error}</p>
				{/if}
				<Button type="submit" disabled={busy || code.trim().length !== 6} class="w-full">
					{busy ? 'Memeriksa...' : 'Masuk'}
				</Button>
			</form>
		</Card.Content>
	</Card.Root>
</div>
