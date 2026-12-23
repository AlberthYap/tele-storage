// Gives each category a consistent accent, hashed from its id. The design marks categories with a
// small colored dot inside a neutral tonal chip, using the primary / secondary / tertiary roles.
const PALETTE = [
	{ dot: 'bg-primary', text: 'text-primary' },
	{ dot: 'bg-favorite', text: 'text-favorite' },
	{ dot: 'bg-tertiary', text: 'text-tertiary' }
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
