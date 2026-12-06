import { getDb } from "@/db";
import { canManageUserAccount } from "@/lib/auth/admin";
import { requireTeamAdmin } from "../../utils";
import { selectAccountById } from "../utils";

export async function getManagedAccount(request: Request, id: string) {
	const access = await requireTeamAdmin(request);
	if (access.error) return { access, account: null };
	const account = await selectAccountById(getDb(access.env), id);
	const actor = access.user!;
	if (!account || (account.id !== actor.id && (account.createdByUserId !== actor.id || !canManageUserAccount(actor, account)))) {
		return { access, account: null };
	}
	return { access, account };
}
