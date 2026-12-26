import { Router } from 'express';
import {
	createDocument,
	createDocumentCommit,
	deleteDocument,
	getDocument,
	listDocuments,
	updateDocument,
} from '../controllers/documents.js';
import { validateUuidParam } from '../lib/requestValidation.js';

export function createDocumentRouter(prisma, authMiddleware) {
	const router = Router();
	router.param('projectId', validateUuidParam('projectId'));
	router.param('documentId', validateUuidParam('documentId'));

	router.route('/projects/:projectId/documents')
		.all(authMiddleware)
		.get(listDocuments(prisma))
		.post(createDocument(prisma));
	router.route('/documents/:documentId')
		.all(authMiddleware)
		.get(getDocument(prisma))
		.patch(updateDocument(prisma))
		.delete(deleteDocument(prisma));
	router.post('/documents/:documentId/commits', authMiddleware, createDocumentCommit(prisma));

	return router;
}
