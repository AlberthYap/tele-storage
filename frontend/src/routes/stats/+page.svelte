<script lang="ts">
	import { onMount } from 'svelte';
	import { Skeleton } from '$lib/components/ui/skeleton/index.js';
	import PageHeader from '$lib/components/app/page-header.svelte';
	import StatusMessage from '$lib/components/app/status-message.svelte';
	import { getStats } from '$lib/api/files';
	import type { Stats } from '$lib/api/types';

	let stats = $state<Stats | null>(null);
	let loading = $state(true);
	let error = $state<string | null>(null);

	const TYPE_LABELS: Record<string, string> = {
		photo: 'Foto',
		document: 'Dokumen',
		video: 'Video',
		audio: 'Audio',
		lainnya: 'Lainnya'
	};

	const nf = new Intl.NumberFormat('id-ID');

	const tiles = $derived(
		stats
			? [
					{ label: 'Total file', value: stats.totalFiles },
					{ label: '7 hari terakhir', value: stats.last7Days, hint: 'file diupload' },
					{ label: '30 hari terakhir', value: stats.last30Days, hint: 'file diupload' },
					{ label: 'Kategori', value: stats.totalCategories },
					{ label: 'Tag', value: stats.totalTags }
				]
			: []
	);

	// One series (count per file type): a single hue, sorted by size, values labelled on each bar.
	const bars = $derived.by(() => {
		if (!stats) return [];
		const rows = [...stats.byFileType].sort((a, b) => b.count - a.count);
		const max = Math.max(1, ...rows.map((r) => r.count));
		const total = rows.reduce((sum, r) => sum + r.count, 0) || 1;
		return rows.map((r) => ({
			label: TYPE_LABELS[r.fileType] ?? r.fileType,
			count: r.count,
			width: (r.count / max) * 100,
			share: Math.round((r.count / total) * 100)
		}));
	});

	onMount(async () => {
		try {
			stats = await getStats();
		} catch {
			error = 'Gagal memuat statistik. Coba lagi.';
		} finally {
			loading = false;
		}
	});
</script>

<div class="mx-auto flex w-full max-w-7xl flex-col gap-6">
	<PageHeader title="Statistics" description="Ringkasan isi vault Anda." />

	<StatusMessage {error} />

	{#if loading}
		<div class="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-5">
			{#each Array(5) as _, i (i)}
				<Skeleton class="h-[104px] rounded-lg" />
			{/each}
		</div>
		<Skeleton class="h-56 rounded-lg" />
	{:else if stats}
		<section aria-label="Ringkasan" class="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-5">
			{#each tiles as tile (tile.label)}
				<div
					class="flex animate-in flex-col gap-1 rounded-lg border bg-card p-4 fade-in motion-reduce:animate-none"
				>
					<span class="text-xs font-medium text-muted-foreground">{tile.label}</span>
					<span class="font-heading text-4xl leading-[42px] font-bold tabular-nums">
						{nf.format(tile.value)}
					</span>
					{#if tile.hint}
						<span class="text-xs text-muted-foreground">{tile.hint}</span>
					{/if}
				</div>
			{/each}
		</section>

		<section
			aria-labelledby="by-type-title"
			class="flex flex-col gap-4 rounded-lg border bg-card p-4 sm:p-6"
		>
			<h2 id="by-type-title" class="font-sans text-base font-semibold">File per jenis</h2>
			{#if bars.length === 0}
				<p class="text-sm text-muted-foreground">Belum ada file.</p>
			{:else}
				<!-- Every value is printed next to its bar, so the chart doubles as its own table. -->
				<ul class="flex flex-col gap-3">
					{#each bars as bar (bar.label)}
						<li
							class="grid grid-cols-[5.5rem_1fr_auto] items-center gap-3"
							title="{bar.label}: {nf.format(bar.count)} file ({bar.share}%)"
						>
							<span class="truncate text-sm">{bar.label}</span>
							<div class="h-2.5 rounded-full bg-muted" aria-hidden="true">
								<div
									class="h-full rounded-r-[4px] bg-chart-1 transition-[width] duration-500 ease-out motion-reduce:transition-none"
									style="width: {bar.width}%"
								></div>
							</div>
							<span class="text-right font-mono text-xs text-muted-foreground tabular-nums">
								<span class="text-sm font-semibold text-foreground">{nf.format(bar.count)}</span>
								· {bar.share}%
							</span>
						</li>
					{/each}
				</ul>
			{/if}
		</section>
	{/if}
</div>
