const laneColors = ['#65d6ad', '#86a8ff', '#ffc56e', '#d89bff', '#ff8792', '#6dd8e8'];

export function buildHistoryGraph(commits) {
	if (!commits.length) return { nodes: [], laneCount: 1 };
	const lanes = [commits[0].id];
	const nodes = commits.map((commit) => {
		let lane = lanes.indexOf(commit.id);
		if (lane === -1) {
			lane = lanes.indexOf(null);
			if (lane === -1) lane = lanes.length;
			lanes[lane] = commit.id;
		}
		const firstParentLane = assignFirstParentLane(lanes, commit.firstParentId, lane);
		const secondParentLane = assignSecondParentLane(lanes, commit.secondParentId, firstParentLane);
		return {
			id: commit.id,
			lane,
			firstParentLane,
			secondParentLane,
			isMerge: Boolean(commit.secondParentId),
			color: laneColors[lane % laneColors.length],
		};
	});
	return { nodes, laneCount: Math.max(1, lanes.length) };
}

function assignFirstParentLane(lanes, parentId, currentLane) {
	if (!parentId) {
	lanes[currentLane] = null;
		return null;
	}
	const existingLane = lanes.indexOf(parentId);
	if (existingLane !== -1) {
		lanes[currentLane] = null;
		return existingLane;
	}
	lanes[currentLane] = parentId;
	return currentLane;
}

function assignSecondParentLane(lanes, parentId, firstParentLane) {
	if (!parentId) return null;
	const existingLane = lanes.indexOf(parentId);
	if (existingLane !== -1) return existingLane;
	let lane = lanes.indexOf(null);
	if (lane === -1) lane = lanes.length;
	if (lane === firstParentLane) {
		lane = lanes.length;
	}
	lanes[lane] = parentId;
	return lane;
}
