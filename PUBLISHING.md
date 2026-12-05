# Publishing the recovered F8 source snapshots

## Recovered archives

- `f8-digital-lab-v9-codex(1).zip` — V9 original baseline, 88 archived entries.
- `F8_Digital_Lab_V9_P0_1.zip` — P0.1 iteration, 107 archived entries.

These snapshots are bundled in the project owner's separately retained `ThreeJS_Supercar_GitHub_Archive_V1.zip`.

## Recommended workflow

1. Keep the original archive unchanged.
2. Review all licenses, asset origins and embedded attribution.
3. Move any unlicensed or uncertain third-party GLB/HDR/reference assets outside the public repository, replacing them with legal alternatives as needed.
4. Review every file for secrets and tokens.
5. Copy vetted source files into `projects/f8-v9-baseline/` and `projects/f8-v9-p0.1/`, excluding `node_modules`, `dist`, local caches and logs.
6. Execute the documented install, build and browser rendering tests.
7. Record screenshots, visual regressions and missing assets.
8. Publish tagged snapshots, not silent overwrites.

## Git commands

```powershell
git clone https://github.com/himing234-collab/threejs-supercar-lab.git
cd threejs-supercar-lab
# Copy and audit the recovered projects here.
git add .
git status
git commit -m "feat: add reviewed F8 V9 source snapshots"
git push origin main
```

**Warning:** GitHub history preserves previously uploaded files. Never commit unlicensed assets or credentials simply intending to remove them later.

## Browser run commands

After source files and permitted runtime assets are present:

```powershell
cd projects/f8-v9-baseline
npm ci
npm run dev
```

Use the per-snapshot `package.json` scripts for the build and test commands. Do not claim functioning preview until browser render is actually validated.
