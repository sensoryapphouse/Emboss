// ---- tOr: a translated label, or the English fallback when the language has none ----
// Moved out of editor.mjs unchanged apart from `export` (R33 step 22, docs/editor-split-plan.md section 26; Paul's decision D-R7, 29 Nov 2026).
// The style registry (editor.mjs) and the node classes (editor-nodes.mjs) both use it; nothing here touches the page.

import { t } from '/web/i18n.mjs';

export const tOr = (key, fallback) => { const v = t(key); return v && v !== key ? v : fallback; };
