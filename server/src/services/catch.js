import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { getRedisClient } from '../lib/redis.js';
import { HttpError, notFoundError, validationError } from '../lib/httpError.js';
import { requireObjectBody, validateAllowedFields } from '../lib/requestValidation.js';
import { recordExternalTiming } from '../lib/requestTiming.js';

export const CATCH_ITEM_LIMIT = 20;
export const CATCH_CONTENT_LIMIT = 10000;
const CATCH_LIFETIME_MS = 60 * 60 * 1000;
const CATCH_KEY_PREFIX = 'varient:catch';

const createItemScript = `
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', ARGV[1])
if redis.call('ZCARD', KEYS[1]) >= tonumber(ARGV[2]) then
  return 0
end
redis.call('ZADD', KEYS[1], ARGV[3], ARGV[4])
redis.call('SET', KEYS[2], ARGV[5], 'PX', ARGV[6])
return 1
`;

const deleteItemScript = `
if redis.call('EXISTS', KEYS[2]) == 0 then
  redis.call('ZREM', KEYS[1], ARGV[1])
  return 0
end
redis.call('DEL', KEYS[2])
redis.call('ZREM', KEYS[1], ARGV[1])
return 1
`;

const deleteUserItemsScript = `
local ids = redis.call('ZRANGE', KEYS[1], 0, -1)
for _, id in ipairs(ids) do
  redis.call('DEL', ARGV[1] .. id)
end
redis.call('DEL', KEYS[1])
return #ids
`;

async function timedRedisCall(action) {
	const startedAt = performance.now();
	try {
		return await action();
	} finally {
		recordExternalTiming('redis', performance.now() - startedAt);
	}
}

function userIndexKey(userId) {
	return `${CATCH_KEY_PREFIX}:user:${userId}`;
}

function itemKey(userId, itemId) {
	return `${CATCH_KEY_PREFIX}:item:${userId}:${itemId}`;
}

async function readItems(redis, userId, now) {
	const ids = await timedRedisCall(() => redis.zRangeByScore(userIndexKey(userId), `(${now}`, '+inf'));
	if (ids.length === 0) return [];

	const values = await timedRedisCall(() => redis.mGet(ids.map((id) => itemKey(userId, id))));
	return values
		.filter(Boolean)
		.map((value) => JSON.parse(value))
		.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt) || b.id.localeCompare(a.id));
}

export async function listCatchItems(_prisma, userId, now = new Date(), redisClientProvider = getRedisClient) {
	const redis = await redisClientProvider();
	return readItems(redis, userId, now.getTime());
}

export async function createCatchItem(_prisma, userId, input, now = new Date(), redisClientProvider = getRedisClient) {
	const body = requireObjectBody(input);
	validateAllowedFields(body, ['content']);
	if (typeof body.content !== 'string' || body.content.length === 0) {
		throw validationError('Catch content must be a non-empty string.');
	}
	if ([...body.content].length > CATCH_CONTENT_LIMIT) {
		throw validationError(`Catch content cannot exceed ${CATCH_CONTENT_LIMIT} characters.`);
	}

	const createdAt = now;
	const expiresAt = new Date(now.getTime() + CATCH_LIFETIME_MS);
	const id = randomUUID();
	const item = { id, userId, content: body.content, createdAt, expiresAt };
	const redis = await redisClientProvider();
	const created = await timedRedisCall(() => redis.eval(createItemScript, {
		keys: [userIndexKey(userId), itemKey(userId, id)],
		arguments: [
			String(now.getTime()),
			String(CATCH_ITEM_LIMIT),
			String(expiresAt.getTime()),
			id,
			JSON.stringify(item),
			String(CATCH_LIFETIME_MS),
		],
	}));
	if (Number(created) === 0) {
		throw new HttpError(
			409,
			'CATCH_LIMIT_REACHED',
			`You can keep up to ${CATCH_ITEM_LIMIT} active Catch items. Delete one or wait for it to expire.`,
		);
	}
	return item;
}

export async function deleteCatchItem(_prisma, userId, itemId, redisClientProvider = getRedisClient) {
	const redis = await redisClientProvider();
	const deleted = await timedRedisCall(() => redis.eval(deleteItemScript, {
		keys: [userIndexKey(userId), itemKey(userId, itemId)],
		arguments: [itemId],
	}));
	if (Number(deleted) === 0) throw notFoundError('Catch item');
}

export async function deleteAllCatchItems(_prisma, userId) {
	const redis = await getRedisClient();
	await timedRedisCall(() => redis.eval(deleteUserItemsScript, {
		keys: [userIndexKey(userId)],
		arguments: [`${CATCH_KEY_PREFIX}:item:${userId}:`],
	}));
}
