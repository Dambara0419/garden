// ブラウザ側の入口。ここで React を DOM に差し込む。

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './styles.css';

const container = document.getElementById('root');
if (container === null) {
  throw new Error('index.html に <div id="root"> が見つかりません。');
}

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
