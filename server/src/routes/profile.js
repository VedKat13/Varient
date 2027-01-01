import { Router } from 'express';
import { HttpError } from '../lib/httpError.js';
import { PROFILE_UPDATE_VERSION, REQUIRED_PROFILE_FIELDS } from '../lib/profileRequirements.js';

export function createProfileRouter(prisma, authMiddleware) {
	const router = Router();

	router.put('/', authMiddleware, async (request, response, next) => {
		try {
			const { firstName, lastName, acknowledgedVersion } = request.body ?? {};
			const normalizedFirstName = normalizeName(firstName);
			const normalizedLastName = normalizeName(lastName);
			if (!normalizedFirstName || !normalizedLastName) {
				throw new HttpError(400, 'INVALID_PROFILE', 'First name and last name are required (1-50 characters each).');
			}
			if (acknowledgedVersion !== PROFILE_UPDATE_VERSION) {
				throw new HttpError(400, 'PROFILE_UPDATE_ACK_REQUIRED', 'Acknowledge the current profile update to continue.');
			}

			const profile = await prisma.user.update({
				where: { id: request.user.id },
				data: {
					firstName: normalizedFirstName,
					lastName: normalizedLastName,
					name: `${normalizedFirstName} ${normalizedLastName}`,
					profileUpdateVersion: PROFILE_UPDATE_VERSION,
				},
				select: {
					id: true,
					name: true,
					firstName: true,
					lastName: true,
					profileUpdateVersion: true,
				},
			});
			response.json({
				profile,
				profileUpdateRequired: false,
				profileUpdateVersion: PROFILE_UPDATE_VERSION,
			});
		} catch (error) {
			next(error);
		}
	});

	return router;
}

export function normalizeName(value) {
	if (typeof value !== 'string') return null;
	const name = value.trim();
	if (!name || name.length > 50 || /[\u0000-\u001f\u007f]/.test(name)) return null;
	return name;
}

export { PROFILE_UPDATE_VERSION, REQUIRED_PROFILE_FIELDS };
