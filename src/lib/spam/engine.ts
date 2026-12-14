import { EXTERNAL_ZONE_ID } from "@/lib/domains/external";
import { and, eq, inArray, sql, ne } from "drizzle-orm";
import type { AppDatabase } from "@/db";
import { contacts, domains, spamReputation } from "@/db/schema";
import { charIndex } from "@/db/sql";
import { getEmailAddress } from "@/lib/email/address";
import { analyzeAuthentication } from "./analyzers/authentication";
import { analyzeImpersonation } from "./analyzers/impersonation";
import { extractSenderIp } from "./domain-utils";
import { getReputationKeys } from "./analyzers/reputation";
import { findHeader } from "./analyzers/utils";
import { analyzeSolicitation } from "./analyzers/solicitation";
import { analyzeStructure } from "./analyzers/structure";
import { analyzeUrls } from "./analyzers/urls";
import { classifyTokens } from "./classifier";
import { buildFingerprint, getDomain, prepareSpamContent, tokenizeMessage } from "./tokenizer";
import type { SpamAnalysisInput, SpamAnalysisResult, SpamSignal } from "./types";
import { SPAM_STRICTNESS_THRESHOLDS, SPAM_THRESHOLDS, SPAM_WEIGHTS } from "./weights";
import { LocalSpamIntelligenceProvider } from "./providers/local";

const MAX_KNOWN_DOMAINS = 2000;
/** Earlier messages from the exact address after which a sender counts as recurring rather than a first contact. */
const RECURRING_SENDER_MESSAGES = 2;

/** Domains a lookalike sender would imitate: ones the user wrote to or saved, and the instance's own. */
async function listKnownDomains(db: AppDatabase, userId: string): Promise<string[]> {
	const contactDomain = sql<string>`lower(substr(${contacts.email}, ${charIndex(contacts.email, "@")} + 1))`;
	const [contactRows, ownRows] = await Promise.all([
		db.selectDistinct({ domain: contactDomain }).from(contacts)
			.where(and(eq(contacts.userId, userId), inArray(contacts.source, ["outbound", "manual", "import"])))
			.limit(MAX_KNOWN_DOMAINS),
		db.select({ domain: domains.hostname }).from(domains).where(ne(domains.zoneId, EXTERNAL_ZONE_ID)),
	]);
	return [...contactRows, ...ownRows].map((row) => row.domain).filter(Boolean);
}

