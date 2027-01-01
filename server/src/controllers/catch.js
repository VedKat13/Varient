import { createCatchItem, deleteCatchItem, listCatchItems } from '../services/catch.js';

export function listCatchItemsHandler(prisma, service = listCatchItems) {
	return async (request, response) => {
		const items = await service(prisma, request.user.id);
		response.json({ items });
	};
}

export function createCatchItemHandler(prisma, service = createCatchItem) {
	return async (request, response) => {
		const item = await service(prisma, request.user.id, request.body);
		response.status(201).json({ item });
	};
}

export function deleteCatchItemHandler(prisma, service = deleteCatchItem) {
	return async (request, response) => {
		await service(prisma, request.user.id, request.params.itemId);
		response.status(204).end();
	};
}
