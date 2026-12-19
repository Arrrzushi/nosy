import '@fontsource-variable/schibsted-grotesk/wght.css';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { Shared } from './ui/Shared.tsx';
import { Street } from './ui/Street.tsx';
import './style.css';

const token = /^\/r\/([0-9a-f-]{36})$/.exec(location.pathname)?.[1];
const street = /^\/apps(?:\/([0-9a-f-]{36}))?\/?$/.exec(location.pathname);
createRoot(document.getElementById('root')!).render(token ? <Shared token={token} /> : street ? <Street id={street[1]} /> : <App />);
