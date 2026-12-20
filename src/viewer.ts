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
	snapZoom,
	SearchOptions,
	TextZone
} from './viewerLogic';

interface DjVuPng {
	url: string;
	width: number;
	height: number;
}

interface DjVuPageTask {
	createPngObjectUrl(): unknown;
	getText(): unknown;
	getNormalizedTextZones(): unknown;
}

interface DjVuDocument {
	getPage(number: number): DjVuPageTask;
	getPagesQuantity(): number | Promise<number>;
}

interface DjVuWorker {
	doc: DjVuDocument;
	createDocument(buffer: ArrayBuffer): Promise<void>;
	run(...tasks: unknown[]): Promise<unknown[]>;
	revokeObjectURL(url: string): void;
}

interface VsCodeApi {
	postMessage(message: { type: 'ready' }): void;
}

declare function acquireVsCodeApi(): VsCodeApi;

interface DocumentMatch {
	pageNumber: number;
	zoneIndices: number[];
}

const vscode = acquireVsCodeApi();
const pageImage = getElement<HTMLImageElement>('page');
const pageStage = getElement<HTMLDivElement>('page-stage');
const message = getElement<HTMLDivElement>('message');
const status = getElement<HTMLSpanElement>('status');
const pageNumber = getElement<HTMLInputElement>('page-number');
const pageCount = getElement<HTMLSpanElement>('page-count');
const pagePrevious = getElement<HTMLButtonElement>('page-previous');
const pageNext = getElement<HTMLButtonElement>('page-next');
const zoomSlider = getElement<HTMLInputElement>('zoom');
const zoomValue = getElement<HTMLSpanElement>('zoom-value');
const zoomIn = getElement<HTMLButtonElement>('zoom-in');
const zoomOut = getElement<HTMLButtonElement>('zoom-out');
const zoomReset = getElement<HTMLButtonElement>('zoom-reset');
const fitWidth = getElement<HTMLButtonElement>('fit-width');
const fitPage = getElement<HTMLButtonElement>('fit-page');
const searchToggle = getElement<HTMLButtonElement>('search-toggle');
const searchToolbar = getElement<HTMLDivElement>('search-toolbar');
const searchInput = getElement<HTMLInputElement>('search-input');
const searchPrevious = getElement<HTMLButtonElement>('search-previous');
const searchNext = getElement<HTMLButtonElement>('search-next');
const searchCount = getElement<HTMLSpanElement>('search-count');
const searchStatus = getElement<HTMLSpanElement>('search-status');
const searchClose = getElement<HTMLButtonElement>('search-close');
const caseSensitive = getElement<HTMLInputElement>('case-sensitive');
const wholeWord = getElement<HTMLInputElement>('whole-word');
const regularExpression = getElement<HTMLInputElement>('regular-expression');
const viewer = getElement<HTMLDivElement>('viewer');

const minimumZoom = 25;
const maximumZoom = 500;
const zoomStep = 10;

let worker: DjVuWorker | undefined;
let currentPage = 1;
let totalPages = 0;
let currentZoom = 100;
let currentImageUrl: string | undefined;
let imageWidth = 0;
let imageHeight = 0;
let fitMode: 'manual' | 'width' | 'page' = 'manual';
let renderGeneration = 0;
let matchNavigationGeneration = 0;
let searchGeneration = 0;
let searchTimer: number | undefined;
let searchMatches: DocumentMatch[] = [];
let currentMatchIndex = -1;

function createWorker(): DjVuWorker {
	const library = Reflect.get(window, 'DjVu') as Record<string, unknown> | undefined;
	const workerConstructor = library?.['Worker'];
	if (typeof workerConstructor !== 'function') {
		throw new Error('DjVu.js did not load correctly.');
	}
	return new (workerConstructor as new () => DjVuWorker)();
}

function getElement<T extends HTMLElement>(id: string): T {
	const element = document.getElementById(id);
	if (!element) {
		throw new Error(`Missing viewer element: ${id}`);
	}
	return element as T;
}

