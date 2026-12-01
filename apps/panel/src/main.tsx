import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { applyTheme, readThemeChoice } from './lib/theme';
import './index.css';

const root = document.getElementById('root');
if (root === null) throw new Error('#root missing in index.html');

applyTheme(readThemeChoice()); // before first paint: no light flash in dark mode

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
