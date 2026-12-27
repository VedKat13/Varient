import { Router } from 'express';
import {
	createCatchItemHandler,
	deleteCatchItemHandler,
	listCatchItemsHandler,
} from '../controllers/catch.js';
import { validateUuidParam } from '../lib/requestValidation.js';

export function createCatchRouter(prisma, authMiddleware) {
	const router = Router();
	router.param('itemId', validateUuidParam('itemId'));
	router.route('/')
		.all(authMiddleware)
		.get(listCatchItemsHandler(prisma))
		.post(createCatchItemHandler(prisma));
	router.delete('/:itemId', authMiddleware, deleteCatchItemHandler(prisma));
	return router;
}
