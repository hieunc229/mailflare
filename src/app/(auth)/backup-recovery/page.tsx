import Link from "next/link";
import { notFound } from "next/navigation";
import { Button, Input, Label } from "@/design-system";
import { getBackupRecoverySecret } from "@/lib/backups/recovery";
import { getEnv } from "@/lib/cloudflare";
import type { BackupRecoveryPageProps } from "./types";

export const dynamic = "force-dynamic";

export default async function BackupRecoveryPage({ searchParams }: BackupRecoveryPageProps) {
	if (!getBackupRecoverySecret(getEnv())) notFound();
	const { result } = await searchParams;

	return (
		<main className="mx-auto max-w-md space-y-4 px-6 py-12">
			<h1 className="text-xl font-semibold text-fg">Recover a failed restore</h1>
			{result === "recovered" ? (
				<>
					<p role="status" className="text-fg">Recovery completed. Remove the recovery secret from your environment.</p>
					<Button asChild><Link href="/">Return to sign in</Link></Button>
				</>
			) : (
				<>
					<p className="text-fg-muted">Recover the safety copy made just before the failed restore.</p>
					{result === "unavailable" && <p role="alert" className="text-fg">Recovery is unavailable or the secret is incorrect.</p>}
					{result === "failed" && <p role="alert" className="text-fg">Recovery failed. Check the server logs before trying again.</p>}
					<form action="/api/backups/recover" method="post" className="space-y-4">
						<div className="space-y-2">
							<Label htmlFor="backup-recovery-secret">Recovery secret</Label>
							<Input id="backup-recovery-secret" name="secret" type="password" autoComplete="off" minLength={32} maxLength={256} required />
						</div>
						<Button type="submit">Restore safety copy</Button>
					</form>
				</>
			)}
		</main>
	);
}
