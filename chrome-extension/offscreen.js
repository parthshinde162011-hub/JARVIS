(() => {
  const Recognition = self.SpeechRecognition || self.webkitSpeechRecognition;
  let recognition = null;
  let microphone = null;
  let enabled = false;
  let speaking = false;
  let phase = "wake";
  let commandTimer = null;
  let restartTimer = null;
  let voices = [];
  let voicePreference = "female";

  function report(status, error = "") {
    chrome.runtime.sendMessage({
      type: "JARVIS_BG_STATUS",
      enabled,
      status,
      error
    }).catch(() => {});
  }

  function log(who, text) {
    chrome.runtime.sendMessage({ type: "JARVIS_BG_LOG", who, text }).catch(() => {});
  }

  function chooseVoice() {
    const english = voices.filter(voice => /^en(-|_)/i.test(voice.lang));
    const match = english.find(voice => voicePreference === "female"
      ? /female|woman|zira|samantha|karen|victoria|aria|jenny/i.test(voice.name)
      : /male|man|david|daniel|guy|alex|fred/i.test(voice.name));
    return match || english[0] || voices[0] || null;
  }

  function speak(text, onDone = () => {}) {
    log("jarvis", text);
    if (!("speechSynthesis" in self)) {
      onDone();
      if (enabled) startRecognition();
      return;
    }
    speaking = true;
    try { recognition?.stop(); } catch (_) {}
    self.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "en-US";
    utterance.rate = 0.96;
    utterance.voice = chooseVoice();
    utterance.onend = utterance.onerror = () => {
      speaking = false;
      onDone();
      if (enabled) startRecognition();
    };
    self.speechSynthesis.speak(utterance);
  }

  function beep() {
    try {
      const context = new AudioContext();
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = "sine";
      oscillator.frequency.value = 880;
      gain.gain.setValueAtTime(0.0001, context.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.12, context.currentTime + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + 0.16);
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start();
      oscillator.stop(context.currentTime + 0.17);
      oscillator.onended = () => context.close();
    } catch (_) {}
  }

  function startCommandWindow() {
    phase = "command";
    clearTimeout(commandTimer);
    commandTimer = setTimeout(() => {
      phase = "wake";
      report("listening");
      log("jarvis", "Wake window ended. Say “Jarvis” when you need me.");
    }, 10000);
  }

  function onTranscript(transcript) {
    const heard = transcript.trim();
    if (!heard) return;
    if (phase === "wake") {
      const wake = heard.match(/\bjarvis\b[\s,.:;!?-]*(.*)$/i);
      if (!wake) return;
      beep();
      const command = wake[1].trim();
      if (command) {
        phase = "wake";
        clearTimeout(commandTimer);
        chrome.runtime.sendMessage({ type: "JARVIS_WAKE_COMMAND", command })
          .then(result => {
            if (result?.ok === false) speak(result.error || "That command could not be completed.");
          })
          .catch(() => speak("I could not complete that command."));
      } else {
        speak("Yes Parth, I am listening.", startCommandWindow);
      }
      return;
    }

    if (phase === "command") {
      clearTimeout(commandTimer);
      phase = "wake";
      chrome.runtime.sendMessage({ type: "JARVIS_WAKE_COMMAND", command: heard })
        .then(result => {
          if (result?.ok === false) speak(result.error || "That command could not be completed.");
        })
        .catch(() => speak("I could not complete that command."));
    }
  }

  async function start(voice = "female") {
    if (!Recognition) throw new Error("Speech recognition is not available in this Chrome version.");
    voicePreference = voice === "male" ? "male" : "female";
    if (enabled) {
      startRecognition();
      return { ok: true };
    }
    microphone = await navigator.mediaDevices.getUserMedia({ audio: true });
    recognition = new Recognition();
    recognition.lang = "en-US";
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;
    recognition.onresult = event => {
      for (let i = event.resultIndex; i < event.results.length; i++) {
        if (event.results[i].isFinal) onTranscript(event.results[i][0].transcript);
      }
    };
    recognition.onerror = event => {
      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        stop("Microphone permission was denied.");
      } else if (event.error === "audio-capture") {
        stop("The microphone is unavailable.");
      }
    };
    recognition.onend = () => {
      if (enabled && !speaking) {
        clearTimeout(restartTimer);
        restartTimer = setTimeout(startRecognition, 350);
      }
    };
    enabled = true;
    phase = "wake";
    report("listening");
    log("jarvis", "Background listening is on. Say “Jarvis” to wake me.");
    startRecognition();
    return { ok: true };
  }

  function startRecognition() {
    if (!enabled || speaking || !recognition) return;
    try {
      recognition.start();
      report("listening");
    } catch (_) {
      clearTimeout(restartTimer);
      restartTimer = setTimeout(() => {
        if (!enabled || speaking) return;
        try { recognition.start(); } catch (_) {}
      }, 500);
    }
  }

  function stop(error = "") {
    enabled = false;
    phase = "wake";
    clearTimeout(commandTimer);
    clearTimeout(restartTimer);
    try { recognition?.stop(); } catch (_) {}
    recognition = null;
    if ("speechSynthesis" in self) self.speechSynthesis.cancel();
    speaking = false;
    microphone?.getTracks().forEach(track => track.stop());
    microphone = null;
    report(error ? "error" : "off", error);
    log("jarvis", error || "Background listening stopped.");
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === "JARVIS_OFFSCREEN_START") {
      start(message.voice)
        .then(() => sendResponse({ ok: true }))
        .catch(error => {
          stop(error.message || "Could not access the microphone.");
          sendResponse({ ok: false, error: error.message || "Could not access the microphone." });
        });
      return true;
    }
    if (message?.type === "JARVIS_OFFSCREEN_STOP") {
      stop();
      sendResponse({ ok: true });
      return false;
    }
    if (message?.type === "JARVIS_BG_SPEAK") {
      if (message.tabId) chrome.tabs.update(message.tabId, { active: true }).catch(() => {});
      speak(message.text || "");
      sendResponse({ ok: true });
      return false;
    }
    if (message?.type === "JARVIS_BG_VOICE") {
      voicePreference = message.voice === "male" ? "male" : "female";
      sendResponse({ ok: true });
      return false;
    }
    return false;
  });

  if ("speechSynthesis" in self) {
    voices = self.speechSynthesis.getVoices();
    self.speechSynthesis.onvoiceschanged = () => { voices = self.speechSynthesis.getVoices(); };
  }
})();
