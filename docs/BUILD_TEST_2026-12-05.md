# V9 / P0.1 build test report — 2026-12-05

Environment: Linux; Node.js v22.16.0; npm 10.9.2.

| Check | V9 baseline | V9 P0.1 |
| --- | --- | --- |
| ZIP extraction | PASS (88 entries) | PASS (107 entries) |
| `node --check` all 15 source JS and 34 tool scripts | **PASS (49/49)** | **PASS (49/49)** |
| `npm ci --offline --no-audit --no-fund` | FAIL: Vite 7.3.8 absent from cache | FAIL: Vite 7.3.8 absent from cache |
| `npm ci` online retry | FAIL: npm 'Exit handler never called!' | Not repeated after same dependency/environment issue |
| `npm run build` | FAIL: `vite: not found` | FAIL: `vite: not found` |
| Browser WebGL visual checks | NOT RUN | NOT RUN |

The original P0.1 ZIP contains pre-existing `dist/` and QA images, but no new successful build was obtained here.

A source-only release archive was generated locally (two snapshots: 69 and 70 selected files, plus audit materials). It **has not yet been pushed to this GitHub repository**. No runnable preview is claimed.

On a machine with working npm registry access, execute `npm ci` and `npm run build` for each snapshot. Reintroduce only rights-cleared assets before a functional 3D browser test.
