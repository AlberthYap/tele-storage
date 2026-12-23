import { fetchBlob } from '$lib/api/client';

// Shared, decoded thumbnail cache. Cards come and go (navigation, filters), but the object URLs
// live here, so revisiting a page shows thumbnails instantly instead of re-downloading them and
// replaying the fade. The budget is in bytes, not entries: photos without a real thumbnail are
// served full-size (hundreds of KB each), so a count cap alone could pin ~100 MB of blobs.
// Least-recently-used entries are evicted (and their object URLs revoked) past the budget.
const MAX_BYTES = 30 * 1024 * 1024;

type Entry = { promise: Promise<string>; url: string | null; bytes: number };
const cache = new Map<string, Entry>();
let totalBytes = 0;

/** Already-decoded URL for this file, or null if it isn't ready yet. */
export function peekThumbnail(fileId: string): string | null {
	const hit = cache.get(fileId);
	if (!hit?.url) return null;
	touch(fileId, hit); // on screen again: keep it away from eviction
	return hit.url;
}

function touch(fileId: string, entry: Entry) {
	cache.delete(fileId);
	cache.set(fileId, entry);
}

/** Fetches (once) and decodes the thumbnail; resolves when it can be painted without a stall. */
export function loadThumbnail(fileId: string): Promise<string> {
	const hit = cache.get(fileId);
	if (hit) {
		touch(fileId, hit);
		return hit.promise;
	}

	const entry: Entry = { url: null, bytes: 0, promise: Promise.resolve('') };
	entry.promise = fetchBlob(`/files/${fileId}/thumbnail`).then(async (blob) => {
		const url = URL.createObjectURL(blob);
		// Decode off the main paint path so the fade-in isn't interrupted by a large image decode.
		const img = new Image();
		img.src = url;
		try {
			await img.decode();
		} catch (err) {
			// Not a displayable image: reject (so it isn't cached) and let the card show its icon.
			URL.revokeObjectURL(url);
			throw err;
		}
		if (cache.get(fileId) !== entry) {
			// evicted or cleared (logout) while loading: don't resurrect it
			URL.revokeObjectURL(url);
			return url;
		}
		entry.url = url;
		entry.bytes = blob.size;
		totalBytes += blob.size;
		evict(fileId);
		return url;
	});
	// Failed loads aren't cached, so a later visit can retry.
	entry.promise.catch(() => {
		if (cache.get(fileId) === entry) cache.delete(fileId);
	});

	cache.set(fileId, entry);
	return entry.promise;
}

function evict(keepId: string) {
	for (const [id, entry] of cache) {
		if (totalBytes <= MAX_BYTES) break;
		// never evict the one just added, or still-loading entries (nothing to free yet)
		if (id === keepId || !entry.url) continue;
		cache.delete(id);
		URL.revokeObjectURL(entry.url);
		totalBytes -= entry.bytes;
	}
}

/** Drop everything, e.g. on logout so another account never sees these images. */
export function clearThumbnails() {
	for (const { url } of cache.values()) if (url) URL.revokeObjectURL(url);
	cache.clear();
	totalBytes = 0;
}
