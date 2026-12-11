const OFFSCREEN_PATH = "offscreen.html";
const OFFSCREEN_URL = chrome.runtime.getURL(OFFSCREEN_PATH);

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) throw new Error("No active browser tab is available.");
  return tab;
}

async function ensureOffscreenDocument() {
  const contexts = await chrome.runtime.getContexts({
    contextTypes: ["OFFSCREEN_DOCUMENT"],
    documentUrls: [OFFSCREEN_URL]
  });
  if (contexts.length) return;
  await chrome.offscreen.createDocument({
    url: OFFSCREEN_PATH,
    reasons: ["USER_MEDIA"],
    justification: "Keep an explicitly enabled microphone session available for the voice wake word."
  });
}

async function setBadge(enabled) {
  await chrome.action.setBadgeBackgroundColor({ color: enabled ? "#20c982" : "#526579" });
  await chrome.action.setBadgeText({ text: enabled ? "ON" : "" });
}

async function setBackgroundState(enabled, status, error = "") {
  await chrome.storage.local.set({
    backgroundMode: enabled,
    backgroundStatus: status,
    backgroundError: error
  });
  await setBadge(enabled);
}

async function handleBackgroundCommand(raw) {
  const command = String(raw || "").toLowerCase().replace(/[!?;:,]/g, " ").replace(/\s+/g, " ").trim();
  if (!command) return;

  if (/^(?:open|go to)\s+/.test(command)) {
    const target = command.replace(/^(?:open|go to)\s+/, "").trim();
    const known = {
      "ambulance page": "https://argus-gps.onrender.com",
      "argus page": "https://argus-gps.onrender.com",
      ambulance: "https://argus-gps.onrender.com",
      argus: "https://argus-gps.onrender.com",
      youtube: "https://youtube.com",
      google: "https://google.com",
      instagram: "https://instagram.com",
      whatsapp: "https://web.whatsapp.com",
      gmail: "https://mail.google.com",
      chatgpt: "https://chatgpt.com",
      netflix: "https://netflix.com",
      spotify: "https://spotify.com",
      wikipedia: "https://wikipedia.org",
      amazon: "https://amazon.com",
      facebook: "https://facebook.com",
      flipkart: "https://flipkart.com"
    };
    const url = known[target] || (/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(target)
      ? `https://${target}.com`
      : `https://www.google.com/search?q=${encodeURIComponent(target)}`);
    const tab = await chrome.tabs.create({ url });
    await chrome.runtime.sendMessage({
      type: "JARVIS_BG_SPEAK",
      text: `Opening ${target}, Parth.`,
      tabId: tab.id
    });
    return;
  }

  if (command.startsWith("search ")) {
    const query = command.slice(7).trim();
    const tab = await chrome.tabs.create({ url: `https://www.google.com/search?q=${encodeURIComponent(query)}` });
    await chrome.runtime.sendMessage({ type: "JARVIS_BG_SPEAK", text: `Searching for ${query}, Parth.`, tabId: tab.id });
    return;
  }

  if (command.startsWith("play ")) {
    const song = command.slice(5).trim();
    const tab = await chrome.tabs.create({ url: `https://music.youtube.com/search?q=${encodeURIComponent(song)}` });
    await chrome.runtime.sendMessage({ type: "JARVIS_BG_SPEAK", text: `Playing ${song} on YouTube Music, Parth.`, tabId: tab.id });
    return;
  }

  if (/^(?:fill form|fill the form)$/.test(command)) {
    await chrome.runtime.sendMessage({
      type: "JARVIS_BG_SPEAK",
      text: "For safety, I will not automatically fill entire forms. Focus a single field and confirm a specific text insertion."
    });
    return;
  }

  if (/^(?:click|clear)(?:\s|$)/.test(command)) {
    await chrome.runtime.sendMessage({
      type: "JARVIS_BG_SPEAK",
      text: "That page action needs popup review. Use the extension popup to review and confirm a specific action."
    });
    return;
  }

  const typeMatch = String(raw || "").trim().match(/^type\s+([\s\S]+)$/i);
  if (typeMatch) {
    const tab = await getActiveTab();
    let text = typeMatch[1]
      .replace(/\s+and search$/i, "")
      .replace(/\s+in\s+(?:the\s+)?(?:search box|search|comment)$/i, "")
      .trim();
    if (/^code for two sum$/i.test(text.trim())) {
      text = "def two_sum(nums, target):\n    seen = {}\n    for i, value in enumerate(nums):\n        complement = target - value\n        if complement in seen:\n            return [seen[complement], i]\n        seen[value] = i\n    return []";
    }
    const result = await sendPageAction("confirmType", { text }, tab.id);
    await chrome.runtime.sendMessage({
      type: "JARVIS_BG_SPEAK",
      text: result.ok
        ? "Review the typing confirmation shown on the page. I will not submit it."
        : result.error,
      tabId: result.ok ? undefined : tab.id
    });
    return;
  }

  const calculation = command.match(/^calculate\s+([\d\s()+\-*/%.]+)$/);
  if (calculation) {
    try {
      const result = calculateExpression(calculation[1]);
      await chrome.runtime.sendMessage({ type: "JARVIS_BG_SPEAK", text: `${result}, Parth.` });
    } catch (error) {
      await chrome.runtime.sendMessage({ type: "JARVIS_BG_SPEAK", text: error.message });
    }
    return;
  }

  const translation = command.match(/^translate\s+(.+?)\s+to\s+(marathi|hindi|english)$/);
  if (translation) {
    const language = { marathi: "mr", hindi: "hi", english: "en" }[translation[2]];
    try {
      const response = await fetch(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(translation[1])}&langpair=en%7C${language}`);
      const data = await response.json();
      const translated = data.responseData?.translatedText;
      if (!response.ok || !translated || data.responseStatus >= 400) throw new Error("Translation was unavailable.");
      await chrome.runtime.sendMessage({ type: "JARVIS_BG_SPEAK", text: `${translation[2]}: ${translated}` });
    } catch (error) {
      await chrome.runtime.sendMessage({ type: "JARVIS_BG_SPEAK", text: error.message || "Translation failed." });
    }
    return;
  }

  const weather = command.match(/^weather(?: in)?\s+(.+)$/);
  if (weather) {
    try {
      const response = await fetch(`https://wttr.in/${encodeURIComponent(weather[1])}?format=j1`);
      if (!response.ok) throw new Error("Weather service is unavailable.");
      const data = await response.json();
      const current = data.current_condition?.[0];
      if (!current) throw new Error("No weather result was returned.");
      await chrome.runtime.sendMessage({
        type: "JARVIS_BG_SPEAK",
        text: `Weather in ${weather[1]}: ${current.weatherDesc?.[0]?.value || "conditions unavailable"}, ${current.temp_C} degrees Celsius.`
      });
    } catch (error) {
      await chrome.runtime.sendMessage({ type: "JARVIS_BG_SPEAK", text: error.message || "Weather lookup failed." });
    }
    return;
  }

  if (/^(?:joke|tell me a joke)$/.test(command)) {
    const jokes = [
      "Why do programmers prefer dark mode? Because light attracts bugs.",
      "Why did the computer go to the doctor? It had a virus.",
      "What is a computer’s favorite snack? Microchips."
    ];
    await chrome.runtime.sendMessage({ type: "JARVIS_BG_SPEAK", text: jokes[Math.floor(Math.random() * jokes.length)] });
    return;
  }

  if (/^(?:motivate me|quote|inspire me)$/.test(command)) {
    const quotes = [
      "Great things are done by a series of small things brought together. Keep going, Parth.",
      "The secret of getting ahead is getting started. You have got this, Parth.",
      "Small progress is still progress. Keep moving forward."
    ];
    await chrome.runtime.sendMessage({ type: "JARVIS_BG_SPEAK", text: quotes[Math.floor(Math.random() * quotes.length)] });
    return;
  }

  const question = command.match(/^(?:answer|what is|who is)\s+(.+)$/);
  if (question) {
    const query = question[1];
    let responseText = "";
    let sourceUrl = "";
    try {
      const title = query.replace(/\s+/g, "_");
      const response = await fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`);
      if (response.ok) {
        const data = await response.json();
        responseText = data.extract || "";
        sourceUrl = data.content_urls?.desktop?.page || "";
      }
    } catch (_) {}
    if (!responseText) {
      try {
        const response = await fetch(`https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1`);
        if (response.ok) {
          const data = await response.json();
          responseText = data.AbstractText || "";
          sourceUrl = data.AbstractURL || "";
        }
      } catch (_) {}
    }
    if (!responseText) {
      await chrome.tabs.create({ url: `https://www.google.com/search?q=${encodeURIComponent(query)}` });
      responseText = `I searched for you. Google results are open for ${query}.`;
    }
    await chrome.runtime.sendMessage({
      type: "JARVIS_BG_SPEAK",
      text: responseText.slice(0, 1600),
      sourceUrl
    });
    return;
  }

  await chrome.tabs.create({ url: `https://www.google.com/search?q=${encodeURIComponent(raw)}` });
  await chrome.runtime.sendMessage({
    type: "JARVIS_BG_SPEAK",
    text: `Let me search for you: ${raw}.`
  });
}

