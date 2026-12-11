(() => {
  if (window.__jarvisPageBridgeInstalled) return;
  window.__jarvisPageBridgeInstalled = true;

  const normalize = value => String(value || "").replace(/\s+/g, " ").trim().toLowerCase();
  const visible = element => {
    const rect = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    return rect.width > 0 && rect.height > 0 &&
      style.visibility !== "hidden" && style.display !== "none";
  };
  const labelOf = element => normalize(
    element.getAttribute("aria-label") ||
    element.innerText ||
    element.value ||
    element.getAttribute("title")
  );
  const editableField = () => {
    const element = document.activeElement;
    if (!element || !visible(element) || element.disabled || element.readOnly) return null;
    if (element.matches("input:not([type]), input[type=text], input[type=search], input[type=email], input[type=url], textarea")) return element;
    if (element.isContentEditable) return element;
    return null;
  };
  const clickTarget = label => {
    const wanted = normalize(label);
    const candidates = [...document.querySelectorAll(
      "button, a, [role=button], input[type=button], input[type=submit]"
    )].filter(element => visible(element) && labelOf(element));
    const exact = candidates.filter(element => labelOf(element) === wanted);
    const matches = exact.length ? exact : candidates.filter(element => labelOf(element).includes(wanted));
    return matches;
  };
  const forbiddenClick = label =>
    /\b(submit|purchase|buy|pay|delete|remove|send|post|transfer|checkout|confirm|place order)\b/i.test(label);

  function typeSlowly(text, expectedField, onComplete) {
    if (text.length > 2000) {
      onComplete({ ok: false, error: "For safety, JARVIS can type at most 2,000 characters per command." });
      return;
    }
    let index = 0;
    const typeNext = () => {
      const field = editableField();
      if (!field || field !== expectedField) {
        onComplete({ ok: false, error: "Typing stopped because the focused field changed." });
        return;
      }
      if (index >= text.length) {
        onComplete({ ok: true, message: "Typing complete. Nothing was submitted." });
        return;
      }
      const character = text[index++];
      if (field instanceof HTMLTextAreaElement ||
          (field instanceof HTMLInputElement && ["text", "search", "url", "tel"].includes(field.type))) {
        const start = field.selectionStart ?? field.value.length;
        const end = field.selectionEnd ?? start;
        field.setRangeText(character, start, end, "end");
        field.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: character }));
      } else if (field instanceof HTMLInputElement) {
        field.value += character;
        field.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: character }));
      } else if (!document.execCommand("insertText", false, character)) {
        onComplete({ ok: false, error: "The focused editor did not accept typing." });
        return;
      }
      setTimeout(typeNext, 18);
    };
    typeNext();
  }

  function showTypeConfirmation(text) {
    if (text.length > 2000) {
      return { ok: false, error: "For safety, JARVIS can type at most 2,000 characters per command." };
    }
    const field = editableField();
    if (!field) return { ok: false, error: "Focus a visible text field or editor on the page first." };
    const host = document.createElement("div");
    host.style.cssText = "all:initial;position:fixed;inset:auto 18px 18px auto;z-index:2147483647";
    const shadow = host.attachShadow({ mode: "closed" });
    const panel = document.createElement("section");
    panel.style.cssText = "font:14px system-ui,sans-serif;color:#eaf8ff;background:#081522;border:1px solid #36b9ff;border-radius:10px;padding:14px;width:min(340px,calc(100vw - 48px));box-shadow:0 10px 40px #0009";
    const title = document.createElement("strong");
    title.textContent = "JARVIS · Review typing";
    const preview = document.createElement("pre");
    preview.textContent = text.slice(0, 500) + (text.length > 500 ? "…" : "");
    preview.style.cssText = "white-space:pre-wrap;overflow-wrap:anywhere;max-height:120px;overflow:auto;background:#102438;padding:9px;border-radius:5px;font:12px/1.5 ui-monospace,monospace";
    const note = document.createElement("p");
    note.textContent = "Only the currently focused field will be changed. Nothing will be submitted.";
    note.style.cssText = "font-size:11px;color:#a8c4d6";
    const actions = document.createElement("div");
    actions.style.cssText = "display:flex;gap:8px;justify-content:flex-end";
    const button = (label, color) => {
      const element = document.createElement("button");
      element.type = "button";
      element.textContent = label;
      element.style.cssText = `border:1px solid ${color};border-radius:5px;padding:8px 12px;color:#fff;background:#102438;font:700 11px system-ui;cursor:pointer`;
      return element;
    };
    const confirm = button("Type text", "#36b9ff");
    const cancel = button("Cancel", "#71869a");
    actions.append(confirm, cancel);
    panel.append(title, preview, note, actions);
    shadow.append(panel);
    document.documentElement.append(host);
    cancel.addEventListener("click", () => host.remove(), { once: true });
    confirm.addEventListener("click", () => {
      title.textContent = "JARVIS · Typing...";
      preview.textContent = "";
      note.textContent = "Typing into the focused field. Nothing will be submitted.";
      actions.remove();
      typeSlowly(text, field, result => {
        note.textContent = result.message || result.error;
        setTimeout(() => host.remove(), 1500);
        chrome.runtime.sendMessage({
          type: "JARVIS_PAGE_ACTION_RESULT",
          message: result.message || result.error
        }).catch(() => {});
      });
    }, { once: true });
    return { ok: true, message: "Review prompt shown on the page; nothing is typed until you confirm." };
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type !== "JARVIS_PAGE_ACTION") return false;
    const data = message.data || {};

    if (message.action === "scroll") {
      window.scrollBy({ top: data.direction === "up" ? -560 : 560, behavior: "smooth" });
      sendResponse({ ok: true, message: `Scrolled ${data.direction}.` });
      return false;
    }

    if (message.action === "previewType") {
      const field = editableField();
      sendResponse(field
        ? { ok: true, message: `Ready to type into the focused ${field.tagName.toLowerCase()} field. It will not be submitted.` }
        : { ok: false, error: "Focus a visible text field or editor on the page first." });
      return false;
    }

    if (message.action === "type") {
      const field = editableField();
      if (!field) {
        sendResponse({ ok: false, error: "Focus a visible text field or editor on the page first." });
        return false;
      }
      typeSlowly(String(data.text || ""), field, sendResponse);
      return true;
    }

    if (message.action === "confirmType") {
      sendResponse(showTypeConfirmation(String(data.text || "")));
      return false;
    }

    if (message.action === "previewClick" || message.action === "click") {
      const label = String(data.label || "").trim();
      if (!label) {
        sendResponse({ ok: false, error: "Say the visible button or link text to target." });
        return false;
      }
      if (forbiddenClick(label)) {
        sendResponse({ ok: false, error: "For safety, JARVIS will not activate submit, purchase, delete, send, or similar actions." });
        return false;
      }
      const matches = clickTarget(label);
      if (!matches.length) {
        sendResponse({ ok: false, error: `No visible button or link matched “${label}”.` });
        return false;
      }
      if (matches.some(element => forbiddenClick(labelOf(element)))) {
        sendResponse({ ok: false, error: "For safety, JARVIS will not activate submit, purchase, delete, send, confirm, or similar actions." });
        return false;
      }
      if (matches.length > 1) {
        sendResponse({ ok: false, error: `Found ${matches.length} matches. Use a more specific label.` });
        return false;
      }
      if (message.action === "previewClick") {
        sendResponse({ ok: true, message: `Ready to click the visible “${label}” control.` });
      } else {
        matches[0].click();
        sendResponse({ ok: true, message: `Clicked “${label}”.` });
      }
      return false;
    }

    sendResponse({ ok: false, error: "Unsupported page action." });
    return false;
  });
})();
