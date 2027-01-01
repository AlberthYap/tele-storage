import { thumbHashToDataURL } from 'thumbhash';

/** Blurred placeholder redrawn locally from the ~25-byte ThumbHash: no request, paints instantly. */
export function previewDataUrl(hash: string | null): string | null {
	if (!hash) return null;
	try {
		return thumbHashToDataURL(Uint8Array.from(atob(hash), (c) => c.charCodeAt(0)));
	} catch {
		return null; // malformed hash: fall back to the plain placeholder
	}
}
