import { createApp } from "vue";
import { createPinia } from "pinia";
import router from "./router";
import App from "./App.vue";
import { initPwaInstall } from "./composables/usePwaInstall";
import { installFrappeUiPortal } from "./plugins/frappeUiPortal";
import { registerServiceWorker } from "./utils/serviceWorker";

// Quiet Ledger styles — single token system.
// Order matters: fonts (@font-face) → tailwind (base/components/utilities) →
// quiet-ledger (tokens, set on :root) → frappe-ui (scoped to .fac-fui) → its bridge onto
// the Quiet Ledger tokens → robot (mascot animations).
import "./styles/fonts.css";
import "./styles/tailwind.css";
import "./styles/quiet-ledger.css";
import "./styles/frappe-ui.css";
import "./styles/frappe-ui-bridge.css";
import "./styles/robot.css";

// NOTE: The `?action=verify_email&verify_token=...` deep link is captured
// and stripped from the URL by an inline <script> in index.html that runs
// before this module loads — vue-router's initial history snapshot must
// not see the token, otherwise its `/` → `/chat` redirect copies the query
// through. App.vue reads the captured token from `window.__facoVerifyToken`.

// Before mount: the browser's install event can fire before any component exists.
initPwaInstall();
registerServiceWorker();

const app = createApp(App);

app.use(createPinia());
app.use(router);
installFrappeUiPortal(app);

app.mount("#app");
