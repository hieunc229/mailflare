"use client";

import type { ReactNode, SVGProps } from "react";

/** The icons the call screen needs, drawn here so the package does not depend on which icons core ships. */
function Icon({ children, size = 20, ...props }: SVGProps<SVGSVGElement> & { children: ReactNode; size?: number }) {
	return (
		<svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
			{children}
		</svg>
	);
}

type IconProps = { size?: number; className?: string };

export const MicIcon = (props: IconProps) => (
	<Icon {...props}>
		<path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
		<path d="M19 10v2a7 7 0 0 1-14 0v-2" />
		<line x1="12" x2="12" y1="19" y2="22" />
	</Icon>
);

export const MicOffIcon = (props: IconProps) => (
	<Icon {...props}>
		<line x1="2" x2="22" y1="2" y2="22" />
		<path d="M18.89 13.23A7.12 7.12 0 0 0 19 12v-2" />
		<path d="M5 10v2a7 7 0 0 0 12 5" />
		<path d="M15 9.34V5a3 3 0 0 0-5.68-1.33" />
		<path d="M9 9v3a3 3 0 0 0 5.12 2.12" />
		<line x1="12" x2="12" y1="19" y2="22" />
	</Icon>
);

export const CameraIcon = (props: IconProps) => (
	<Icon {...props}>
		<path d="m16 13 5.223 3.482a.5.5 0 0 0 .777-.416V7.87a.5.5 0 0 0-.752-.432L16 10.5" />
		<rect x="2" y="6" width="14" height="12" rx="2" />
	</Icon>
);

export const CameraOffIcon = (props: IconProps) => (
	<Icon {...props}>
		<path d="M10.66 6H14a2 2 0 0 1 2 2v2.5l5.248-3.062A.5.5 0 0 1 22 7.87v8.196" />
		<path d="M16 16a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h2" />
		<path d="m2 2 20 20" />
	</Icon>
);

export const HandIcon = (props: IconProps) => (
	<Icon {...props}>
		<path d="M18 11V6a2 2 0 0 0-2-2a2 2 0 0 0-2 2" />
		<path d="M14 10V4a2 2 0 0 0-2-2a2 2 0 0 0-2 2v2" />
		<path d="M10 10.5V6a2 2 0 0 0-2-2a2 2 0 0 0-2 2v8" />
		<path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15" />
	</Icon>
);

export const PresentIcon = (props: IconProps) => (
	<Icon {...props}>
		<path d="M12 13V7" />
		<path d="m15 10-3-3-3 3" />
		<rect width="20" height="14" x="2" y="3" rx="2" />
		<path d="M12 17v4" />
		<path d="M8 21h8" />
	</Icon>
);

export const ChatIcon = (props: IconProps) => (
	<Icon {...props}>
		<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
	</Icon>
);

export const PeopleIcon = (props: IconProps) => (
	<Icon {...props}>
		<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
		<circle cx="9" cy="7" r="4" />
		<path d="M22 21v-2a4 4 0 0 0-3-3.87" />
		<path d="M16 3.13a4 4 0 0 1 0 7.75" />
	</Icon>
);

export const InfoIcon = (props: IconProps) => (
	<Icon {...props}>
		<circle cx="12" cy="12" r="10" />
		<path d="M12 16v-4" />
		<path d="M12 8h.01" />
	</Icon>
);

export const SettingsIcon = (props: IconProps) => (
	<Icon {...props}>
		<line x1="4" x2="20" y1="6" y2="6" />
		<line x1="4" x2="20" y1="12" y2="12" />
		<line x1="4" x2="20" y1="18" y2="18" />
		<circle cx="9" cy="6" r="2" fill="currentColor" />
		<circle cx="15" cy="12" r="2" fill="currentColor" />
		<circle cx="8" cy="18" r="2" fill="currentColor" />
	</Icon>
);

export const LeaveIcon = (props: IconProps) => (
	<Icon {...props}>
		<path d="M10.68 13.31a16 16 0 0 0 3.41 2.6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7 2 2 0 0 1 1.72 2v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.42 19.42 0 0 1-3.33-2.67m-2.67-3.34a19.79 19.79 0 0 1-3.07-8.63A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91" />
		<line x1="22" x2="2" y1="2" y2="22" />
	</Icon>
);

export const SendIcon = (props: IconProps) => (
	<Icon {...props}>
		<path d="m22 2-7 20-4-9-9-4Z" />
		<path d="M22 2 11 13" />
	</Icon>
);

export const CloseIcon = (props: IconProps) => (
	<Icon {...props}>
		<path d="M18 6 6 18" />
		<path d="m6 6 12 12" />
	</Icon>
);

export const CopyIcon = (props: IconProps) => (
	<Icon {...props}>
		<rect width="14" height="14" x="8" y="8" rx="2" />
		<path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
	</Icon>
);

export const MoreIcon = (props: IconProps) => (
	<Icon {...props}>
		<circle cx="12" cy="5" r="1" />
		<circle cx="12" cy="12" r="1" />
		<circle cx="12" cy="19" r="1" />
	</Icon>
);
