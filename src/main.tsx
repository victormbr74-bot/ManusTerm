import { lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { loadPortablePreferences } from './preference-storage';
import './styles.css';

const App = lazy(() => import('./App'));
const ComparisonWindow = lazy(() => import('./comparison/ComparisonWindow'));
const comparison = new URLSearchParams(window.location.search).has('comparison');
const root = createRoot(document.getElementById('root')!);
void loadPortablePreferences().then(
  () => root.render(<Suspense fallback={null}>{comparison ? <ComparisonWindow /> : <App />}</Suspense>),
  () => root.render(<main role="alert">Não foi possível carregar as preferências da pasta portátil.</main>),
);
