import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { registerSW } from 'virtual:pwa-register';
import App from './App';
import { AuthProvider } from './auth';
import './styles.css';

registerSW({ immediate: true });

async function startPortal() {
  // Retira respuestas personales almacenadas por versiones anteriores del service worker.
  try {
    if ('caches' in window) await window.caches.delete('api-cache');
  } catch {
    // La limpieza es preventiva; la app puede iniciar si el navegador no permite Cache Storage.
  }

  ReactDOM.createRoot(document.getElementById('root')).render(
    <React.StrictMode>
      <BrowserRouter>
        <AuthProvider>
          <App />
        </AuthProvider>
      </BrowserRouter>
    </React.StrictMode>
  );
}

startPortal();
