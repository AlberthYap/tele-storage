const PUBLIC_API_BASE_URL = import.meta.env.PUBLIC_API_BASE_URL as string;

// Backend liveness for the sidebar "Bot sync" indicator: the bot webhook lives in the same
// service, so a healthy API means updates from Telegram are being ingested.
export async function checkHealth(): Promise<boolean> {
	try {
		const res = await fetch(`${PUBLIC_API_BASE_URL}/healthz`, {
			signal: AbortSignal.timeout(5000)
		});
		return res.ok;
	} catch {
		return false;
	}
}
