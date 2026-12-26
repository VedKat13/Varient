import { diffArrays } from 'diff';

export const MAX_DOCUMENT_BYTES = 1_000_000;
const MAX_LINES = 40_000;
const MAX_EDIT_LENGTH = 2_000;
const DIFF_TIMEOUT_MS = 250;

export function mergeText(baseText, oursText, theirsText) {
	const base = splitLines(baseText);
	const ours = splitLines(oursText);
	const theirs = splitLines(theirsText);
	if ([base, ours, theirs].some((lines) => lines.length > MAX_LINES)
		|| [baseText, oursText, theirsText].some((text) => Buffer.byteLength(text, 'utf8') > MAX_DOCUMENT_BYTES)) {
		return tooLargeResult(base, ours, theirs);
	}

	let oursHunks;
	let theirsHunks;
	try {
		oursHunks = diffHunks(base, ours);
		theirsHunks = diffHunks(base, theirs);
	} catch (error) {
		if (error instanceof DiffTooLargeError) return tooLargeResult(base, ours, theirs);
		throw error;
	}

	const regions = [];
	let oursIndex = 0;
	let theirsIndex = 0;
	let position = 0;

	while (oursIndex < oursHunks.length || theirsIndex < theirsHunks.length) {
		const takeOurs = theirsIndex >= theirsHunks.length
			|| (oursIndex < oursHunks.length && oursHunks[oursIndex].baseStart <= theirsHunks[theirsIndex].baseStart);
		const first = takeOurs ? oursHunks[oursIndex++] : theirsHunks[theirsIndex++];
		const start = first.baseStart;
		let end = first.baseEnd;
		const oursChunk = takeOurs ? [first] : [];
		const theirsChunk = takeOurs ? [] : [first];

		for (let grew = true; grew;) {
			grew = false;
			if (oursIndex < oursHunks.length && overlapsRegion(oursHunks[oursIndex], start, end)) {
				const hunk = oursHunks[oursIndex++];
				end = Math.max(end, hunk.baseEnd);
				oursChunk.push(hunk);
				grew = true;
			}
			if (theirsIndex < theirsHunks.length && overlapsRegion(theirsHunks[theirsIndex], start, end)) {
				const hunk = theirsHunks[theirsIndex++];
				end = Math.max(end, hunk.baseEnd);
				theirsChunk.push(hunk);
				grew = true;
			}
		}

		pushStable(regions, base.slice(position, start));
		position = end;
		const oursLines = applyHunks(base, start, end, oursChunk);
		const theirsLines = applyHunks(base, start, end, theirsChunk);
		if (oursChunk.length === 0) {
			pushStable(regions, theirsLines);
		} else if (theirsChunk.length === 0 || equalLines(oursLines, theirsLines)) {
			pushStable(regions, oursLines);
		} else {
			pushConflict(regions, base.slice(start, end), oursLines, theirsLines);
		}
	}
	pushStable(regions, base.slice(position));

	const hasConflicts = regions.some((region) => region.type === 'conflict');
	const content = hasConflicts ? null : regions.flatMap((region) => region.lines).join('\n');
	if (content !== null && Buffer.byteLength(content, 'utf8') > MAX_DOCUMENT_BYTES) {
		return tooLargeResult(base, ours, theirs);
	}
	return { clean: !hasConflicts, tooLarge: false, regions, content };
}

function overlapsRegion(hunk, start, end) {
	return hunk.baseStart < end || (start === end && hunk.baseStart === start);
}

export function assembleMergeRegions(regions, choices) {
	const result = [];
	regions.forEach((region, index) => {
		if (region.type === 'stable') {
			result.push(...region.lines);
			return;
		}
		const choice = choices[index];
		if (!choice) throw new RangeError(`Conflict region ${index} has no resolution.`);
		if (choice.type === 'CUSTOM') result.push(...splitResolutionText(choice.text));
		else if (choice.type === 'OURS') result.push(...region.ours);
		else if (choice.type === 'THEIRS') result.push(...region.theirs);
		else if (choice.type === 'BASE') result.push(...region.base);
		else if (choice.type === 'BOTH') result.push(...region.ours, ...region.theirs);
		else throw new RangeError(`Conflict region ${index} has an invalid resolution.`);
	});
	const content = result.join('\n');
	if (Buffer.byteLength(content, 'utf8') > MAX_DOCUMENT_BYTES) {
		throw new RangeError('Resolved content exceeds the 1 MB document limit.');
	}
	return content;
}

function diffHunks(base, changed) {
	const parts = diffArrays(base, changed, {
		maxEditLength: MAX_EDIT_LENGTH,
		timeout: DIFF_TIMEOUT_MS,
	});
	if (!parts) throw new DiffTooLargeError();

	const hunks = [];
	let baseIndex = 0;
	let current = null;
	for (const part of parts) {
		if (!part.added && !part.removed) {
			if (current) hunks.push(current), current = null;
			baseIndex += part.count;
			continue;
		}
		current ??= { baseStart: baseIndex, baseEnd: baseIndex, lines: [] };
		if (part.removed) {
			baseIndex += part.count;
			current.baseEnd = baseIndex;
		} else {
			current.lines.push(...part.value);
		}
	}
	if (current) hunks.push(current);
	return hunks;
}

function applyHunks(base, start, end, hunks) {
	const result = [];
	let cursor = start;
	for (const hunk of hunks) {
		result.push(...base.slice(cursor, hunk.baseStart), ...hunk.lines);
		cursor = hunk.baseEnd;
	}
	result.push(...base.slice(cursor, end));
	return result;
}

function pushConflict(regions, base, ours, theirs) {
	let prefixLength = 0;
	while (prefixLength < ours.length && prefixLength < theirs.length
		&& ours[prefixLength] === theirs[prefixLength]) {
		prefixLength += 1;
	}
	let suffixLength = 0;
	while (suffixLength < ours.length - prefixLength
		&& suffixLength < theirs.length - prefixLength
		&& ours[ours.length - 1 - suffixLength] === theirs[theirs.length - 1 - suffixLength]) {
		suffixLength += 1;
	}
	pushStable(regions, ours.slice(0, prefixLength));
	regions.push({
		type: 'conflict',
		base: base.slice(
			Math.min(prefixLength, base.length),
			Math.max(Math.min(prefixLength, base.length), base.length - suffixLength),
		),
		ours: ours.slice(prefixLength, ours.length - suffixLength),
		theirs: theirs.slice(prefixLength, theirs.length - suffixLength),
	});
	pushStable(regions, ours.slice(ours.length - suffixLength));
}

function pushStable(regions, lines) {
	if (lines.length === 0) return;
	const previous = regions.at(-1);
	if (previous?.type === 'stable') previous.lines.push(...lines);
	else regions.push({ type: 'stable', lines });
}

function tooLargeResult(base, ours, theirs) {
	return {
		clean: false,
		tooLarge: true,
		content: null,
		regions: [{
			type: 'conflict',
			kind: 'TOO_LARGE',
			base,
			ours,
			theirs,
		}],
	};
}

function normalizeText(text) {
	return text.replace(/\r\n?/g, '\n');
}

function splitLines(text) {
	return normalizeText(text).split('\n');
}

function splitResolutionText(text) {
	return text === '' ? [] : splitLines(text);
}

function equalLines(first, second) {
	return first.length === second.length && first.every((line, index) => line === second[index]);
}

class DiffTooLargeError extends Error {}
