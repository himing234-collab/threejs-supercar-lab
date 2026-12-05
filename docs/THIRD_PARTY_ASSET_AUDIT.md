# Third-party asset audit — 2026-12-05

This public repository intentionally does **not** host the original GLB, texture, screenshot, or reference-image archives.

| Item | Finding | Public-release decision |
| --- | --- | --- |
| `assets-src/ferrari_458.src.glb`, `public/models/ferrari_458.glb` | Three.js demo credits vicent091036. The original Sketchfab page is disabled; independently reported license claims conflict, and this archive's source/derivative rights have not been proven. | **Exclude pending verified provenance / permission** |
| `public/models/ferrari_ao.png` | Derivative texture provenance not verified | **Exclude** |
| `public/env/studio_small_09_1k.hdr` | Poly Haven's Studio Small 09 official page says CC0; exact file not separately hash-matched | May restore after source verification; excluded from source-only archive |
| `public/draco/*` | Google Draco is Apache-2.0, requiring notice/license compliance | Restore an official verified decoder distribution with notices |
| Screenshot atlases, QA imagery, wheel references | Several are user-supplied or depict licensed third-party artwork | **Exclude pending review** |

References:
- https://threejs.org/examples/webgl_materials_car
- https://sketchfab.com/3d-models/ferrari-458-italia-57bf6cc56931426e87494f554df1dab6
- https://polyhaven.com/a/studio_small_09
- https://github.com/google/draco

This is a publication-risk audit rather than a legal opinion. No blanket source-code license is claimed.
