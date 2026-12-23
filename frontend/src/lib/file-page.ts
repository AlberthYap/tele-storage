import { getCategories } from '$lib/api/files';
import type { CategoryInfo } from '$lib/api/types';

/** Category id -> name lookup for file cards; a failure just hides the chips. */
export async function loadCategoryNames(): Promise<(id: string | null) => string | undefined> {
	let categories: CategoryInfo[] = [];
	try {
		categories = await getCategories();
	} catch {
		// cards render fine without category chips
	}
	const byId = new Map(categories.map((c) => [c.id, c.name]));
	return (id) => (id ? byId.get(id) : undefined);
}
