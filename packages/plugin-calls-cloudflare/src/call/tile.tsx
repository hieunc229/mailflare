"use client";

import { useEffect, useRef } from "react";
import { HandIcon, MicOffIcon } from "./icons";
import type { Person } from "./use-call";

const initials = (name: string) => (name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "").join("") || "?");

/** One person (or one shared screen) in the grid: their video, or their initials while the camera is off. */
export function Tile({ person, screen = false, width, height }: { person: Person; screen?: boolean; width: number; height: number }) {
	const video = useRef<HTMLVideoElement>(null);
	const showVideo = screen || person.videoEnabled;

	useEffect(() => {
		const element = video.current;
		if (!element || !showVideo) return;
		if (screen) person.source.registerScreenshareVideoElement(element);
		else person.source.registerVideoElement(element);
		return () => {
			if (screen) person.source.deregisterScreenshareVideoElement(element);
			else person.source.deregisterVideoElement(element);
		};
	}, [person.source, showVideo, screen]);

	const speaking = person.speaking && !screen;
	return (
		<div className={`relative overflow-hidden rounded-xl bg-surface-strong ${speaking ? "ring-4 ring-accent" : ""}`} style={{ width, height }}>
			{showVideo ? (
				// Remote sound is played by the call client itself, so every video element stays muted.
				<video ref={video} autoPlay playsInline muted className={`h-full w-full ${screen ? "object-contain" : "object-cover"} ${person.self && !screen ? "-scale-x-100" : ""}`} />
			) : (
				<div className="flex h-full w-full items-center justify-center">
					<span className="flex size-1/4 min-h-12 min-w-12 items-center justify-center rounded-full bg-accent text-2xl font-medium text-on-fill">{initials(person.name)}</span>
				</div>
			)}
			<div className="absolute bottom-2 left-2 right-2 flex items-center gap-1.5 text-sm text-white">
				<span className="truncate rounded bg-black/50 px-2 py-0.5">{screen ? `${person.self ? "You" : person.name} (presenting)` : person.self ? `${person.name} (You)` : person.name}</span>
			</div>
			<div className="absolute right-2 top-2 flex items-center gap-1.5">
				{person.raised && !screen && <span className="rounded-full bg-warning p-1.5 text-on-fill"><HandIcon size={16} /></span>}
				{!person.audioEnabled && !screen && <span className="rounded-full bg-black/60 p-1.5 text-white"><MicOffIcon size={16} /></span>}
			</div>
		</div>
	);
}
