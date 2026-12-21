# code-djvu

A Visual Studio Code extension for viewing DJVU documents.

The extension provides a read-only custom editor for `.djvu` and `.djv` files.
It uses the vendored DjVu.js browser bundle to decode and render pages locally
in a VS Code webview.

The viewer supports page navigation, text search across embedded document text,
and zoom controls. It does not perform OCR, edit documents, or save changes.

## Viewer controls

- Use **Previous page**, **Next page**, or the page number to navigate. **PageUp**
  and **PageDown** also change pages and stop at the document boundaries.
- Use the zoom slider, **+** and **−** (10% steps), **100%**, **Fit width**, or
  **Fit page**. Zoom ranges from 25% to 500%. Fit modes adjust to the viewer
  size and current page; manual zoom changes exit fit mode.
- Press **Ctrl+F** (or **Cmd+F** on macOS) to search the whole document's
  embedded text. **Enter** goes to the next match, **Shift+Enter** to the
  previous match, and **Escape** closes search. Search wraps in both directions
  and shows the current position as “N of M.”
- Search supports case-sensitive, whole-word, and regular-expression options,
  all off by default. The current match is highlighted on the page, and invalid
  regular expressions are reported inline. Documents without embedded text show
  a notice; no OCR is performed.

## Requirements

- Visual Studio Code 1.135.0 or newer
- Node.js and npm for building from source

## Development

1. Use a supported Node.js/npm installation and clone the repository.

2. Install the locked dependencies from a clean checkout:

   ```bash
   npm ci
   ```

   Use `npm ci` for reproducible installs; it uses `package-lock.json` and
   replaces any existing `node_modules` directory. Do not run build, lint, or test
   commands before this step.

3. Compile both the extension and webview bundles:

   ```bash
   npm run compile
   ```

   This writes `dist/extension.js` and `dist/viewer.js`.

4. Open the project in VS Code and press `F5` to launch an Extension Development
   Host. Use `npm run watch` instead of `npm run compile` while actively editing.

Open a `.djvu` or `.djv` file in the Extension Development Host to launch the
**DJVU Viewer**.

Useful commands:

| Command | Description |
| --- | --- |
| `npm run compile` | Build the extension and webview bundles in `dist/` |
| `npm run watch` | Rebuild automatically when source files change |
| `npm run lint` | Lint the TypeScript source |
| `npm run pretest && npm run test` | Compile tests and bundles, lint, then run the VS Code test host |
| `npm run package` | Create minified production bundles in `dist/` |

The extension entry point is `src/extension.ts`. Generated build output is written
to `dist/` and `out/` and is not committed.

### Build an installable VSIX

Install dependencies, then run the VS Code Extension Manager packaging command
from the repository root:

```bash
npm ci
npx --yes @vscode/vsce package
```

`vsce package` runs the `vscode:prepublish` script, which builds the production
bundles, then creates a versioned `.vsix` file in the repository root (currently
`code-djvu-0.0.11.vsix`). To install it from a terminal, run:

```bash
code --install-extension code-djvu-0.0.11.vsix
```

Alternatively, in VS Code use **Extensions: Install from VSIX...** and select
the generated file.

## Contributing

Bug reports and pull requests are welcome. Keep changes focused, use the existing
TypeScript and ESLint conventions, and update the changelog when user-visible
behavior changes.

## Change log

See [CHANGELOG.md](./CHANGELOG.md).

## License

See [LICENSE](./LICENSE).

**Enjoy!*