function getErrorMessage(error: unknown): string {
	if (error instanceof Error) {
		return error.message;
	}
	if (typeof error === 'string') {
		return error;
	}
	if (error && typeof error === 'object' && 'message' in error && typeof error.message === 'string') {
		return error.message;
	}
	return String(error);
}

function isTextZone(value: unknown): value is TextZone {
	if (!value || typeof value !== 'object') {
		return false;
	}
	const zone = value as Partial<TextZone>;
	return typeof zone.x === 'number' &&
		typeof zone.y === 'number' &&
		typeof zone.width === 'number' &&
		typeof zone.height === 'number' &&
		typeof zone.text === 'string';
}

function asTextZones(value: unknown): TextZone[] {
	if (value === null || value === undefined) {
		return [];
	}
	if (!Array.isArray(value) || !value.every(isTextZone)) {
		throw new Error('DjVu.js returned invalid page text zones.');
	}
	return value;
}

function asPng(value: unknown): DjVuPng {
	if (!value || typeof value !== 'object') {
		throw new Error('DjVu.js did not return a rendered page image.');
	}
	const png = value as Partial<DjVuPng>;
	if (typeof png.url !== 'string' ||
		typeof png.width !== 'number' ||
		png.width <= 0 ||
		typeof png.height !== 'number' ||
		png.height <= 0) {
		throw new Error('DjVu.js returned invalid page image data.');
	}
	return png as DjVuPng;
}

function setDocumentControls(enabled: boolean): void {
	pageNumber.disabled = !enabled;
	pagePrevious.disabled = !enabled || currentPage <= 1;
	pageNext.disabled = !enabled || currentPage >= totalPages;
	zoomSlider.disabled = !enabled;
	zoomIn.disabled = !enabled;
	zoomOut.disabled = !enabled;
	zoomReset.disabled = !enabled;
	fitWidth.disabled = !enabled;
	fitPage.disabled = !enabled;
	searchToggle.disabled = !enabled;
	searchInput.disabled = !enabled;
	searchPrevious.disabled = !enabled;
	searchNext.disabled = !enabled;
	caseSensitive.disabled = !enabled;
	wholeWord.disabled = !enabled;
	regularExpression.disabled = !enabled;
}

function clearHighlights(): void {
	pageStage.querySelectorAll('.match-highlight').forEach(highlight => highlight.remove());
}

function setZoom(value: number, manual: boolean): void {
	const zoom = adjustZoom(value, 0, minimumZoom, maximumZoom);
	if (manual) {
		fitMode = 'manual';
	}
	currentZoom = zoom;
	zoomSlider.value = String(zoom);
	zoomValue.textContent = `${zoom}%`;
	if (imageWidth > 0 && imageHeight > 0) {
		pageStage.style.width = `${imageWidth * zoom / 100}px`;
		pageStage.style.height = `${imageHeight * zoom / 100}px`;
		pageImage.style.width = '100%';
	}
}

function availableViewerSize(): { width: number; height: number } {
	const styles = window.getComputedStyle(viewer);
	const horizontalPadding = parseFloat(styles.paddingLeft) + parseFloat(styles.paddingRight);
	const verticalPadding = parseFloat(styles.paddingTop) + parseFloat(styles.paddingBottom);
	return {
		width: viewer.clientWidth - horizontalPadding,
		height: viewer.clientHeight - verticalPadding
	};
}

function recalculateFit(): void {
	if (fitMode === 'manual' || imageWidth <= 0 || imageHeight <= 0) {
		return;
	}
	const available = availableViewerSize();
	if (available.width <= 0 || available.height <= 0) {
		return;
	}
	const zoom = calculateFitZoom(
		imageWidth,
		imageHeight,
		available.width,
		available.height,
		fitMode,
		minimumZoom,
		maximumZoom
	);
	setZoom(zoom, false);
}

