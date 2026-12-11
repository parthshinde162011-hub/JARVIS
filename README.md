# JARVIS BY PARTH

## Chrome extension

1. Open `chrome://extensions` in Chrome and enable **Developer mode**.
2. Select **Load unpacked** and choose the `chrome-extension/` folder.
3. Open the extension popup and select **Enable Background Mode**.
4. Review the browser's site-access and microphone permission prompts.
5. Say “Jarvis” to wake the assistant, then speak a command. Select **Turn Off** to stop microphone capture and revoke optional site access.

Background listening is opt-in. The extension uses an offscreen document because a Manifest V3 service worker cannot keep a microphone session open. An **ON** badge and microphone indicator show while listening. The optional Chrome-startup setting is off by default and may fail if Chrome requires a fresh microphone gesture or permission.

Background voice actions support navigation, Google search, answers, safe arithmetic, and typing into the currently focused eligible field. Typing does not submit forms. The extension does not auto-click controls. Chrome internal pages, the Web Store, and other browser-restricted pages do not permit script injection.

## Website

Open the deployed `index.html` over HTTPS, grant microphone access, and select **Enable Always Listening (Background)**. This keeps recognition active in that page while the browser allows it; it is not a persistent background service. Keep the page open, and use **Stop** to disable recognition. Browsers may suspend background tabs, and mobile browsers commonly stop background microphone access.

Speech recognition is browser-provided and may send audio to the browser vendor's recognition service. JARVIS does not store raw microphone audio. Third-party answer and translation APIs receive the query text needed to answer it.