import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter';
import '@fontsource/chakra-petch/600.css';
import '@fontsource/chakra-petch/700.css';
import './styles.css';
import { App } from './App';

// iPhone/iPad: gesto dvěma prsty má přibližovat glóbus, ne celou stránku (Safari ignoruje maximum-scale)
for (const ev of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(ev, (e) => e.preventDefault(), { passive: false });

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
