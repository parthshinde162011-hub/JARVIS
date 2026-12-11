async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) throw new Error("No active browser tab is available.");
  return tab;
}

async function sendPageAction(action, data, requestedTabId) {
  if (!["previewType", "type", "previewClick", "click", "scroll"].includes(action)) {
    throw new Error("That page action is not supported.");
  }

  const tab = requestedTabId
    ? await chrome.tabs.get(requestedTabId)
    : await getActiveTab();
  if (!tab?.id) throw new Error("The selected tab is no longer available.");

  await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    files: ["content.js"]
  });

  const result = await chrome.tabs.sendMessage(tab.id, {
    type: "JARVIS_PAGE_ACTION",
    action,
    data
  });
  return { ...result, tabId: tab.id };
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === "JARVIS_OPEN_URL") {
    (async () => {
      const url = new URL(message.url);
      if (!["https:", "http:"].includes(url.protocol)) {
        throw new Error("Only web links can be opened.");
      }
      const tab = await chrome.tabs.create({ url: url.href });
      return { ok: true, tabId: tab.id };
    })().then(sendResponse).catch(error => {
      sendResponse({ ok: false, error: error.message || "Could not open that page." });
    });
    return true;
  }

  if (message?.type === "JARVIS_PAGE_ACTION") {
    sendPageAction(message.action, message.data || {}, message.tabId)
      .then(sendResponse)
      .catch(error => sendResponse({
        ok: false,
        error: error.message || "This page does not allow the requested action."
      }));
    return true;
  }

  return false;
});
