<script lang="ts">
	let { error = null, notice = null }: { error?: string | null; notice?: string | null } = $props();
</script>

{#if error}
	<p class="text-sm text-destructive" role="alert">{error}</p>
{:else if notice}
	<p class="text-sm text-muted-foreground" role="status">{notice}</p>
{/if}
