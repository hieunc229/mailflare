/*
 * How the tiles of a call fill the space. At most four in a row; with more people the grid goes to the next row. Each
 * choice of columns gives a tile size that fits the container at a 16:9 shape, and the one with the biggest tiles wins,
 * so resizing the window changes the rows and columns by itself.
 */
export const MAX_COLUMNS = 4;
const ASPECT = 16 / 9;

export type Grid = { columns: number; rows: number; tileWidth: number; tileHeight: number };

export function bestGrid(width: number, height: number, count: number, gap = 8, maxColumns = MAX_COLUMNS): Grid {
	if (count <= 0 || width <= 0 || height <= 0) return { columns: 1, rows: 1, tileWidth: 0, tileHeight: 0 };
	let best: Grid = { columns: 1, rows: count, tileWidth: 0, tileHeight: 0 };
	let bestArea = -1;
	for (let columns = 1; columns <= Math.min(maxColumns, count); columns++) {
		const rows = Math.ceil(count / columns);
		const fitWidth = (width - gap * (columns - 1)) / columns;
		const fitHeight = (height - gap * (rows - 1)) / rows;
		const tileWidth = Math.floor(Math.max(0, Math.min(fitWidth, fitHeight * ASPECT)));
		const tileHeight = Math.floor(tileWidth / ASPECT);
		if (tileWidth * tileHeight > bestArea) {
			bestArea = tileWidth * tileHeight;
			best = { columns, rows, tileWidth, tileHeight };
		}
	}
	return best;
}
