import * as contacts from "./routes/contacts";
import * as block from "./routes/block/route";
import * as avatar from "./routes/avatar/route";
import * as importContacts from "./routes/import-contacts";

/** Route handlers by the path they answer under /api, picked up by the build's generated app registry. */
export default {
	contacts,
	"contacts/block": block,
	"contacts/avatar": avatar,
	"import/contacts": importContacts,
};
