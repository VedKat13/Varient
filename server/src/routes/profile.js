import { Router } from 'express';
import { HttpError } from '../lib/httpError.js';
import { PROFILE_UPDATE_VERSION, REQUIRED_PROFILE_FIELDS } from '../lib/profileRequirements.js';
import { createAvatarSignedUrl } from '../services/contentStore.js';
import { deleteUserAccount, exportUserData } from '../services/profileData.js';

export function createProfileRouter(prisma, authMiddleware, profileServices = {}) {
	const router = Router();
	const signAvatar = profileServices.createAvatarSignedUrl ?? createAvatarSignedUrl;
	const exportAccount = profileServices.exportUserData ?? exportUserData;
	const deleteAccount = profileServices.deleteUserAccount ?? deleteUserAccount;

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

	router.put('/avatar', authMiddleware, async (request, response, next) => {
		try {
			const imagePath = request.body?.imagePath;
			if (imagePath !== `${request.user.supabaseAuthId}/avatar`) {
				throw new HttpError(400, 'INVALID_AVATAR_PATH', 'Avatar path must belong to the signed-in user.');
			}
			await prisma.user.update({
				where: { id: request.user.id },
				data: { image: imagePath },
				select: { id: true },
			});
			response.json({ avatarUrl: await signAvatar(request.user.supabaseAuthId) });
		} catch (error) {
			next(error);
		}
	});

	router.patch('/display-name', authMiddleware, async (request, response, next) => {
		try {
			const name = normalizeDisplayName(request.body?.name);
			if (!name) {
				throw new HttpError(400, 'INVALID_DISPLAY_NAME', 'Display name is required and must be 1-100 characters.');
			}
			const profile = await prisma.user.update({
				where: { id: request.user.id },
				data: { name },
				select: { id: true, name: true },
			});
			response.json({ profile });
		} catch (error) {
			next(error);
		}
	});

	router.get('/avatar-url', authMiddleware, async (request, response, next) => {
		try {
			const profile = await prisma.user.findUnique({
				where: { id: request.user.id },
				select: { image: true },
			});
			const avatarUrl = profile?.image === `${request.user.supabaseAuthId}/avatar`
				? await signAvatar(request.user.supabaseAuthId)
				: null;
			response.set('Cache-Control', 'private, no-store').json({ avatarUrl });
		} catch (error) {
			next(error);
		}
	});

	router.get('/export', authMiddleware, async (request, response, next) => {
		try {
			const data = await exportAccount(prisma, request.user.id, {
				supabaseAuthId: request.user.supabaseAuthId,
			});
			response
				.set('Cache-Control', 'private, no-store')
				.set('Content-Disposition', 'attachment; filename="varient-data-export.json"')
				.json(data);
		} catch (error) {
			next(error);
		}
	});

	router.delete('/', authMiddleware, async (request, response, next) => {
		try {
			if (request.body?.confirmation !== 'DELETE') {
				throw new HttpError(400, 'DELETE_CONFIRMATION_REQUIRED', 'Type DELETE exactly to confirm account deletion.');
			}
			await deleteAccount(prisma, request.user.id, {
				supabaseAuthId: request.user.supabaseAuthId,
			});
			response.status(204).end();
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

export function normalizeDisplayName(value) {
	if (typeof value !== 'string') return null;
	const name = value.trim();
	return name && name.length <= 100 && !/[\u0000-\u001f\u007f]/.test(name) ? name : null;
}

export { PROFILE_UPDATE_VERSION, REQUIRED_PROFILE_FIELDS };
