import { forwardRef } from "react";
import {
	ArchiveIcon as PhosphorArchiveIcon,
	ChatCircleIcon,
	PuzzlePieceIcon,
	ArrowBendDoubleUpLeftIcon,
	ArrowBendUpLeftIcon,
	ArrowBendUpRightIcon,
	ArrowClockwiseIcon,
	ArrowCounterClockwiseIcon,
	ArrowDownIcon,
	ArrowElbowDownLeftIcon,
	ArrowElbowDownRightIcon,
	ArrowLeftIcon,
	ArrowLineDownIcon,
	ArrowRightIcon,
	ArrowsClockwiseIcon,
	ArrowsInSimpleIcon,
	ArrowsOutSimpleIcon,
	ArrowSquareOutIcon,
	ArrowUpIcon,
	ArrowUUpLeftIcon,
	AtIcon,
	BellIcon,
	BellRingingIcon,
	BellSlashIcon,
	BuildingsIcon,
	CalendarBlankIcon,
	CalendarDotIcon,
	CalendarDotsIcon,
	CalendarPlusIcon,
	CameraIcon,
	CaretDownIcon,
	CaretLeftIcon,
	CaretRightIcon,
	CaretUpIcon,
	CaretUpDownIcon,
	CheckIcon,
	CheckCircleIcon,
	CheckSquareIcon,
	ClockIcon,
	ClockAfternoonIcon,
	CloudIcon,
	CloudArrowUpIcon,
	ColumnsIcon,
	CopyIcon,
	CurrencyCircleDollarIcon,
	DatabaseIcon,
	DeviceMobileIcon,
	PhoneIcon,
	DotsNineIcon,
	DotsThreeIcon,
	DotsThreeOutlineVerticalIcon,
	DotsThreeCircleVerticalIcon,
	DotsThreeVerticalIcon,
	DownloadSimpleIcon,
	EnvelopeIcon,
	EnvelopeSimpleIcon,
	EnvelopeSimpleOpenIcon,
	EyeIcon,
	EyeSlashIcon,
	FileIcon,
	FileArchiveIcon,
	FileAudioIcon,
	FileCodeIcon,
	FileImageIcon,
	FileSqlIcon,
	FileTextIcon,
	FileVideoIcon,
	FileXlsIcon,
	FloppyDiskIcon,
	FolderIcon,
	FolderOpenIcon,
	FolderPlusIcon,
	FunnelSimpleIcon,
	GearIcon,
	GlobeIcon,
	HardDriveIcon,
	HardDrivesIcon,
	ImageIcon,
	ImagesIcon,
	InfoIcon,
	KeyIcon,
	KeyboardIcon,
	LinkSimpleIcon,
	ListBulletsIcon,
	ListChecksIcon,
	ListNumbersIcon,
	LockKeyIcon,
	MagnifyingGlassIcon,
	MapPinIcon,
	MinusIcon,
	MusicNoteIcon,
	NoteIcon,
	NotePencilIcon,
	PaletteIcon,
	PaperclipIcon,
	PaperPlaneRightIcon,
	PaperPlaneTiltIcon,
	PathIcon,
	PauseIcon,
	PauseCircleIcon,
	PencilIcon,
	PencilLineIcon,
	PencilSimpleIcon,
	PencilSimpleLineIcon,
	PlayIcon,
	PlugsConnectedIcon,
	PlusIcon,
	PresentationIcon,
	ProhibitIcon,
	PulseIcon,
	QuestionIcon,
	QuotesIcon,
	RepeatIcon,
	RobotIcon,
	ShareNetworkIcon,
	ShieldIcon as PhosphorShieldIcon,
	ShieldCheckIcon,
	ShieldSlashIcon,
	WarningOctagonIcon,
	SignInIcon,
	SignOutIcon,
	SlidersHorizontalIcon,
	SparkleIcon,
	SpinnerGapIcon,
	SquareIcon,
	StarIcon,
	TagIcon,
	TextAaIcon,
	TextAlignJustifyIcon,
	TextAlignLeftIcon,
	TextBIcon,
	TextItalicIcon,
	TextStrikethroughIcon,
	TextTSlashIcon,
	TextUnderlineIcon,
	TrashIcon as PhosphorTrashIcon,
	TrayIcon,
	TrayArrowUpIcon,
	UploadSimpleIcon,
	UserIcon,
	UserCircleIcon,
	UserPlusIcon,
	UsersIcon,
	UsersThreeIcon,
	VideoCameraIcon,
	WarningIcon,
	WarningCircleIcon,
	WrenchIcon,
	XIcon,
	XCircleIcon,
	TagSimpleIcon,
	TrayArrowDownIcon,
} from "@phosphor-icons/react/ssr";
import type { IconProps, LucideIcon } from "./icons-types";
import { createIcon } from "./icons-utils";

