import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
// the viewer's look (the board, its chips and rails), then the planner's own
import '../../web/src/styles.css';
import './planner.css';

const root = document.getElementById('root');
if (root === null) {
  throw new Error('no #root');
}
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
