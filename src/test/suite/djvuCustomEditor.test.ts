import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import * as vm from 'vm';
import { toWebviewArrayBuffer } from '../../djvuCustomEditor';

suite('DJVU custom editor', () => {
	test('converts byte views to transferable buffers without surrounding bytes', () => {
		const bytes = new Uint8Array([9, 1, 2, 8]).subarray(1, 3);
		const buffer = toWebviewArrayBuffer(bytes);

		assert.ok(buffer instanceof ArrayBuffer);
		assert.deepStrictEqual(Array.from(new Uint8Array(buffer)), [1, 2]);
	});

	test('loads the vendored DjVu.js bundle with a worker API', () => {
		const bundlePath = path.resolve(__dirname, '../../../media/djvu.js');
		const bundle = fs.readFileSync(bundlePath, 'utf8');
		const browserContext = vm.createContext({
			document: {},
			self: { document: {} },
			window: {}
		});
		Reflect.set(browserContext, 'URL', URL);
		Reflect.set(browserContext, 'Uint8Array', Uint8Array);
		Reflect.set(browserContext, 'ArrayBuffer', ArrayBuffer);
		Reflect.set(browserContext, 'ImageData', class ImageData {});

		vm.runInContext(bundle, browserContext, { filename: bundlePath });

		const djvu = Reflect.get(browserContext, 'DjVu') as Record<string, unknown> | undefined;
		assert.strictEqual(djvu?.['VERSION'], '0.5.4');
		assert.strictEqual(typeof djvu?.['Worker'], 'function');
		assert.strictEqual(typeof djvu?.['Document'], 'function');
	});
});
