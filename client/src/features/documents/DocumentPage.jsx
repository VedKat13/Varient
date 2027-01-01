import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Link, useBlocker, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import AppShell from '../../components/layout/AppShell.jsx';
import BranchMenu from '../../components/ui/BranchMenu.jsx';
import Dialog from '../../components/ui/Dialog.jsx';
import RestoreDialog from '../../components/versions/RestoreDialog.jsx';
import CommitDiffViewer from '../versions/CommitDiffViewer.jsx';
import { useSupabaseSession } from '../../hooks/useSupabaseSession.js';
import { getBranchHistory, getBranchStatus } from '../../lib/branchHistory.js';
import { downloadMarkdown, downloadPdf } from '../../lib/download.js';
import {
	clearLocalDraft,
	draftKey,
	readEditorSettings,
	readLocalDraft,
	writeEditorSettings,
	writeLocalDraft,
} from '../../lib/draftStorage.js';
import { formatRelativeTime } from '../../lib/formatTime.js';
import { apiRequest } from '../../services/api.js';

const MarkdownEditor = lazy(() => import('../../components/MarkdownEditor.jsx'));

export default function DocumentPage() {
	const { projectId, documentId } = useParams();
	const navigate = useNavigate();
	const [searchParams, setSearchParams] = useSearchParams();
	const { session } = useSupabaseSession();
	const [userId, setUserId] = useState(null);
	const [projectName, setProjectName] = useState('');
	const [document, setDocument] = useState(null);
	const [branches, setBranches] = useState([]);
	const [branchName, setBranchName] = useState(() => searchParams.get('branch') || 'main');
	const [name, setName] = useState('');
	const [content, setContent] = useState('');
	const [autosaveEnabled, setAutosaveEnabled] = useState(false);
	const [settingsOpen, setSettingsOpen] = useState(false);
	const [savedSnapshot, setSavedSnapshot] = useState(null);
	const [conflict, setConflict] = useState(null);
	const [error, setError] = useState('');
	const [storageWarning, setStorageWarning] = useState('');
	const [settingsWarning, setSettingsWarning] = useState('');
	const [loading, setLoading] = useState(true);
	const [saveState, setSaveState] = useState('loading');
	const [saveAttempt, setSaveAttempt] = useState(0);
	const [deleteOpen, setDeleteOpen] = useState(false);
	const [deleting, setDeleting] = useState(false);
	const [commitDialogOpen, setCommitDialogOpen] = useState(false);
	const [commitMessage, setCommitMessage] = useState('');
	const [commitError, setCommitError] = useState('');
	const [committing, setCommitting] = useState(false);
	const [hasUncommittedChanges, setHasUncommittedChanges] = useState(false);
	const [allCommits, setAllCommits] = useState([]);
	const [historyPanelOpen, setHistoryPanelOpen] = useState(false);
	const [historyLoading, setHistoryLoading] = useState(true);
	const [historyError, setHistoryError] = useState('');
	const [selectedCommit, setSelectedCommit] = useState(null);
	const [snapshotLoading, setSnapshotLoading] = useState(false);
	const [restoreCandidate, setRestoreCandidate] = useState(null);
	const [restoreCommitMessage, setRestoreCommitMessage] = useState('Save changes before restore');
	const [restoreBlockedDirty, setRestoreBlockedDirty] = useState(false);
	const [restoreError, setRestoreError] = useState('');
	const [restoringCommitId, setRestoringCommitId] = useState(null);
	const [changesOpen, setChangesOpen] = useState(false);
	const [draftComparison, setDraftComparison] = useState(null);
	const [draftComparisonLoading, setDraftComparisonLoading] = useState(false);
	const [draftComparisonError, setDraftComparisonError] = useState('');
	const editorSettingsRef = useRef(null);
	const historyToggleRef = useRef(null);
	const historyCloseRef = useRef(null);

	useEffect(() => {
		if (!historyPanelOpen) return undefined;
		const previousOverflow = document.body.style.overflow;
		document.body.style.overflow = 'hidden';
		historyCloseRef.current?.focus();
		function closeOnEscape(event) {
			if (event.key === 'Escape') setHistoryPanelOpen(false);
		}
		window.addEventListener('keydown', closeOnEscape);
		return () => {
			document.body.style.overflow = previousOverflow;
			window.removeEventListener('keydown', closeOnEscape);
			historyToggleRef.current?.focus();
		};
	}, [historyPanelOpen]);

	useEffect(() => {
		if (!settingsOpen) return undefined;
		const panel = editorSettingsRef.current?.querySelector('.editor-settings-panel');
		const trigger = editorSettingsRef.current?.querySelector('.editor-settings-trigger');
		if (!panel || !trigger || !window.matchMedia('(max-width: 820px)').matches) return undefined;

		const placePanel = () => {
			const triggerRect = trigger.getBoundingClientRect();
			const panelRect = panel.getBoundingClientRect();
			const margin = 12;
			const left = Math.max(margin, Math.min(triggerRect.right - panelRect.width, window.innerWidth - panelRect.width - margin));
			let top = triggerRect.bottom + 8;
			if (top + panelRect.height > window.innerHeight - margin) {
				top = Math.max(margin, triggerRect.top - panelRect.height - 8);
			}
			panel.style.position = 'fixed';
			panel.style.left = `${left}px`;
			panel.style.right = 'auto';
			panel.style.top = `${top}px`;
		};
		placePanel();
		window.addEventListener('resize', placePanel);
		window.addEventListener('scroll', placePanel, true);
		return () => {
			window.removeEventListener('resize', placePanel);
			window.removeEventListener('scroll', placePanel, true);
		};
	}, [settingsOpen]);

	const mainBranch = branches.find((entry) => entry.name === 'main');
	const branchStatuses = Object.fromEntries(
		branches.map((entry) => [entry.name, getBranchStatus(entry, mainBranch, allCommits)]),
	);
	const activeBranch = branches.find((entry) => entry.name === branchName);
	const commits = getBranchHistory(activeBranch, allCommits);
	const editorLocked = committing || restoringCommitId !== null;
	const dirty = savedSnapshot !== null && (name !== savedSnapshot.name || content !== savedSnapshot.content);
	const hasPendingDraft = dirty || saveState === 'saving' || saveState === 'failed' || Boolean(conflict);
	const blocker = useBlocker(({ currentLocation, nextLocation }) =>
		hasPendingDraft
		&& (currentLocation.pathname !== nextLocation.pathname || currentLocation.search !== nextLocation.search));

	const latestDraft = useRef({ name: '', content: '' });
	const version = useRef(null);
	const documentVersion = useRef(null);
	const saving = useRef(false);
	const activeDocumentId = useRef(`${userId}:${documentId}:${branchName}`);
	activeDocumentId.current = `${userId}:${documentId}:${branchName}`;

	useEffect(() => {
		if (!hasPendingDraft) return undefined;
		function warnBeforeUnload(event) {
			event.preventDefault();
			event.returnValue = '';
		}
		window.addEventListener('beforeunload', warnBeforeUnload);
		return () => window.removeEventListener('beforeunload', warnBeforeUnload);
	}, [hasPendingDraft]);

	useEffect(() => {
		setBranchName(searchParams.get('branch') || 'main');
	}, [documentId]);

	useEffect(() => {
		if (searchParams.get('branch') !== branchName) {
			setSearchParams(branchName === 'main' ? {} : { branch: branchName }, { replace: true });
		}
	}, [branchName, searchParams, setSearchParams]);

	useEffect(() => {
		let active = true;
		apiRequest(`/api/v1/projects/${projectId}`)
			.then(({ project }) => {
				if (active) setProjectName(project.name);
			})
			.catch(() => {});
		return () => { active = false; };
	}, [projectId]);

	useEffect(() => {
		let active = true;
		if (!session?.user?.id) {
			setUserId(null);
			return () => { active = false; };
		}
		setUserId(null);
		apiRequest('/api/v1/me')
			.then(({ user }) => {
				if (active) setUserId(user.id);
			})
			.catch((loadError) => {
				if (active) {
					setError(loadError.message);
					setLoading(false);
				}
			});
		return () => { active = false; };
	}, [session?.user?.id]);

	useEffect(() => {
		setAutosaveEnabled(false);
		setSettingsWarning('');
		if (!userId) return;
		try {
			setAutosaveEnabled(readEditorSettings(userId).autosave === true);
			setSettingsWarning('');
		} catch {
			setSettingsWarning('Editor settings could not be read. Autosave is off.');
		}
	}, [userId]);

	useEffect(() => {
		let active = true;
		setLoading(true);
		setDocument(null);
		setSavedSnapshot(null);
		setConflict(null);
		setError('');
		setSelectedCommit(null);
		setStorageWarning('');
		setSaveState('loading');
		if (!userId) return () => { active = false; };

		Promise.all([
			apiRequest(`/api/v1/documents/${documentId}`),
			apiRequest(`/api/v1/documents/${documentId}/branches/${encodeURIComponent(branchName)}`),
			apiRequest(`/api/v1/documents/${documentId}/branches`),
		])
			.then(([{ document: baseDocument }, { document: branchDraft }, { branches: branchList }]) => {
				if (!active) return;
				let draft = null;
				try {
					draft = readLocalDraft(draftKey(userId, documentId, branchName));
				} catch {
					setStorageWarning('A local recovery draft could not be read. The saved server version is shown.');
				}

				const result = { ...baseDocument, content: branchDraft.content, updatedAt: branchDraft.updatedAt, branchName };
				setDocument(result);
				setBranches(branchList);
				setHasUncommittedChanges(Boolean(branchDraft.hasUncommittedChanges));
				setSavedSnapshot({ name: result.name, content: result.content });
				version.current = result.updatedAt;
				documentVersion.current = baseDocument.updatedAt;

				if (draft && typeof draft.name === 'string' && typeof draft.content === 'string') {
					latestDraft.current = { name: draft.name, content: draft.content };
					setName(draft.name);
					setContent(draft.content);
					const differsFromServer = draft.name !== result.name || draft.content !== result.content;
					if (!differsFromServer) {
						try {
							clearLocalDraft(draftKey(userId, documentId, branchName));
						} catch {
							setStorageWarning('The saved local recovery draft could not be cleared.');
						}
					} else if (draft.expectedUpdatedAt !== result.updatedAt) {
						setConflict({ latestDocument: result });
						setSaveState('conflict');
					} else {
						setSaveState('unsaved');
					}
				} else {
					latestDraft.current = { name: result.name, content: result.content };
					setName(result.name);
					setContent(result.content);
					setSaveState('saved');
				}
			})
			.catch((loadError) => {
				if (active) {
					setError(loadError.message);
					setSaveState('failed');
				}
			})
			.finally(() => {
				if (active) setLoading(false);
			});
		return () => { active = false; };
	}, [documentId, userId, branchName]);

	useEffect(() => {
		let active = true;
		setHistoryLoading(true);
		setHistoryError('');
		apiRequest(`/api/v1/documents/${documentId}/commits`)
			.then(({ commits: result }) => {
				if (active) setAllCommits(result);
			})
			.catch((loadError) => {
				if (active) setHistoryError(loadError.message);
			})
			.finally(() => {
				if (active) setHistoryLoading(false);
			});
		return () => { active = false; };
	}, [documentId, branchName]);

	async function refreshHistory() {
		setHistoryError('');
		try {
			const { commits: result } = await apiRequest(`/api/v1/documents/${documentId}/commits`);
			setAllCommits(result);
		} catch (loadError) {
			setHistoryError(loadError.message);
		}
	}

	async function inspectCommit(commitId) {
		setSnapshotLoading(true);
		setHistoryError('');
		try {
			const { commit } = await apiRequest(`/api/v1/documents/${documentId}/commits/${commitId}`);
			setSelectedCommit(commit);
			return commit;
		} catch (loadError) {
			setHistoryError(loadError.message);
			return null;
		} finally {
			setSnapshotLoading(false);
		}
	}

	function changeDraft(changes) {
		const nextDraft = { ...latestDraft.current, ...changes };
		latestDraft.current = nextDraft;
		if (changes.name !== undefined) setName(changes.name);
		if (changes.content !== undefined) setContent(changes.content);
		setError('');
		try {
			writeLocalDraft(draftKey(userId, documentId, branchName), {
				...nextDraft,
				expectedUpdatedAt: version.current,
			});
			setStorageWarning('');
		} catch {
			setStorageWarning('Browser draft recovery is unavailable; wait for the server save before refreshing.');
		}
		setSaveState('unsaved');
	}

	function setAutosave(enabled) {
		setAutosaveEnabled(enabled);
		if (!userId) return;
		try {
			const settings = readEditorSettings(userId);
			writeEditorSettings(userId, { ...settings, autosave: enabled });
			setSettingsWarning('');
		} catch {
			setSettingsWarning('Autosave preference could not be saved in this browser.');
		}
	}

	async function saveDocument(draft = latestDraft.current, expectedUpdatedAt = version.current) {
		if (saving.current || !expectedUpdatedAt || !userId) return;
		const target = `${userId}:${documentId}:${branchName}`;
		saving.current = true;
		setSaveState('saving');
		setError('');
		let didSave = false;
		try {
			let updatedName = document?.name;
			if (draft.name !== updatedName) {
				const { document: renamed } = await apiRequest(`/api/v1/documents/${documentId}`, {
					method: 'PATCH',
					body: { name: draft.name, expectedUpdatedAt: documentVersion.current },
				});
				documentVersion.current = renamed.updatedAt;
				updatedName = renamed.name;
			}
			const { document: branchUpdated } = await apiRequest(
				`/api/v1/documents/${documentId}/branches/${encodeURIComponent(branchName)}`,
				{ method: 'PATCH', body: { content: draft.content, expectedUpdatedAt } },
			);
			const updated = {
				...document,
				name: updatedName,
				content: branchUpdated.content,
				updatedAt: branchUpdated.updatedAt,
				branchName,
			};
			if (activeDocumentId.current !== target) return;
			documentVersion.current = branchUpdated.documentUpdatedAt;
			didSave = true;
			version.current = updated.updatedAt;
			setDocument(updated);
			if (typeof branchUpdated.hasUncommittedChanges === 'boolean') {
				setHasUncommittedChanges(branchUpdated.hasUncommittedChanges);
			}
			setSavedSnapshot({ name: draft.name, content: draft.content });
			setConflict(null);
			setSaveState('saved');

			if (latestDraft.current.name === draft.name && latestDraft.current.content === draft.content) {
				try {
					clearLocalDraft(draftKey(userId, documentId, branchName));
					setStorageWarning('');
				} catch {
					setStorageWarning('Your document is saved, but its local recovery copy could not be cleared.');
				}
			} else {
				try {
					writeLocalDraft(draftKey(userId, documentId, branchName), {
						...latestDraft.current,
						expectedUpdatedAt: updated.updatedAt,
					});
				} catch {
					setStorageWarning('Browser draft recovery is unavailable; wait for the server save before refreshing.');
				}
			}
		} catch (saveError) {
			if (activeDocumentId.current !== target) return;
			if (saveError.status === 409 && saveError.body?.error?.code === 'VERSION_CONFLICT') {
				setConflict({ latestDocument: saveError.body.error.latestDocument });
				setSaveState('conflict');
				setError(saveError.message);
				return;
			}
			setError(saveError.message);
			setSaveState('failed');
		} finally {
			saving.current = false;
			if (didSave && activeDocumentId.current === target
				&& (latestDraft.current.name !== draft.name || latestDraft.current.content !== draft.content)) {
				setSaveAttempt((attempt) => attempt + 1);
			}
		}
	}

	useEffect(() => {
		if (!autosaveEnabled || loading || !document || !dirty || conflict) return undefined;
		const timer = window.setTimeout(() => {
			void saveDocument({ name, content }, version.current);
		}, 800);
		return () => window.clearTimeout(timer);
	}, [autosaveEnabled, name, content, dirty, loading, document, conflict, saveAttempt, branchName]);

	useEffect(() => {
		function handleEditorShortcut(event) {
			const key = event.key.toLowerCase();
			const hasCommandModifier = event.metaKey || event.ctrlKey;
			if (hasCommandModifier && !event.altKey && key === 's') {
				event.preventDefault();
				if (dirty && saveState !== 'saving' && !conflict) void saveDocument();
				return;
			}
			if (hasCommandModifier && !event.altKey && !event.shiftKey && key === 'enter') {
				if (commitDialogOpen) return;
				event.preventDefault();
				if (!dirty && saveState === 'saved' && !conflict && !editorLocked) {
					setCommitError('');
					setCommitDialogOpen(true);
				}
			}
		}
		window.addEventListener('keydown', handleEditorShortcut);
		return () => window.removeEventListener('keydown', handleEditorShortcut);
	}, [commitDialogOpen, conflict, dirty, editorLocked, saveState, saveDocument]);

	async function openChangesDialog() {
		setChangesOpen(true);
		setDraftComparison(null);
		setDraftComparisonError('');
		setDraftComparisonLoading(true);
		try {
			const query = new URLSearchParams({ toDraft: 'true', branchName });
			const { comparison: result } = await apiRequest(`/api/v1/documents/${documentId}/compare?${query}`);
			setDraftComparison(result);
		} catch (loadError) {
			setDraftComparisonError(loadError.message);
		} finally {
			setDraftComparisonLoading(false);
		}
	}

	async function openConflictFromServer(fallbackDocument) {
		try {
			const { document: latestBranch } = await apiRequest(
				`/api/v1/documents/${documentId}/branches/${encodeURIComponent(branchName)}`,
			);
			setConflict({ latestDocument: latestBranch });
			setSaveState('conflict');
			await refreshHistory();
			return;
		} catch {
			if (fallbackDocument) {
				setConflict({ latestDocument: fallbackDocument });
				setSaveState('conflict');
			}
		}
	}

	async function commitDraft(event) {
		event.preventDefault();
		if (dirty || saveState !== 'saved' || !version.current) {
			setCommitError('Wait for the draft to finish saving before creating a commit.');
			return;
		}
		setCommitting(true);
		setCommitError('');
		setError('');
		try {
			const { document: updated, branch } = await apiRequest(`/api/v1/documents/${documentId}/commits`, {
				method: 'POST',
				body: {
					message: commitMessage,
					expectedUpdatedAt: version.current,
					branchName,
				},
			});
			version.current = updated.updatedAt;
			documentVersion.current = updated.documentUpdatedAt ?? documentVersion.current;
			setDocument(updated);
			setBranches((current) => current.map((entry) => entry.name === branchName
				? { ...entry, headCommitId: branch.headCommitId, hasUncommittedChanges: false }
				: entry));
			setHasUncommittedChanges(false);
			setSavedSnapshot({ name: updated.name, content: updated.content });
			latestDraft.current = { name: updated.name, content: updated.content };
			setCommitMessage('');
			setCommitDialogOpen(false);
			setSaveState('saved');
			try {
				clearLocalDraft(draftKey(userId, documentId, branchName));
			} catch {
				setStorageWarning('Commit created, but the local recovery copy could not be cleared.');
			}
			await refreshHistory();
		} catch (submitError) {
			const errorCode = submitError.body?.error?.code;
			setCommitError(submitError.message);
			if (submitError.status === 409 && (errorCode === 'VERSION_CONFLICT' || errorCode === 'BRANCH_HEAD_CONFLICT')) {
				setCommitDialogOpen(false);
				setError(submitError.message);
				await openConflictFromServer(
					submitError.body?.error?.latestDocument ?? submitError.body?.error?.latestBranch,
				);
			}
		} finally {
			setCommitting(false);
		}
	}

	async function previewRestore(commit) {
		const snapshot = await inspectCommit(commit.id);
		if (snapshot) {
			setSelectedCommit(null);
			setRestoreCommitMessage('Save changes before restore');
			setRestoreBlockedDirty(hasUncommittedChanges);
			setRestoreError('');
			setRestoreCandidate(snapshot);
		}
	}

	async function performRestore(commit, expectedUpdatedAt) {
		const { document: restored, branch } = await apiRequest(
			`/api/v1/documents/${documentId}/commits/${commit.id}/restore`,
			{
				method: 'POST',
				body: { expectedUpdatedAt, branchName },
			},
		);
		version.current = restored.updatedAt;
		documentVersion.current = restored.documentUpdatedAt ?? documentVersion.current;
		setBranches((current) => current.map((entry) => entry.name === branchName
			? { ...entry, headCommitId: branch.headCommitId, hasUncommittedChanges: false }
			: entry));
		setHasUncommittedChanges(false);
		setRestoreBlockedDirty(false);
		const restoredDraft = { name: restored.name, content: restored.content };
		latestDraft.current = restoredDraft;
		setDocument(restored);
		setName(restored.name);
		setContent(restored.content);
		setSavedSnapshot(restoredDraft);
		setConflict(null);
		setError('');
		setRestoreError('');
		setSaveState('saved');
		setSelectedCommit(null);
		setRestoreCandidate(null);
		try {
			clearLocalDraft(draftKey(userId, documentId, branchName));
			setStorageWarning('');
		} catch {
			setStorageWarning('Snapshot restored, but the local recovery copy could not be cleared.');
		}
		await refreshHistory();
	}

	async function commitThenRestore() {
		const commit = restoreCandidate;
		if (!commit) return;
		if (dirty || saveState !== 'saved' || conflict) {
			setRestoreError('Save or resolve your current draft before restoring a snapshot.');
			return;
		}
		const message = restoreCommitMessage.trim();
		if (!message) {
			setRestoreError('Enter a commit message for your current changes before restoring.');
			return;
		}
		setRestoringCommitId(commit.id);
		setRestoreError('');
		try {
			const { document: committedDoc, branch: committedBranch } = await apiRequest(
				`/api/v1/documents/${documentId}/commits`,
				{
					method: 'POST',
					body: {
						message,
						expectedUpdatedAt: version.current,
						branchName,
					},
				},
			);
			version.current = committedDoc.updatedAt;
			documentVersion.current = committedDoc.documentUpdatedAt ?? documentVersion.current;
			setDocument(committedDoc);
			setBranches((current) => current.map((entry) => entry.name === branchName
				? { ...entry, headCommitId: committedBranch.headCommitId, hasUncommittedChanges: false }
				: entry));
			setHasUncommittedChanges(false);
			setRestoreBlockedDirty(false);
			setSavedSnapshot({ name: committedDoc.name, content: committedDoc.content });
			latestDraft.current = { name: committedDoc.name, content: committedDoc.content };

			await performRestore(commit, committedDoc.updatedAt);
		} catch (stepError) {
			const errorCode = stepError.body?.error?.code;
			setRestoreError(stepError.message);
			if (errorCode === 'EMPTY_COMMIT') {
				setHasUncommittedChanges(false);
				setRestoreBlockedDirty(false);
				await performRestore(commit, version.current);
				return;
			}
			if (stepError.status === 409 && (errorCode === 'VERSION_CONFLICT' || errorCode === 'BRANCH_HEAD_CONFLICT')) {
				setRestoreCandidate(null);
				setError(stepError.message);
				await openConflictFromServer(
					stepError.body?.error?.latestDocument ?? stepError.body?.error?.latestBranch,
				);
			}
		} finally {
			setRestoringCommitId(null);
		}
	}

	async function restoreSnapshot() {
		const commit = restoreCandidate;
		if (!commit) return;
		if (dirty || saveState !== 'saved' || conflict) {
			setRestoreError('Save or resolve your current draft before restoring a snapshot.');
			return;
		}
		setRestoringCommitId(commit.id);
		setRestoreError('');
		try {
			await performRestore(commit, version.current);
		} catch (submitError) {
			const errorCode = submitError.body?.error?.code;
			setRestoreError(submitError.message);
			if (errorCode === 'RESTORE_DIRTY_DRAFT') {
				setHasUncommittedChanges(true);
				setRestoreBlockedDirty(true);
			} else if (submitError.status === 409 && (errorCode === 'VERSION_CONFLICT' || errorCode === 'BRANCH_HEAD_CONFLICT')) {
				setRestoreCandidate(null);
				setError(submitError.message);
				await openConflictFromServer(
					submitError.body?.error?.latestDocument ?? submitError.body?.error?.latestBranch,
				);
			}
		} finally {
			setRestoringCommitId(null);
		}
	}

	async function useServerVersion() {
		const latest = conflict?.latestDocument;
		if (!latest) return;
		let branchLatest = latest;
		try {
			const result = await apiRequest(
				`/api/v1/documents/${documentId}/branches/${encodeURIComponent(branchName)}`,
			);
			branchLatest = result.document;
		} catch (loadError) {
			setError(loadError.message);
			return;
		}
		documentVersion.current = branchLatest.documentUpdatedAt ?? latest.updatedAt ?? documentVersion.current;
		version.current = branchLatest.updatedAt;
		const nextDraft = { name: latest.name, content: branchLatest.content };
		latestDraft.current = nextDraft;
		setDocument({ ...document, ...latest, content: branchLatest.content, updatedAt: branchLatest.updatedAt, branchName });
		setName(nextDraft.name);
		setContent(nextDraft.content);
		if (typeof branchLatest.hasUncommittedChanges === 'boolean') {
			setHasUncommittedChanges(branchLatest.hasUncommittedChanges);
		}
		setSavedSnapshot(nextDraft);
		setConflict(null);
		setError('');
		setSaveState('saved');
		try {
			clearLocalDraft(draftKey(userId, documentId, branchName));
			setStorageWarning('');
		} catch {
			setStorageWarning('The local recovery draft could not be cleared.');
		}
	}

	async function overwriteWithDraft() {
		const latest = conflict?.latestDocument;
		if (!latest) return;
		try {
			const { document: latestBranch } = await apiRequest(
				`/api/v1/documents/${documentId}/branches/${encodeURIComponent(branchName)}`,
			);
			version.current = latestBranch.updatedAt;
			documentVersion.current = latestBranch.documentUpdatedAt;
		} catch (loadError) {
			setError(loadError.message);
			return;
		}
		setConflict(null);
		setError('');
		void saveDocument(latestDraft.current, version.current);
	}

	async function confirmDeleteDocument() {
		setDeleting(true);
		setError('');
		try {
			await apiRequest(`/api/v1/documents/${documentId}`, { method: 'DELETE' });
			navigate(`/projects/${projectId}`, { replace: true });
		} catch (deleteError) {
			setError(deleteError.message);
			setDeleteOpen(false);
			setDeleting(false);
		}
	}

	const statusModifier = conflict ? 'conflict' : saveState === 'failed' ? 'failed' : saveState === 'saving' ? 'saving' : dirty ? 'unsaved' : 'saved';
	const statusLabel = saveState === 'saving'
		? 'Saving…'
		: conflict
			? 'Version conflict'
			: saveState === 'failed'
				? 'Save failed'
				: dirty
					? 'Unsaved changes'
					: hasUncommittedChanges
						? 'Saved · uncommitted'
						: 'Saved';
	const docBase = `/projects/${projectId}/documents/${documentId}`;
	const branchQuery = branchName !== 'main' ? `?branch=${encodeURIComponent(branchName)}` : '';

	return (
		<AppShell
			solidBackground
			projectId={projectId}
			documentId={documentId}
			branchName={branchName}
			historyCount={commits.length}
			topBarStatus={statusModifier}
			topBarStatusLabel={statusLabel}
			breadcrumbs={[
				{ label: projectName || 'Project', to: `/projects/${projectId}` },
				{ label: name || document?.name || 'Document' },
			]}
			branchMenu={
				document && (
					<BranchMenu
						branches={branches}
						currentBranch={branchName}
						branchStatuses={branchStatuses}
						hasUncommittedChanges={hasUncommittedChanges || dirty}
						disabled={dirty || saveState === 'saving' || saveState === 'loading' || Boolean(conflict) || editorLocked}
						disabledReason="Save the current draft before switching branches."
						onSelectBranch={(nextBranch) => setBranchName(nextBranch)}
						newBranchPath={`${docBase}/branches${branchQuery}`}
						managePath={`${docBase}/branches${branchQuery}`}
					/>
				)
			}
			topBarActions={
				document && (
					<>
						<button
							className="button-secondary"
							type="button"
							disabled={dirty || saveState === 'saving' || saveState === 'loading'}
							title="Review changes since last commit"
							onClick={() => void openChangesDialog()}
						>
							Changes
						</button>
						<details className="topbar-download-menu">
							<summary aria-label="Download document" title="Download document">
								<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
									<path d="M12 3v12m0 0 5-5m-5 5-5-5" /><path d="M5 17v4h14v-4" />
								</svg>
								<span className="topbar-download-label">Download</span>
							</summary>
							<div className="topbar-download-options">
								<button type="button" onClick={(event) => {
									event.currentTarget.closest('details').open = false;
									downloadMarkdown(name || 'document', content);
								}}>Download Markdown</button>
								<button type="button" onClick={(event) => {
									event.currentTarget.closest('details').open = false;
									downloadPdf(name || 'document', content);
								}}>Save as PDF</button>
							</div>
						</details>
						<button
							type="button"
							disabled={committing || dirty || saveState !== 'saved' || Boolean(conflict)}
							title="Commit saved draft (Ctrl/⌘+Enter)"
							onClick={() => { setCommitError(''); setCommitDialogOpen(true); }}
						>
							Commit
						</button>
					</>
				)
			}
		>
			{loading ? (
				<main className="page-body"><p className="muted">Loading document…</p></main>
			) : !document ? (
				<main className="page-body"><p className="error" role="alert">{error || 'Document not found.'}</p></main>
			) : (
				<div className="editor-workspace">
					<main className="editor-pane">
						<div className="editor-meta-strip">
							<div className="actions-row">
								<input
									className="editor-name-input"
									aria-label="Document name"
									value={name}
									onChange={(event) => changeDraft({ name: event.target.value })}
									required
									maxLength={100}
									disabled={editorLocked}
								/>
							</div>
							<div className="actions-row">
								<button
									ref={historyToggleRef}
									className="editor-history-trigger button-secondary"
									type="button"
									aria-expanded={historyPanelOpen}
									aria-controls="document-history-panel"
									onClick={() => setHistoryPanelOpen(true)}
								>
									History <span className="sidebar-badge">{commits.length}</span>
								</button>
								{(dirty || saveState === 'failed') && (
									<button
										className="btn-flat btn-flat--accent"
										type="button"
										onClick={() => void saveDocument()}
										disabled={saveState === 'saving' || Boolean(conflict)}
										title="Save draft (Ctrl/⌘+S)"
									>
										{saveState === 'failed' ? 'Retry save' : 'Save now'}
									</button>
								)}
								<div className="editor-settings" ref={editorSettingsRef}>
									<button
										className="editor-settings-trigger button-secondary"
										type="button"
										aria-label="Editor settings"
										aria-expanded={settingsOpen}
										title="Editor settings"
										onClick={() => setSettingsOpen((open) => !open)}
									>
										<svg viewBox="0 0 24 24" aria-hidden="true">
											<path d="M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Z" />
											<path d="m19.4 13.5 1.1.9-1.6 2.8-1.4-.5a7.8 7.8 0 0 1-1.5.9l-.2 1.5h-3.2l-.2-1.5a7.8 7.8 0 0 1-1.5-.9l-1.4.5-1.6-2.8 1.1-.9a7 7 0 0 1 0-1.8l-1.1-.9 1.6-2.8 1.4.5a7.8 7.8 0 0 1 1.5-.9l.2-1.5h3.2l.2 1.5a7.8 7.8 0 0 1 1.5.9l1.4-.5 1.6 2.8-1.1.9a7 7 0 0 1 0 1.8Z" />
										</svg>
									</button>
									{settingsOpen && (
										<div className="editor-settings-panel" id="editor-settings-panel">
											<p className="editor-settings-heading">Writing preferences</p>
											<label className="editor-settings-option">
												<input
													type="checkbox"
													checked={autosaveEnabled}
													onChange={(event) => setAutosave(event.target.checked)}
												/>
												<span>Autosave edits</span>
											</label>
											<p className="editor-settings-help">
												{autosaveEnabled
													? 'Drafts save automatically after a short pause.'
													: 'Drafts stay in this browser until you choose Save now.'}
											</p>
										</div>
									)}
								</div>
								<button
									className="btn-flat btn-flat--danger"
									type="button"
									onClick={() => setDeleteOpen(true)}
									disabled={deleting || saveState === 'saving' || editorLocked}
								>
									Delete
								</button>
							</div>
						</div>

						{(error || storageWarning || settingsWarning || conflict) && (
							<div className="editor-alerts">
								{error && <p className="error" role="alert">{error}</p>}
								{storageWarning && <p className="warning" role="status">{storageWarning}</p>}
								{settingsWarning && <p className="warning" role="status">{settingsWarning}</p>}
								{conflict && (
									<div className="conflict-panel" role="alert">
										<p>This document changed elsewhere. Your local draft is preserved. Choose which version to keep.</p>
										<div className="actions-row">
											<button className="button-secondary" type="button" onClick={() => void useServerVersion()}>
												Load latest server version
											</button>
											<button type="button" onClick={() => void overwriteWithDraft()}>
												Keep my draft and overwrite
											</button>
										</div>
									</div>
								)}
							</div>
						)}

						<div className="editor-surface-wrap">
							<Suspense fallback={<p className="muted" style={{ padding: 24 }}>Loading Markdown editor…</p>}>
								<MarkdownEditor
									value={content}
									onChange={(value) => changeDraft({ content: value })}
									editable={!editorLocked}
									height="100%"
								/>
							</Suspense>
						</div>
					</main>

					<button
						className={`history-panel-backdrop${historyPanelOpen ? ' is-open' : ''}`}
						type="button"
						tabIndex={-1}
						aria-label="Close commit history"
						onClick={() => setHistoryPanelOpen(false)}
					/>
					<aside
						id="document-history-panel"
						className={`history-panel${historyPanelOpen ? ' is-open' : ''}`}
						aria-label="Commit history"
					>
						<div className="history-panel-header">
							<span className="history-panel-title">History · {commits.length}</span>
							<button
								ref={historyCloseRef}
								className="editor-history-close button-secondary"
								type="button"
								onClick={() => setHistoryPanelOpen(false)}
							>
								Close
							</button>
							<Link className="btn-flat" to={`${docBase}/history${branchQuery}`}>Full view</Link>
						</div>
						{historyError && <div style={{ padding: 12 }}><p className="error" role="alert">{historyError}</p></div>}
						{historyLoading ? (
							<p className="muted" style={{ padding: 16 }}>Loading history…</p>
						) : commits.length === 0 ? (
							<p className="muted" style={{ padding: 16 }}>No commits yet. Click Commit to save your first version.</p>
						) : (
							<ul className="side-commit-list">
								{commits.map((commit, index) => (
									<li className={`side-commit-item${index === 0 ? ' is-head' : ''}`} key={commit.id}>
										<div className="side-commit-msg">{commit.message}</div>
										<div className="side-commit-meta">
											{index === 0 && <span className="tag-head">HEAD</span>}
											{commit.isInherited && <span className="tag-inherited">from {commit.branchName}</span>}
											<span>{formatRelativeTime(commit.createdAt)}</span>
										</div>
										<div className="side-commit-actions">
											<button className="btn-flat" type="button" onClick={() => void inspectCommit(commit.id)}>
												Inspect
											</button>
											<button
												className="btn-flat"
												type="button"
												onClick={() => void previewRestore(commit)}
												disabled={dirty || saveState !== 'saved' || Boolean(conflict) || restoringCommitId !== null}
											>
												{restoringCommitId === commit.id ? 'Restoring…' : 'Restore'}
											</button>
										</div>
									</li>
								))}
							</ul>
						)}
						{snapshotLoading && <p className="muted" style={{ padding: '0 16px 12px' }}>Loading snapshot…</p>}
					</aside>
				</div>
			)}

			<Dialog
				open={changesOpen}
				title={`Changes since last commit (${branchName})`}
				titleId="changes-dialog-title"
				wide
				onClose={() => setChangesOpen(false)}
				footer={
					<>
						<button className="button-secondary" type="button" onClick={() => setChangesOpen(false)}>Close</button>
						<button
							type="button"
							disabled={committing || dirty || saveState !== 'saved' || Boolean(conflict) || !hasUncommittedChanges}
							onClick={() => {
								setChangesOpen(false);
								setCommitError('');
								setCommitDialogOpen(true);
							}}
						>
							Commit these changes
						</button>
					</>
				}
			>
				{draftComparisonLoading ? (
					<p className="muted" style={{ margin: 0 }}>Comparing saved draft against last commit…</p>
				) : draftComparisonError ? (
					<p className="error" role="alert">{draftComparisonError}</p>
				) : draftComparison ? (
					draftComparison.addedLines === 0 && draftComparison.removedLines === 0 ? (
						<p className="empty-state">No changes since the last commit on <strong>{branchName}</strong>.</p>
					) : (
						<CommitDiffViewer comparison={draftComparison} />
					)
				) : null}
			</Dialog>

			<Dialog
				open={commitDialogOpen}
				title="Commit changes"
				titleId="commit-dialog-title"
				onClose={() => !committing && setCommitDialogOpen(false)}
				footer={
					<>
						<button className="button-secondary" type="button" onClick={() => setCommitDialogOpen(false)} disabled={committing}>
							Cancel
						</button>
						<button type="submit" form="commit-dialog-form" disabled={committing || !commitMessage.trim()}>
							{committing ? 'Committing…' : 'Save commit'}
						</button>
					</>
				}
			>
				<form id="commit-dialog-form" className="stack" style={{ marginTop: 0 }} onSubmit={(event) => void commitDraft(event)}>
					<p className="muted" style={{ margin: 0 }}>
						Save a named snapshot on <strong>{branchName}</strong>. Existing history stays untouched.{' '}
						<button
							className="btn-flat btn-flat--accent"
							type="button"
							onClick={() => {
								setCommitDialogOpen(false);
								void openChangesDialog();
							}}
						>
							Review changes
						</button>
					</p>
					<label>
						Commit message
						<input
							value={commitMessage}
							onChange={(event) => setCommitMessage(event.target.value)}
							maxLength={500}
							required
							autoFocus
							placeholder="Describe what changed in this version"
						/>
					</label>
					{commitError && <p className="error" role="alert">{commitError}</p>}
				</form>
			</Dialog>

			<Dialog
				open={Boolean(selectedCommit)}
				title={selectedCommit?.message ?? 'Snapshot'}
				titleId="inspect-snapshot-title"
				wide
				onClose={() => setSelectedCommit(null)}
				footer={
					selectedCommit && (
						<>
							<button className="button-secondary" type="button" onClick={() => setSelectedCommit(null)}>Close</button>
							<button
								type="button"
								disabled={dirty || saveState !== 'saved' || Boolean(conflict) || restoringCommitId !== null}
								onClick={() => {
									const target = selectedCommit;
									setSelectedCommit(null);
									setRestoreCommitMessage('Save changes before restore');
									setRestoreBlockedDirty(hasUncommittedChanges);
									setRestoreError('');
									setRestoreCandidate(target);
								}}
							>
								Restore this version
							</button>
						</>
					)
				}
			>
				{selectedCommit && (
					<>
						<div className="commit-meta">
							<span>{selectedCommit.authorName}</span>
							<span>·</span>
							<span>{new Date(selectedCommit.createdAt).toLocaleString()}</span>
						</div>
						<pre style={{
							margin: 0,
							padding: 14,
							background: 'var(--bg-editor)',
							border: '1px solid var(--border)',
							whiteSpace: 'pre-wrap',
							wordBreak: 'break-word',
							maxHeight: '55vh',
							overflow: 'auto',
							fontSize: '0.86rem',
							lineHeight: 1.65,
						}}>{selectedCommit.content}</pre>
					</>
				)}
			</Dialog>

			<RestoreDialog
				commit={restoreCandidate}
				branchName={branchName}
				currentContent={document?.content ?? ''}
				isDirtyDraft={restoreBlockedDirty || hasUncommittedChanges}
				commitMessage={restoreCommitMessage}
				onCommitMessageChange={setRestoreCommitMessage}
				restoring={restoringCommitId !== null}
				error={restoreError}
				onClose={() => setRestoreCandidate(null)}
				onRestore={() => void restoreSnapshot()}
				onCommitThenRestore={() => void commitThenRestore()}
			/>

			<Dialog
				open={deleteOpen}
				title={`Delete “${document?.name ?? ''}”?`}
				titleId="delete-document-title"
				onClose={() => !deleting && setDeleteOpen(false)}
				footer={
					<>
						<button className="button-secondary" type="button" onClick={() => setDeleteOpen(false)} disabled={deleting}>Cancel</button>
						<button className="button-danger" type="button" onClick={() => void confirmDeleteDocument()} disabled={deleting}>
							{deleting ? 'Deleting…' : 'Delete document'}
						</button>
					</>
				}
			>
				<p>This will permanently delete this document, all branches, and all commit history. This cannot be undone.</p>
			</Dialog>

			<Dialog
				open={blocker.state === 'blocked'}
				title="Leave with unsaved changes?"
				titleId="unsaved-navigation-title"
				onClose={() => blocker.reset?.()}
				footer={
					<>
						<button className="button-secondary" type="button" onClick={() => blocker.reset?.()}>Stay on page</button>
						<button className="button-danger" type="button" onClick={() => blocker.proceed?.()}>Leave page</button>
					</>
				}
			>
				<p>Your latest edits may not have reached the server. A recovery draft may be available in this browser.</p>
			</Dialog>
		</AppShell>
	);
}
