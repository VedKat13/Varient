import assert from 'node:assert/strict';
import test from 'node:test';
import { getBranchHistory, getBranchStatus, getUnmergedCommits } from '../src/lib/branchHistory.js';
import { buildHistoryGraph } from '../src/lib/historyGraph.js';
import { createZip } from '../src/lib/zip.js';
import { parseMarkdownPreview, sanitizeMarkdownHref } from '../src/lib/markdownPreview.js';
import { assembleMergePreview, getMergePreviewContent, getMergePreviewDraft } from '../src/lib/mergePreview.js';
import { formatCatchCountdown, splitCatchLinks } from '../src/lib/catchFormatting.js';

const commits = [
	{ id: 'c4', branchName: 'main', firstParentId: 'c2', secondParentId: 'c3', message: 'Merge feature' },
	{ id: 'c3', branchName: 'feature', firstParentId: 'c1', secondParentId: null, message: 'Feature edit' },
	{ id: 'c2', branchName: 'main', firstParentId: 'c1', secondParentId: null, message: 'Main edit' },
	{ id: 'c1', branchName: 'main', firstParentId: null, secondParentId: null, message: 'Initial' },
	{ id: 'c5', branchName: 'draft', firstParentId: 'c4', secondParentId: null, message: 'Unmerged draft' },
];

test('getBranchHistory returns inherited and merged commits reachable from branch head', () => {
	const mainBranch = { name: 'main', headCommitId: 'c4' };
	const history = getBranchHistory(mainBranch, commits);
	assert.deepEqual(history.map((c) => c.id), ['c4', 'c3', 'c2', 'c1']);
	assert.equal(history.find((c) => c.id === 'c3').isInherited, true);
	assert.equal(history.find((c) => c.id === 'c2').isInherited, false);
	assert.deepEqual(getBranchHistory({ name: 'empty', headCommitId: null }, commits), []);
});

test('getUnmergedCommits identifies commits not reachable from main', () => {
	const branches = [
		{ name: 'main', headCommitId: 'c4' },
		{ name: 'feature', headCommitId: 'c3' },
		{ name: 'draft', headCommitId: 'c5' },
	];
	assert.deepEqual(getUnmergedCommits(branches[1], branches, commits), []);
	assert.deepEqual(
		getUnmergedCommits(branches[2], branches, commits).map((c) => c.id),
		['c5'],
	);
});

test('buildHistoryGraph lays out linear, branched, and merge history lanes', () => {
	const linear = buildHistoryGraph([
		{ id: 'c2', firstParentId: 'c1', secondParentId: null },
		{ id: 'c1', firstParentId: null, secondParentId: null },
	]);
	assert.deepEqual(linear.nodes.map(({ lane, firstParentLane, secondParentLane }) => ({ lane, firstParentLane, secondParentLane })), [
		{ lane: 0, firstParentLane: 0, secondParentLane: null },
		{ lane: 0, firstParentLane: null, secondParentLane: null },
	]);

	const merged = buildHistoryGraph([
		{ id: 'merge', firstParentId: 'main-2', secondParentId: 'feature-1' },
		{ id: 'main-2', firstParentId: 'base', secondParentId: null },
		{ id: 'base', firstParentId: null, secondParentId: null },
		{ id: 'feature-1', firstParentId: 'base', secondParentId: null },
	]);
	assert.equal(merged.nodes[0].isMerge, true);
	assert.notEqual(merged.nodes[0].firstParentLane, merged.nodes[0].secondParentLane);
	assert.equal(merged.nodes.at(-1).lane, merged.nodes[0].secondParentLane);
	assert.ok(merged.laneCount >= 2);
});

test('getBranchStatus computes ahead, behind, merged, and uncommitted flags', () => {
	const mainBranch = { name: 'main', headCommitId: 'c4', hasUncommittedChanges: false };
	const mergedBranch = { name: 'feature', headCommitId: 'c3', hasUncommittedChanges: false };
	const divergedBranch = { name: 'draft', headCommitId: 'c5', hasUncommittedChanges: true };
	const emptyBranch = { name: 'empty', headCommitId: null, hasUncommittedChanges: false };

	assert.deepEqual(getBranchStatus(mainBranch, mainBranch, commits), {
		isMain: true,
		ahead: 0,
		behind: 0,
		isMerged: false,
		hasUncommittedChanges: false,
	});
	assert.deepEqual(getBranchStatus(mergedBranch, mainBranch, commits), {
		isMain: false,
		ahead: 0,
		behind: 2,
		isMerged: true,
		hasUncommittedChanges: false,
	});
	assert.deepEqual(getBranchStatus(divergedBranch, mainBranch, commits), {
		isMain: false,
		ahead: 1,
		behind: 0,
		isMerged: false,
		hasUncommittedChanges: true,
	});
	assert.deepEqual(getBranchStatus(emptyBranch, mainBranch, commits), {
		isMain: false,
		ahead: 0,
		behind: 4,
		isMerged: false,
		hasUncommittedChanges: false,
	});
});

