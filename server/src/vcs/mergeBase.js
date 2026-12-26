export function ancestorsOf(graph, headId) {
	const seen = new Set();
	const pending = headId ? [headId] : [];
	while (pending.length) {
		const id = pending.pop();
		if (!id || seen.has(id)) continue;
		seen.add(id);
		const commit = graph.get(id);
		if (commit) pending.push(commit.firstParentId, commit.secondParentId);
	}
	return seen;
}

export function findMergeBases(graph, firstHeadId, secondHeadId) {
	if (!firstHeadId || !secondHeadId) return [];
	const firstAncestors = ancestorsOf(graph, firstHeadId);
	const secondAncestors = ancestorsOf(graph, secondHeadId);
	const common = [...firstAncestors].filter((id) => secondAncestors.has(id));
	const covered = new Set();
	const pending = common.flatMap((id) => {
		const commit = graph.get(id);
		return commit ? [commit.firstParentId, commit.secondParentId] : [];
	});

	while (pending.length) {
		const id = pending.pop();
		if (!id || covered.has(id)) continue;
		covered.add(id);
		const commit = graph.get(id);
		if (commit) pending.push(commit.firstParentId, commit.secondParentId);
	}

	return common
		.filter((id) => !covered.has(id))
		.sort((left, right) => compareCommitHash(graph, left, right));
}

export function classifyHeads(graph, targetHeadId, sourceHeadId) {
	if (!sourceHeadId || targetHeadId === sourceHeadId) return 'UP_TO_DATE';
	if (!targetHeadId) return 'FAST_FORWARD';
	if (ancestorsOf(graph, targetHeadId).has(sourceHeadId)) return 'UP_TO_DATE';
	if (ancestorsOf(graph, sourceHeadId).has(targetHeadId)) return 'FAST_FORWARD';
	return 'DIVERGED';
}

function compareCommitHash(graph, left, right) {
	const hashOrder = (graph.get(left)?.hash ?? left).localeCompare(graph.get(right)?.hash ?? right);
	return hashOrder || left.localeCompare(right);
}
