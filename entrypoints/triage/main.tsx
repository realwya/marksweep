import { createRoot } from 'react-dom/client';
import { I18nProvider } from '../../src/i18n/react';
import App from './App';
import './style.css';

createRoot(document.getElementById('root')!).render(
  <I18nProvider>
    <App />
  </I18nProvider>,
);
