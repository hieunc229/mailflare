/** `binding` is Workers' send_email, `api` is Cloudflare Email Sending over REST, `smtp` is `SMTP_URL`. */
export type PlatformMailer = "binding" | "api" | "smtp" | "none";

export type DomainPlatform = {
	runtime: "cloudflare" | "node" | "vercel";
	/** Cloudflare API credentials are set, so zones and DNS can be changed. */
	managesDns: boolean;
	mailer: PlatformMailer;
	/** `INBOUND_WEBHOOK_SECRET` is set, so the relay Worker can deliver mail. */
	relay: boolean;
};
