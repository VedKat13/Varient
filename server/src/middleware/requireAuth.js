import { prisma } from '../config/database.js';
import { supabase } from '../config/supabase.js';
import {
	hasRequiredProfileFields,
	PROFILE_UPDATE_VERSION,
	REQUIRED_PROFILE_FIELDS,
} from '../lib/profileRequirements.js';

export function createRequireAuth({
	prismaClient = prisma,
	supabaseClient = supabase,
	enforceProfileUpdate = false,
} = {}) {
	return async function requireAuth(request, response, next) {
		const authorization = request.get('authorization') ?? '';
		const match = authorization.match(/^Bearer\s+([^\s]+)$/i);
		if (!match) {
			sendUnauthenticated(response);
			return;
		}

		const { data, error } = await supabaseClient.auth.getUser(match[1]);
		if (error) {
			if (error.status === 401 || error.status === 403) {
				sendUnauthenticated(response);
				return;
			}
			next(error);
			return;
		}

		const authUser = data.user;
		if (!authUser?.email_confirmed_at) {
			response.status(403).json({
				error: {
					code: 'EMAIL_NOT_VERIFIED',
					message: 'Verify your email address before accessing Varient.',
				},
			});
			return;
		}

		const email = authUser.email?.trim().toLowerCase();
		if (!email) {
			sendUnauthenticated(response);
			return;
		}

		const legacyUsers = await prismaClient.user.findMany({
			where: { email: { equals: email, mode: 'insensitive' } },
			take: 2,
		});
		if (legacyUsers.length > 1) {
			response.status(409).json({
				error: {
					code: 'ACCOUNT_MIGRATION_AMBIGUOUS',
					message: 'This email matches multiple legacy accounts. Access is blocked to protect their data.',
				},
			});
			return;
		}

		const legacyUser = legacyUsers[0];
		let appUser;
		if (legacyUser) {
			appUser = legacyUser.emailVerified ? legacyUser : await prismaClient.user.update({
				where: { id: legacyUser.id },
				data: { emailVerified: true },
			});
		} else {
			const metadataName = authUser.user_metadata?.name;
			const firstName = normalizeProfileName(authUser.user_metadata?.first_name);
			const lastName = normalizeProfileName(authUser.user_metadata?.last_name);
			const hasNames = hasRequiredProfileFields({ firstName, lastName });
			const name = typeof metadataName === 'string' && metadataName.trim()
				? metadataName.trim()
				: hasNames ? `${firstName} ${lastName}` : email;
			appUser = await prismaClient.user.upsert({
				where: { id: authUser.id },
				create: {
					id: authUser.id,
					name,
					email,
					emailVerified: true,
					firstName,
					lastName,
					profileUpdateVersion: hasNames ? PROFILE_UPDATE_VERSION : null,
				},
				update: { email, emailVerified: true },
			});
		}

		const profileUpdateRequired = appUser.profileUpdateVersion !== PROFILE_UPDATE_VERSION
			|| !hasRequiredProfileFields(appUser);
		request.user = {
			...authUser,
			id: appUser.id,
			supabaseAuthId: authUser.id,
			name: appUser.name,
			firstName: appUser.firstName,
			lastName: appUser.lastName,
			image: appUser.image,
			profileUpdateRequired,
			profileUpdateVersion: appUser.profileUpdateVersion,
		};
		if (enforceProfileUpdate && profileUpdateRequired && !isProfileUpdateExempt(request.originalUrl)) {
			response.status(428).json({
				error: {
					code: 'PROFILE_UPDATE_REQUIRED',
					message: 'Update your first and last name to continue.',
					details: {
						version: PROFILE_UPDATE_VERSION,
						fields: REQUIRED_PROFILE_FIELDS,
					},
				},
			});
			return;
		}
		next();
	};
}

export const requireAuth = createRequireAuth({ enforceProfileUpdate: true });

function normalizeProfileName(value) {
	if (typeof value !== 'string') return null;
	const name = value.trim();
	return name && name.length <= 50 && !/[\u0000-\u001f\u007f]/.test(name) ? name : null;
}

function isProfileUpdateExempt(originalUrl = '') {
	const path = originalUrl.split('?', 1)[0];
	return path === '/api/v1/me' || path === '/api/v1/profile';
}

function sendUnauthenticated(response) {
	response.status(401).json({
		error: {
			code: 'UNAUTHENTICATED',
			message: 'Authentication required.',
		},
	});
}
