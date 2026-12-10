// frappe-ui's stylesheets and their Quiet Ledger bridge, for the pages that render frappe-ui
// components (Connections, the Marketplace, the chat view's cards, the widget panel). Each importer
// is a lazy chunk, so no other page loads them. The bridge comes last so its variables override
// frappe-ui's.
import "./frappe-ui-base.css";
import "./frappe-ui.css";
import "./frappe-ui-bridge.css";