export type { IconNode, IconProps, LucideIcon } from "./icons-types";

export const HamburgerMenuIcon = forwardRef<SVGSVGElement, IconProps>(
	({ size = 24, strokeWidth: _strokeWidth, absoluteStrokeWidth: _abs, weight: _weight, ...props }, ref) => (
		<svg
			ref={ref}
			width={size}
			height={size}
			viewBox="0 0 12 12"
			fill="currentColor"
			aria-hidden="true"
			{...props}
		>
			<rect height="1" width="11" x="0.5" y="2.5" />
			<rect height="1" width="11" x="0.5" y="5.5" />
			<rect height="1" width="11" x="0.5" y="8.5" />
		</svg>
	),
);
HamburgerMenuIcon.displayName = "HamburgerMenuIcon";

export const MessageCircle = createIcon(ChatCircleIcon, "MessageCircle");
export const Activity = createIcon(PulseIcon, "Activity");
export const AlertCircle = createIcon(WarningCircleIcon, "AlertCircle");
export const AlertTriangle = createIcon(WarningIcon, "AlertTriangle");
export const AlignLeft = createIcon(TextAlignLeftIcon, "AlignLeft");
export const Archive = createIcon(TrayArrowDownIcon, "Archive");
export const ArchiveRestore = createIcon(TrayArrowUpIcon, "ArchiveRestore");
export const ArrowDown = createIcon(ArrowDownIcon, "ArrowDown");
export const ArrowDownToLine = createIcon(ArrowLineDownIcon, "ArrowDownToLine");
export const ArrowLeft = createIcon(ArrowLeftIcon, "ArrowLeft");
export const ArrowLeft02 = createIcon(ArrowLeftIcon, "ArrowLeft02");
export const ArrowRight = createIcon(ArrowRightIcon, "ArrowRight");
export const ArrowUp = createIcon(ArrowUpIcon, "ArrowUp");
export const AtSign = createIcon(AtIcon, "AtSign");
export const BadgeDollarSign = createIcon(CurrencyCircleDollarIcon, "BadgeDollarSign");
export const Ban = createIcon(ProhibitIcon, "Ban");
export const Bell = createIcon(BellIcon, "Bell");
export const BellOff = createIcon(BellSlashIcon, "BellOff");
export const BellRing = createIcon(BellRingingIcon, "BellRing");
export const Bold = createIcon(TextBIcon, "Bold");
export const Bot = createIcon(RobotIcon, "Bot");
export const Building2 = createIcon(BuildingsIcon, "Building2");
export const Calendar04 = createIcon(CalendarBlankIcon, "Calendar04");
export const CalendarClock = createIcon(CalendarDotIcon, "CalendarClock");
export const CalendarDays = createIcon(CalendarDotsIcon, "CalendarDays");
export const CalendarPlus2 = createIcon(CalendarPlusIcon, "CalendarPlus2");
export const Camera = createIcon(CameraIcon, "Camera");
export const Check = createIcon(CheckIcon, "Check");
export const CheckCircle2 = createIcon(CheckCircleIcon, "CheckCircle2");
export const CheckSquare2 = createIcon(CheckSquareIcon, "CheckSquare2");
export const ChevronDown = createIcon(CaretDownIcon, "ChevronDown");
export const ChevronLeft = createIcon(CaretLeftIcon, "ChevronLeft");
export const ChevronRight = createIcon(CaretRightIcon, "ChevronRight");
export const ChevronUp = createIcon(CaretUpIcon, "ChevronUp");
export const ChevronsUpDown = createIcon(CaretUpDownIcon, "ChevronsUpDown");
export const CircleX = createIcon(XCircleIcon, "CircleX");
export const Clock = createIcon(ClockIcon, "Clock");
export const Clock1 = createIcon(ClockIcon, "Clock1");
export const Clock3 = createIcon(ClockAfternoonIcon, "Clock3");
export const Cloud = createIcon(CloudIcon, "Cloud");
export const Columns2 = createIcon(ColumnsIcon, "Columns2");
export const Copy = createIcon(CopyIcon, "Copy");
export const CornerDownLeft = createIcon(ArrowElbowDownLeftIcon, "CornerDownLeft");
export const CornerDownRight = createIcon(ArrowElbowDownRightIcon, "CornerDownRight");
export const Database = createIcon(DatabaseIcon, "Database");
export const DatabaseBackup = createIcon(FileSqlIcon, "DatabaseBackup");
export const Download = createIcon(DownloadSimpleIcon, "Download");
export const ExternalLink = createIcon(ArrowSquareOutIcon, "ExternalLink");
export const Eye = createIcon(EyeIcon, "Eye");
export const EyeOff = createIcon(EyeSlashIcon, "EyeOff");
export const File = createIcon(FileIcon, "File");
export const FileArchive = createIcon(FileArchiveIcon, "FileArchive");
export const FileAudio = createIcon(FileAudioIcon, "FileAudio");
export const FileCode = createIcon(FileCodeIcon, "FileCode");
export const FileCode2 = createIcon(FileCodeIcon, "FileCode2");
export const FileImage = createIcon(FileImageIcon, "FileImage");
export const FileSpreadsheet = createIcon(FileXlsIcon, "FileSpreadsheet");
export const FileText = createIcon(FileTextIcon, "FileText");
export const FileType = createIcon(TextAaIcon, "FileType");
export const FileVideo = createIcon(FileVideoIcon, "FileVideo");
export const FileVideoCamera = createIcon(VideoCameraIcon, "FileVideoCamera");
export const FileWarning = createIcon(WarningCircleIcon, "FileWarning");
export const Folder = createIcon(FolderIcon, "Folder");
export const FolderInput = createIcon(FolderOpenIcon, "FolderInput");
export const FolderPlus = createIcon(FolderPlusIcon, "FolderPlus");
export const Forward = createIcon(ArrowBendUpRightIcon, "Forward");
export const Globe2 = createIcon(GlobeIcon, "Globe2");
export const HardDrive = createIcon(HardDrivesIcon, "HardDrive");
export const HelpCircle = createIcon(QuestionIcon, "HelpCircle");
export const Image = createIcon(ImageIcon, "Image");
export const ImagePlus = createIcon(ImagesIcon, "ImagePlus");
export const Inbox = createIcon(TrayIcon, "Inbox");
export const Info = createIcon(InfoIcon, "Info");
export const Italic = createIcon(TextItalicIcon, "Italic");
export const KeyRound = createIcon(KeyIcon, "KeyRound");
export const Puzzle = createIcon(PuzzlePieceIcon, "Puzzle");
export const Video = createIcon(VideoCameraIcon, "Video");
export const Keyboard = createIcon(KeyboardIcon, "Keyboard");
export const Link2 = createIcon(LinkSimpleIcon, "Link2");
export const List = createIcon(ListBulletsIcon, "List");
export const ListChecks = createIcon(ListChecksIcon, "ListChecks");
export const ListFilter = createIcon(FunnelSimpleIcon, "ListFilter");
export const ListOrdered = createIcon(ListNumbersIcon, "ListOrdered");
export const Loader2 = createIcon(SpinnerGapIcon, "Loader2");
export const LockKeyhole = createIcon(LockKeyIcon, "LockKeyhole");
export const LogIn = createIcon(SignInIcon, "LogIn");
export const LogOut = createIcon(SignOutIcon, "LogOut");
export const Mail = createIcon(EnvelopeSimpleIcon, "Mail");
export const MailCheck = createIcon(EnvelopeIcon, "MailCheck");
export const MailOpen = createIcon(EnvelopeSimpleOpenIcon, "MailOpen");
export const MailSend01 = createIcon(PaperPlaneRightIcon, "MailSend01");
export const MailPlus = createIcon(NotePencilIcon, "MailPlus");
export const MapPin = createIcon(MapPinIcon, "MapPin");
export const Maximize2 = createIcon(ArrowsOutSimpleIcon, "Maximize2");
export const Menu: LucideIcon = HamburgerMenuIcon;
export const Minimize2 = createIcon(ArrowsInSimpleIcon, "Minimize2");
export const Minus = createIcon(MinusIcon, "Minus");
export const More01 = createIcon(DotsNineIcon, "More01");
export const MoreHorizontal = createIcon(DotsThreeIcon, "MoreHorizontal");
export const MoreVertical = createIcon(DotsThreeVerticalIcon, "MoreVertical");
export const MoreVerticalOutline = createIcon(DotsThreeOutlineVerticalIcon, "MoreVerticalOutline");
export const Music = createIcon(MusicNoteIcon, "Music");
export const Palette = createIcon(PaletteIcon, "Palette");
export const Paperclip = createIcon(PaperclipIcon, "Paperclip");
export const Pause = createIcon(PauseIcon, "Pause");
export const PauseCircle = createIcon(PauseCircleIcon, "PauseCircle");
export const Note = createIcon(NoteIcon, "Note");
export const PenLine = createIcon(PencilLineIcon, "PenLine");
export const Edit02 = createIcon(PencilSimpleLineIcon, "Edit02");
export const Edit04 = createIcon(PencilSimpleIcon, "Edit04");
export const Pencil = createIcon(PencilIcon, "Pencil");
export const Play = createIcon(PlayIcon, "Play");
export const Plus = createIcon(PlusIcon, "Plus");
export const Presentation = createIcon(PresentationIcon, "Presentation");
export const Quote = createIcon(QuotesIcon, "Quote");
export const RefreshCw = createIcon(ArrowsClockwiseIcon, "RefreshCw");
export const Refresh01 = createIcon(ArrowClockwiseIcon, "Refresh01");
export const RemoveFormatting = createIcon(TextTSlashIcon, "RemoveFormatting");
export const Repeat2 = createIcon(RepeatIcon, "Repeat2");
export const Reply = createIcon(ArrowBendUpLeftIcon, "Reply");
export const ReplyAll = createIcon(ArrowBendDoubleUpLeftIcon, "ReplyAll");
export const RotateCcw = createIcon(ArrowCounterClockwiseIcon, "RotateCcw");
export const RotateCw = createIcon(ArrowClockwiseIcon, "RotateCw");
export const Route = createIcon(PathIcon, "Route");
export const Save = createIcon(FloppyDiskIcon, "Save");
export const Search = createIcon(MagnifyingGlassIcon, "Search");
export const Send = createIcon(PaperPlaneTiltIcon, "Send");
export const Server = createIcon(HardDrivesIcon, "Server");
export const Settings = createIcon(GearIcon, "Settings");
export const Settings2 = createIcon(SlidersHorizontalIcon, "Settings2");
export const Share2 = createIcon(ShareNetworkIcon, "Share2");
export const Shield = createIcon(PhosphorShieldIcon, "Shield");
export const ShieldAlert = createIcon(WarningOctagonIcon, "ShieldAlert");
export const ShieldCheck = createIcon(ShieldCheckIcon, "ShieldCheck");
export const ShieldOff = createIcon(ShieldSlashIcon, "ShieldOff");
export const Phone = createIcon(PhoneIcon, "Phone");
export const Smartphone = createIcon(DeviceMobileIcon, "Smartphone");
export const Sparkles = createIcon(SparkleIcon, "Sparkles");
export const Square = createIcon(SquareIcon, "Square");
export const Star = createIcon(StarIcon, "Star");
export const Strikethrough = createIcon(TextStrikethroughIcon, "Strikethrough");
export const Tag = createIcon(TagSimpleIcon, "Tag");
export const TextAlignJustify = createIcon(TextAlignJustifyIcon, "TextAlignJustify");
export const Trash2 = createIcon(PhosphorTrashIcon, "Trash2");
export const Underline = createIcon(TextUnderlineIcon, "Underline");
export const Undo2 = createIcon(ArrowUUpLeftIcon, "Undo2");
export const Upload = createIcon(UploadSimpleIcon, "Upload");
export const UploadCloud = createIcon(CloudArrowUpIcon, "UploadCloud");
export const User = createIcon(UserIcon, "User");
export const UserPlus = createIcon(UserPlusIcon, "UserPlus");
export const UserRound = createIcon(UserCircleIcon, "UserRound");
export const MoreVerticalCircle01 = createIcon(DotsThreeCircleVerticalIcon, "MoreVerticalCircle01");
export const UserMultiple02 = createIcon(UsersIcon, "UserMultiple02");
export const Users = createIcon(UsersIcon, "Users");
export const UsersRound = createIcon(UsersThreeIcon, "UsersRound");
export const Webhook = createIcon(PlugsConnectedIcon, "Webhook");
export const Wrench = createIcon(WrenchIcon, "Wrench");
export const X = createIcon(XIcon, "X");
export const XCircle = createIcon(XCircleIcon, "XCircle");
export const LoaderCircle = Loader2;
export const ArchiveIcon = Archive;
export const InboxIcon = Inbox;
export const ShieldIcon = Shield;
export const ShieldAlertIcon = ShieldAlert;
export const Trash2Icon = Trash2;
export const TrashIcon = Trash2;
