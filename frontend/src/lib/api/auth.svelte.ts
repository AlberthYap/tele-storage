const ACCESS_KEY = 'tfv_access_token';
const REFRESH_KEY = 'tfv_refresh_token';

function readStorage(key: string): string | null {
	try {
		return localStorage.getItem(key);
	} catch {
		return null;
	}
}

function writeStorage(key: string, value: string | null) {
	try {
		if (value === null) localStorage.removeItem(key);
		else localStorage.setItem(key, value);
	} catch {
		// localStorage unavailable (private mode, SSR) — auth state just won't persist
	}
}

class AuthState {
	accessToken = $state<string | null>(null);
	refreshToken = $state<string | null>(null);

	get isAuthenticated() {
		return this.accessToken !== null;
	}

	hydrate() {
		this.accessToken = readStorage(ACCESS_KEY);
		this.refreshToken = readStorage(REFRESH_KEY);
	}

	setTokens(tokens: { accessToken: string; refreshToken: string }) {
		this.accessToken = tokens.accessToken;
		this.refreshToken = tokens.refreshToken;
		writeStorage(ACCESS_KEY, tokens.accessToken);
		writeStorage(REFRESH_KEY, tokens.refreshToken);
	}

	clear() {
		this.accessToken = null;
		this.refreshToken = null;
		writeStorage(ACCESS_KEY, null);
		writeStorage(REFRESH_KEY, null);
	}
}

export const auth = new AuthState();
