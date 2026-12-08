import { z } from "zod";

/** Details typed into settings: the secret may be left empty to keep a saved one. */
export const mcpServerDraftSchema = z.object({
	name: z.string().trim().min(1).max(80),
	url: z.string().trim().min(1).max(2_000),
	auth: z.enum(["none", "bearer", "header"]),
	headerName: z.string().trim().regex(/^[A-Za-z0-9_-]{1,100}$/).nullish(),
	secret: z.string().trim().max(4_000).regex(/^[\x20-\x7e]*$/).nullish(),
});

export const mcpServerSchema = mcpServerDraftSchema.refine((server) => server.auth === "none" || !!server.secret, { message: "Enter the token or key", path: ["secret"] });

export const temporaryMcpServersSchema = z.array(z.object({ id: z.string().regex(/^temp_[A-Za-z0-9-]{1,60}$/) }).and(mcpServerSchema)).max(5);
