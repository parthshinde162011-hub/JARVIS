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

  function insertText(text) {
    const field = editableField();
    if (!field) return { ok: false, error: "Focus a visible text field or editor on the page first." };
    if (field instanceof HTMLTextAreaElement ||
        (field instanceof HTMLInputElement && ["text", "search", "url", "tel"].includes(field.type))) {
      const start = field.selectionStart ?? field.value.length;
      const end = field.selectionEnd ?? start;
      field.setRangeText(text, start, end, "end");
      field.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: text }));
      field.dispatchEvent(new Event("change", { bubbles: true }));
    } else if (field instanceof HTMLInputElement) {
      field.value += text;
      field.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: text }));
      field.dispatchEvent(new Event("change", { bubbles: true }));
    } else {
      const inserted = document.execCommand("insertText", false, text);
      if (!inserted) {
        const selection = window.getSelection();
        if (!selection?.rangeCount) return { ok: false, error: "The focused editor did not accept text insertion." };
        selection.deleteFromDocument();
        selection.getRangeAt(0).insertNode(document.createTextNode(text));
        selection.collapseToEnd();
        field.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: text }));
      }
    }
    return { ok: true, message: "Text inserted into the focused field. Nothing was submitted." };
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
      sendResponse(insertText(String(data.text || "")));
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
