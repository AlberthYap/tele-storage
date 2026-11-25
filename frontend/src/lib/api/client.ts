import { auth } from './auth.svelte';

const PUBLIC_API_BASE_URL = import.meta.env.PUBLIC_API_BASE_URL as string;

export class ApiError extends Error {
	constructor(
		public status: number,
		public code: string,
		message: string
	) {
		super(message);
	}
}

type TokenPair = { accessToken: string; refreshToken: string };
type ErrorBody = { code?: string; message?: string };

async function parseErrorBody(res: Response): Promise<ErrorBody> {
	return (await res.json().catch(() => ({}))) as ErrorBody;
}

async function rawRequest(path: string, init: RequestInit): Promise<Response> {
	return fetch(`${PUBLIC_API_BASE_URL}${path}`, {
		...init,
		headers: {
			'Content-Type': 'application/json',
			...(auth.accessToken ? { Authorization: `Bearer ${auth.accessToken}` } : {}),
			...init.headers
		}
	});
}

let refreshing: Promise<boolean> | null = null;

async function tryRefresh(): Promise<boolean> {
	if (!auth.refreshToken) return false;
	refreshing ??= (async () => {
		try {
			const res = await fetch(`${PUBLIC_API_BASE_URL}/auth/refresh`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ refreshToken: auth.refreshToken })
			});
			if (!res.ok) {
				auth.clear();
				return false;
			}
			auth.setTokens((await res.json()) as TokenPair);
			return true;
		} finally {
			refreshing = null;
		}
	})();
	return refreshing;
}

async function fetchWithAuth(path: string, init: RequestInit = {}): Promise<Response> {
	let res = await rawRequest(path, init);

	if (res.status === 401 && auth.refreshToken) {
		const refreshed = await tryRefresh();
		if (refreshed) res = await rawRequest(path, init);
	}

	if (!res.ok) {
		const body = await parseErrorBody(res);
		throw new ApiError(res.status, body.code ?? 'UNKNOWN', body.message ?? res.statusText);
	}

	return res;
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
	const res = await fetchWithAuth(path, init);
	if (res.status === 204) return undefined as T;
	return res.json() as Promise<T>;
}

/** Fetches an authenticated binary resource and returns an object URL. Caller must revoke it. */
export async function fetchBlobUrl(path: string): Promise<string> {
	const res = await fetchWithAuth(path);
	const blob = await res.blob();
	return URL.createObjectURL(blob);
}

export const api = {
	get: <T>(path: string) => request<T>(path),
	post: <T>(path: string, body?: unknown) =>
		request<T>(path, {
			method: 'POST',
			body: body !== undefined ? JSON.stringify(body) : undefined
		}),
	patch: <T>(path: string, body?: unknown) =>
		request<T>(path, {
			method: 'PATCH',
			body: body !== undefined ? JSON.stringify(body) : undefined
		}),
	delete: <T>(path: string) => request<T>(path, { method: 'DELETE' })
};

export async function login(code: string): Promise<TokenPair> {
	const res = await fetch(`${PUBLIC_API_BASE_URL}/auth/login`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ code })
	});
	if (!res.ok) {
		const body = await parseErrorBody(res);
		throw new ApiError(res.status, body.code ?? 'UNKNOWN', body.message ?? res.statusText);
	}
	const tokens = (await res.json()) as TokenPair;
	auth.setTokens(tokens);
	return tokens;
}

export async function logout(): Promise<void> {
	if (auth.refreshToken) {
		await fetch(`${PUBLIC_API_BASE_URL}/auth/logout`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ refreshToken: auth.refreshToken })
		}).catch(() => {});
	}
	auth.clear();
}
