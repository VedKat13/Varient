export function getBranchHistory(branch, commits) {
	if (!branch?.headCommitId) return [];
	const commitById = new Map(commits.map((commit) => [commit.id, commit]));
	const reachable = new Set();
	const pending = [branch.headCommitId];
	while (pending.length) {
		const id = pending.pop();
		if (!id || reachable.has(id)) continue;
		const commit = commitById.get(id);
		if (!commit) continue;
		reachable.add(id);
		pending.push(commit.firstParentId, commit.secondParentId);
	}
	return commits
		.filter((commit) => reachable.has(commit.id))
		.map((commit) => ({ ...commit, isInherited: commit.branchName !== branch.name }));
}

export function getUnmergedCommits(branch, branches, commits) {
	const mainBranch = branches.find((entry) => entry.name === 'main');
	const branchHistory = getBranchHistory(branch, commits);
	if (!mainBranch?.headCommitId) return branchHistory;
	const mainReachableIds = new Set(getBranchHistory(mainBranch, commits).map((commit) => commit.id));
	return branchHistory.filter((commit) => !mainReachableIds.has(commit.id));
}

export function getBranchStatus(branch, mainBranch, commits) {
	const isMain = branch?.name === 'main';
	const hasUncommittedChanges = Boolean(branch?.hasUncommittedChanges);
	if (!branch || isMain || !mainBranch) {
		return {
			isMain,
			ahead: 0,
			behind: 0,
			isMerged: false,
			hasUncommittedChanges,
		};
	}
	const branchIds = new Set(getBranchHistory(branch, commits).map((commit) => commit.id));
	const mainIds = new Set(getBranchHistory(mainBranch, commits).map((commit) => commit.id));
	let ahead = 0;
	let behind = 0;
	for (const id of branchIds) {
		if (!mainIds.has(id)) ahead += 1;
	}
	for (const id of mainIds) {
		if (!branchIds.has(id)) behind += 1;
	}
	const isMerged = Boolean(branch.headCommitId) && ahead === 0;
	return {
		isMain: false,
		ahead,
		behind,
		isMerged,
		hasUncommittedChanges,
	};
}
