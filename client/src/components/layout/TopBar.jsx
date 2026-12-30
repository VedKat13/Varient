import { Fragment } from 'react';
import { Link } from 'react-router-dom';

export default function TopBar({
	breadcrumbs = [],
	branchMenu = null,
	actions = null,
	onOpenSidebar,
}) {
	return (
		<header className="topbar">
			<div className="topbar-left">
				<button
					className="btn-flat mobile-menu-btn"
					type="button"
					onClick={onOpenSidebar}
					aria-label="Open navigation menu"
				>
					Menu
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
				{actions}
				<Link
					className="crumb-link topbar-profile-trigger"
					to="/profile"
					aria-label="Profile"
					title="Profile"
				>
					<svg viewBox="0 0 24 24" aria-hidden="true">
						<circle cx="12" cy="7" r="4.5" />
						<path d="M4.5 21 7 13.5h10L19.5 21Z" />
					</svg>
					<span className="sr-only">Profile</span>
				</Link>
			</div>

		</header>
	);
}
