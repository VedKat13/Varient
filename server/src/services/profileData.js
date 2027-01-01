import { HttpError } from '../lib/httpError.js';
import { deleteAllCatchItems, listCatchItems } from './catch.js';
import {
	deleteSupabaseAuthUser,
	readContent,
	readUserAvatar,
	removeUserStorageObjects,
} from './contentStore.js';

export async function exportUserData(prisma, userId, {
	readStoredContent = readContent,
	readStoredAvatar = readUserAvatar,
	readCatchItems = listCatchItems,
	supabaseAuthId = userId,
} = {}) {
	const [user, projects, catchItems, storedCatchItems] = await Promise.all([
		prisma.user.findUnique({
			where: { id: userId },
			select: {
				id: true,
				name: true,
				email: true,
				emailVerified: true,
				firstName: true,
				lastName: true,
				image: true,
				createdAt: true,
				updatedAt: true,
			},
		}),
		prisma.project.findMany({
			where: { ownerId: userId },
			orderBy: { createdAt: 'asc' },
			include: {
				documents: {
					orderBy: { createdAt: 'asc' },
					include: {
						branches: {
							orderBy: { createdAt: 'asc' },
							include: { commits: { orderBy: { createdAt: 'asc' } } },
						},
					},
				},
			},
		}),
		readCatchItems(prisma, userId),
		prisma.catchItem.findMany({
			where: { userId },
			orderBy: { createdAt: 'asc' },
		}),
	]);

	if (!user) throw new HttpError(404, 'PROFILE_NOT_FOUND', 'Account profile was not found.');
	const avatar = user.image === `${supabaseAuthId}/avatar`
		? await readStoredAvatar(supabaseAuthId)
		: null;

	const contentHashes = new Set();
	for (const project of projects) {
		for (const document of project.documents) {
			contentHashes.add(document.draftContentHash);
			for (const branch of document.branches) {
				contentHashes.add(branch.draftContentHash);
				for (const commit of branch.commits) contentHashes.add(commit.contentHash);
			}
		}
	}
	const contentCache = new Map();
	const uniqueHashes = [...contentHashes];
	for (let index = 0; index < uniqueHashes.length; index += 8) {
		const batch = uniqueHashes.slice(index, index + 8);
		const contents = await Promise.all(batch.map((hash) => readStoredContent(userId, hash)));
		batch.forEach((hash, batchIndex) => contentCache.set(hash, contents[batchIndex]));
	}
	const exportedProjects = await Promise.all(projects.map(async (project) => ({
		...project,
		documents: await Promise.all(project.documents.map(async (document) => {
			const { draftContentHash, ...documentData } = document;
			return {
				...documentData,
				content: contentCache.get(draftContentHash),
				branches: await Promise.all(document.branches.map(async (branch) => {
					const { draftContentHash: branchDraftHash, ...branchData } = branch;
					return {
						...branchData,
						content: contentCache.get(branchDraftHash),
						commits: await Promise.all(branch.commits.map(async (commit) => {
							const { contentHash, ...commitData } = commit;
							return { ...commitData, content: contentCache.get(contentHash) };
						})),
					};
				})),
			};
		})),
	})));

	return {
		exportedAt: new Date().toISOString(),
		account: { ...user, avatar },
		projects: exportedProjects,
		storedCatchItems,
		activeCatchItems: catchItems,
	};
}

export async function deleteUserAccount(prisma, userId, {
	clearCatchItems = deleteAllCatchItems,
	removeStorageObjects = removeUserStorageObjects,
	deleteAuthUser = deleteSupabaseAuthUser,
	supabaseAuthId = userId,
} = {}) {
	await clearCatchItems(prisma, userId);

	try {
		for (const storageOwnerId of new Set([userId, supabaseAuthId])) {
			await removeStorageObjects(storageOwnerId);
		}
	} catch (error) {
		console.error('Account deletion Storage cleanup failed.', error);
		throw new HttpError(
			500,
			'ACCOUNT_DELETE_INCOMPLETE',
			'Private files could not be fully deleted. Your account is still available; retry account deletion to finish cleanup.',
		);
	}

	await prisma.$transaction(async (transaction) => {
		const documents = await transaction.document.findMany({
			where: { project: { ownerId: userId } },
			select: { id: true },
		});
		const documentIds = documents.map(({ id }) => id);
		if (documentIds.length) {
			const branches = await transaction.branch.findMany({
				where: { documentId: { in: documentIds } },
				select: { id: true },
			});
			const branchIds = branches.map(({ id }) => id);
			if (branchIds.length) {
				await transaction.branch.updateMany({
					where: { id: { in: branchIds } },
					data: { headCommitId: null },
				});
				await transaction.commit.deleteMany({ where: { branchId: { in: branchIds } } });
			}
		}
		await transaction.user.delete({ where: { id: userId } });
	});

	try {
		await deleteAuthUser(supabaseAuthId);
	} catch (error) {
		console.error('Account deletion Supabase Auth cleanup failed.', error);
		throw new HttpError(
			500,
			'ACCOUNT_DELETE_INCOMPLETE',
			'Your application data and private files were removed, but the sign-in account could not be deleted. Retry account deletion to finish cleanup.',
		);
	}
}