function drawHighlights(zones: TextZone[], zoneIndices: readonly number[]): void {
	clearHighlights();
	for (const index of zoneIndices) {
		const zone = zones[index];
		if (!zone || imageWidth <= 0 || imageHeight <= 0) {
			continue;
		}
		const highlight = document.createElement('span');
		highlight.className = 'match-highlight';
		highlight.setAttribute('aria-hidden', 'true');
		highlight.style.left = `${zone.x / imageWidth * 100}%`;
		highlight.style.top = `${zone.y / imageHeight * 100}%`;
		highlight.style.width = `${zone.width / imageWidth * 100}%`;
		highlight.style.height = `${zone.height / imageHeight * 100}%`;
		pageStage.appendChild(highlight);
	}
}

async function renderPage(
	number: number,
	highlightZones: TextZone[] = [],
	highlightedIndices: number[] = [],
	isCurrent: () => boolean = () => true
): Promise<void> {
	if (!worker || totalPages <= 0) {
		return;
	}

	const generation = ++renderGeneration;
	const targetPage = Math.max(1, Math.min(totalPages, Math.trunc(number) || 1));
	status.textContent = `Rendering page ${targetPage} of ${totalPages}...`;

	let pngResult: unknown;
	try {
		const pageTask = worker.doc.getPage(targetPage);
		[pngResult] = await worker.run(pageTask.createPngObjectUrl());
	} catch (error) {
		if (generation === renderGeneration && isCurrent()) {
			throw error;
		}
		return;
	}
	if (generation !== renderGeneration || !isCurrent()) {
		if (pngResult && typeof pngResult === 'object' && 'url' in pngResult && typeof pngResult.url === 'string') {
			worker.revokeObjectURL(pngResult.url);
		}
		return;
	}

	const png = asPng(pngResult);
	if (currentImageUrl) {
		worker.revokeObjectURL(currentImageUrl);
	}
	currentImageUrl = png.url;
	imageWidth = png.width;
	imageHeight = png.height;
	pageImage.src = png.url;
	pageImage.hidden = false;
	pageStage.hidden = false;
	message.hidden = true;
	currentPage = targetPage;
	pageNumber.value = String(currentPage);
	pagePrevious.disabled = currentPage <= 1;
	pageNext.disabled = currentPage >= totalPages;
	pageCount.textContent = `of ${totalPages}`;
	if (fitMode === 'manual') {
		setZoom(Number(zoomSlider.value), false);
	} else {
		recalculateFit();
	}
	drawHighlights(highlightZones, highlightedIndices);
	status.textContent = `Page ${currentPage} of ${totalPages}`;
}

function showError(error: unknown): void {
	renderGeneration++;
	setDocumentControls(false);
	clearHighlights();
	pageImage.hidden = true;
	pageStage.hidden = true;
	message.hidden = false;
	message.textContent = `Unable to open DJVU document: ${getErrorMessage(error)}`;
	status.textContent = 'Error';
}

function searchOptions(): SearchOptions {
	return {
		query: searchInput.value,
		caseSensitive: caseSensitive.checked,
		wholeWord: wholeWord.checked,
		regex: regularExpression.checked
	};
}

function updateSearchCount(): void {
	searchCount.textContent = currentMatchIndex < 0 || searchMatches.length === 0
		? '0 of 0'
		: `${currentMatchIndex + 1} of ${searchMatches.length}`;
}

async function showCurrentMatch(): Promise<void> {
	const match = searchMatches[currentMatchIndex];
	if (!match || !worker) {
		return;
	}

	const generation = searchGeneration;
	const selectedIndex = currentMatchIndex;
	const selectionGeneration = ++matchNavigationGeneration;
	updateSearchCount();
	let zonesResult: unknown;
	try {
		const pageTask = worker.doc.getPage(match.pageNumber);
		[zonesResult] = await worker.run(pageTask.getNormalizedTextZones());
	} catch (error) {
		if (generation === searchGeneration &&
			selectedIndex === currentMatchIndex &&
			selectionGeneration === matchNavigationGeneration) {
			throw error;
		}
		return;
	}
	if (generation !== searchGeneration ||
		selectedIndex !== currentMatchIndex ||
		selectionGeneration !== matchNavigationGeneration) {
		return;
	}
	const zones = asTextZones(zonesResult);
	if (match.pageNumber === currentPage) {
		drawHighlights(zones, match.zoneIndices);
		return;
	}
	await renderPage(
		match.pageNumber,
		zones,
		match.zoneIndices,
		() => generation === searchGeneration &&
			selectedIndex === currentMatchIndex &&
			selectionGeneration === matchNavigationGeneration
	);
}

