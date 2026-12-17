import { permanentRedirect } from "next/navigation";

/** The admin System page is now Updates. */
export default function SystemRedirect() {
	permanentRedirect("/updates");
}
