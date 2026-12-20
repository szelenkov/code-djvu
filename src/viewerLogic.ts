export interface SearchOptions {
	query: string;
	caseSensitive: boolean;
	wholeWord: boolean;
	regex: boolean;
}

export interface TextRange {
	start: number;
	end: number;
}

export interface TextZone {
	x: number;
	y: number;
	width: number;
	height: number;
	text: string;
}

export type FitMode = 'width' | 'page';

export function findMatches(text: string, options: SearchOptions): TextRange[] {
	if (!options.query) {
		return [];
	}

	const source = options.regex ? options.query : escapeRegExp(options.query);
	const wholeWordSource = options.wholeWord
		? `(?<![\\p{L}\\p{M}\\p{N}_])(?:${source})(?![\\p{L}\\p{M}\\p{N}_])`
		: source;
	const flags = options.caseSensitive ? 'gu' : 'giu';
	const expression = new RegExp(wholeWordSource, flags);
	const matches: TextRange[] = [];
	let match: RegExpExecArray | null;

	while ((match = expression.exec(text)) !== null) {
		if (match[0].length > 0) {
			matches.push({ start: match.index, end: match.index + match[0].length });
		} else {
			const codePoint = text.codePointAt(expression.lastIndex);
			expression.lastIndex += codePoint !== undefined && codePoint > 0xffff ? 2 : 1;
		}
	}

	return matches;
}

export function getNextMatchIndex(currentIndex: number, matchCount: number, direction: 1 | -1): number {
	if (matchCount <= 0) {
		return -1;
	}

	if (currentIndex < 0 || currentIndex >= matchCount) {
		return direction === 1 ? 0 : matchCount - 1;
	}

	return (currentIndex + direction + matchCount) % matchCount;
}

export function getNextPageNumber(currentPage: number, pageCount: number, direction: 1 | -1): number {
	if (pageCount <= 0) {
		return 0;
	}
	return Math.max(1, Math.min(pageCount, currentPage + direction));
}

export function getPageNavigationDirection(key: string, editingFieldFocused: boolean): 1 | -1 | 0 {
	if (editingFieldFocused) {
		return 0;
	}
	if (key === 'PageUp') {
		return -1;
	}
	if (key === 'PageDown') {
		return 1;
	}
	return 0;
}

export function getSearchDirection(key: string, shiftKey: boolean): 1 | -1 | 0 {
	if (key !== 'Enter') {
		return 0;
	}
	return shiftKey ? -1 : 1;
}

export function getMatchedZoneIndices(
	zones: readonly TextRange[],
	matchStart: number,
	matchEnd: number
): number[] {
	return zones.reduce<number[]>((indices, zone, index) => {
		if (zone.start < matchEnd && zone.end > matchStart) {
			indices.push(index);
		}
		return indices;
	}, []);
}

export function getTextZoneRanges(text: string, zones: readonly TextZone[]): TextRange[] {
	const ranges: TextRange[] = [];
	let searchFrom = 0;

	for (const zone of zones) {
		if (!zone.text) {
			ranges.push({ start: -1, end: -1 });
			continue;
		}

		let start = text.indexOf(zone.text, searchFrom);
		if (start < 0) {
			start = text.indexOf(zone.text);
		}
		if (start < 0) {
			ranges.push({ start: -1, end: -1 });
			continue;
		}

		const end = start + zone.text.length;
		ranges.push({ start, end });
		searchFrom = end;
	}

	return ranges;
}

export function adjustZoom(zoom: number, amount: number, minimum = 25, maximum = 500): number {
	return Math.max(minimum, Math.min(maximum, zoom + amount));
}

export function snapZoom(
	zoom: number,
	previousZoom: number,
	minimum = 25,
	maximum = 500,
	step = 10
): number {
	const boundedZoom = adjustZoom(zoom, 0, minimum, maximum);
	if (boundedZoom === minimum || boundedZoom === maximum) {
		return boundedZoom;
	}

	const lowerStep = minimum + Math.floor((boundedZoom - minimum) / step) * step;
	const upperStep = Math.min(maximum, lowerStep + step);
	const candidates = [lowerStep, upperStep, minimum, maximum];
	if (minimum <= 100 && maximum >= 100) {
		candidates.push(100);
	}
	const nearestDistance = Math.min(...candidates.map(candidate => Math.abs(candidate - boundedZoom)));
	const nearest = candidates.filter(candidate => Math.abs(candidate - boundedZoom) === nearestDistance);
	if (nearest.length === 1) {
		return nearest[0];
	}
	return boundedZoom >= previousZoom ? Math.max(...nearest) : Math.min(...nearest);
}

export function calculateFitZoom(
	pageWidth: number,
	pageHeight: number,
	availableWidth: number,
	availableHeight: number,
	mode: FitMode,
	minimum = 25,
	maximum = 500
): number {
	if (pageWidth <= 0 || pageHeight <= 0 || availableWidth <= 0 || availableHeight <= 0) {
		throw new RangeError('Page and viewer dimensions must be positive.');
	}

	const widthScale = availableWidth / pageWidth;
	const scale = mode === 'width'
		? widthScale
		: Math.min(widthScale, availableHeight / pageHeight);

	return Math.floor(Math.max(minimum, Math.min(maximum, scale * 100)));
}

function escapeRegExp(value: string): string {
	return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