async function runSearch(generation: number): Promise<void> {
	if (!worker || generation !== searchGeneration) {
		return;
	}
	const options = searchOptions();
	if (!options.query) {
		searchStatus.textContent = '';
		return;
	}

	searchStatus.textContent = 'Searching...';
	searchStatus.classList.remove('search-error');
	const matches: DocumentMatch[] = [];
	let hasText = false;

	try {
		for (let page = 1; page <= totalPages; page++) {
			if (generation !== searchGeneration) {
				return;
			}
			const pageTask = worker.doc.getPage(page);
			const [textResult, zonesResult] = await worker.run(
				pageTask.getText(),
				pageTask.getNormalizedTextZones()
			);
			if (generation !== searchGeneration) {
				return;
			}
			if (typeof textResult !== 'string') {
				throw new Error(`DjVu.js returned invalid text for page ${page}.`);
			}
			if (textResult.length > 0) {
				hasText = true;
			}
			const zones = asTextZones(zonesResult);
			const zoneRanges = getTextZoneRanges(textResult, zones);
			for (const range of findMatches(textResult, options)) {
				matches.push({
					pageNumber: page,
					zoneIndices: getMatchedZoneIndices(zoneRanges, range.start, range.end)
				});
			}
		}
	} catch (error) {
		if (generation !== searchGeneration) {
			return;
		}
		searchStatus.textContent = getErrorMessage(error);
		searchStatus.classList.add('search-error');
		return;
	}

	if (generation !== searchGeneration) {
		return;
	}
	searchMatches = matches;
	currentMatchIndex = matches.length > 0 ? 0 : -1;
	updateSearchCount();
	if (matches.length > 0) {
		searchStatus.textContent = '';
		await showCurrentMatch();
	} else if (!hasText) {
		searchStatus.textContent = 'No searchable text in this document.';
	} else {
		searchStatus.textContent = 'No matches.';
	}
}

function scheduleSearch(): void {
	if (searchTimer !== undefined) {
		window.clearTimeout(searchTimer);
		searchTimer = undefined;
	}
	const generation = ++searchGeneration;
	searchMatches = [];
	currentMatchIndex = -1;
	updateSearchCount();
	clearHighlights();
	searchStatus.classList.remove('search-error');
	searchStatus.textContent = searchInput.value ? 'Searching...' : '';
	if (!searchInput.value) {
		return;
	}
	searchTimer = window.setTimeout(() => {
		searchTimer = undefined;
		void runSearch(generation).catch(showError);
	}, 300);
}

function navigateSearch(direction: 1 | -1): void {
	if (searchTimer !== undefined) {
		window.clearTimeout(searchTimer);
		searchTimer = undefined;
		void runSearch(searchGeneration).catch(showError);
		return;
	}
	currentMatchIndex = getNextMatchIndex(currentMatchIndex, searchMatches.length, direction);
	void showCurrentMatch().catch(showError);
}

function openSearch(): void {
	if (searchToggle.disabled) {
		return;
	}
	searchToolbar.hidden = false;
	searchToggle.setAttribute('aria-expanded', 'true');
	searchInput.focus();
}

function closeSearch(): void {
	searchToolbar.hidden = true;
	searchToggle.setAttribute('aria-expanded', 'false');
	searchToggle.focus();
}

function setFitMode(mode: 'width' | 'page'): void {
	fitMode = mode;
	recalculateFit();
}

function navigatePage(number: number): void {
	matchNavigationGeneration++;
	void renderPage(number).catch(showError);
}

