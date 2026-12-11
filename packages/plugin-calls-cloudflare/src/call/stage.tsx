"use client";

import { useEffect, useRef, useState } from "react";
import { bestGrid } from "../grid";
import { Tile } from "./tile";
import type { Person } from "./use-call";

const GAP = 8;

/**
 * The tiles of the call. They keep a 16:9 shape and fill the space: the number of columns (at most four) is chosen
 * from the size of this box, so making the window narrower or the side panel wider moves people to the next row.
 */
export function Stage({ people }: { people: Person[] }) {
	const box = useRef<HTMLDivElement>(null);
	const [size, setSize] = useState({ width: 0, height: 0 });

	useEffect(() => {
		const element = box.current;
		if (!element) return;
		const observer = new ResizeObserver(([entry]) => setSize({ width: Math.floor(entry.contentRect.width), height: Math.floor(entry.contentRect.height) }));
		observer.observe(element);
		return () => observer.disconnect();
	}, []);

	// A shared screen is its own tile, first in line.
	const tiles = [...people.filter((person) => person.screenShareEnabled).map((person) => ({ key: `${person.id}:screen`, person, screen: true })), ...people.map((person) => ({ key: person.id, person, screen: false }))];
	const grid = bestGrid(size.width, size.height, tiles.length, GAP);

	return (
		<div ref={box} className="flex min-h-0 min-w-0 flex-1 items-center justify-center overflow-hidden p-2">
			<div className="flex flex-wrap content-center items-center justify-center" style={{ gap: GAP, width: size.width, height: size.height }}>
				{grid.tileWidth > 0 && tiles.map((tile) => <Tile key={tile.key} person={tile.person} screen={tile.screen} width={grid.tileWidth} height={grid.tileHeight} />)}
			</div>
		</div>
	);
}
