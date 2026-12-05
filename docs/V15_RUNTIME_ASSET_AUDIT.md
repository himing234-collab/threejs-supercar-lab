# v15 runtime resource audit — 2026-12-05

## Inspected evidence

- Local archives available to this audit: F8 V9 original and V9 P0.1, **not the Windows v15 project directory**.
- Both older archives contain `public/models/ferrari_458.glb` (1,229,880 bytes), `ferrari_ao.png` (21,407 bytes), `public/draco/draco_decoder.wasm` (192,420 bytes), and optional `studio_small_09_1k.hdr` (1,615,248 bytes).
- The optimized older Ferrari GLB declares `KHR_draco_mesh_compression`, contains 51 meshes and was exported with glTF-Transform 4.5.1.
- v15 source `src/car.js` actually loads `models/ferrari_458.glb`, `models/ferrari_ao.png` and Draco decoder files. It has already been adapted to Vite's `import.meta.env.BASE_URL` for Pages.
- v15 `src/studio-env.js` describes procedural studio lighting and explicitly says it no longer depends on the old external HDRI.

## Publication decisions

| Resource | Rights assessment | Action |
| --- | --- | --- |
| Ferrari 458 GLB | Three.js example credits vicent091036, but third-party license claims disagree. Presence in an official example is not independently sufficient to establish redistribution rights for this version/derivative. | HOLD, do not put in public Pages artifact |
| AO PNG | Derivative provenance unknown | HOLD |
| Draco JS/WASM decoder | Google Draco Apache-2.0 | ALLOW after distribution verification; preserve license and notices |
| Studio Small 09 HDRI | Official Poly Haven listing: CC0 | ALLOW if exact provenance checked; not necessary for v15 procedural studio |

References: https://threejs.org/examples/webgl_materials_car , https://polyhaven.com/a/studio_small_09 , https://polyhaven.com/license , https://github.com/google/draco/blob/main/LICENSE

## Build verification

A separate [source-only workflow](../.github/workflows/v15-build-check.yml) now runs `npm ci` and `vite build --base=/threejs-supercar-lab/` without claiming asset rights or WebGL correctness. The [Pages deployment workflow](../.github/workflows/pages-v15.yml) still refuses deployment while key assets are missing. Neither proves a live 3D preview until success and browser runtime checks are confirmed.

## Next local audit

Run `Test-V15Resources.ps1` from the separately delivered local audit kit against the **actual Windows v15 directory**. Compare file hashes and resource presence. For a public release, obtain verifiable license permission for the exact Ferrari model/AO assets or replace them with a separately rights-cleared model **and adjust component mappings to the new mesh hierarchy**. The 51-mesh optimized Ferrari model cannot be safely swapped for an unrelated GLB by renaming a file.
