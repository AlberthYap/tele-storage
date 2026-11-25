// Assigns each category/file a consistent accent color, hashed from its id — mirrors the
// color-coded category pattern (blue/pink/purple/teal/amber) from the design reference.
const PALETTE = [
	{ bg: 'bg-blue-100', text: 'text-blue-600', bar: 'bg-blue-500', dark: 'dark:bg-blue-500/15' },
	{ bg: 'bg-pink-100', text: 'text-pink-600', bar: 'bg-pink-500', dark: 'dark:bg-pink-500/15' },
	{
		bg: 'bg-violet-100',
		text: 'text-violet-600',
		bar: 'bg-violet-500',
		dark: 'dark:bg-violet-500/15'
	},
	{ bg: 'bg-teal-100', text: 'text-teal-600', bar: 'bg-teal-500', dark: 'dark:bg-teal-500/15' },
	{ bg: 'bg-amber-100', text: 'text-amber-600', bar: 'bg-amber-500', dark: 'dark:bg-amber-500/15' }
] as const;

export type AccentColor = (typeof PALETTE)[number];

export function accentFor(key: string | null | undefined): AccentColor {
	if (!key) return PALETTE[0];
	let hash = 0;
	for (let i = 0; i < key.length; i++) {
		hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
	}
	return PALETTE[hash % PALETTE.length];
}
