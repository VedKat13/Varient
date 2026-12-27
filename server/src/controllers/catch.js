import { createCatchItem, deleteCatchItem, listCatchItems } from '../services/catch.js';

export function listCatchItemsHandler(prisma) {
	return async (request, response) => {
		const items = await listCatchItems(prisma, request.user.id);
		response.json({ items });
	};
}

export function createCatchItemHandler(prisma) {
	return async (request, response) => {
		const item = await createCatchItem(prisma, request.user.id, request.body);
		response.status(201).json({ item });
	};
}

export function deleteCatchItemHandler(prisma) {
	return async (request, response) => {
		await deleteCatchItem(prisma, request.user.id, request.params.itemId);
		response.status(204).end();
	};
}
