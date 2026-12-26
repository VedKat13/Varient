export class HttpError extends Error {
	constructor(status, code, message, details) {
		super(message);
		this.name = 'HttpError';
		this.status = status;
		this.code = code;
		this.details = details;
	}
}

export function validationError(message) {
	return new HttpError(400, 'VALIDATION_ERROR', message);
}

export function nameTakenError(resource) {
	return new HttpError(409, 'NAME_TAKEN', `A ${resource} with this name already exists.`);
}

export function versionConflictError(document) {
	return new HttpError(
		409,
		'VERSION_CONFLICT',
		'This document changed elsewhere. Review the latest version before saving again.',
		{ latestDocument: document },
	);
}

export function branchHeadConflictError(branch) {
	return new HttpError(
		409,
		'BRANCH_HEAD_CONFLICT',
		'The branch head changed during this commit. Refresh the branch before retrying.',
		{ latestBranch: branch },
	);
}

export function versionRequiredError() {
	return new HttpError(428, 'VERSION_REQUIRED', 'An expectedUpdatedAt timestamp is required.');
}

export function branchNotFoundError(name) {
	return new HttpError(404, 'BRANCH_NOT_FOUND', `Branch "${name}" not found.`);
}

export function branchInUseError() {
	return new HttpError(
		409,
		'BRANCH_IN_USE',
		'This branch is the base or history of another branch and cannot be deleted yet.',
	);
}

export function commitNotFoundError() {
	return new HttpError(404, 'COMMIT_NOT_FOUND', 'Commit snapshot not found.');
}

export function emptyCommitError() {
	return new HttpError(
		409,
		'EMPTY_COMMIT',
		'No changes to commit since the last commit.',
	);
}

export function restoreDirtyDraftError(branchName, headCommitId) {
	return new HttpError(
		409,
		'RESTORE_DIRTY_DRAFT',
		'Commit your uncommitted changes before restoring a previous version.',
		{ branchName, headCommitId },
	);
}

export function notFoundError(resource) {
	return new HttpError(404, 'NOT_FOUND', `${resource} not found.`);
}
