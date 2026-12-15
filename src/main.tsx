import { lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';

const App = lazy(() => import('./App'));
const ComparisonWindow = lazy(() => import('./comparison/ComparisonWindow'));
const comparison = new URLSearchParams(window.location.search).has('comparison');
createRoot(document.getElementById('root')!).render(<Suspense fallback={null}>{comparison ? <ComparisonWindow /> : <App />}</Suspense>);
