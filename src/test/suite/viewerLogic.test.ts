import * as assert from 'assert';
import {
	adjustZoom,
	calculateFitZoom,
	findMatches,
	getMatchedZoneIndices,
	getNextMatchIndex,
	getNextPageNumber,
	getPageNavigationDirection,
	getSearchDirection,
	getTextZoneRanges,
	snapZoom
} from '../../viewerLogic';

suite('Viewer logic', () => {
	test('finds case-insensitive matches by default', () => {
		assert.deepStrictEqual(findMatches('DjVu djvu', {
			query: 'djvu',
			caseSensitive: false,
			wholeWord: false,
			regex: false
		}), [{ start: 0, end: 4 }, { start: 5, end: 9 }]);
	});

	test('applies whole-word matching and case sensitivity', () => {
		assert.deepStrictEqual(findMatches('cat scatter Cat', {
			query: 'cat',
			caseSensitive: true,
			wholeWord: true,
			regex: false
		}), [{ start: 0, end: 3 }]);
	});

	test('treats combining marks as part of a word', () => {
		assert.deepStrictEqual(findMatches('e\u0301', {
			query: 'e',
			caseSensitive: true,
			wholeWord: true,
			regex: false
		}), []);
	});

	test('supports regular expressions and reports invalid expressions', () => {
		assert.deepStrictEqual(findMatches('page 1, page 22', {
			query: 'page \\d+',
			caseSensitive: false,
			wholeWord: false,
			regex: true
		}), [{ start: 0, end: 6 }, { start: 8, end: 15 }]);
		assert.throws(() => findMatches('text', {
			query: '[',
			caseSensitive: false,
			wholeWord: false,
			regex: true
		}), SyntaxError);
	});

	test('ignores zero-length regular-expression results', () => {
		assert.deepStrictEqual(findMatches('abc', {
			query: '^',
			caseSensitive: false,
			wholeWord: false,
			regex: true
		}), []);
	});

	test('wraps forward and backward when choosing the next result', () => {
		assert.strictEqual(getNextMatchIndex(-1, 3, 1), 0);
		assert.strictEqual(getNextMatchIndex(2, 3, 1), 0);
		assert.strictEqual(getNextMatchIndex(0, 3, -1), 2);
		assert.strictEqual(getNextMatchIndex(1, 0, 1), -1);
	});

	test('stops page navigation at document boundaries', () => {
		assert.strictEqual(getNextPageNumber(1, 3, -1), 1);
		assert.strictEqual(getNextPageNumber(3, 3, 1), 3);
		assert.strictEqual(getNextPageNumber(2, 3, 1), 3);
		assert.strictEqual(getNextPageNumber(1, 0, 1), 0);
	});

	test('ignores page keys while an editable field has focus', () => {
		assert.strictEqual(getPageNavigationDirection('PageUp', true), 0);
		assert.strictEqual(getPageNavigationDirection('PageDown', true), 0);
		assert.strictEqual(getPageNavigationDirection('PageUp', false), -1);
		assert.strictEqual(getPageNavigationDirection('PageDown', false), 1);
	});

	test('maps Enter and Shift+Enter to next and previous search results', () => {
		assert.strictEqual(getSearchDirection('Enter', false), 1);
		assert.strictEqual(getSearchDirection('Enter', true), -1);
		assert.strictEqual(getSearchDirection('Escape', false), 0);
	});

	test('maps a match spanning multiple text zones to every intersected zone', () => {
		const zones = [
			{ start: 0, end: 4 },
			{ start: 4, end: 8 },
			{ start: 8, end: 12 }
		];

		assert.deepStrictEqual(getMatchedZoneIndices(zones, 3, 9), [0, 1, 2]);
	});

	test('maps DjVu text zones back to offsets in the page text', () => {
		const zones = [
			{ x: 0, y: 0, width: 10, height: 10, text: 'Read ' },
			{ x: 10, y: 0, width: 10, height: 10, text: 'this' }
		];

		assert.deepStrictEqual(getTextZoneRanges('Read this page', zones), [
			{ start: 0, end: 5 },
			{ start: 5, end: 9 }
		]);
	});

	test('preserves original zone indices when some zones have no text', () => {
		const zones = [
			{ x: 0, y: 0, width: 10, height: 10, text: '' },
			{ x: 10, y: 0, width: 10, height: 10, text: 'match' }
		];
		const ranges = getTextZoneRanges('match', zones);

		assert.deepStrictEqual(ranges, [
			{ start: -1, end: -1 },
			{ start: 0, end: 5 }
		]);
		assert.deepStrictEqual(getMatchedZoneIndices(ranges, 0, 5), [1]);
	});

	test('clamps zoom button adjustments to the configured limits', () => {
		assert.strictEqual(adjustZoom(100, 10), 110);
		assert.strictEqual(adjustZoom(25, -10), 25);
		assert.strictEqual(adjustZoom(500, 10), 500);
	});

	test('snaps slider zoom to ten-point steps while preserving both bounds', () => {
		assert.strictEqual(snapZoom(25, 100), 25);
		assert.strictEqual(snapZoom(35, 25), 35);
		assert.strictEqual(snapZoom(45, 35), 45);
		assert.strictEqual(snapZoom(100, 95), 100);
		assert.strictEqual(snapZoom(105, 100), 105);
		assert.strictEqual(snapZoom(495, 485), 495);
		assert.strictEqual(snapZoom(500, 495), 500);
	});

	test('fits pages within available dimensions and zoom limits', () => {
		assert.strictEqual(calculateFitZoom(1000, 2000, 500, 700, 'width'), 50);
		assert.strictEqual(calculateFitZoom(1000, 2000, 800, 500, 'page'), 25);
		assert.strictEqual(calculateFitZoom(100, 100, 1200, 1200, 'page'), 500);
	});
});
