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
				<Link className="crumb-link" to="/profile">Profile</Link>
			</div>
		</header>
	);
}
