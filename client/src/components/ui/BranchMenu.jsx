import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';

export default function BranchMenu({
	branches = [],
	currentBranch,
	branchStatuses = {},
	hasUncommittedChanges = false,
	disabled = false,
	disabledReason,
	onSelectBranch,
	managePath,
	newBranchPath,
}) {
	const [open, setOpen] = useState(false);
	const wrapRef = useRef(null);

	useEffect(() => {
		if (!open) return undefined;
		function handleOutside(event) {
			if (!wrapRef.current?.contains(event.target)) setOpen(false);
		}
		function handleKey(event) {
			if (event.key === 'Escape') setOpen(false);
		}
		window.document.addEventListener('mousedown', handleOutside);
		window.document.addEventListener('keydown', handleKey);
		return () => {
			window.document.removeEventListener('mousedown', handleOutside);
			window.document.removeEventListener('keydown', handleKey);
		};
	}, [open]);

	const activeBranchMeta = branches.find((b) => b.name === currentBranch);
	const isDirty = hasUncommittedChanges || Boolean(activeBranchMeta?.hasUncommittedChanges);

	return (
		<div className="branch-menu" ref={wrapRef}>
			<button
				className="branch-trigger"
				type="button"
				aria-haspopup="menu"
				aria-expanded={open}
				disabled={disabled}
				title={disabled && disabledReason ? disabledReason : `Branch: ${currentBranch}`}
				onClick={() => setOpen((current) => !current)}
			>
				<span className={`branch-dot${isDirty ? ' branch-dot--dirty' : ''}`} aria-hidden="true" />
				<span>{currentBranch}</span>
				<span aria-hidden="true">▾</span>
			</button>
			{open && (
				<div className="branch-popover" role="menu" aria-label="Switch branch">
					{branches.map((branch) => {
						const isCurrent = branch.name === currentBranch;
						const branchDirty = isCurrent ? isDirty : Boolean(branch.hasUncommittedChanges);
						const status = branchStatuses[branch.name];
						const label = branchDirty
							? 'uncommitted'
							: status?.isMerged
								? 'merged'
								: status?.ahead > 0
									? `${status.ahead} ahead`
									: '';
						return (
							<button
								key={branch.id}
								className={`branch-option${isCurrent ? ' is-active' : ''}`}
								role="menuitem"
								type="button"
								onClick={() => {
									setOpen(false);
									if (!isCurrent) onSelectBranch?.(branch.name);
								}}
							>
								<span>{branch.name}</span>
								{label && <span className="branch-option-meta">{label}</span>}
							</button>
						);
					})}
					{(newBranchPath || managePath) && <div className="branch-popover-divider" />}
					{newBranchPath && (
						<Link
							className="branch-option"
							role="menuitem"
							to={newBranchPath}
							onClick={() => setOpen(false)}
						>
							<span>+ New branch from here…</span>
						</Link>
					)}
					{managePath && (
						<Link
							className="branch-option"
							role="menuitem"
							to={managePath}
							onClick={() => setOpen(false)}
						>
							<span>Manage branches</span>
						</Link>
					)}
				</div>
			)}
		</div>
	);
}
