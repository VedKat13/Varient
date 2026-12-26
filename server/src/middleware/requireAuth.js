import { prisma } from '../config/database.js';
import { supabase } from '../config/supabase.js';

export function createRequireAuth({
	prismaClient = prisma,
	supabaseClient = supabase,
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
			const name = typeof metadataName === 'string' && metadataName.trim()
				? metadataName.trim()
				: email;
			appUser = await prismaClient.user.upsert({
				where: { id: authUser.id },
				create: { id: authUser.id, name, email, emailVerified: true },
				update: { email, emailVerified: true },
			});
		}

		request.user = { ...authUser, id: appUser.id, name: appUser.name };
		next();
	};
}

export const requireAuth = createRequireAuth();

function sendUnauthenticated(response) {
	response.status(401).json({
		error: {
			code: 'UNAUTHENTICATED',
			message: 'Authentication required.',
		},
	});
}
