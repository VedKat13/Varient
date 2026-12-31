import { createClient } from 'redis';

let redis;

export async function getRedisClient() {
	if (!redis) {
		const url = process.env.VARIENT_REDIS_URL;
		if (!url) {
			throw new Error('VARIENT_REDIS_URL is not configured.');
		}
		redis = createClient({ url });
		redis.on('error', (error) => console.error('Redis Client Error', error));
	}
	if (!redis.isOpen) {
		await redis.connect();
	}
	return redis;
}
