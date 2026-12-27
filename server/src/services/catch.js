import { HttpError, notFoundError, validationError } from '../lib/httpError.js';
import { requireObjectBody, validateAllowedFields } from '../lib/requestValidation.js';

export const CATCH_ITEM_LIMIT = 20;
export const CATCH_CONTENT_LIMIT = 10000;
const CATCH_LIFETIME_MS = 60 * 60 * 1000;

function catchLimitError(message = `You can keep up to ${CATCH_ITEM_LIMIT} active Catch items. Delete one or wait for it to expire.`) {
	return new HttpError(409, 'CATCH_LIMIT_REACHED', message);
}

export function listCatchItems(prisma, userId, now = new Date()) {
	return prisma.catchItem.findMany({
		where: { userId, expiresAt: { gt: now } },
		orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
	});
}

export async function createCatchItem(prisma, userId, input, now = new Date()) {
	const body = requireObjectBody(input);
	validateAllowedFields(body, ['content']);
	if (typeof body.content !== 'string' || body.content.length === 0) {
		throw validationError('Catch content must be a non-empty string.');
	}
	if ([...body.content].length > CATCH_CONTENT_LIMIT) {
		throw validationError(`Catch content cannot exceed ${CATCH_CONTENT_LIMIT} characters.`);
	}

	const expiresAt = new Date(now.getTime() + CATCH_LIFETIME_MS);
	for (let attempt = 0; attempt < 3; attempt += 1) {
		try {
			return await prisma.$transaction(async (transaction) => {
				const activeCount = await transaction.catchItem.count({
					where: { userId, expiresAt: { gt: now } },
				});
				if (activeCount >= CATCH_ITEM_LIMIT) {
					throw catchLimitError();
				}
				return transaction.catchItem.create({
					data: { userId, content: body.content, createdAt: now, expiresAt },
				});
			}, { isolationLevel: 'Serializable' });
		} catch (error) {
			if (error instanceof HttpError) throw error;
			if (error?.code !== 'P2034') throw error;
			if (attempt === 2) {
				throw catchLimitError('Catch changed in another request. Refresh and try again.');
			}
		}
	}
}

export async function deleteCatchItem(prisma, userId, itemId) {
	const result = await prisma.catchItem.deleteMany({ where: { id: itemId, userId } });
	if (result.count === 0) throw notFoundError('Catch item');
}
