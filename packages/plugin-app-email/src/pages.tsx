"use client";

import p1 from "./pages/(dashboard)/archived/page";
import p2 from "./pages/(dashboard)/archived/[messageId]/page";
import p3 from "./pages/(dashboard)/drafts/page";
import p4 from "./pages/(dashboard)/drafts/[messageId]/page";
import p5 from "./pages/(dashboard)/folders/[folderId]/page";
import p6 from "./pages/(dashboard)/folders/[folderId]/[messageId]/page";
import p7 from "./pages/(dashboard)/inbox/page";
import p8 from "./pages/(dashboard)/labels/[labelId]/page";
import p9 from "./pages/(dashboard)/labels/[labelId]/[messageId]/page";
import p10 from "./pages/(dashboard)/promotions/page";
import p11 from "./pages/(dashboard)/promotions/[messageId]/page";
import p12 from "./pages/(dashboard)/scheduled/page";
import p13 from "./pages/(dashboard)/scheduled/[messageId]/page";
import p14 from "./pages/(dashboard)/sent/page";
import p15 from "./pages/(dashboard)/sent/[messageId]/page";
import p16 from "./pages/(dashboard)/snoozed/page";
import p17 from "./pages/(dashboard)/snoozed/[messageId]/page";
import p18 from "./pages/(dashboard)/spam/page";
import p19 from "./pages/(dashboard)/spam/[messageId]/page";
import p20 from "./pages/(dashboard)/starred/page";
import p21 from "./pages/(dashboard)/starred/[messageId]/page";
import p22 from "./pages/(dashboard)/trash/page";
import p23 from "./pages/(dashboard)/trash/[messageId]/page";
import p24 from "./pages/(dashboard)/archived/layout";
import p25 from "./pages/(dashboard)/folders/[folderId]/layout";
import p26 from "./pages/(dashboard)/inbox/layout";
import p27 from "./pages/(dashboard)/labels/[labelId]/layout";
import p28 from "./pages/(dashboard)/promotions/layout";
import p29 from "./pages/(dashboard)/scheduled/layout";
import p30 from "./pages/(dashboard)/sent/layout";
import p31 from "./pages/(dashboard)/snoozed/layout";
import p32 from "./pages/(dashboard)/spam/layout";
import p33 from "./pages/(dashboard)/starred/layout";
import p34 from "./pages/(dashboard)/trash/layout";
import p35 from "./pages/(dashboard)/layout";
import p36 from "./pages/(dashboard)/inbox/[messageId]/page";

/** Screens and layouts by the name the thin files in src/app ask for. */
export default {
	"archived": p1,
	"archived/[messageId]": p2,
	"drafts": p3,
	"drafts/[messageId]": p4,
	"folders/[folderId]": p5,
	"folders/[folderId]/[messageId]": p6,
	"inbox": p7,
	"inbox/[messageId]": p36,
	"labels/[labelId]": p8,
	"labels/[labelId]/[messageId]": p9,
	"promotions": p10,
	"promotions/[messageId]": p11,
	"scheduled": p12,
	"scheduled/[messageId]": p13,
	"sent": p14,
	"sent/[messageId]": p15,
	"snoozed": p16,
	"snoozed/[messageId]": p17,
	"spam": p18,
	"spam/[messageId]": p19,
	"starred": p20,
	"starred/[messageId]": p21,
	"trash": p22,
	"trash/[messageId]": p23,
	"archived/layout": p24,
	"folders/[folderId]/layout": p25,
	"inbox/layout": p26,
	"labels/[labelId]/layout": p27,
	"promotions/layout": p28,
	"scheduled/layout": p29,
	"sent/layout": p30,
	"snoozed/layout": p31,
	"spam/layout": p32,
	"starred/layout": p33,
	"trash/layout": p34,
	"layout": p35,
};
