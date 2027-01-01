import { RouterProvider } from 'react-router-dom';
import { router } from './routes/router.jsx';
import RequestActivity from './components/ui/RequestActivity.jsx';
import './styles.css';

export default function App() {
	return (
		<>
			<RequestActivity />
			<RouterProvider router={router} />
		</>
	);
}
