import { useEffect } from 'react';

type TelegramWebApp = {
	colorScheme: 'light' | 'dark';
	ready(): void;
	expand(): void;
	onEvent(event: 'themeChanged', callback: () => void): void;
	offEvent(event: 'themeChanged', callback: () => void): void;
};

declare global {
	interface Window {
		Telegram?: { WebApp?: TelegramWebApp };
	}
}

let sdk: Promise<TelegramWebApp | undefined> | undefined;

function loadTelegram() {
	if (window.Telegram?.WebApp) return Promise.resolve(window.Telegram.WebApp);
	const launchParams = new URLSearchParams(location.hash.slice(1));
	const query = new URLSearchParams(location.search);
	if (!launchParams.has('tgWebAppVersion') && !query.has('tgWebAppVersion')) return Promise.resolve(undefined);

	return sdk ??= new Promise((resolve) => {
		const script = document.createElement('script');
		script.src = 'https://telegram.org/js/telegram-web-app.js';
		script.onload = () => resolve(window.Telegram?.WebApp);
		script.onerror = () => resolve(undefined);
		document.head.append(script);
	});
}

export function useTelegram() {
	useEffect(() => {
		let active = true;
		let app: TelegramWebApp | undefined;
		function theme() {
			if (app) document.documentElement.style.colorScheme = app.colorScheme;
		}
		void loadTelegram().then((telegram) => {
			if (!active || !telegram) return;
			app = telegram;
			theme();
			app.onEvent('themeChanged', theme);
			app.ready();
			app.expand();
		});
		return () => {
			active = false;
			app?.offEvent('themeChanged', theme);
			document.documentElement.style.removeProperty('color-scheme');
		};
	}, []);
}
