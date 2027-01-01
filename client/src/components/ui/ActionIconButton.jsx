const iconPaths = {
	archive: <><path d="M4 5h16v4H4z" /><path d="M6 9v10h12V9m-8 4h4" /></>,
	back: <path d="M19 12H5m0 0 6-6m-6 6 6 6" />,
	copy: <><rect x="8" y="8" width="12" height="12" rx="1" /><path d="M16 8V5H4v12h4" /></>,
	delete: <><path d="M4 7h16M9 7V4h6v3m3 0-.8 13H6.8L6 7m4 4v5m4-5v5" /></>,
	download: <><path d="M12 3v12m0 0 5-5m-5 5-5-5" /><path d="M5 17v4h14v-4" /></>,
	drag: <><circle cx="9" cy="6" r="1" /><circle cx="15" cy="6" r="1" /><circle cx="9" cy="12" r="1" /><circle cx="15" cy="12" r="1" /><circle cx="9" cy="18" r="1" /><circle cx="15" cy="18" r="1" /></>,
	duplicate: <><rect x="8" y="8" width="12" height="12" rx="1" /><path d="M16 8V5H4v12h4" /></>,
	edit: <><path d="m4 16.5-.8 4.3 4.3-.8L19.7 7.8a2.1 2.1 0 0 0-3-3L4 16.5Z" /><path d="m14.8 6.7 3 3" /></>,
	history: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
	help: <><circle cx="12" cy="12" r="9" /><path d="M9.6 9a2.5 2.5 0 1 1 4.3 1.7c-1.1 1.1-1.9 1.3-1.9 3" /><path d="M12 17h.01" /></>,
	media: <><rect x="3" y="4" width="18" height="16" rx="1" /><circle cx="8.5" cy="9" r="1.5" /><path d="m21 15-5-5L5 20m9-1 3-3 4 4" /></>,
	resize: <><path d="M8 3H3v5m13-5h5v5M3 16v5h5m8 0h5v-5" /><path d="m7 17 10-10" /></>,
	fullscreen: <path d="M8 3H5a2 2 0 0 0-2 2v3m13-5h3a2 2 0 0 1 2 2v3M3 16v3a2 2 0 0 0 2 2h3m8 0h3a2 2 0 0 0 2-2v-3" />,
	fullscreenExit: <path d="M8 3v5H3m13-5v5h5M3 16h5v5m13-5h-5v5" />,
	paste: <><path d="M9 5H6v15h12v-4" /><path d="M9 3h6v4H9z" /><path d="m13 13 3 3 5-6" /></>,
	restore: <><path d="M3 11a9 9 0 1 1 2.6 6.4" /><path d="M3 4v7h7m2-2v4l3 2" /></>,
	save: <><path d="M5 3h11l3 3v15H5z" /><path d="M8 3v6h8V4M8 21v-8h8v8" /></>,
	settings: <path d="M19.14 12.94c.04-.3.06-.62.06-.94s-.02-.64-.06-.94l2.03-1.58a.5.5 0 0 0 .12-.64l-1.92-3.32a.5.5 0 0 0-.61-.22l-2.39.96a7.3 7.3 0 0 0-1.63-.94l-.36-2.54A.5.5 0 0 0 13.87 2h-3.84a.5.5 0 0 0-.49.42l-.36 2.54c-.59.23-1.13.55-1.63.94l-2.39-.96a.5.5 0 0 0-.61.22L2.63 8.48a.5.5 0 0 0 .12.64l2.03 1.58c-.05.3-.08.62-.08.94s.03.64.08.94l-2.03 1.58a.5.5 0 0 0-.12.64l1.92 3.32c.12.21.37.29.61.22l2.39-.96c.5.39 1.04.71 1.63.94l.36 2.54c.04.24.25.42.49.42h3.84c.24 0 .45-.18.49-.42l.36-2.54c.59-.23 1.13-.55 1.63-.94l2.39.96c.23.09.49 0 .61-.22l1.92-3.32a.5.5 0 0 0-.12-.64l-2.02-1.58ZM12 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7Z" />,
	trash: <><path d="M4 7h16M9 7V4h6v3m3 0-.8 13H6.8L6 7m4 4v5m4-5v5" /></>,
	changes: <><path d="M4 7h15l-3-3m4 13H5l3 3" /><path d="M16 4l3 3-3 3M8 14l-3 3 3 3" /></>,
	view: <><path d="M2.5 12s3.4-6 9.5-6 9.5 6 9.5 6-3.4 6-9.5 6-9.5-6-9.5-6Z" /><circle cx="12" cy="12" r="2.5" /></>,
};

export function ActionIcon({ icon, className = '' }) {
	return (
		<svg
			className={`action-icon${className ? ` ${className}` : ''}`}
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
	);
}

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
			<ActionIcon icon={icon} />
		</button>
	);
}
