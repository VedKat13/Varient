import { useEffect, useState } from 'react';

export default function PwaInstallInstructions() {
	const [installed, setInstalled] = useState(false);
	const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent)
		|| (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
	const isAndroid = /android/i.test(navigator.userAgent);

	useEffect(() => {
		const standaloneQuery = window.matchMedia('(display-mode: standalone)');
		const updateInstalled = () => setInstalled(standaloneQuery.matches || navigator.standalone === true);
		const handleInstalled = () => setInstalled(true);
		updateInstalled();
		standaloneQuery.addEventListener?.('change', updateInstalled);
		window.addEventListener('appinstalled', handleInstalled);
		return () => {
			standaloneQuery.removeEventListener?.('change', updateInstalled);
			window.removeEventListener('appinstalled', handleInstalled);
		};
	}, []);

	if (installed) return null;
	return (
		<div className="sidebar-install-help">
			<div className="sidebar-label">Install Varient</div>
			<p>
				{isIos
					? <>Tap <strong>Share</strong>, then <strong>Add to Home Screen</strong>.</>
					: isAndroid
						? <>Open the browser menu and choose <strong>Install app</strong> or <strong>Add to Home screen</strong>.</>
						: <>Open the browser menu and choose <strong>Install Varient</strong>. You can also use the install icon in the address bar.</>}
			</p>
		</div>
	);
}