test('assembleMergePreview and getMergePreviewContent handle clean and conflicted previews', () => {
	const cleanPreview = {
		status: 'DIVERGED',
		clean: true,
		tooLarge: false,
		target: { headCommitId: 'c2' },
		source: { headCommitId: 'c3' },
		content: 'merged text',
		regions: [],
	};
	assert.equal(getMergePreviewContent(cleanPreview, {}), 'merged text');

	const conflictPreview = {
		status: 'DIVERGED',
		clean: false,
		tooLarge: false,
		target: { headCommitId: 'c2' },
		source: { headCommitId: 'c3' },
		content: null,
		regions: [
			{ type: 'stable', lines: ['top\n'] },
			{ type: 'conflict', base: ['old\n'], ours: ['ours\n'], theirs: ['theirs\n'] },
			{ type: 'stable', lines: ['bottom'] },
		],
	};
	assert.equal(getMergePreviewContent(conflictPreview, {}), null);
	assert.equal(
		getMergePreviewDraft(conflictPreview, {}),
		'top\n[Conflict 2: choose a resolution]\nbottom',
	);
	assert.equal(
		getMergePreviewDraft(conflictPreview, { 1: { type: 'THEIRS' } }),
		'top\ntheirs\nbottom',
	);
	assert.equal(
		getMergePreviewContent(conflictPreview, { 1: { type: 'BOTH' } }),
		'top\nours\ntheirs\nbottom',
	);
	assert.throws(() => assembleMergePreview(conflictPreview, {}), /conflict 2/i);
});

test('createZip writes UTF-8 ZIP entries with a central directory', async () => {
	const blob = createZip([{ name: 'chapter.md', content: '# Hello\n' }, { name: 'notes.txt', content: 'café' }]);
	const bytes = new Uint8Array(await blob.arrayBuffer());
	const view = new DataView(bytes.buffer);
	assert.equal(blob.type, 'application/zip');
	assert.equal(view.getUint32(0, true), 0x04034b50);
	assert.ok(bytes.some((_, index) => index + 4 <= bytes.length && view.getUint32(index, true) === 0x02014b50));
	assert.equal(view.getUint32(bytes.length - 22, true), 0x06054b50);
});

test('Markdown preview parses headings outside code and treats raw HTML as text', () => {
	const blocks = parseMarkdownPreview('# Title\n\n## Part\nText <script>alert(1)</script>\n```html\n# not a heading\n```');
	assert.deepEqual(blocks.map(({ type }) => type), ['heading', 'heading', 'paragraph', 'code']);
	assert.equal(blocks[1].level, 2);
	assert.equal(blocks[2].text, 'Text <script>alert(1)</script>');
	assert.equal(blocks[3].text, '# not a heading');
	assert.equal(sanitizeMarkdownHref('javascript:alert(1)'), null);
	assert.equal(sanitizeMarkdownHref('https://example.com'), 'https://example.com');
	assert.equal(sanitizeMarkdownHref('//example.com'), null);
});

test('Catch links expose only safe HTTP and HTTPS URLs while preserving note text', () => {
	assert.deepEqual(splitCatchLinks('see https://example.test/a?q=1, then javascript:alert(1)'), [
		{ type: 'text', value: 'see ' },
		{ type: 'link', value: 'https://example.test/a?q=1', href: 'https://example.test/a?q=1' },
		{ type: 'text', value: ', then javascript:alert(1)' },
	]);
	assert.deepEqual(splitCatchLinks('http://['), [{ type: 'text', value: 'http://[' }]);
});

test('Catch countdown formats remaining time from server expiry', () => {
	assert.equal(formatCatchCountdown('2026-01-01T01:00:00.000Z', Date.parse('2026-01-01T00:00:00.000Z')), '60:00');
	assert.equal(formatCatchCountdown('2026-01-01T00:00:01.000Z', Date.parse('2026-01-01T00:00:01.000Z')), '0:00');
});
