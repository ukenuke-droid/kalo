import { render } from 'preact';
import { App } from './app';
import { initPwa } from './lib/pwa';
import { requestPersistentStorage } from './lib/storage';
import './styles/tokens.css';
import './styles/base.css';
import './styles/shell.css';
import './styles/components.css';
import './styles/screens.css';
import './styles/mascot.css';

render(<App />, document.getElementById('app')!);
void initPwa();
// Ask the browser to keep Kalo's data even when the device runs low on space (PROJECT.md §3).
void requestPersistentStorage();
