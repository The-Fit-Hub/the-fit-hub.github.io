import { render } from 'preact';
import '@fontsource/oswald/latin-500.css';
import '@fontsource/oswald/latin-600.css';
import '@fontsource/karla/latin-400.css';
import '@fontsource/karla/latin-700.css';
import '@fontsource/jetbrains-mono/latin-500.css';
import './styles.css';
import { registerSW } from 'virtual:pwa-register';
import { loadAll, requestPersistence } from './db';
import { loadLibrary } from './exercises';
import { App } from './ui/App';

const updateSW = registerSW({
  onNeedRefresh() {
    (window as unknown as { __carnetUpdateReady: boolean }).__carnetUpdateReady = true;
    window.dispatchEvent(new CustomEvent('carnet-update'));
  },
});
(window as unknown as { __carnetUpdate: () => void }).__carnetUpdate = () => { void updateSW(true); };

loadAll()
  .then(() => {
    render(<App />, document.getElementById('app')!);
    void requestPersistence();
    void loadLibrary();
  })
  .catch((e) => {
    document.getElementById('app')!.innerHTML =
      '<div class="page"><h1 class="title">Storage error</h1><p class="lead">This browser blocked local storage (private browsing?). Open Carnet from the Home Screen icon.</p><pre class="small">' +
      String(e?.message || e) + '</pre></div>';
  });
