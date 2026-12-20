import * as vscode from 'vscode';

export function toWebviewArrayBuffer(bytes: Uint8Array): ArrayBuffer {
	const buffer = new ArrayBuffer(bytes.byteLength);
	new Uint8Array(buffer).set(bytes);
	return buffer;
}

class DjvuDocument implements vscode.CustomDocument {
	public constructor(public readonly uri: vscode.Uri) {}

	public dispose(): void {}
}

export class DjvuCustomEditorProvider implements vscode.CustomReadonlyEditorProvider<DjvuDocument> {
	public static register(context: vscode.ExtensionContext): vscode.Disposable {
		return vscode.window.registerCustomEditorProvider(
			'code-djvu.viewer',
			new DjvuCustomEditorProvider(context),
			{
				supportsMultipleEditorsPerDocument: false
			}
		);
	}

	private constructor(private readonly context: vscode.ExtensionContext) {}

	public openCustomDocument(uri: vscode.Uri): DjvuDocument {
		return new DjvuDocument(uri);
	}

	public async resolveCustomEditor(
		document: DjvuDocument,
		webviewPanel: vscode.WebviewPanel,
		_token: vscode.CancellationToken
	): Promise<void> {
		const webview = webviewPanel.webview;
		webview.options = {
			enableScripts: true,
			localResourceRoots: [
				vscode.Uri.joinPath(this.context.extensionUri, 'dist'),
				vscode.Uri.joinPath(this.context.extensionUri, 'media')
			]
		};
		webview.html = this.getWebviewContent(webview);

		webview.onDidReceiveMessage(async message => {
			if (message.type !== 'ready') {
				return;
			}

			try {
				const bytes = await vscode.workspace.fs.readFile(document.uri);
				await webview.postMessage({ type: 'load', bytes: toWebviewArrayBuffer(bytes) });
			} catch (error) {
				const reason = error instanceof Error ? error.message : String(error);
				await webview.postMessage({ type: 'error', message: `Unable to open DJVU file: ${reason}` });
			}
		});
	}

	private getWebviewContent(webview: vscode.Webview): string {
		const nonce = getNonce();
		const libraryUri = webview.asWebviewUri(
			vscode.Uri.joinPath(this.context.extensionUri, 'media', 'djvu.js')
		);
		const viewerUri = webview.asWebviewUri(
			vscode.Uri.joinPath(this.context.extensionUri, 'dist', 'viewer.js')
		);

		return `<!doctype html>
<html lang="en">
<head>
	<meta charset="UTF-8">
	<meta
		http-equiv="Content-Security-Policy"
		content="default-src 'none'; img-src ${webview.cspSource} blob: data:; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}';"
	>
	<meta name="viewport" content="width=device-width, initial-scale=1.0">
	<title>DJVU Viewer</title>
	<style nonce="${nonce}">
		:root { color-scheme: light dark; }
		body { margin: 0; display: flex; flex-direction: column; height: 100vh; overflow: hidden; font-family: sans-serif; color: var(--vscode-foreground); }
		.toolbar, .search-toolbar { display: flex; align-items: center; flex-wrap: wrap; gap: 0.5rem; padding: 0.5rem; border-bottom: 1px solid var(--vscode-panel-border); }
		.search-toolbar[hidden] { display: none; }
		button, input { font: inherit; }
		button { color: var(--vscode-button-foreground); background: var(--vscode-button-background); border: 0; border-radius: 2px; padding: 0.25rem 0.5rem; }
		button:hover:enabled { background: var(--vscode-button-hoverBackground); }
		button:disabled { opacity: 0.55; }
		input[type="number"] { width: 4rem; }
		.zoom-value, .search-count { min-width: 3.5rem; text-align: center; }
		.status { margin-left: auto; opacity: 0.8; }
		.search-status { color: var(--vscode-descriptionForeground); }
		.search-error { color: var(--vscode-errorForeground); }
		.viewer { flex: 1; min-height: 0; overflow: auto; display: flex; justify-content: center; padding: 1rem; }
		.page-stage { position: relative; flex: none; align-self: flex-start; }
		.page-stage[hidden] { display: none; }
		.page { display: block; width: 100%; height: auto; box-shadow: 0 1px 5px #0006; }
		.match-highlight { position: absolute; pointer-events: none; background: rgba(255, 215, 0, 0.42); outline: 1px solid rgba(220, 150, 0, 0.85); }
		.message { margin: auto; padding: 1rem; text-align: center; white-space: pre-wrap; }
	</style>
</head>
<body>
	<div class="toolbar" role="toolbar" aria-label="Document controls">
		<button id="page-previous" type="button" disabled>Previous page</button>
		<label>Page <input id="page-number" type="number" min="1" value="1" disabled></label>
		<span id="page-count">of 0</span>
		<button id="page-next" type="button" disabled>Next page</button>
		<button id="zoom-out" type="button" disabled aria-label="Zoom out">−</button>
		<label>Zoom <input id="zoom" type="range" min="25" max="500" step="5" value="100" disabled></label>
		<span id="zoom-value" class="zoom-value">100%</span>
		<button id="zoom-in" type="button" disabled aria-label="Zoom in">+</button>
		<button id="zoom-reset" type="button" disabled>100%</button>
		<button id="fit-width" type="button" disabled>Fit width</button>
		<button id="fit-page" type="button" disabled>Fit page</button>
		<button id="search-toggle" type="button" disabled aria-expanded="false" aria-controls="search-toolbar">Search</button>
		<span id="status" class="status">Loading...</span>
	</div>
	<div id="search-toolbar" class="search-toolbar" role="search" hidden>
		<label>Find <input id="search-input" type="search" disabled autocomplete="off"></label>
		<button id="search-previous" type="button" disabled aria-label="Previous match">Previous</button>
		<button id="search-next" type="button" disabled aria-label="Next match">Next</button>
		<span id="search-count" class="search-count" aria-live="polite">0 of 0</span>
		<label><input id="case-sensitive" type="checkbox" disabled> Match case</label>
		<label><input id="whole-word" type="checkbox" disabled> Whole word</label>
		<label><input id="regular-expression" type="checkbox" disabled> Regular expression</label>
		<span id="search-status" class="search-status" role="status" aria-live="polite"></span>
		<button id="search-close" type="button" aria-label="Close search">Close</button>
	</div>
	<div id="viewer" class="viewer">
		<div id="message" class="message">Preparing DJVU viewer...</div>
		<div id="page-stage" class="page-stage" hidden>
			<img id="page" class="page" alt="DJVU page" hidden>
		</div>
	</div>
	<script src="${libraryUri}" nonce="${nonce}"></script>
	<script src="${viewerUri}" nonce="${nonce}"></script>
</body>
</html>`;
	}
}

function getNonce(): string {
	const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
	let nonce = '';
	for (let index = 0; index < 32; index++) {
		nonce += alphabet.charAt(Math.floor(Math.random() * alphabet.length));
	}
	return nonce;
}
