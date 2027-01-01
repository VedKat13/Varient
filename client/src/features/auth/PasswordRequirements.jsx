const requirements = [
	['length', 'At least 8 characters', (password) => password.length >= 8],
	['lowercase', 'One lowercase letter', (password) => /[a-z]/.test(password)],
	['uppercase', 'One uppercase letter', (password) => /[A-Z]/.test(password)],
	['number', 'One number', (password) => /\d/.test(password)],
	['symbol', 'One special character', (password) => /[^A-Za-z0-9]/.test(password)],
];

export function getPasswordIssues(password) {
	return requirements
		.filter(([, , isSatisfied]) => !isSatisfied(password))
		.map(([, label]) => label);
}

export default function PasswordRequirements({ password }) {
	return (
		<ul className="auth-password-requirements" aria-label="Password requirements">
			{requirements.map(([key, label, isSatisfied]) => {
				const satisfied = isSatisfied(password);
				return (
					<li className={satisfied ? 'is-satisfied' : ''} key={key}>
						<span aria-hidden="true">{satisfied ? '✓' : '○'}</span>
						{label}
					</li>
				);
			})}
		</ul>
	);
}
