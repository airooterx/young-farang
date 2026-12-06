import { marked } from "./vendor/marked.esm.js";

class ChatDisplayError extends Error {}

const launcher = document.querySelector("#chat-launcher");
const panel = document.querySelector("#misslapa-chat");
const closeButton = document.querySelector("#chat-close");
const minimizeButton = document.querySelector("#chat-minimize");
const newButton = document.querySelector("#chat-new");
const drawerNewButton = document.querySelector("#chat-drawer-new");
const drawerToggle = document.querySelector("#chat-menu-toggle");
const drawerClose = document.querySelector("#chat-drawer-close");
const drawer = document.querySelector("#chat-drawer");
const drawerBackdrop = document.querySelector("#chat-drawer-backdrop");
const messagesElement = document.querySelector("#chat-messages");
const suggestions = document.querySelector("#chat-suggestions");
const form = document.querySelector("#chat-form");
const input = document.querySelector("#chat-input");
const sendButton = document.querySelector("#chat-send");
const toolButtons = [...document.querySelectorAll("[data-chat-mode]")];
const inputHint = document.querySelector("#chat-input-hint");

if (launcher && panel && messagesElement && form && input && sendButton) {
  const history = [];
  let mode = "chat";
  let busy = false;
  const sanitizer = window.DOMPurify;
  const highlighter = window.hljs;

  if (!sanitizer || !highlighter) {
    console.error("Miss Lapa AI chat rendering libraries did not load.");
  }

  function safeLink(destination) {
    try {
      const url = new URL(destination, window.location.href);
      return ["http:", "https:"].includes(url.protocol) ? url.href : null;
    } catch {
      return null;
    }
  }

  function renderMarkdown(container, markdown) {
    if (!sanitizer || !highlighter) {
      container.textContent = markdown;
      return;
    }

    const parsed = marked.parse(markdown, { gfm: true, breaks: false });
    container.innerHTML = sanitizer.sanitize(parsed, {
      USE_PROFILES: { html: true },
      FORBID_TAGS: ["audio", "iframe", "img", "style", "video"],
      FORBID_ATTR: ["style"],
    });
    container.dir = "auto";

    container.querySelectorAll("a[href]").forEach((link) => {
      const href = safeLink(link.href);
      if (!href) {
        link.replaceWith(document.createTextNode(link.textContent || ""));
        return;
      }
      link.href = href;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
    });

    container.querySelectorAll("table").forEach((table) => {
      const wrapper = document.createElement("div");
      wrapper.className = "chat-table-scroll";
      table.before(wrapper);
      wrapper.append(table);
    });

    container.querySelectorAll("pre").forEach((pre) => {
      const code = pre.querySelector("code");
      if (!code) return;

      const languageClass = [...code.classList].find((className) => className.startsWith("language-"));
      const language = languageClass?.slice("language-".length) || "";
      if (language && highlighter.getLanguage(language)) {
        highlighter.highlightElement(code);
      } else {
        const unknownLanguages = [...code.classList].filter((className) => className.startsWith("language-"));
        if (unknownLanguages.length) code.classList.remove(...unknownLanguages);
        highlighter.highlightElement(code);
      }

      const block = document.createElement("div");
      block.className = "chat-code-block";
      const toolbar = document.createElement("div");
      toolbar.className = "chat-code-toolbar";
      const label = document.createElement("span");
      label.textContent = language && highlighter.getLanguage(language) ? language : "Code";
      const copy = document.createElement("button");
      copy.className = "chat-code-copy";
      copy.type = "button";
      copy.textContent = "Copy code";
      copy.addEventListener("click", async () => {
        try {
          await navigator.clipboard.writeText(code.textContent || "");
          copy.textContent = "Copied";
          window.setTimeout(() => { copy.textContent = "Copy code"; }, 1600);
        } catch {
          copy.textContent = "Copy unavailable";
        }
      });
      toolbar.append(label, copy);
      pre.before(block);
      block.append(toolbar, pre);
    });
  }

  function addWelcome() {
    const message = document.createElement("article");
    message.className = "chat-message chat-message--assistant";
    const avatar = document.createElement("span");
    avatar.className = "chat-avatar";
    avatar.setAttribute("aria-hidden", "true");
    avatar.textContent = "ML";
    const wrap = document.createElement("div");
    wrap.className = "chat-bubble-wrap";
    const bubble = document.createElement("div");
    bubble.className = "chat-bubble";
    bubble.dir = "auto";
    renderMarkdown(bubble, "Hi, I’m **Miss Lapa AI**. Ask me a question, get help with writing or code, or use the tools below to search the web and summarize a public webpage.");
    wrap.append(bubble);
    message.append(avatar, wrap);
    messagesElement.append(message);
  }

  function addMessage(role, text = "") {
    const message = document.createElement("article");
    message.className = `chat-message chat-message--${role}`;
    if (role === "assistant") {
      const avatar = document.createElement("span");
      avatar.className = "chat-avatar";
      avatar.setAttribute("aria-hidden", "true");
      avatar.textContent = "ML";
      message.append(avatar);
    }

    const wrap = document.createElement("div");
    wrap.className = "chat-bubble-wrap";
    const bubble = document.createElement("div");
    bubble.className = "chat-bubble";
    bubble.dir = "auto";
    if (text) renderMarkdown(bubble, text);
    wrap.append(bubble);
    message.append(wrap);
    messagesElement.append(message);
    scrollToLatest();
    return { message, bubble, wrap };
  }

  function addCopyButton(wrap, text) {
    const copy = document.createElement("button");
    copy.className = "chat-copy";
    copy.type = "button";
    copy.textContent = "Copy response";
    copy.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(text);
        copy.textContent = "Copied";
        window.setTimeout(() => { copy.textContent = "Copy response"; }, 1600);
      } catch {
        copy.textContent = "Copy unavailable";
      }
    });
    wrap.append(copy);
  }

  function scrollToLatest() {
    messagesElement.scrollTop = messagesElement.scrollHeight;
  }

  function setPanelOpen(open) {
    panel.hidden = !open;
    launcher.setAttribute("aria-expanded", String(open));
    document.body.classList.toggle("chat-open", open);
    if (open) {
      updateMobileViewport();
      input.focus();
    } else {
      setDrawerOpen(false);
      launcher.focus();
    }
  }

  function setDrawerOpen(open) {
    if (!drawer || !drawerBackdrop || !drawerToggle) return;
    drawer.hidden = !open;
    drawerBackdrop.hidden = !open;
    drawerToggle.setAttribute("aria-expanded", String(open));
    drawerToggle.setAttribute("aria-label", open ? "Close conversation menu" : "Open conversation menu");
    if (open) drawerNewButton?.focus();
    else drawerToggle.focus();
  }

  function updateMobileViewport() {
    if (!window.matchMedia("(max-width: 560px)").matches) return;
    const viewport = window.visualViewport;
    panel.style.setProperty("--chat-visual-height", `${viewport?.height || window.innerHeight}px`);
    panel.style.setProperty("--chat-visual-offset", `${viewport?.offsetTop || 0}px`);
  }

  function setMode(nextMode) {
    mode = nextMode;
    for (const button of toolButtons) {
      const selected = button.dataset.chatMode === mode;
      button.classList.toggle("is-selected", selected);
      button.setAttribute("aria-pressed", String(selected));
    }
    if (mode === "search") {
      input.placeholder = "What would you like to search for?";
      inputHint.textContent = "Searches current public web results";
    } else if (mode === "fetch") {
      input.placeholder = "Paste a public webpage URL to summarize";
      inputHint.textContent = "Only public HTTP or HTTPS pages";
    } else {
      input.placeholder = "Ask a question or request help…";
      inputHint.textContent = "Enter to send · Shift + Enter for a new line";
    }
    input.focus();
  }

  async function readStream(response, bubble) {
    if (!response.body) throw new ChatDisplayError("Miss Lapa AI didn’t return a reply. Please try again.");
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let answer = "";

    function processEvent(eventText) {
      const data = eventText.split(/\r?\n/)
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).trimStart())
        .join("\n");
      if (!data || data === "[DONE]") return;
      let event;
      try {
        event = JSON.parse(data);
      } catch {
        throw new ChatDisplayError("Miss Lapa AI couldn’t read that response. Please try again.");
      }
      if (event.error) throw new ChatDisplayError("That reply was interrupted. Please try again.");
      const content = event.choices?.[0]?.delta?.content;
      if (typeof content === "string") answer += content;
      else if (Array.isArray(content)) {
        answer += content.filter((part) => part.type === "text").map((part) => part.text || "").join("");
      }
      if (answer) renderMarkdown(bubble, answer);
      scrollToLatest();
    }

    try {
      while (true) {
        const { done, value } = await reader.read();
        buffer += decoder.decode(value || new Uint8Array(), { stream: !done });
        const events = buffer.split(/\r?\n\r?\n/);
        buffer = events.pop() || "";
        for (const event of events) processEvent(event);
        if (done) break;
      }
      if (buffer.trim()) processEvent(buffer);
    } finally {
      reader.releaseLock();
    }

    if (!answer.trim()) throw new ChatDisplayError("Miss Lapa AI didn’t return a reply. Please try again.");
    return answer;
  }

  async function sendMessage(rawText) {
    const text = rawText.trim();
    if (!text || busy) return;
    if (text.length > 2000) {
      addMessage("assistant", "Please keep each message under 2,000 characters.");
      return;
    }

    let url;
    if (mode === "fetch") {
      try {
        const parsed = new URL(text);
        if (!["http:", "https:"].includes(parsed.protocol)) throw new Error();
        url = parsed.href;
      } catch {
        addMessage("assistant", "Please enter a valid public webpage URL starting with `https://` or `http://`.");
        return;
      }
    }

    const visibleText = mode === "fetch" ? `Summarize this public webpage: ${url}` : text;
    addMessage("user", visibleText);
    if (suggestions) suggestions.hidden = true;
    busy = true;
    input.disabled = true;
    sendButton.disabled = true;
    if (newButton) newButton.disabled = true;
    if (drawerNewButton) drawerNewButton.disabled = true;
    for (const button of toolButtons) button.disabled = true;

    const assistant = addMessage("assistant");
    const typing = document.createElement("span");
    typing.className = "chat-typing";
    typing.setAttribute("aria-label", "Miss Lapa AI is thinking");
    for (let index = 0; index < 3; index += 1) typing.append(document.createElement("span"));
    assistant.bubble.append(typing);
    let timeoutId;

    try {
      const outgoing = [
        ...history.slice(-10),
        { role: "user", content: visibleText },
      ];
      const controller = new AbortController();
      timeoutId = window.setTimeout(() => controller.abort(), 65_000);
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode, messages: outgoing, url }),
        signal: controller.signal,
      });
      if (!response.ok) {
        const error = await response.json().catch(() => ({}));
        throw new ChatDisplayError(error.error || "Miss Lapa AI is temporarily unavailable. Please try again.");
      }

      assistant.bubble.replaceChildren();
      const answer = await readStream(response, assistant.bubble);
      history.push({ role: "user", content: visibleText }, { role: "assistant", content: answer });
      addCopyButton(assistant.wrap, answer);
    } catch (error) {
      assistant.bubble.classList.add("chat-error");
      assistant.bubble.textContent = error instanceof ChatDisplayError
        ? error.message
        : error?.name === "TimeoutError" || error?.name === "AbortError"
          ? "This reply took too long. Please try again."
          : "Miss Lapa AI couldn’t connect just now. Please try again.";
    } finally {
      if (timeoutId) window.clearTimeout(timeoutId);
      busy = false;
      input.disabled = false;
      sendButton.disabled = false;
      if (newButton) newButton.disabled = false;
      if (drawerNewButton) drawerNewButton.disabled = false;
      for (const button of toolButtons) button.disabled = false;
      input.value = "";
      input.focus();
      scrollToLatest();
    }
  }

  launcher.addEventListener("click", () => {
    const open = panel.hidden;
    setPanelOpen(open);
  });

  closeButton?.addEventListener("click", () => {
    setPanelOpen(false);
  });

  minimizeButton?.addEventListener("click", () => setPanelOpen(false));

  const startNewConversation = () => {
    history.length = 0;
    messagesElement.replaceChildren();
    addWelcome();
    if (suggestions) suggestions.hidden = false;
    setMode("chat");
    input.value = "";
    input.focus();
    setDrawerOpen(false);
  };

  newButton?.addEventListener("click", startNewConversation);
  drawerNewButton?.addEventListener("click", startNewConversation);
  drawerToggle?.addEventListener("click", () => setDrawerOpen(drawer?.hidden ?? false));
  drawerClose?.addEventListener("click", () => setDrawerOpen(false));
  drawerBackdrop?.addEventListener("click", () => setDrawerOpen(false));

  toolButtons.forEach((button) => {
    button.addEventListener("click", () => setMode(button.dataset.chatMode));
  });

  suggestions?.querySelectorAll("button").forEach((button) => {
    button.addEventListener("click", () => {
      setMode("chat");
      void sendMessage(button.textContent);
    });
  });

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    void sendMessage(input.value);
  });

  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      form.requestSubmit();
    }
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !panel.hidden && drawer && !drawer.hidden) {
      setDrawerOpen(false);
    } else if (event.key === "Escape" && !panel.hidden) {
      setPanelOpen(false);
    }
  });

  window.visualViewport?.addEventListener("resize", updateMobileViewport);
  window.visualViewport?.addEventListener("scroll", updateMobileViewport);
  addWelcome();
  if (suggestions) suggestions.hidden = false;
}
