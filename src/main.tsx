import { render } from 'preact';
import { App } from './app';
import { initPwa } from './lib/pwa';
import './styles/tokens.css';
import './styles/base.css';
import './styles/shell.css';

render(<App />, document.getElementById('app')!);
initPwa();
