import { useEffect, useState } from 'react';

export default function PwaInstallControl() {
	const [installPrompt, setInstallPrompt] = useState(null);
	const [showInstallHelp, setShowInstallHelp] = useState(false);
	const [installed, setInstalled] = useState(false);
	const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent)
		|| (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
	const isAndroid = /android/i.test(navigator.userAgent);

	useEffect(() => {
		const standaloneQuery = window.matchMedia('(display-mode: standalone)');
		const updateInstalled = () => setInstalled(standaloneQuery.matches || navigator.standalone === true);
		const capturePrompt = (event) => {
			event.preventDefault();
			setInstallPrompt(event);
		};
		const handleInstalled = () => {
			setInstalled(true);
			setInstallPrompt(null);
		};
		updateInstalled();
		standaloneQuery.addEventListener?.('change', updateInstalled);
		window.addEventListener('beforeinstallprompt', capturePrompt);
		window.addEventListener('appinstalled', handleInstalled);
		return () => {
			standaloneQuery.removeEventListener?.('change', updateInstalled);
			window.removeEventListener('beforeinstallprompt', capturePrompt);
			window.removeEventListener('appinstalled', handleInstalled);
		};
	}, []);

	async function install() {
		if (isIos || !installPrompt) {
			setShowInstallHelp((current) => !current);
			return;
		}
		await installPrompt.prompt();
		await installPrompt.userChoice;
		setInstallPrompt(null);
	}

	if (installed || (!isIos && !isAndroid && !installPrompt)) return null;
	return (
		<div className="pwa-install-control">
			<button className="button-secondary" type="button" onClick={() => void install()} aria-expanded={showInstallHelp}>
				Install app
			</button>
			{showInstallHelp && (
				<div className="pwa-install-help" role="status">
					{isIos
						? <>On iPhone: tap <strong>Share</strong>, then <strong>Add to Home Screen</strong>.</>
						: <>Open the browser menu and choose <strong>Install app</strong> or <strong>Add to Home screen</strong>.</>}
				</div>
			)}
		</div>
	);
}
