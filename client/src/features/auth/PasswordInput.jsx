import { useState } from 'react';

export default function PasswordInput({
	autoComplete,
	id,
	onChange,
	required = true,
	value,
}) {
	const [visible, setVisible] = useState(false);
	return (
		<span className="auth-password-control">
			<input
				id={id}
				autoComplete={autoComplete}
				type={visible ? 'text' : 'password'}
				value={value}
				onChange={onChange}
				minLength={8}
				required={required}
			/>
			<button
				className="auth-password-toggle"
				type="button"
				aria-label={visible ? 'Hide password' : 'Show password'}
				title={visible ? 'Hide password' : 'Show password'}
				aria-pressed={visible}
				onClick={() => setVisible((current) => !current)}
			>
				{visible ? (
					<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
						<path d="m3 3 18 18M10.6 10.6a2 2 0 0 0 2.8 2.8" />
						<path d="M9.9 5.2A10.7 10.7 0 0 1 12 5c6.1 0 9.5 7 9.5 7a15.4 15.4 0 0 1-3.1 3.9M6.2 6.2C3.8 7.8 2.5 12 2.5 12s3.4 7 9.5 7c1 0 2-.2 2.9-.5" />
					</svg>
				) : (
					<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
						<path d="M2.5 12s3.4-6 9.5-6 9.5 6 9.5 6-3.4 6-9.5 6-9.5-6-9.5-6Z" />
						<circle cx="12" cy="12" r="2.5" />
					</svg>
				)}
			</button>
		</span>
	);
}
