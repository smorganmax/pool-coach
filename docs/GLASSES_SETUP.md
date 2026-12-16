# Glasses setup checklist (camera for the AR overlay)

Checked against Meta's docs on Dec 16, 2026. Sources are linked on each step.

**Short version:** the glance view (glasses.html) works today by adding a shortcut. The AR overlay needs the glasses camera,
which Meta only gives to web apps run with **verified Developer Mode**, or to apps that **passed Meta review and were released**.
A shortcut added by URL alone gets **no camera and no permission prompt**.

## A. Use the AR overlay on your own glasses (Developer Mode)

- [ ] **Glasses software v131 or later**, Meta AI app up to date (web apps need v125+ glasses and Meta AI app v272+; camera and add-by-URL need v131+).
  Check: Meta AI app > Devices > your glasses > gear > General > About > Release Version.
  The camera feature is still rolling out; if you are on v131+ and get no camera, install the latest December update and try again.
  Sources: [Camera and microphone](https://wearables.developer.meta.com/docs/develop/webapps/build/camera-and-mic/), [Setup](https://wearables.developer.meta.com/docs/develop/webapps/setup/)
- [ ] **Create a developer account** in the Wearables Developer Center and complete **identity verification (IDV)** (or business verification for a company account).
  Since Dec 9, 2026 Developer Mode itself requires this, not just the camera. Source: [Setup > Verifying your developer account](https://wearables.developer.meta.com/docs/develop/webapps/setup/)
- [ ] **Designate your glasses account as the test account:** Developer Center > Settings > Members > your row > **Connect** > enter the email of the personal Meta account you use in the Meta AI app > **Get link** > open the link while logged into that account and accept. It should show **Connected**.
  (Available only after IDV is approved.) Source: [Setup > Connecting your Meta account](https://wearables.developer.meta.com/docs/develop/webapps/setup/)
- [ ] **Turn on Developer Mode:** Meta AI app (signed in with that account) > Settings > App Info > tap the **App version** number five times > **Enable**. Source: [Setup > Enabling Developer Mode](https://wearables.developer.meta.com/docs/develop/webapps/setup/)
- [ ] **Add the AR page:** Meta AI app > Menu > Device settings > Apps > Manage > scroll down > **Add a shortcut** > enter
  https://smorganmax.github.io/pool-coach/glasses-ar.html. Open it from the app grid on the glasses.
  Source: [How to add web apps on Meta Ray-Ban Display](https://www.meta.com/help/ai-glasses/1472020155098207/)
  Tip: a shortcut added *before* Developer Mode was verified may not get camera access; remove it and add it again after.
- [ ] **Grant the camera:** in the app press **Start camera**; accept the glasses' permission prompt. If you declined, check Permissions in the app menu.
  If no prompt appears at all, re-check the version, the connected account and Developer Mode (Meta calls this a NotFoundError case).

## B. Make it work without Developer Mode (Meta review)

Meta's docs don't use the word "whitelisting"; the equivalent is: verify the launch URL, pass review, then release the approved version to Production.
Source: [Submit and publish your web app](https://wearables.developer.meta.com/docs/develop/webapps/submit-and-publish/), [Manage projects](https://wearables.developer.meta.com/docs/develop/webapps/manage-projects/)

- [ ] Organization/developer verification complete (required to submit and to release).
- [ ] Create a project; **Product listing**: app name (max 50 chars), app icon **PNG exactly 1024x1024**, **privacy policy URL**, **terms of service URL**.
- [ ] **Configuration**: save the launch URL (e.g. https://smorganmax.github.io/pool-coach/glasses-ar.html), copy the **verification meta tag**, add it to the static <head> of that exact page, deploy, press **Verify app**. Changing the path later means re-verifying and a new version.
- [ ] **Capabilities**: turn on Camera. In the declarations, explain: camera runs only after you press Start camera, frames are processed on the device in the browser to find the table and balls, nothing is uploaded or stored, capture stops when you leave the screen. Answer the sensitive-use items (it does not identify people, record, or live-stream).
- [ ] **Versions** > Create new version > **Submit for review**. Watch for Approved or Issues to resolve.
- [ ] After approval, **assign the version to the Production release channel** (approval alone does not release it).

## Notes
- Phone and glasses don't share storage. Meta's glasses can scan an **install QR** (fb-viewapp://web_app_deep_link?appName=...&appUrl=...); a plain-URL QR is not recognized. The phone app's Send to glasses QR uses the install format.
- The display is 600x600 and see-through. The overlay is drawn on the camera picture, not pinned onto the real table.
- Desktop testing: Meta's Chrome extension "Meta Ray-Ban Display Simulator" previews the 600x600 additive display. Source: [Test](https://wearables.developer.meta.com/docs/develop/webapps/test/)
