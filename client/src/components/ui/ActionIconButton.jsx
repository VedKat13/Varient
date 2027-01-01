const iconPaths = {
	archive: <><path d="M4 5h16v4H4z" /><path d="M6 9v10h12V9m-8 4h4" /></>,
	back: <path d="M19 12H5m0 0 6-6m-6 6 6 6" />,
	copy: <><rect x="8" y="8" width="12" height="12" rx="1" /><path d="M16 8V5H4v12h4" /></>,
	delete: <><path d="M4 7h16M9 7V4h6v3m3 0-.8 13H6.8L6 7m4 4v5m4-5v5" /></>,
	download: <><path d="M12 3v12m0 0 5-5m-5 5-5-5" /><path d="M5 17v4h14v-4" /></>,
	duplicate: <><rect x="8" y="8" width="12" height="12" rx="1" /><path d="M16 8V5H4v12h4" /><path d="M13 11h5m-2.5-2.5v5" /></>,
	edit: <><path d="m4 16.5-.8 4.3 4.3-.8L19.7 7.8a2.1 2.1 0 0 0-3-3L4 16.5Z" /><path d="m14.8 6.7 3 3" /></>,
	history: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
	paste: <><path d="M9 5H6v15h12v-4" /><path d="M9 3h6v4H9z" /><path d="m13 13 3 3 5-6" /></>,
	restore: <><path d="M3 11a9 9 0 1 1 2.6 6.4" /><path d="M3 4v7h7m2-2v4l3 2" /></>,
	save: <><path d="M5 3h11l3 3v15H5z" /><path d="M8 3v6h8V4M8 21v-8h8v8" /></>,
	trash: <><path d="M4 7h16M9 7V4h6v3m3 0-.8 13H6.8L6 7m4 4v5m4-5v5" /></>,
	changes: <><path d="M4 7h15l-3-3m4 13H5l3 3" /><path d="M16 4l3 3-3 3M8 14l-3 3 3 3" /></>,
	view: <><path d="M2.5 12s3.4-6 9.5-6 9.5 6 9.5 6-3.4 6-9.5 6-9.5-6-9.5-6Z" /><circle cx="12" cy="12" r="2.5" /></>,
};

export default function ActionIconButton({
	icon,
	label,
	className = '',
	title,
	...buttonProps
}) {
	return (
		<button
			{...buttonProps}
			className={`action-icon-button${className ? ` ${className}` : ''}`}
			type={buttonProps.type ?? 'button'}
			aria-label={label}
			title={title ?? label}
		>
			<svg
				className="action-icon"
				viewBox="0 0 24 24"
				fill="none"
				stroke="currentColor"
				strokeWidth="1.8"
				strokeLinecap="round"
				strokeLinejoin="round"
				aria-hidden="true"
				focusable="false"
			>
				{iconPaths[icon]}
			</svg>
		</button>
	);
}
