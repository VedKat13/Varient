export const PROFILE_UPDATE_VERSION = 'profile-names-2027-01';
export const REQUIRED_PROFILE_FIELDS = ['firstName', 'lastName'];

export function hasRequiredProfileFields(profile) {
	return REQUIRED_PROFILE_FIELDS.every((field) => {
		const value = profile[field];
		if (typeof value !== 'string') return false;
		const normalized = value.trim();
		return normalized.length > 0
			&& normalized.length <= 50
			&& !/[\u0000-\u001f\u007f]/.test(normalized);
	});
}