function calculateExpression(source) {
  if (source.length > 100) throw new Error("Expression is too long.");
  const tokens = source.match(/\d+(?:\.\d+)?|[()+\-*/%]/g) || [];
  if (tokens.join("") !== source.replace(/\s+/g, "")) throw new Error("Use numbers and basic arithmetic operators.");
  let position = 0;
  const primary = () => {
    const token = tokens[position++];
    if (token === "+" || token === "-") {
      const value = primary();
      return token === "-" ? -value : value;
    }
    if (token === "(") {
      const value = expression();
      if (tokens[position++] !== ")") throw new Error("Check the parentheses.");
      return value;
    }
    if (token === undefined || !/^\d/.test(token)) throw new Error("Invalid calculation.");
    return Number(token);
  };
  const term = () => {
    let value = primary();
    while (["*", "/", "%"].includes(tokens[position])) {
      const operator = tokens[position++];
      const right = primary();
      if ((operator === "/" || operator === "%") && right === 0) throw new Error("Division by zero.");
      value = operator === "*" ? value * right : operator === "/" ? value / right : value % right;
    }
    return value;
  };
  const expression = () => {
    let value = term();
    while (tokens[position] === "+" || tokens[position] === "-") {
      const operator = tokens[position++];
      const right = term();
      value = operator === "+" ? value + right : value - right;
    }
    return value;
  };
  const result = expression();
  if (position !== tokens.length || !Number.isFinite(result)) throw new Error("Invalid calculation.");
  return Number(result.toPrecision(12));
}

