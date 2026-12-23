<script lang="ts">
	// Six single-digit boxes that behave like one field: typing advances, Backspace goes back,
	// arrows move, and pasting (or OS one-time-code autofill into any box) spreads the digits.
	let {
		value = $bindable(''),
		length = 6,
		disabled = false,
		invalid = false,
		oncomplete
	}: {
		value?: string;
		length?: number;
		disabled?: boolean;
		invalid?: boolean;
		oncomplete?: (code: string) => void;
	} = $props();

	let inputs = $state<HTMLInputElement[]>([]);

	const digits = $derived(Array.from({ length }, (_, i) => value[i] ?? ''));

	export function focus() {
		inputs[Math.min(value.length, length - 1)]?.focus();
	}

	function setFrom(index: number, raw: string) {
		const incoming = raw.replace(/\D/g, '');
		if (!incoming) return;
		// Overwrite from `index` onward (typing replaces one digit, pasting several), keeping the
		// digits before and after the overwritten span — editing a middle box must not wipe the rest.
		const next = (value.slice(0, index) + incoming + value.slice(index + incoming.length)).slice(
			0,
			length
		);
		value = next;
		inputs[Math.min(index + incoming.length, next.length, length - 1)]?.focus();
		if (next.length === length) oncomplete?.(next);
	}

	function onInput(index: number, e: Event) {
		const el = e.currentTarget as HTMLInputElement;
		const typed = el.value;
		// Re-render from state; the browser may have put several chars (autofill) into one box.
		el.value = digits[index];
		setFrom(index, typed.length > 1 && digits[index] ? typed.replace(digits[index], '') : typed);
	}

	function onKeydown(index: number, e: KeyboardEvent) {
		if (e.key === 'Backspace') {
			e.preventDefault();
			if (digits[index]) {
				value = value.slice(0, index) + value.slice(index + 1);
			} else if (index > 0) {
				value = value.slice(0, index - 1) + value.slice(index);
				inputs[index - 1]?.focus();
			}
		} else if (e.key === 'ArrowLeft' && index > 0) {
			e.preventDefault();
			inputs[index - 1]?.focus();
		} else if (e.key === 'ArrowRight' && index < length - 1) {
			e.preventDefault();
			inputs[Math.min(index + 1, value.length)]?.focus();
		}
	}

	function onPaste(index: number, e: ClipboardEvent) {
		e.preventDefault();
		setFrom(index, e.clipboardData?.getData('text') ?? '');
	}

	function onFocus(index: number, e: FocusEvent) {
		// No gaps: focusing past the first empty box jumps back to it.
		if (index > value.length) inputs[value.length]?.focus();
		else (e.currentTarget as HTMLInputElement).select();
	}
</script>

<div class="grid gap-2" style="grid-template-columns: repeat({length}, minmax(0, 1fr))">
	{#each digits as digit, i (i)}
		<input
			bind:this={inputs[i]}
			value={digit}
			type="text"
			inputmode="numeric"
			pattern="[0-9]*"
			autocomplete={i === 0 ? 'one-time-code' : 'off'}
			maxlength={length}
			placeholder="·"
			aria-label="Digit {i + 1} dari {length}"
			aria-invalid={invalid || undefined}
			{disabled}
			oninput={(e) => onInput(i, e)}
			onkeydown={(e) => onKeydown(i, e)}
			onpaste={(e) => onPaste(i, e)}
			onfocus={(e) => onFocus(i, e)}
			class={[
				'h-12 w-full rounded-md border bg-card text-center font-mono text-[22px] leading-7 font-semibold tabular-nums transition-colors duration-150 placeholder:text-placeholder focus:border-primary focus:ring-2 focus:ring-tonal focus:outline-none disabled:opacity-60 sm:h-14 dark:bg-muted',
				invalid && 'border-destructive'
			]}
		/>
	{/each}
</div>