async function loadDocument(bytes: Uint8Array | ArrayBuffer): Promise<void> {
	try {
		worker = createWorker();
		const sourceBytes = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
		const documentBuffer = new ArrayBuffer(sourceBytes.byteLength);
		new Uint8Array(documentBuffer).set(sourceBytes);
		await worker.createDocument(documentBuffer);
		const [pageCountResult] = await worker.run(worker.doc.getPagesQuantity());
		totalPages = Number(pageCountResult);
		if (!Number.isInteger(totalPages) || totalPages <= 0) {
			throw new Error('The DJVU document contains no pages.');
		}
		pageNumber.max = String(totalPages);
		pageCount.textContent = `of ${totalPages}`;
		setDocumentControls(true);
		await renderPage(1);
	} catch (error) {
		showError(error);
	}
}

pagePrevious.addEventListener('click', () => {
	navigatePage(getNextPageNumber(currentPage, totalPages, -1));
});
pageNext.addEventListener('click', () => {
	navigatePage(getNextPageNumber(currentPage, totalPages, 1));
});
pageNumber.addEventListener('change', () => {
	navigatePage(Number(pageNumber.value));
});

zoomSlider.addEventListener('input', () => {
	setZoom(snapZoom(Number(zoomSlider.value), currentZoom, minimumZoom, maximumZoom, zoomStep), true);
});
zoomIn.addEventListener('click', () => setZoom(currentZoom + zoomStep, true));
zoomOut.addEventListener('click', () => setZoom(currentZoom - zoomStep, true));
zoomReset.addEventListener('click', () => setZoom(100, true));
fitWidth.addEventListener('click', () => setFitMode('width'));
fitPage.addEventListener('click', () => setFitMode('page'));

searchToggle.addEventListener('click', () => {
	if (searchToolbar.hidden) {
		openSearch();
	} else {
		closeSearch();
	}
});
searchClose.addEventListener('click', closeSearch);
searchInput.addEventListener('input', scheduleSearch);
for (const option of [caseSensitive, wholeWord, regularExpression]) {
	option.addEventListener('change', scheduleSearch);
}
searchPrevious.addEventListener('click', () => navigateSearch(-1));
searchNext.addEventListener('click', () => navigateSearch(1));
searchInput.addEventListener('keydown', event => {
	const direction = getSearchDirection(event.key, event.shiftKey);
	if (direction !== 0) {
		event.preventDefault();
		navigateSearch(direction);
	}
});

document.addEventListener('keydown', event => {
	if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
		event.preventDefault();
		openSearch();
		return;
	}
	if (event.key === 'Escape' && !searchToolbar.hidden) {
		event.preventDefault();
		closeSearch();
		return;
	}

	const target = event.target;
	const editingField = target instanceof HTMLInputElement ||
		target instanceof HTMLTextAreaElement ||
		target instanceof HTMLSelectElement ||
		(target instanceof HTMLElement && target.isContentEditable);
	const direction = getPageNavigationDirection(event.key, editingField);
	if (direction === 0) {
		return;
	}
	event.preventDefault();
	const nextPage = getNextPageNumber(currentPage, totalPages, direction);
	if (nextPage !== currentPage) {
		navigatePage(nextPage);
	}
});

let resizeFrame = 0;
const viewerResizeObserver = new ResizeObserver(() => {
	if (resizeFrame) {
		window.cancelAnimationFrame(resizeFrame);
	}
	resizeFrame = window.requestAnimationFrame(recalculateFit);
});
viewerResizeObserver.observe(viewer);

window.addEventListener('message', event => {
	const data: unknown = event.data;
	if (!data || typeof data !== 'object' || !('type' in data)) {
		return;
	}
	if (data.type === 'load' && 'bytes' in data &&
		(data.bytes instanceof Uint8Array || data.bytes instanceof ArrayBuffer)) {
		void loadDocument(data.bytes);
	} else if (data.type === 'error' && 'message' in data && typeof data.message === 'string') {
		showError(data.message);
	}
});

setDocumentControls(false);
zoomSlider.min = String(minimumZoom);
zoomSlider.max = String(maximumZoom);
zoomSlider.value = '100';
zoomValue.textContent = '100%';
updateSearchCount();
vscode.postMessage({ type: 'ready' });
