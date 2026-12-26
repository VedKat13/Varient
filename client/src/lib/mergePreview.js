export function assembleMergePreview(preview, choices) {
	const lines = [];
	preview.regions.forEach((region, index) => {
		if (region.type !== 'conflict') {
			lines.push(...region.lines);
			return;
		}
		const choice = choices[index];
		if (!choice?.type) throw new Error(`Choose a resolution for conflict ${index + 1}.`);
		lines.push(...resolveConflict(region, choice));
	});
	return lines.join('');
}

export function getMergePreviewContent(preview, choices) {
	if (!preview || preview.tooLarge || preview.status === 'UP_TO_DATE'
		|| !preview.target.headCommitId || !preview.source.headCommitId) return null;
	if (preview.clean) return preview.content;
	if (!preview.regions.some((region) => region.type === 'conflict')) return null;
	if (preview.regions.some((region, index) => region.type === 'conflict' && !choices[index]?.type)) return null;
	return assembleMergePreview(preview, choices);
}

export function getMergePreviewDraft(preview, choices) {
	if (!preview || preview.tooLarge || preview.status === 'UP_TO_DATE'
		|| !preview.target.headCommitId || !preview.source.headCommitId) return null;
	if (preview.clean) return preview.content;
	if (!preview.regions.some((region) => region.type === 'conflict')) return null;
	const lines = [];
	preview.regions.forEach((region, index) => {
		if (region.type !== 'conflict') {
			lines.push(...region.lines);
			return;
		}
		const choice = choices[index];
		if (!choice?.type) {
			lines.push(`[Conflict ${index + 1}: choose a resolution]\n`);
		} else if (choice.type === 'CUSTOM' && !choice.text) {
			lines.push('[Custom resolution is empty]\n');
		} else {
			lines.push(...resolveConflict(region, choice));
		}
	});
	return lines.join('');
}

function resolveConflict(region, choice) {
	if (choice.type === 'OURS') return region.ours;
	if (choice.type === 'THEIRS') return region.theirs;
	if (choice.type === 'BOTH') return [...region.ours, ...region.theirs];
	if (choice.type === 'BASE') return region.base;
	if (choice.type === 'CUSTOM') {
		if (!choice.text) return [];
		const ending = [...region.ours, ...region.theirs, ...region.base].find((value) => /(?:\r\n|\n|\r)$/.test(value))?.match(/(?:\r\n|\n|\r)$/)?.[0] ?? '';
		return [ending && !/(?:\r\n|\n|\r)$/.test(choice.text) ? `${choice.text}${ending}` : choice.text];
	}
	return [`[Unknown resolution: ${choice.type}]`];
}
