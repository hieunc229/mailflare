import * as r0 from "./routes/booking/route";
import * as r1 from "./routes/booking/[eventId]/route";
import * as r2 from "./routes/booking/settings/route";
import * as r3 from "./routes/public/booking/route";
import * as r4 from "./routes/public/booking/[eventId]/route";
import * as r5 from "./routes/booking/bookings/route";

/** Route handlers by the path they answer under /api, picked up by the build's generated app registry. */
export default {
	"booking": r0,
	"booking/[eventId]": r1,
	"booking/bookings": r5,
	"booking/settings": r2,
	"public/booking": r3,
	"public/booking/[eventId]": r4,
};
