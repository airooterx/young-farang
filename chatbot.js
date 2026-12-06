const launcher = document.querySelector("#chat-launcher");
const panel = document.querySelector("#misslapa-chat");
const closeButton = document.querySelector("#chat-close");
const newButton = document.querySelector("#chat-new");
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

  function safeLink(destination) {
    try {
      const url = new URL(destination, window.location.href);
      return ["http:", "https:"].includes(url.protocol) ? url.href : null;
    } catch {
      return null;
    }
  }

  function appendInline(parent, text) {
    const pattern = /(\[[^\]]+\]\([^)]+\)|`[^`]+`|\*\*[^*]+\*\*|__[^_]+__|\*[^*]+\*|_[^_]+_)/g;
    let cursor = 0;

    for (const match of text.matchAll(pattern)) {
      parent.append(document.createTextNode(text.slice(cursor, match.index)));
      const token = match[0];
      const linkMatch = token.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
      let element;

      if (linkMatch) {
        const href = safeLink(linkMatch[2]);
        if (!href) {
          parent.append(document.createTextNode(token));
          cursor = match.index + token.length;
          continue;
        }
        element = document.createElement("a");
        element.href = href;
        element.target = "_blank";
        element.rel = "noopener noreferrer";
        element.textContent = linkMatch[1];
      } else if (token.startsWith("`")) {
        element = document.createElement("code");
        element.textContent = token.slice(1, -1);
      } else if (token.startsWith("**") || token.startsWith("__")) {
        element = document.createElement("strong");
        element.textContent = token.slice(2, -2);
      } else {
        element = document.createElement("em");
        element.textContent = token.slice(1, -1);
      }

      parent.append(element);
      cursor = match.index + token.length;
    }

    parent.append(document.createTextNode(text.slice(cursor)));
  }

  function renderMarkdown(container, markdown) {
    container.replaceChildren();
    const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
    let index = 0;

    while (index < lines.length) {
      const line = lines[index];
      if (!line.trim()) {
        index += 1;
        continue;
      }

      const fence = line.match(/^\s*```([\w+-]*)\s*$/);
      if (fence) {
        const codeLines = [];
        index += 1;
        while (index < lines.length && !/^\s*```\s*$/.test(lines[index])) {
          codeLines.push(lines[index]);
          index += 1;
        }
        if (index < lines.length) index += 1;
        const pre = document.createElement("pre");
        const code = document.createElement("code");
        if (fence[1]) code.className = `language-${fence[1]}`;
        code.textContent = codeLines.join("\n");
        pre.append(code);
        container.append(pre);
        continue;
      }

      const heading = line.match(/^(#{1,3})\s+(.+)$/);
      if (heading) {
        const element = document.createElement(`h${heading[1].length}`);
        appendInline(element, heading[2]);
        container.append(element);
        index += 1;
        continue;
      }

      if (/^\s*>\s?/.test(line)) {
        const quote = document.createElement("blockquote");
        while (index < lines.length && /^\s*>\s?/.test(lines[index])) {
          const paragraph = document.createElement("p");
          appendInline(paragraph, lines[index].replace(/^\s*>\s?/, ""));
          quote.append(paragraph);
          index += 1;
        }
        container.append(quote);
        continue;
      }

      const unordered = line.match(/^\s*[-*]\s+(.+)$/);
      const ordered = line.match(/^\s*\d+[.)]\s+(.+)$/);
      if (unordered || ordered) {
        const list = document.createElement(unordered ? "ul" : "ol");
        const matcher = unordered ? /^\s*[-*]\s+(.+)$/ : /^\s*\d+[.)]\s+(.+)$/;
        while (index < lines.length) {
          const itemMatch = lines[index].match(matcher);
          if (!itemMatch) break;
          const item = document.createElement("li");
          appendInline(item, itemMatch[1]);
          list.append(item);
          index += 1;
        }
        container.append(list);
        continue;
      }

      const paragraphLines = [];
      while (
        index < lines.length &&
        lines[index].trim() &&
        !/^\s*```/.test(lines[index]) &&
        !/^(#{1,3})\s+/.test(lines[index]) &&
        !/^\s*>/.test(lines[index]) &&
        !/^\s*[-*]\s+/.test(lines[index]) &&
        !/^\s*\d+[.)]\s+/.test(lines[index])
      ) {
        paragraphLines.push(lines[index]);
        index += 1;
      }
      const paragraph = document.createElement("p");
      paragraphLines.forEach((paragraphLine, lineIndex) => {
        if (lineIndex) paragraph.append(document.createElement("br"));
        appendInline(paragraph, paragraphLine);
      });
      container.append(paragraph);
    }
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
    if (!response.body) throw new Error("The response stream was empty. Please try again.");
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
        throw new Error("Miss Lapa AI returned an unreadable response. Please try again.");
      }
      if (event.error) throw new Error("Miss Lapa AI was interrupted. Please try again.");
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

    if (!answer.trim()) throw new Error("Miss Lapa AI did not return a response. Please try again.");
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
    for (const button of toolButtons) button.disabled = true;

    const assistant = addMessage("assistant");
    const typing = document.createElement("span");
    typing.className = "chat-typing";
    typing.setAttribute("aria-label", "Miss Lapa AI is thinking");
    for (let index = 0; index < 3; index += 1) typing.append(document.createElement("span"));
    assistant.bubble.append(typing);

    try {
      const outgoing = [
        ...history.slice(-10),
        { role: "user", content: visibleText },
      ];
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode, messages: outgoing, url }),
      });
      if (!response.ok) {
        const error = await response.json().catch(() => ({}));
        throw new Error(error.error || "Miss Lapa AI is temporarily unavailable. Please try again.");
      }

      assistant.bubble.replaceChildren();
      const answer = await readStream(response, assistant.bubble);
      history.push({ role: "user", content: visibleText }, { role: "assistant", content: answer });
      addCopyButton(assistant.wrap, answer);
    } catch (error) {
      assistant.bubble.classList.add("chat-error");
      assistant.bubble.textContent = error.message || "Miss Lapa AI is temporarily unavailable. Please try again.";
    } finally {
      busy = false;
      input.disabled = false;
      sendButton.disabled = false;
      if (newButton) newButton.disabled = false;
      for (const button of toolButtons) button.disabled = false;
      input.value = "";
      input.focus();
      scrollToLatest();
    }
  }

  launcher.addEventListener("click", () => {
    const open = panel.hidden;
    panel.hidden = !open;
    launcher.setAttribute("aria-expanded", String(open));
    if (open) input.focus();
  });

  closeButton?.addEventListener("click", () => {
    panel.hidden = true;
    launcher.setAttribute("aria-expanded", "false");
    launcher.focus();
  });

  newButton?.addEventListener("click", () => {
    history.length = 0;
    messagesElement.replaceChildren();
    addWelcome();
    if (suggestions) suggestions.hidden = false;
    setMode("chat");
    input.value = "";
    input.focus();
  });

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
    if (event.key === "Escape" && !panel.hidden) {
      panel.hidden = true;
      launcher.setAttribute("aria-expanded", "false");
      launcher.focus();
    }
  });

  addWelcome();
  if (suggestions) suggestions.hidden = false;
}
