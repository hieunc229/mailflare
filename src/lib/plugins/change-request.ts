import { z } from "zod";

export const pluginChangeSchema = z.object({
	id: z.string().min(1).max(60),
	action: z.enum(["install", "remove", "enable", "disable"]),
});
