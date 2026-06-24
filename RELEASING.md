# Releasing

The module manifest is configured for GitHub releases in:

```text
https://github.com/direbun/Inventory-Managment
```

The repository's default branch must be named `main`.

## Create a release

1. Update `version` in `module.json`.
2. Update the version in the `download` URL inside `module.json`.
3. Add the release notes to `CHANGELOG.md`.
4. Build the release archive from the repository root:

   ```powershell
   powershell -ExecutionPolicy Bypass -File .\tools\build-release.ps1
   ```

5. Upload the repository files to GitHub.
6. Create a GitHub release with a tag matching the manifest version:

   ```text
   v1.1.0
   ```

7. Attach this exact file from the local `dist` directory:

   ```text
   inventory-managment-system-base.zip
   ```

The resulting download URL must match the value in `module.json`:

```text
https://github.com/direbun/Inventory-Managment/releases/download/v1.1.0/inventory-managment-system-base.zip
```

## Verify after publishing

- Open the manifest URL and confirm it displays the current JSON:

  ```text
  https://raw.githubusercontent.com/direbun/Inventory-Managment/main/module.json
  ```

- Open the download URL and confirm it downloads the release ZIP.
- Confirm `module.json` is at the root of the ZIP, not inside another folder.
- Test installation through Foundry's **Install Module** dialog.
