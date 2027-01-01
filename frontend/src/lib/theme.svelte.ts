// Light/dark preference. app.html applies the stored choice before first paint (no flash);
// this store keeps it reactive and persists toggles. Without a stored choice, follow the OS.
const STORAGE_KEY = 'theme';

type Mode = 'light' | 'dark';

function initialMode(): Mode {
	if (typeof document === 'undefined') return 'light';
	return document.documentElement.classList.contains('dark') ? 'dark' : 'light';
}

class Theme {
	mode = $state<Mode>(initialMode());

	get isDark() {
		return this.mode === 'dark';
	}

	toggle() {
		this.set(this.isDark ? 'light' : 'dark');
	}

	set(mode: Mode) {
		this.mode = mode;
		document.documentElement.classList.toggle('dark', mode === 'dark');
		try {
			localStorage.setItem(STORAGE_KEY, mode);
		} catch {
			// storage unavailable (private mode): the choice just won't persist
		}
	}
}

export const theme = new Theme();
