# Cloudflare calls

Voice and video calls for the **Calls** app, run on **Cloudflare RealtimeKit**. Guests open a page on your own Mailflare address, type a name and join. They need no account.

## Prerequisites

- The **Calls** app switched on (Admin → Plugins) and the Cloudflare video plugin in your build.
- Mailflare reachable at a secure address: set `APP_URL` to `https://…`. Browsers only allow camera and microphone on https.

## Set up

1. In the Cloudflare dashboard, create an API token with the **Realtime** (or **Realtime Admin**) permission. You can reuse `CF_TOKEN` if you add that permission to it.
2. Set these variables on Mailflare:

| Variable | What it is |
| --- | --- |
| `CF_ACCOUNT_ID` | Your Cloudflare account id |
| `CF_VIDEO_TOKEN` | The token above. Falls back to `CF_TOKEN` when empty |
| `CF_VIDEO_APP_ID` | Optional. The id of the RealtimeKit app. Leave it empty to choose or create the app in Admin → System → Calls (step 3). When set, it wins and the screen cannot change it |
| `CF_VIDEO_PRESET` | Optional. The preset guests get in a video call. Empty picks the app's participant preset |
| `CF_CALL_PRESET` | Optional. A preset **without video** for voice-only calls. See [Voice or video](#voice-or-video) |
| `CF_VIDEO_SECRET` | Optional. Signs join links. Set it so old links keep working if you change the API token. Falls back to the token |
| `APP_URL` | Your public https address |

3. Open **Admin → System → Calls → Settings** and choose **Cloudflare Realtime**. Under **Cloudflare app**, pick one of your RealtimeKit apps, or type a name and press **Create app** (Mailflare makes it on your Cloudflare account and uses it). Switch the app on at the top of that page. Only the primary administrator can do this, and the token needs the **Realtime Admin** (or **Realtime**) permission to list and create apps.
4. Back on **Admin → System**, the line "Cloudflare video (RealtimeKit)" turns green when the token, app and preset all work.

## Voice or video

Whoever creates a call chooses: **Start a call** (voice only) or **Start a video call**. Calendar events get a video call.

- The choice is part of the join link and is signed, so a guest cannot edit the link to turn video on.
- For voice-only calls to also be refused video **at Cloudflare**, create a second preset with video not allowed and set `CF_CALL_PRESET` to it. Without it, voice-only calls use the video preset and the page simply has no camera button.

## In the call

Tiles fill the window, at most four in a row, and move to the next row as the window or the side panel gets narrower. The bottom bar has microphone, camera, raise hand, present, and leave. On the right, buttons open call details (the link), people, chat, and settings (microphone, speaker and camera).

- A signed-in person joins under their account name (they can change it before joining) and goes back to **Calls** when they leave. A guest sees a "you left" screen. The installation's icon and name show at the top left of every call screen.
- New chat messages show a number on the Chat button (and on the three-dots button on a phone), and the tab title starts with `(n) New message` until they are read.

## Leaving and deleting rooms

- When the owner of a room is the last person to leave, a message says the room is being deleted, then it is deleted and they go back to **Calls**. When anyone else leaves last (a guest, or someone who is not the owner), the room stays and its owner can delete it later.
- The owner can **Delete** a room from the Calls page, or **Delete room** under Call details inside the call. Everyone inside is removed and the link stops working.
- Calls started with **Start a call** are deleted automatically a week after they were made, when their owner next opens the Calls page. Rooms made for calendar events are not, because the event owns them.

## How it works

- Adding a video call to an event makes one meeting at Cloudflare and puts `https://<your address>/calls/<id>` in the invitation.
- A guest opens it, types a name, and Mailflare asks Cloudflare for a pass for that guest. The API token never leaves your server.
- Anyone with the link can join. The meeting id is a random value that only the invitation carries.

## Good to know

- Use a **participant** preset for guests. A host preset would give every guest host powers.
- Cancelling an event sends everyone out of the call. Cloudflare has no "end meeting" call, so someone who still has the link could rejoin an empty room.
- Cloudflare bills RealtimeKit by participant minute. Empty meetings cost nothing.
- Retrying a timed-out request can leave one unused meeting at Cloudflare. No link to it is ever handed out.

## Troubleshooting

| Problem | Fix |
| --- | --- |
| Voice-only calls still allow video | Set `CF_CALL_PRESET` to a preset with video not allowed |
| Check says "Missing" | Set the variables it names |
| "Cloudflare refused the token" | Add the Realtime permission to the token |
| "could not find the RealtimeKit app" | Check `CF_ACCOUNT_ID`, and the app chosen in Admin → System → Calls (or `CF_VIDEO_APP_ID`) |
| "No participant preset was found" | Set `CF_VIDEO_PRESET` to a preset name the message lists |
| Browser will not ask for camera | `APP_URL` must be https, and the page must be opened from that address |
