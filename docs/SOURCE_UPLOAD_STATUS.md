# Source upload status

- **In GitHub:** repository index, `.gitignore`, publishing guide, asset review and build test report.
- **Prepared locally, not yet in GitHub:** V9 and P0.1 source-only snapshots, release manifest and `PUSH_TO_GITHUB.ps1` inside `Supercar_Source_Release_Safe_V2.zip`.
- The prepared source-only archive has 147 entries, of which 139 are selected files from the two projects; binary assets are excluded.
- GitHub publishing from the current isolated environment is blocked for bulk local file transfer. The GitHub connector can commit authored text but cannot read the container archive directly. Do not call source upload complete until the remote tree is verified.

Once the prepared source archive is extracted on the project owner's Windows PC, run the included PowerShell publishing script from its extraction root and approve the final `PUBLISH` prompt after inspecting staged changes. It clones the existing public repository, copies reviewed source and reports, and pushes a commit without adding the excluded GLB/HDR/WASM/images.
