import { Router } from 'express';
import {
	createCatchItemHandler,
	deleteCatchItemHandler,
	listCatchItemsHandler,
} from '../controllers/catch.js';
import { validateUuidParam } from '../lib/requestValidation.js';

export function createCatchRouter(prisma, authMiddleware, services = {}) {
	const router = Router();
	router.param('itemId', validateUuidParam('itemId'));
	router.route('/')
		.all(authMiddleware)
		.get(listCatchItemsHandler(prisma, services.listCatchItems))
		.post(createCatchItemHandler(prisma, services.createCatchItem));
	router.delete('/:itemId', authMiddleware, deleteCatchItemHandler(prisma, services.deleteCatchItem));
	return router;
}
