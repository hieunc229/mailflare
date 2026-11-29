import type { ReactNode } from "react";
import toast from "react-hot-toast";
import { AlertTriangle, Check, Clock1 } from "@/components/icons";
import { useLanguage } from "@/components/language-provider";
import { Button, Tooltip } from "@/design-system";
import { cn } from "@/lib/utils";
import { isRootName, sortDnsRecords } from "./dns-record-utils";
import type { DnsTableRecord } from "./types";

// Type and name together span the icon and title of a StatusRow, so values line up with its content.
const COLUMNS = "sm:grid-cols-[3rem_minmax(6.75rem,10.75rem)_minmax(0,1fr)]";
const PRIORITY_COLUMNS = "sm:grid-cols-[3rem_minmax(6.75rem,10.75rem)_3rem_minmax(0,1fr)]";
const STATUS_COLUMNS = "sm:grid-cols-[3rem_minmax(6.75rem,10.75rem)_minmax(0,1fr)_auto]";
const PRIORITY_STATUS_COLUMNS = "sm:grid-cols-[3rem_minmax(6.75rem,10.75rem)_3rem_minmax(0,1fr)_auto]";

function RecordStatusIcon({ status }: { status: string }) {
	const text = status.replace(/_/g, " ");
	const label = text.charAt(0).toUpperCase() + text.slice(1);
	return (
		<Tooltip label={label} className="self-start justify-self-end">
			<span role="img" aria-label={label} tabIndex={0} className="flex">
				{status === "verified" ? <Check className="h-4 w-4 text-green-600" />
					: status === "pending" ? <Clock1 className="h-4 w-4 text-amber-500" />
					: <AlertTriangle className="h-4 w-4 text-red-600" />}
			</span>
		</Tooltip>
	);
}

export default function DnsRecordTable({ records, hostname, rowClassName = "bg-white", className }: { records: DnsTableRecord[]; hostname: string; rowClassName?: string; className?: string }) {
	const { t } = useLanguage();
	const hasPriority = records.some((record) => record.priority != null);
	const hasStatus = records.some((record) => record.status);
	const columns = hasPriority
		? hasStatus ? PRIORITY_STATUS_COLUMNS : PRIORITY_COLUMNS
		: hasStatus ? STATUS_COLUMNS : COLUMNS;

	async function copy(value: string) {
		try {
			await navigator.clipboard.writeText(value);
			toast.success(t("common.copied"), { id: "dns-record-copied" });
		} catch {
			toast.error(t("source.couldNotCopy"), { id: "dns-record-copied" });
		}
	}

	const copyCell = (text: string, label: ReactNode = text) => (
		<Button
			variant="ghost"
			size="icon"
			className="min-w-0 items-start justify-start whitespace-normal break-all rounded text-left text-xs font-normal"
			title={t("common.copy")}
			onClick={() => void copy(text)}
		>
			{label}
		</Button>
	);

	return (
		<ul className={cn("space-y-1 text-xs text-neutral-600", className)}>
			{sortDnsRecords(records, hostname).map((record) => (
				<li key={`${record.type}-${record.name}-${record.value}`} className={cn("grid items-start gap-1 rounded-xl px-4 py-2 sm:gap-3", columns, rowClassName)}>
					<span className="font-medium">{record.type}</span>
					{isRootName(record.name, hostname) ? copyCell("@", <em>@</em>) : copyCell(record.name)}
					{hasPriority && (record.priority != null ? copyCell(String(record.priority)) : <span />)}
					{copyCell(record.value)}
					{hasStatus && (record.status ? <RecordStatusIcon status={record.status} /> : <span />)}
				</li>
			))}
		</ul>
	);
}
