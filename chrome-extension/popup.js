(() => {
  const $ = id => document.getElementById(id);
  const chat = $("chat");
  const status = $("status");
  const hint = $("hint");
  const hero = $("hero");
  const voiceSelect = $("voice");
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  const destinations = {
    youtube: "https://youtube.com",
    instagram: "https://instagram.com",
    google: "https://google.com",
    whatsapp: "https://web.whatsapp.com",
    gmail: "https://mail.google.com",
    chatgpt: "https://chatgpt.com",
    netflix: "https://netflix.com",
    spotify: "https://spotify.com",
    wikipedia: "https://wikipedia.org",
    amazon: "https://amazon.com"
  };
  let recognition = null;
  let listening = false;
  let speaking = false;
  let wakeArmed = false;
  let pendingAction = null;
  let voices = [];
  let typeTimer = 0;

  function setStatus(state, message) {
    status.dataset.state = state;
    status.textContent = message || state;
    hero.classList.toggle("listening", state === "listening");
  }

  function addMessage(who, text, source) {
    const item = document.createElement("div");
    item.className = `message ${who}`;
    const label = document.createElement("span");
    label.className = "label";
    label.textContent = who === "user" ? "You" : "JARVIS";
    const bubble = document.createElement("div");
    bubble.className = "bubble";
    item.append(label, bubble);
    chat.appendChild(item);

    if (who === "jarvis") {
      const currentTimer = ++typeTimer;
      let index = 0;
      const type = () => {
        if (currentTimer !== typeTimer) return;
        index = Math.min(index + 3, text.length);
        bubble.textContent = text.slice(0, index);
        chat.scrollTop = chat.scrollHeight;
        if (index < text.length) setTimeout(type, 8);
      };
      type();
    } else {
      bubble.textContent = text;
    }

    if (source?.url) {
      const link = document.createElement("a");
      link.className = "source";
      link.href = source.url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = `Source: ${source.label}`;
      item.appendChild(link);
    }
    chat.scrollTop = chat.scrollHeight;
  }

  function say(text, source) {
    addMessage("jarvis", text, source);
    if (!("speechSynthesis" in window)) {
      setStatus(listening ? "listening" : "standby", listening ? "Listening..." : "Standby");
      return;
    }
    window.speechSynthesis.cancel();
    speaking = true;
    setStatus("speaking", "Speaking...");
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "en-US";
    utterance.rate = 0.96;
    utterance.voice = chooseVoice();
    utterance.onstart = () => {
      if (listening) {
        try { recognition?.stop(); } catch (_) {}
      }
    };
    utterance.onend = utterance.onerror = () => {
      speaking = false;
      if (listening) {
        try {
          recognition?.start();
          setStatus("listening", "Listening...");
        } catch (_) {
          setStatus("standby", "Standby");
          hint.textContent = "Could not resume listening. Press Start Listening to try again.";
        }
      } else {
        setStatus("standby", "Standby");
      }
    };
    window.speechSynthesis.speak(utterance);
  }

  function chooseVoice() {
    const english = voices.filter(voice => /^en(-|_)/i.test(voice.lang));
    const selected = voiceSelect.value;
    const match = english.find(voice => selected === "female"
      ? /female|woman|zira|samantha|karen|victoria|aria|jenny/i.test(voice.name)
      : /male|man|david|daniel|guy|alex|fred/i.test(voice.name));
    return match || english[0] || voices[0] || null;
  }

  function normalize(text) {
    return text.toLowerCase().replace(/[!?;:,]/g, " ").replace(/\s+/g, " ").trim();
  }

  function calculate(source) {
    if (source.length > 100) throw new Error("That calculation is too long.");
    const tokens = source.match(/\d+(?:\.\d+)?|[()+\-*/%]/g) || [];
    if (tokens.join("") !== source.replace(/\s+/g, "")) {
      throw new Error("Use numbers, parentheses, and +, -, *, /, or %.");
    }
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
      if (token === undefined || !/^\d/.test(token)) throw new Error("I could not read that calculation.");
      return Number(token);
    };
    const term = () => {
      let value = primary();
      while (["*", "/", "%"].includes(tokens[position])) {
        const operator = tokens[position++];
        const right = primary();
        if ((operator === "/" || operator === "%") && right === 0) throw new Error("Division by zero is not defined.");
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
    if (position !== tokens.length || !Number.isFinite(result)) throw new Error("That calculation is not valid.");
    return Number(result.toPrecision(12));
  }

  async function openUrl(url, description, quiet = false) {
    try {
      const result = await chrome.runtime.sendMessage({ type: "JARVIS_OPEN_URL", url });
      if (!result?.ok) throw new Error(result?.error || "Could not open that page.");
      if (!quiet) say(`Opening ${description}, Parth.`);
      return true;
    } catch (error) {
      if (!quiet) say(error.message || "Could not open that page.");
      return false;
    }
  }

  function googleSearch(query) {
    return openUrl(`https://www.google.com/search?q=${encodeURIComponent(query)}`, `Google results for ${query}`, true);
  }

  function duckAnswer(data) {
    if (data.AbstractText) return { text: data.AbstractText, url: data.AbstractURL };
    const findTopic = topics => {
      for (const topic of topics || []) {
        if (topic.Text) return { text: topic.Text, url: topic.FirstURL };
        const nested = findTopic(topic.Topics);
        if (nested) return nested;
      }
      return null;
    };
    return findTopic(data.RelatedTopics);
  }

  async function answerQuestion(question) {
    setStatus("thinking", "Thinking...");
    const title = question.trim().replace(/\s+/g, "_");
    try {
      const response = await fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`);
      if (response.ok) {
        const data = await response.json();
        if (data.extract) {
          say(data.extract.slice(0, 1800), {
            url: data.content_urls?.desktop?.page || `https://en.wikipedia.org/wiki/${encodeURIComponent(title)}`,
            label: "Wikipedia"
          });
          return;
        }
      }
    } catch (_) {}

    try {
      const response = await fetch(`https://api.duckduckgo.com/?q=${encodeURIComponent(question)}&format=json&no_html=1&skip_disambig=1`);
      if (response.ok) {
        const result = duckAnswer(await response.json());
        if (result?.text) {
          say(result.text.slice(0, 1800), {
            url: result.url || `https://duckduckgo.com/?q=${encodeURIComponent(question)}`,
            label: "DuckDuckGo"
          });
          return;
        }
      }
    } catch (_) {}

    const opened = await googleSearch(question);
    say(opened
      ? `I searched for you. Google results are open for: ${question}.`
      : `Let me search for you: ${question}. Allow this extension to open tabs and try again.`);
  }

  async function translate(text, language) {
    const codes = { marathi: "mr", hindi: "hi", english: "en" };
    setStatus("thinking", "Thinking...");
    try {
      const response = await fetch(
        `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=en%7C${codes[language]}`
      );
      if (!response.ok) throw new Error("Translation service unavailable.");
      const data = await response.json();
      const translated = data.responseData?.translatedText;
      if (!translated || data.responseStatus >= 400) throw new Error("No translation was returned.");
      say(`${language[0].toUpperCase()}${language.slice(1)}: ${translated}`, {
        url: "https://mymemory.translated.net/",
        label: "MyMemory"
      });
    } catch (error) {
      say(`${error.message || "Translation failed."} Please try again.`);
    }
  }

  async function requestPageAction(action, data, tabId) {
    return chrome.runtime.sendMessage({
      type: "JARVIS_PAGE_ACTION",
      action,
      data,
      tabId
    });
  }

  async function stagePageAction(action, data, label) {
    setStatus("thinking", "Checking active page...");
    try {
      const previewAction = action === "type" ? "previewType" : "previewClick";
      const preview = await requestPageAction(previewAction, data);
      if (!preview?.ok) throw new Error(preview?.error || "Could not inspect the active page.");
      pendingAction = { action, data, tabId: preview.tabId };
      $("confirmText").textContent = `${preview.message} ${label}`;
      $("confirmBox").hidden = false;
      setStatus(listening ? "listening" : "standby", listening ? "Listening..." : "Ready");
    } catch (error) {
      say(error.message || "Could not prepare that page action.");
    }
  }

  async function confirmPageAction() {
    if (!pendingAction) return;
    const current = pendingAction;
    pendingAction = null;
    $("confirmBox").hidden = true;
    try {
      const result = await requestPageAction(current.action, current.data, current.tabId);
      if (!result?.ok) throw new Error(result?.error || "The page action did not complete.");
      say(result.message);
    } catch (error) {
      say(error.message || "The page action could not be completed.");
    }
  }

  function showBackgroundStatus(data) {
    const active = Boolean(data.backgroundMode);
    $("backgroundStatus").textContent = active
      ? "Background Mode: ON — Say Jarvis to Wake Me · Click not needed now"
      : data.backgroundError
        ? `Background Mode: OFF — ${data.backgroundError}`
        : "Background Mode: OFF";
    $("backgroundStatus").style.color = active ? "#63efc0" : "#89a3b8";
    $("enableBackground").disabled = active;
    $("disableBackground").disabled = !active;
    if (active) {
      status.dataset.state = "listening";
      status.textContent = "Background listening";
    } else if (status.dataset.state === "listening") {
      setStatus("standby", "Standby");
    }
  }

  async function enableBackground() {
    $("enableBackground").disabled = true;
    $("backgroundStatus").textContent = "Requesting site permission…";
    try {
      const granted = await chrome.permissions.request({
        origins: ["http://*/*", "https://*/*"]
      });
      if (!granted) throw new Error("Site access was not granted.");
      const result = await chrome.runtime.sendMessage({ type: "JARVIS_BACKGROUND_START" });
      if (!result?.ok) throw new Error(result?.error || "Could not start background listening.");
      showBackgroundStatus({ backgroundMode: true });
      hint.textContent = "Microphone active. Say “Jarvis” to wake me; click Turn Off to stop.";
    } catch (error) {
      showBackgroundStatus({ backgroundError: error.message || "Enable failed." });
      hint.textContent = "Background mode did not start. Check microphone and site permissions.";
    }
  }

  async function disableBackground() {
    $("disableBackground").disabled = true;
    try {
      const result = await chrome.runtime.sendMessage({ type: "JARVIS_BACKGROUND_STOP" });
      if (!result?.ok) throw new Error(result?.error || "Could not stop background listening.");
      $("startupEnabled").checked = false;
      showBackgroundStatus({ backgroundMode: false });
      hint.textContent = "Background microphone stopped.";
    } catch (error) {
      hint.textContent = error.message || "Could not stop background listening.";
      $("disableBackground").disabled = false;
    }
  }

  async function runCommand(raw) {
    const command = normalize(raw);
    if (!command) return;

    if (/^(?:stop|bye|goodbye)$/.test(command)) {
      stopListening();
      say("Goodbye, Parth.");
      return;
    }
    if (/^(?:fill form|fill the form)$/.test(command)) {
      say("I will not auto-fill an entire page or submit forms. Focus one field, then use a specific type command and confirm it.");
      return;
    }
    if (/^scroll (?:down|up)$/.test(command)) {
      const direction = command.endsWith("up") ? "up" : "down";
      try {
        const result = await requestPageAction("scroll", { direction });
        say(result?.message || `Scrolled ${direction}.`);
      } catch (error) {
        say(error.message || "Could not scroll this page.");
      }
      return;
    }
    const click = command.match(/^click\s+(.+)$/);
    if (click) {
      await stagePageAction("click", { label: click[1] }, `Target: “${click[1]}”.`);
      return;
    }
    const type = raw.trim().match(/^type\s+(.+)$/i);
    if (type) {
      let text = type[1].replace(/\s+and search$/i, "").trim();
      text = text.replace(/\s+in\s+(?:the\s+)?(?:comment|search|input|text box|[\w.-]+\.(?:com|org|net|io))$/i, "").trim();
      if (/^code for two sum$/i.test(text)) {
        text = "function twoSum(nums, target) {\n  const seen = new Map();\n  for (let i = 0; i < nums.length; i++) {\n    const complement = target - nums[i];\n    if (seen.has(complement)) return [seen.get(complement), i];\n    seen.set(nums[i], i);\n  }\n  return [];\n}";
      }
      await stagePageAction("type", { text }, `Text to insert: “${text.slice(0, 140)}${text.length > 140 ? "…" : ""}”.`);
      return;
    }

    const time = command.match(/^(?:what is|what's)\s+(?:the\s+)?time$/);
    if (time) {
      say(`The time is ${new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}, Parth.`);
      return;
    }
    const calc = command.match(/^calculate\s+(.+)$/);
    if (calc) {
      try { say(`${calc[1]} equals ${calculate(calc[1])}, Parth.`); }
      catch (error) { say(error.message); }
      return;
    }
    const translation = command.match(/^translate\s+(.+?)\s+to\s+(marathi|hindi|english)$/);
    if (translation) {
      await translate(translation[1], translation[2]);
      return;
    }
    const search = command.match(/^search\s+(.+)$/);
    if (search) {
      await openUrl(`https://google.com/search?q=${encodeURIComponent(search[1])}`, `searching for ${search[1]}`);
      return;
    }
    const play = command.match(/^play\s+(.+)$/);
    if (play) {
      await openUrl(`https://music.youtube.com/search?q=${encodeURIComponent(play[1])}`, `playing ${play[1]} on YouTube Music`);
      return;
    }
    const question = command.match(/^(?:answer|what is|who is)\s+(.+)$/);
    if (question) {
      await answerQuestion(question[1]);
      return;
    }
    const opening = command.match(/^(?:open|go to)\s+(.+)$/);
    if (opening) {
      const target = opening[1].trim();
      if (/^(?:ambulance page|argus page|ambulance|argus)$/.test(target)) {
        await openUrl("https://argus-gps.onrender.com", "ambulance page");
        return;
      }
      const alias = destinations[target.replace(/\s+/g, "")];
      if (alias) {
        await openUrl(alias, target);
        return;
      }
      const domain = target.replace(/\s+/g, "-");
      if (/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(domain)) {
        const opened = await openUrl(`https://${domain}.com`, target, true);
        if (!opened) {
          await googleSearch(target);
          say(`I could not open ${target} directly, so I searched Google for it.`);
        } else {
          say(`Opening ${target}, Parth.`);
        }
        return;
      }
    }

    const opened = await googleSearch(raw.trim());
    say(opened
      ? `Let me search for you. Google results are open for: ${raw.trim()}.`
      : `Let me search for you: ${raw.trim()}. Allow this extension to open tabs and try again.`);
  }

  function handleTranscript(transcript) {
    const spoken = transcript.trim();
    if (!spoken) return;
    addMessage("user", spoken);
    const wake = spoken.match(/\bjarvis\b[\s,.:;!?-]*(.*)$/i);
    if (wake) {
      const command = wake[1].trim();
      if (command) {
        wakeArmed = false;
        runCommand(command);
      } else {
        wakeArmed = true;
        say("I am listening. What can I do for you, Parth?");
      }
    } else if (wakeArmed) {
      wakeArmed = false;
      runCommand(spoken);
    }
  }

  function startListening() {
    if (!Recognition) {
      hint.textContent = "Speech recognition is not available in this browser. Try Chrome over HTTPS.";
      return;
    }
    try {
      recognition.start();
      listening = true;
      setStatus("listening", "Listening...");
      hint.textContent = "Say “Jarvis” followed by a command.";
    } catch (_) {
      hint.textContent = "Could not start the microphone. Check its permission and try again.";
    }
  }

  function stopListening() {
    listening = false;
    wakeArmed = false;
    try { recognition?.stop(); } catch (_) {}
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    speaking = false;
    setStatus("standby", "Standby");
  }

  if ("speechSynthesis" in window) {
    voices = window.speechSynthesis.getVoices();
    window.speechSynthesis.onvoiceschanged = () => { voices = window.speechSynthesis.getVoices(); };
  }
  chrome.storage.local.get("voice", result => {
    if (result.voice) voiceSelect.value = result.voice;
  });
  chrome.storage.local.get("startOnStartup", result => {
    $("startupEnabled").checked = Boolean(result.startOnStartup);
  });
  voiceSelect.addEventListener("change", () => {
    chrome.storage.local.set({ voice: voiceSelect.value });
    chrome.runtime.sendMessage({ type: "JARVIS_BG_VOICE", voice: voiceSelect.value }).catch(() => {});
  });
  chrome.runtime.sendMessage({ type: "JARVIS_BACKGROUND_STATUS" }).then(showBackgroundStatus);
  chrome.storage.session.get("backgroundLog").then(({ backgroundLog = [] }) => {
    for (const item of backgroundLog) addMessage(item.who, item.text);
  });
  chrome.runtime.onMessage.addListener(message => {
    if (message?.type === "JARVIS_BG_LOG" && message.who === "jarvis") {
      addMessage("jarvis", String(message.text || ""));
    }
    if (message?.type === "JARVIS_BG_STATUS") {
      showBackgroundStatus({
        backgroundMode: message.enabled,
        backgroundError: message.error
      });
    }
  });

  if (Recognition) {
    recognition = new Recognition();
    recognition.lang = "en-US";
    recognition.continuous = true;
    recognition.interimResults = false;
    recognition.onresult = event => {
      for (let i = event.resultIndex; i < event.results.length; i++) {
        if (event.results[i].isFinal) handleTranscript(event.results[i][0].transcript);
      }
    };
    recognition.onerror = event => {
      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        listening = false;
        setStatus("standby", "Standby");
        hint.textContent = "Microphone permission was denied. Allow it in Chrome and try again.";
      }
    };
    recognition.onend = () => {
      if (listening && !speaking) {
        try { recognition.start(); } catch (_) {}
      } else if (!listening) {
        setStatus("standby", "Standby");
      }
    };
  } else {
    $("start").disabled = true;
    $("start").textContent = "Voice unavailable";
  }

  $("start").addEventListener("click", startListening);
  $("stop").addEventListener("click", stopListening);
  $("enableBackground").addEventListener("click", enableBackground);
  $("disableBackground").addEventListener("click", disableBackground);
  $("startupEnabled").addEventListener("change", async event => {
    const enabled = event.target.checked;
    const state = await chrome.runtime.sendMessage({ type: "JARVIS_BACKGROUND_STATUS" });
    if (enabled && !state?.backgroundMode) {
      event.target.checked = false;
      hint.textContent = "Enable Background Mode first, then choose startup listening.";
      return;
    }
    await chrome.storage.local.set({ startOnStartup: enabled });
  });
  $("clear").addEventListener("click", () => {
    typeTimer++;
    chat.replaceChildren();
    $("confirmBox").hidden = true;
    pendingAction = null;
    chrome.storage.session.set({ backgroundLog: [] });
  });
  $("confirm").addEventListener("click", confirmPageAction);
  $("cancel").addEventListener("click", () => {
    pendingAction = null;
    $("confirmBox").hidden = true;
    hint.textContent = "Page action cancelled.";
  });
  $("composer").addEventListener("submit", event => {
    event.preventDefault();
    const input = $("command");
    const value = input.value.trim();
    if (!value) return;
    input.value = "";
    addMessage("user", value);
    runCommand(value.replace(/^jarvis[\s,:-]*/i, "") || value);
  });
})();