export async function analyzeSpam(db: AppDatabase, input: SpamAnalysisInput): Promise<SpamAnalysisResult> {
	const spamThreshold = SPAM_STRICTNESS_THRESHOLDS[input.strictness ?? "normal"] ?? SPAM_THRESHOLDS.spam;
	const prepared = prepareSpamContent(input.message);
	const fingerprint = buildFingerprint(input.message, prepared);
	const sender = getEmailAddress(input.message.fromAddr ?? input.envelopeFrom).toLowerCase();
	const signals: SpamSignal[] = [
		...analyzeAuthentication(input.headers, input.verdicts),
		...analyzeUrls(input.message, prepared),
		...analyzeStructure(input.message, input.headers, prepared),
		...analyzeImpersonation(input.message.fromAddr ?? input.envelopeFrom, await listKnownDomains(db, input.userId), input.brands),
	];
	const intelligenceProvider = input.intelligenceProvider ?? new LocalSpamIntelligenceProvider();
	signals.push(...await intelligenceProvider.check({
		senderDomain: getDomain(sender),
		urlDomains: prepared.urlDomains,
		fingerprint,
		senderIp: input.senderIp ?? extractSenderIp(input.headers),
	}).catch(() => []));

	// Relationship trust must not offset a failed authentication: a spoofed known contact is the attack.
	const failed = new Set(signals.map((signal) => signal.id));
	const authPolicyReason = failed.has("dmarc_failed")
		? "DMARC authentication failed"
		: failed.has("spf_failed") && failed.has("dkim_failed")
			? "Both SPF and DKIM authentication failed"
			: failed.has("provider_spam_verdict")
				? "The receiving mail provider classified this message as spam"
				: null;

	const [contact] = sender ? await db.select().from(contacts).where(and(eq(contacts.userId, input.userId), eq(contacts.email, sender))).limit(1) : [];
	if (contact?.blocked) {
		return { score: 100, verdict: "spam", signals: [{ id: "blocked_sender", score: 100, reason: "Sender is blocked" }], fingerprint };
	}
	if (!authPolicyReason && (contact?.source === "manual" || contact?.source === "import")) signals.push({ id: "manual_contact", score: SPAM_WEIGHTS.relationships.manuallySavedContact, reason: "Sender is in your saved or imported contacts" });
	if (!authPolicyReason && contact?.source === "outbound") signals.push({ id: "previously_sent", score: SPAM_WEIGHTS.relationships.previouslySentTo, reason: "You have previously sent email to this address" });

	const identities = getReputationKeys(input.message, fingerprint);
	const reputationRecords = await Promise.all(identities.map(async (identity) => {
		const [record] = await db.select().from(spamReputation).where(and(
			eq(spamReputation.mailboxId, input.mailboxId),
			eq(spamReputation.type, identity.type),
			eq(spamReputation.key, identity.key),
		)).limit(1);
		return { identity, record };
	}));
	const reputationSignals: SpamSignal[] = [];
	for (const { identity, record } of reputationRecords) {
		if (!record || record.spamCount + record.hamCount < 3) continue;
		const spamRatio = (record.spamCount + 1) / (record.spamCount + record.hamCount + 2);
		if (spamRatio >= 0.8) reputationSignals.push({ id: `poor_${identity.type}_reputation`, score: SPAM_WEIGHTS.reputation.establishedSpam, reason: `${identity.type === "fingerprint" ? "Similar messages have" : "This sender has"} repeatedly been marked as spam` });
		if (spamRatio <= 0.2) reputationSignals.push({ id: `good_${identity.type}_reputation`, score: SPAM_WEIGHTS.reputation.establishedHam, reason: `${identity.type === "fingerprint" ? "Similar messages have" : "This sender has"} repeatedly been marked as legitimate` });
	}
	// A pass proves the mail came from the domain it claims, not that the domain is trustworthy: a throwaway
	// domain passes DMARC and DKIM for its own mail. Full credit goes to senders the user has a relationship
	// with or who have written to this mailbox repeatedly without being reported; a first contact gets a
	// partial credit. Failures above are never softened.
	const emailRecord = reputationRecords.find(({ identity }) => identity.type === "email")?.record;
	const established = contact?.source === "manual" || contact?.source === "outbound"
		|| reputationSignals.some((signal) => signal.id === "good_email_reputation" || signal.id === "good_domain_reputation")
		|| (!!emailRecord && emailRecord.messagesSeen >= RECURRING_SENDER_MESSAGES && emailRecord.spamCount === 0);
	if (!established) {
		for (const signal of signals) {
			if (signal.id === "dmarc_passed" || signal.id === "dkim_passed" || signal.id === "spf_passed") {
				signal.score = Math.round(signal.score * SPAM_WEIGHTS.authentication.unknownSenderPassScale);
			}
		}
	}
	// The exact address only: a shared domain (a freemail provider, a large vendor) has been seen for others, which says nothing about this sender.
	const seenBefore = reputationRecords.some(({ identity, record }) => identity.type === "email" && (record?.messagesSeen ?? 0) > 0);
	signals.push(...analyzeSolicitation(input.message, prepared, {
		firstContact: !contact && !seenBefore,
		hasUnsubscribe: !!findHeader(input.headers, "list-unsubscribe"),
	}));
	const strongestReputation = reputationSignals.sort((a, b) => Math.abs(b.score) - Math.abs(a.score))[0];
	if (strongestReputation) signals.push(strongestReputation);

	const bayesian = await classifyTokens(db, input.mailboxId, tokenizeMessage(input.message, prepared));
	if (bayesian.contribution !== 0) signals.push({
		id: bayesian.contribution > 0 ? "bayesian_spam" : "bayesian_ham",
		score: bayesian.contribution,
		reason: bayesian.contribution > 0 ? "Content resembles messages previously marked as spam" : "Content resembles messages previously marked as legitimate",
		metadata: { probability: Number(bayesian.probability.toFixed(3)), trainedMessages: bayesian.trainedMessages },
	});

	const scoreBeforePolicy = signals.reduce((total, signal) => total + signal.score, 0);
	if (authPolicyReason && scoreBeforePolicy < spamThreshold) signals.push({ id: "auth_policy", score: spamThreshold - scoreBeforePolicy, reason: `${authPolicyReason}; filed as spam by authentication policy` });

	const rawScore = signals.reduce((total, signal) => total + signal.score, 0);
	const score = Math.max(0, Math.min(100, rawScore));
	if (rawScore !== score) signals.push({
		id: "score_boundary",
		score: score - rawScore,
		reason: rawScore > 100 ? "Score is capped at 100" : "Score cannot be lower than 0",
	});
	const verdict = score >= spamThreshold ? "spam" : score >= SPAM_THRESHOLDS.suspicious ? "suspicious" : "inbox";
	return { score, verdict, signals: signals.filter((signal) => Math.abs(signal.score) >= 2 || signal.id === "score_boundary"), contentProbability: bayesian.probability, fingerprint };
}
