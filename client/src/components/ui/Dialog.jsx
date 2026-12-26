import { useEffect, useRef } from 'react';

export default function Dialog({
	open,
	title,
	titleId,
	onClose,
	wide = false,
	children,
	footer,
}) {
	const dialogRef = useRef(null);

	useEffect(() => {
		const element = dialogRef.current;
		if (!element) return;
		if (open && !element.open) {
			element.showModal();
		} else if (!open && element.open) {
			element.close();
		}
	}, [open]);

	if (!open) return null;

	return (
		<dialog
			ref={dialogRef}
			className={`np-dialog${wide ? ' np-dialog--wide' : ''}`}
			aria-labelledby={titleId}
			onCancel={(event) => {
				event.preventDefault();
				onClose?.();
			}}
			onClick={(event) => {
				if (event.target === dialogRef.current) onClose?.();
			}}
		>
			<div className="np-dialog-head">
				<h2 className="np-dialog-title" id={titleId}>{title}</h2>
				<button className="btn-flat" type="button" onClick={onClose} aria-label="Close dialog">
					Esc
				</button>
			</div>
			<div className="np-dialog-body">{children}</div>
			{footer && <div className="np-dialog-foot">{footer}</div>}
		</dialog>
	);
}
