import { createBrowserRouter, createRoutesFromElements, Navigate, Route } from 'react-router-dom';
import ProtectedRoute from '../components/layout/ProtectedRoute.jsx';
import AuthCallback from '../features/auth/AuthCallback.jsx';
import AuthForm from '../features/auth/AuthForm.jsx';
import ForgotPasswordPage from '../features/auth/ForgotPasswordPage.jsx';
import ResetPasswordPage from '../features/auth/ResetPasswordPage.jsx';
import VerifyEmailPage from '../features/auth/VerifyEmailPage.jsx';
import BranchesPage from '../features/branches/BranchesPage.jsx';
import MergePage from '../features/branches/MergePage.jsx';
import ProjectsPage from '../features/dashboard/ProjectsPage.jsx';
import DocumentPage from '../features/documents/DocumentPage.jsx';
import ProjectPage from '../features/documents/ProjectPage.jsx';
import ComparePage from '../features/versions/ComparePage.jsx';
import HistoryPage from '../features/versions/HistoryPage.jsx';
import ProfilePage from '../features/profile/ProfilePage.jsx';
import HelpPage from '../features/help/HelpPage.jsx';

export const router = createBrowserRouter(createRoutesFromElements(
	<>
		<Route path="/login" element={<AuthForm mode="login" />} />
		<Route path="/signup" element={<AuthForm mode="signup" />} />
		<Route path="/auth/callback" element={<AuthCallback />} />
		<Route path="/verify-email" element={<VerifyEmailPage />} />
		<Route path="/forgot-password" element={<ForgotPasswordPage />} />
		<Route path="/reset-password" element={<ResetPasswordPage />} />
		<Route path="/profile" element={<ProtectedRoute allowProfileUpdate><ProfilePage /></ProtectedRoute>} />
		<Route path="/help" element={<ProtectedRoute><HelpPage /></ProtectedRoute>} />
		<Route path="/projects" element={<ProtectedRoute><ProjectsPage /></ProtectedRoute>} />
		<Route path="/projects/:projectId" element={<ProtectedRoute><ProjectPage /></ProtectedRoute>} />
		<Route path="/projects/:projectId/documents/:documentId/history" element={<ProtectedRoute><HistoryPage /></ProtectedRoute>} />
		<Route path="/projects/:projectId/documents/:documentId/compare" element={<ProtectedRoute><ComparePage /></ProtectedRoute>} />
		<Route path="/projects/:projectId/documents/:documentId/merge" element={<ProtectedRoute><MergePage /></ProtectedRoute>} />
		<Route path="/projects/:projectId/documents/:documentId/branches" element={<ProtectedRoute><BranchesPage /></ProtectedRoute>} />
		<Route path="/projects/:projectId/documents/:documentId" element={<ProtectedRoute><DocumentPage /></ProtectedRoute>} />
		<Route path="*" element={<Navigate to="/projects" replace />} />
	</>,
));
