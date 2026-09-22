import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ConvexProvider, ConvexReactClient } from 'convex/react';
import { BrowserRouter } from 'react-router';
import { App } from './app/App';
import { config } from './app/config';
import '@fontsource-variable/archivo';
import '@fontsource/archivo-narrow/500.css';
import '@fontsource/archivo-narrow/600.css';
import '@fontsource/archivo-narrow/700.css';
import './styles/app.css';
import { registerSW } from 'virtual:pwa-register';

const convex = new ConvexReactClient(config.convexUrl);

const root = document.getElementById('root');
if (root === null) throw new Error('missing #root');

createRoot(root).render(
  <StrictMode>
    <ConvexProvider client={convex}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </ConvexProvider>
  </StrictMode>,
);

// Precaching service worker: the shell opens instantly and updates itself in the background.
registerSW({ immediate: true });