async function sendPageAction(action, data, requestedTabId) {
  if (!["previewType", "type", "confirmType", "previewClick", "click", "scroll"].includes(action)) {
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
  if (message?.type === "JARVIS_BACKGROUND_START") {
    (async () => {
      await ensureOffscreenDocument();
      const { voice = "female" } = await chrome.storage.local.get("voice");
      const result = await chrome.runtime.sendMessage({ type: "JARVIS_OFFSCREEN_START", voice });
      if (!result?.ok) throw new Error(result?.error || "Could not start the microphone session.");
      return { ok: true };
    })().then(sendResponse).catch(async error => {
      try { await chrome.offscreen.closeDocument(); } catch (_) {}
      try { await chrome.permissions.remove({ origins: ["http://*/*", "https://*/*"] }); } catch (_) {}
      await setBackgroundState(false, "error", error.message || "Could not enable background listening.");
      sendResponse({ ok: false, error: error.message || "Could not enable background listening." });
    });
    return true;
  }

  if (message?.type === "JARVIS_BACKGROUND_STOP") {
    (async () => {
      const contexts = await chrome.runtime.getContexts({
        contextTypes: ["OFFSCREEN_DOCUMENT"],
        documentUrls: [OFFSCREEN_URL]
      });
      if (contexts.length) {
        await chrome.runtime.sendMessage({ type: "JARVIS_OFFSCREEN_STOP" });
        await chrome.offscreen.closeDocument();
      }
      await chrome.storage.local.set({ startOnStartup: false });
      await setBackgroundState(false, "off");
      await chrome.permissions.remove({ origins: ["http://*/*", "https://*/*"] });
      return { ok: true };
    })().then(sendResponse).catch(error => {
      sendResponse({ ok: false, error: error.message || "Could not stop background listening." });
    });
    return true;
  }

  if (message?.type === "JARVIS_BACKGROUND_STATUS") {
    chrome.storage.local.get(["backgroundMode", "backgroundStatus", "backgroundError"])
      .then(sendResponse)
      .catch(error => sendResponse({ backgroundMode: false, backgroundError: error.message }));
    return true;
  }

  if (message?.type === "JARVIS_BG_STATUS") {
    setBackgroundState(Boolean(message.enabled), message.status || "off", message.error || "");
    sendResponse({ ok: true });
    return false;
  }

  if (message?.type === "JARVIS_BG_LOG") {
    if (message.who !== "jarvis") {
      sendResponse({ ok: true });
      return false;
    }
    chrome.storage.session.get("backgroundLog").then(({ backgroundLog = [] }) => {
      const next = [...backgroundLog, {
        who: "jarvis",
        text: String(message.text || "").slice(0, 2000)
      }].slice(-30);
      return chrome.storage.session.set({ backgroundLog: next });
    }).then(() => sendResponse({ ok: true }))
      .catch(error => sendResponse({ ok: false, error: error.message }));
    return true;
  }

  if (message?.type === "JARVIS_WAKE_COMMAND") {
    handleBackgroundCommand(message.command)
      .then(() => sendResponse({ ok: true }))
      .catch(error => sendResponse({ ok: false, error: error.message || "Could not run that command." }));
    return true;
  }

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

chrome.runtime.onStartup.addListener(() => {
  chrome.storage.local.get(["backgroundMode", "startOnStartup"]).then(async settings => {
    if (!settings.backgroundMode || !settings.startOnStartup) return;
    await ensureOffscreenDocument();
    const { voice = "female" } = await chrome.storage.local.get("voice");
    const result = await chrome.runtime.sendMessage({ type: "JARVIS_OFFSCREEN_START", voice });
    if (!result?.ok) throw new Error(result?.error || "Microphone did not start.");
  }).catch(async error => {
    await chrome.storage.local.set({ startOnStartup: false });
    await setBackgroundState(false, "error", error.message || "Startup listening failed.");
  });
});
