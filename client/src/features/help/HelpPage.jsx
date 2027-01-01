import AppShell from '../../components/layout/AppShell.jsx';

const helpSections = [
	{
		title: 'Getting started',
		content: (
			<ol>
				<li>Choose <strong>All projects</strong> in the sidebar and create a project.</li>
				<li>Open the project, create a document, and start writing Markdown.</li>
				<li>Use the project menu to import Markdown or text files and export project documents as a ZIP.</li>
			</ol>
		),
	},
	{
		title: 'Features',
		content: (
			<ul>
				<li><strong>Writing:</strong> edit Markdown in rich blocks, save drafts, optionally enable autosave, and add image, audio, or video files up to 20 MB each.</li>
				<li><strong>Branches:</strong> create and switch between named document branches.</li>
				<li><strong>History:</strong> review commits, compare versions, and restore an earlier version.</li>
				<li><strong>Merge:</strong> compare branch changes and resolve text conflicts before applying a merge.</li>
				<li><strong>Trash:</strong> restore trashed projects or permanently delete them before scheduled removal.</li>
				<li><strong>Catch:</strong> capture short notes and up to five image, audio, or video files per item. Catch items and their media expire after one hour.</li>
			</ul>
		),
	},
	{
		title: 'How to use each feature',
		content: (
			<ul>
				<li>Use the document sidebar to open Write, History, Compare, Merge, or Branches.</li>
				<li>In Write, type <code>/</code> to insert blocks, use the toolbar for text formatting, and use a block handle to reorder, duplicate, delete, or change a block.</li>
				<li>Add image, audio, or video with Add media, paste, or drag and drop. Media appears inline; use its controls to caption, resize supported types, or delete it.</li>
				<li>Use the editor menu for autosave, downloads, commit changes, and document deletion.</li>
				<li>In Catch, select Add media, review the attachments, then save the note. Media is private to your account and expires with its Catch item.</li>
				<li>Save a draft before switching branches; create a commit when you want a named history point.</li>
				<li>Open Trash from the projects sidebar. Restore a project there, or choose permanent deletion and confirm.</li>
				<li>Open the profile menu to manage your profile, export account data, or begin account deletion.</li>
			</ul>
		),
	},
	{
		title: 'Security and privacy',
		content: (
			<ul>
				<li>Protected app pages require a signed-in session. API requests send the Supabase access token for verification.</li>
				<li>Editor recovery drafts and the autosave preference are stored in this browser.</li>
				<li>Use the profile page to download the account data export or request account deletion.</li>
				<li>For details beyond these implemented behaviors, consult the project owner before relying on a security or privacy claim.</li>
			</ul>
		),
	},
	{
		title: 'Creators',
		content: <p><strong>[Creator details needed]</strong> Please provide the names, roles, and preferred links or contact details to publish here.</p>,
	},
	{
		title: 'FAQ',
		content: (
			<div className="help-faq">
				<div><h3>Are edits saved automatically?</h3><p>Autosave is configurable in the editor menu. When it is off, use Save draft. Local recovery drafts are also kept in this browser while editing.</p></div>
				<div><h3>What is the difference between saving and committing?</h3><p>Saving updates the branch draft. A commit creates a history point from the saved draft.</p></div>
				<div><h3>Can I recover a deleted project?</h3><p>Projects in Trash can be restored until they are permanently deleted or their scheduled removal is reached.</p></div>
			</div>
		),
	},
];

export default function HelpPage() {
	return (
		<AppShell breadcrumbs={[{ label: 'Projects', to: '/projects' }, { label: 'How to use' }]}>
			<main className="page-body help-page">
				<header className="page-intro">
					<div>
						<h1>How to use Varient</h1>
						<p>A guide to the workflows available in this app.</p>
					</div>
				</header>
				<div className="help-sections">
					{helpSections.map(({ title, content }) => (
						<section className="section help-section" key={title} aria-labelledby={`help-${title.toLowerCase().replaceAll(' ', '-')}`}>
							<h2 id={`help-${title.toLowerCase().replaceAll(' ', '-')}`}>{title}</h2>
							{content}
						</section>
					))}
				</div>
			</main>
		</AppShell>
	);
}