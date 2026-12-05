# Three.js Supercar Lab

A versioned archive of experimental real-time 3D supercar websites, interactive engineering views, cinematic cameras, and related art-direction experiments.

## Recovered project snapshots

| Snapshot | What it contains | Source archive | Status |
| --- | --- | --- | --- |
| F8 DIGITAL LAB V9 | Three.js showroom, exploded car view, engine and wheel study, 15-shot director sequence | `f8-digital-lab-v9-codex(1).zip` | Recovered; local source snapshot available |
| F8 DIGITAL LAB V9 P0.1 | Iteration with rendering, interaction fixes and additional QA | `F8_Digital_Lab_V9_P0_1.zip` | Recovered; local source snapshot available |
| AETHER–01 / BLACK VECTOR | Original procedural supercar concept | Earlier planning documents | Source snapshot not yet recovered |
| F8 Stallion opening | Blender / particles / cinematic transition | Separate workstream | Kept separate from the site |

**Publishing status:** this repository currently contains the index and publishing safeguards; do not mistake it for a deployed or fully uploaded runnable site. The recovered source archives are preserved separately.

## Proposed layout

```
projects/
  f8-v9-baseline/
  f8-v9-p0.1/
docs/
  F8_V9_Engineering_Audit.md
```

## Before publishing the complete assets

- Audit rights and attribution for the Ferrari 458 GLB, HDR environment image, screenshots, reference material and any other assets.
- Remove secrets, caches, build output and unused files.
- Confirm the vehicle name / engineering specification mismatch in the UI.
- Run `npm ci`, `npm run build`, and the applicable visual / interaction regression tests for each snapshot.
- Keep versions in distinct folders or tagged releases; do not overwrite the original V9 snapshot.

## Local archive

The complete original V9 and P0.1 source snapshots are stored in a separate downloadable archive prepared for the project owner. The project owner can publish vetted files to this repository following `PUBLISHING.md`.

No license for third-party models, image assets, or the complete source tree is implied by this README.
