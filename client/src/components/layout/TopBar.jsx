import { Children, Fragment, cloneElement, isValidElement, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';

function actionLabel(children) {
	return Children.toArray(children).map((child) => {
		if (typeof child === 'string' || typeof child === 'number') return String(child);
		if (isValidElement(child)) return actionLabel(child.props.children);
		return '';
	}).join(' ').replace(/\s+/g, ' ').trim();
}

function actionIcon(label) {
	const normalized = label.toLowerCase();
	let path;
	if (normalized.includes('download')) {
		path = <><path d="M12 3v12m0 0 5-5m-5 5-5-5" /><path d="M5 17v4h14v-4" /></>;
	} else if (normalized.includes('commit') || normalized.includes('save')) {
		path = <><path d="M5 3h11l3 3v15H5z" /><path d="M8 3v6h8V4M8 21v-8h8v8" /></>;
	} else if (normalized.includes('change') || normalized.includes('diff')) {
		path = <><path d="M4 7h15l-3-3m4 13H5l3 3" /><path d="M16 4l3 3-3 3M8 14l-3 3 3 3" /></>;
	} else if (normalized.includes('merge')) {
		path = <><circle cx="6" cy="5" r="2" /><circle cx="18" cy="19" r="2" /><circle cx="18" cy="5" r="2" /><path d="M6 7v2a5 5 0 0 0 5 5h1a6 6 0 0 1 6 5M18 7v2a5 5 0 0 1-5 5" /></>;
	} else if (normalized.includes('back')) {
		path = <path d="M19 12H5m0 0 6-6m-6 6 6 6" />;
	} else if (normalized.startsWith('new ') || normalized.includes('create')) {
		path = <path d="M12 5v14M5 12h14" />;
	} else {
		path = <><circle cx="12" cy="12" r="8" /><path d="M12 8v8m-4-4h8" /></>;
	}
	return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{path}</svg>;
}

function compactAction(action, index) {
	if (!isValidElement(action)) return action;
	if (action.type === Fragment) {
		return Children.toArray(action.props.children).map((child, childIndex) => compactAction(child, `${index}-${childIndex}`));
	}
	const isButton = action.type === 'button';
	const isLink = action.props.to !== undefined;
	if (!isButton && !isLink) return action;
	const label = action.props['aria-label'] || actionLabel(action.props.children);
	if (!label) return action;
	return cloneElement(action, {
		key: action.key ?? index,
		className: `${action.props.className ?? ''} topbar-compact-action`.trim(),
		'aria-label': label,
		title: action.props.title || label,
		children: <>{actionIcon(label)}<span className="topbar-action-label">{actionLabel(action.props.children)}</span></>,
	});
}

export default function TopBar({
	breadcrumbs = [],
	branchMenu = null,
	actions = null,
	status = null,
	statusLabel = '',
	onOpenSidebar,
	onSignOut,
	signingOut = false,
	signOutError = '',
	profileAvatarUrl = '',
	profileInitials = '',
}) {
	const [profileMenuOpen, setProfileMenuOpen] = useState(false);
	const [avatarFailed, setAvatarFailed] = useState(false);
	const profileMenuRef = useRef(null);
	const profileButtonRef = useRef(null);

	useEffect(() => {
		if (!profileMenuOpen) return undefined;
		const closeOnOutsideClick = (event) => {
			if (!profileMenuRef.current?.contains(event.target)) setProfileMenuOpen(false);
		};
		const closeOnEscape = (event) => {
			if (event.key !== 'Escape') return;
			setProfileMenuOpen(false);
			profileButtonRef.current?.focus();
		};
		document.addEventListener('pointerdown', closeOnOutsideClick);
		document.addEventListener('keydown', closeOnEscape);
		return () => {
			document.removeEventListener('pointerdown', closeOnOutsideClick);
			document.removeEventListener('keydown', closeOnEscape);
		};
	}, [profileMenuOpen]);

	useEffect(() => {
		setAvatarFailed(false);
	}, [profileAvatarUrl]);

	return (
		<header className={`topbar${status ? ` topbar--status-${status}` : ''}`}>
			{statusLabel && <span className="topbar-status-announcement" role="status">{statusLabel}</span>}
			<div className="topbar-left">
				<button
					className="btn-flat mobile-menu-btn"
					type="button"
					onClick={onOpenSidebar}
					aria-label="Open navigation menu"
				>
					<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
						<path d="M4 6h16M4 12h16M4 18h16" strokeLinecap="round" />
					</svg>
					<span className="topbar-menu-label">Menu</span>
				</button>
				<nav className="breadcrumbs" aria-label="Breadcrumb">
					{breadcrumbs.map((crumb, index) => {
						const isLast = index === breadcrumbs.length - 1;
						return (
							<Fragment key={`${crumb.label}-${index}`}>
								{index > 0 && <span className="crumb-sep" aria-hidden="true">/</span>}
								{crumb.to && !isLast ? (
									<Link className="crumb-link" to={crumb.to}>{crumb.label}</Link>
								) : (
									<span className="crumb-current">{crumb.label}</span>
								)}
							</Fragment>
						);
					})}
				</nav>
				{branchMenu}
			</div>
			<div className="topbar-right">
				{Children.toArray(actions).flatMap((action, index) => compactAction(action, index))}
				<div className="topbar-profile-menu" ref={profileMenuRef}>
					<button
						ref={profileButtonRef}
						className="btn-flat topbar-profile-link"
						type="button"
						aria-label="Open profile menu"
						aria-expanded={profileMenuOpen}
						aria-controls="topbar-profile-menu"
						onClick={() => setProfileMenuOpen((open) => !open)}
					>
						<span className="topbar-profile-avatar" aria-hidden="true">
							{profileInitials && <span>{profileInitials}</span>}
							{profileAvatarUrl && !avatarFailed && (
								<img src={profileAvatarUrl} alt="" onError={() => setAvatarFailed(true)} />
							)}
							{!profileInitials && (!profileAvatarUrl || avatarFailed) && (
								<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
									<circle cx="12" cy="8" r="3.5" />
									<path d="M5 19.5a7 7 0 0 1 14 0" strokeLinecap="round" />
								</svg>
							)}
						</span>
					</button>
					{profileMenuOpen && (
						<nav className="topbar-profile-dropdown" id="topbar-profile-menu" aria-label="Profile options">
							<Link
								className="topbar-profile-option"
								to="/profile"
								onClick={() => setProfileMenuOpen(false)}
							>
								Profile
							</Link>
							<button
								className="topbar-profile-option topbar-profile-logout"
								type="button"
								onClick={onSignOut}
								disabled={signingOut}
							>
								{signingOut ? 'Signing out…' : 'Log out'}
							</button>
							{signOutError && <p className="error topbar-profile-error" role="alert">{signOutError}</p>}
						</nav>
					)}
				</div>
			</div>


		</header>
	);
}
