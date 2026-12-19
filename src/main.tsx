import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './index.css';

// La sección de Broadsign se retiró: se borra el reporte que hubiera quedado guardado en este navegador.
try {
  localStorage.removeItem('bqc.broadsign.v1');
  indexedDB.deleteDatabase('broadcastqc');
} catch {
  /* sin almacenamiento */
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
