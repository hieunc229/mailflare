import { z } from "zod";

export const pluginChangeSchema = z.object({
	id: z.string().min(1).max(60),
	action: z.enum(["install", "remove", "enable", "disable"]),
	/** With `remove`: leave the app's data in the database so a reinstall finds it. */
	keepData: z.boolean().optional(),
});

/** A change to the plugin list: install, update or remove several plugins as one save. `save: false` only plans it. */
export const pluginListChangeSchema = z.object({
	action: z.enum(["install", "update", "remove"]),
	ids: z.array(z.string().regex(/^[a-z0-9][a-z0-9-]*$/).max(60)).min(1).max(100),
	/** Per removed app with data: `false` deletes the data once the save succeeded. Absent means keep. */
	keepData: z.record(z.string().max(60), z.boolean()).optional(),
	save: z.boolean().default(false),
});
