import { Router } from 'express';
import {
	createDocument,
	createDocumentBranch,
	archiveDocumentBranch,
	createDocumentCommit,
	deleteDocumentBranch,
	completeDocumentMerge,
	compareDocumentVersions,
	deleteDocument,
	getDocument,
	getDocumentBranch,
	getDocumentCommit,
	listDocumentCommits,
	listDocumentBranches,
	listArchivedDocumentBranches,
	listDocuments,
	renameDocumentBranch,
	previewDocumentMerge,
	restoreDocumentCommitHandler,
	updateDocumentBranch,
	restoreArchivedDocumentBranch,
	updateDocument,
} from '../controllers/documents.js';
import { validateUuidParam } from '../lib/requestValidation.js';

export function createDocumentRouter(prisma, authMiddleware) {
	const router = Router();
	router.param('projectId', validateUuidParam('projectId'));
	router.param('documentId', validateUuidParam('documentId'));
	router.param('commitId', validateUuidParam('commitId'));

	router.route('/documents/:documentId/branches')
		.all(authMiddleware)
		.get(listDocumentBranches(prisma))
		.post(createDocumentBranch(prisma));
	router.get('/documents/:documentId/branches/archived', authMiddleware, listArchivedDocumentBranches(prisma));
	router.route('/documents/:documentId/branches/:branchName')
		.all(authMiddleware)
		.get(getDocumentBranch(prisma))
		.patch(updateDocumentBranch(prisma));
	router.post('/documents/:documentId/branches/:branchName/archive', authMiddleware, archiveDocumentBranch(prisma));
	router.post('/documents/:documentId/branches/:branchName/restore', authMiddleware, restoreArchivedDocumentBranch(prisma));
	router.patch('/documents/:documentId/branches/:branchName/name', authMiddleware, renameDocumentBranch(prisma));
	router.delete('/documents/:documentId/branches/:branchName', authMiddleware, deleteDocumentBranch(prisma));
	router.post('/documents/:documentId/merge-preview', authMiddleware, previewDocumentMerge(prisma));
	router.post('/documents/:documentId/merges', authMiddleware, completeDocumentMerge(prisma));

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
	router.get(
		'/documents/:documentId/compare',
		authMiddleware,
		compareDocumentVersions(prisma),
	);
	router.route('/documents/:documentId/commits')
		.all(authMiddleware)
		.get(listDocumentCommits(prisma));
	router.get(
		'/documents/:documentId/commits/:commitId',
		authMiddleware,
		getDocumentCommit(prisma),
	);
	router.post(
		'/documents/:documentId/commits/:commitId/restore',
		authMiddleware,
		restoreDocumentCommitHandler(prisma),
	);

	return router;
}
