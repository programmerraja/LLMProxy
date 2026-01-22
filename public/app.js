let allLogs = [];
let currentFilter = { type: "all", value: null };

async function fetchLogs() {
  try {
    const response = await fetch("/api/logs");
    allLogs = await response.json();

    allLogs.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));

    renderFilters();
    renderLogs();
  } catch (error) {
    console.error("Error fetching logs:", error);
  }
}

function renderFilters() {
  const container = document.getElementById("filters-container");
  container.innerHTML = "";

  const domains = {};
  const paths = {};

  allLogs.forEach((log) => {
    try {
      const urlObj = new URL(log.request.url);
      const domain = urlObj.hostname;
      const path = urlObj.pathname;

      domains[domain] = (domains[domain] || 0) + 1;
      paths[path] = (paths[path] || 0) + 1;
    } catch (e) {}
  });

  const createSection = (title, items, type) => {
    if (Object.keys(items).length === 0) return;

    const group = document.createElement("div");
    group.className = "filter-group";

    const titleEl = document.createElement("div");
    titleEl.className = "filter-title";
    titleEl.textContent = title;
    group.appendChild(titleEl);

    Object.entries(items).forEach(([key, count]) => {
      const item = document.createElement("div");
      item.className = "filter-item";
      if (currentFilter.type === type && currentFilter.value === key) {
        item.classList.add("active");
      }

      item.onclick = () => {
        if (currentFilter.type === type && currentFilter.value === key) {
          currentFilter = { type: "all", value: null };
        } else {
          currentFilter = { type, value: key };
        }
        renderFilters();
        renderLogs();
      };

      item.innerHTML = `
                <span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap; margin-right: 0.5rem;">${key}</span>
                <span class="count-badge">${count}</span>
            `;
      group.appendChild(item);
    });

    container.appendChild(group);
  };

  const allDiv = document.createElement("div");
  allDiv.className = "filter-group";
  const allItem = document.createElement("div");
  allItem.className = "filter-item";
  if (currentFilter.type === "all") allItem.classList.add("active");
  allItem.onclick = () => {
    currentFilter = { type: "all", value: null };
    renderFilters();
    renderLogs();
  };
  allItem.innerHTML =
    '<span>All Requests</span><span class="count-badge">' +
    allLogs.length +
    "</span>";
  allDiv.appendChild(allItem);
  container.appendChild(allDiv);

  createSection("Hosts", domains, "domain");
  createSection("Paths", paths, "path");
}

function renderLogs() {
  const container = document.getElementById("logs-container");
  container.innerHTML = "";

  // Filter
  const filteredLogs = allLogs.filter((log) => {
    if (currentFilter.type === "all") return true;
    try {
      const urlObj = new URL(log.request.url);
      if (currentFilter.type === "domain")
        return urlObj.hostname === currentFilter.value;
      if (currentFilter.type === "path")
        return urlObj.pathname === currentFilter.value;
    } catch (e) {
      return false;
    }
    return true;
  });

  document.getElementById("active-filter-label").textContent =
    currentFilter.type === "all" ? "All Requests" : `${currentFilter.value}`;

  filteredLogs.forEach((log) => {
    const card = document.createElement("div");
    card.className = "log-card";
    card.onclick = () => openModal(log);

    const method = log.request.method;
    const status = log.response.status;
    const statusClass =
      status >= 200 && status < 300 ? "status-2xx" : "status-err";

    let urlPath = log.request.url;
    let urlBase = "";
    try {
      const u = new URL(log.request.url);
      urlPath = u.pathname + u.search;
      urlBase = u.origin;
    } catch (e) {}

    const strategy = getStrategy(log.request.body);
    let aiBadge = "";

    if (strategy) {
      aiBadge = `<div class="ai-badge">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2zm0 18a8 8 0 1 1 8-8 8 8 0 0 1-8 8z"></path><path d="M12 6v6l4 2"></path></svg>
                ${strategy.getModel(log.request.body) || "AI Request"}
            </div>`;
    }

    card.innerHTML = `
            <div class="log-header">
                <div style="display:flex; gap:0.5rem; align-items:center;">
                    <span class="method ${method}">${method}</span>
                    <span class="status ${statusClass}">${status || "ERR"}</span>
                </div>
                <span style="font-size:0.75rem; color:#94a3b8;">${new Date(log.timestamp).toLocaleTimeString()}</span>
            </div>
            <div class="url-path" title="${log.request.url}">${urlPath}</div>
            <div class="url-base">${urlBase}</div>
            ${aiBadge}
        `;

    container.appendChild(card);
  });
}

function openModal(log) {
  const modal = document.getElementById("log-modal");
  modal.classList.add("open");

  // Populate Raw JSON View
  const jsonBody = document.getElementById("modal-body-json");
  jsonBody.className = "modal-body hidden json-view-container";
  jsonBody.innerHTML = `
        <div class="section-title" style="margin-top:0;">Request Headers</div>
        <div class="json-block">${syntaxHighlight(log.request.headers)}</div>
        <div class="section-title">Request Body</div>
        <div class="json-block">${syntaxHighlight(log.request.body)}</div>
        <div class="section-title">Response Headers</div>
        <div class="json-block">${syntaxHighlight(log.response.headers)}</div>
        <div class="section-title">Response Body</div>
        <div class="json-block">${syntaxHighlight(log.response.body)}</div>
    `;

  // Populate Pretty View
  const prettyBody = document.getElementById("modal-body-pretty");

  const strategy = getStrategy(log.request.body);

  if (strategy) {
    switchTab("pretty");
    prettyBody.innerHTML = renderPrettyAI(log.request.body, strategy);
  } else {
    switchTab("json");
    prettyBody.innerHTML =
      '<div style="text-align:center; color:#64748b; padding:4rem;">Not a recognized AI interaction format. <br>Please view Raw JSON.</div>';
  }
}

// --- Strategy Pattern Implementation ---

const strategies = {
  anthropic: {
    check: (body) =>
      body &&
      body.messages &&
      Array.isArray(body.tools) &&
      body.tools[0] &&
      body.tools[0].input_schema,
    getModel: (body) => body.model,
    getMessages: (body) => body.messages,
    getTools: (body) =>
      body.tools.map((t) => ({
        name: t.name,
        description: t.description,
        parameters: t.input_schema || {},
      })),
  },
  openai: {
    check: (body) =>
      body &&
      body.messages &&
      Array.isArray(body.tools) &&
      body.tools[0] &&
      body.tools[0].function,
    getModel: (body) => body.model,
    getMessages: (body) => body.messages,
    getTools: (body) =>
      body.tools.map((t) => ({
        name: t.function.name,
        description: t.function.description,
        parameters: t.function.parameters || {},
      })),
  },
  generic: {
    check: (body) => body && body.messages && Array.isArray(body.messages),
    getModel: (body) => body.model || "Unknown AI",
    getMessages: (body) => body.messages,
    getTools: (body) => [], // No easy way to guess tool format
  },
};

function getStrategy(body) {
  if (!body) return null;
  if (strategies.anthropic.check(body)) return strategies.anthropic;
  if (strategies.openai.check(body)) return strategies.openai;
  if (strategies.generic.check(body)) return strategies.generic;
  return null;
}

function renderPrettyAI(body, strategy) {
  const messages = strategy.getMessages(body) || [];
  const tools = strategy.getTools(body) || [];

  let html = `
        <div class="ai-view-container">
            <div class="ai-metadata">
                <div class="meta-item"><label>Model</label><span>${strategy.getModel(body) || "N/A"}</span></div>
                <div class="meta-item"><label>Temperature</label><span>${body.temperature ?? "N/A"}</span></div>
                <div class="meta-item"><label>Max Tokens</label><span>${body.max_tokens ?? "N/A"}</span></div>
            </div>
            
            <div class="section-title">Conversation</div>
            <div class="chat-container">
    `;

  if (messages.length === 0) {
    html += `<div style="text-align:center; color: var(--text-secondary); padding: 1rem;">No messages in this request.</div>`;
  }

  messages.forEach((msg) => {
    let content = msg.content;

    // Handle content as array (common in multi-modal or tool use contexts)
    if (Array.isArray(content)) {
      content = content
        .map((c) => {
          if (c.type === "text") return `<p>${escapeHtml(c.text)}</p>`;
          if (c.type === "tool_use" || c.type === "tool_call")
            return `<div style="background:rgba(0,0,0,0.2); padding:0.5rem; margin-top:0.5rem; border-radius:0.25rem; font-family:monospace; font-size:0.8rem;">🔨 Tool Call: ${c.name || "Unknown"}</div>`;
          return JSON.stringify(c);
        })
        .join("");
    } else if (typeof content !== "string") {
      content = JSON.stringify(content, null, 2);
    } else {
      content = escapeHtml(content);
    }

    html += `
            <div class="chat-message ${msg.role}">
                <div class="message-role">${msg.role}</div>
                <div class="message-content">${content}</div>
            </div>
        `;
  });

  html += "</div>"; // Close Chat Container

  if (tools.length > 0) {
    html += `<div class="tools-section">
            <h3 class="section-title" style="margin-bottom: 1rem; color: #fff;">Available Tools (${tools.length})</h3>
            <div style="display: grid; gap: 1rem; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));">
        `;

    tools.forEach((t) => {
      html += `
                <div class="tool-card">
                    <div class="tool-header">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="color:var(--accent);"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/></svg>
                        <span class="tool-name">${escapeHtml(t.name)}</span>
                    </div>
                    <div class="tool-body">
                        <div class="tool-desc" style="color:#94a3b8; font-size:0.875rem; margin-bottom:1rem; min-height:3em;">${escapeHtml(t.description || "No description.")}</div>
                        <div class="json-block" style="background:rgba(0,0,0,0.3); border:none; padding:1rem; max-height: 200px; overflow-y:auto;">${syntaxHighlight(t.parameters)}</div>
                    </div>
                </div>
            `;
    });
    html += "</div></div>";
  }

  html += "</div>"; // Close View Container
  return html;
}

function escapeHtml(text) {
  if (!text) return "";
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function switchTab(tabName) {
  document
    .querySelectorAll(".tab-btn")
    .forEach((b) => b.classList.remove("active"));
  document
    .querySelectorAll(".modal-body")
    .forEach((b) => b.classList.add("hidden"));

  if (tabName === "pretty") {
    document
      .querySelector("button[onclick=\"switchTab('pretty')\"]")
      .classList.add("active");
    document.getElementById("modal-body-pretty").classList.remove("hidden");
  } else {
    document
      .querySelector("button[onclick=\"switchTab('json')\"]")
      .classList.add("active");
    document.getElementById("modal-body-json").classList.remove("hidden");
  }
}

function closeModal(event) {
  if (event) event.preventDefault();
  document.getElementById("log-modal").classList.remove("open");
}

function syntaxHighlight(json) {
  if (!json && json !== 0) return '<span class="key">null</span>';
  let stringified;

  if (typeof json !== "string") {
    try {
      stringified = JSON.stringify(json, null, 2);
    } catch (e) {
      return String(json);
    }
  } else {
    try {
      stringified = JSON.stringify(JSON.parse(json), null, 2);
    } catch (e) {
      return escapeHtml(json);
    }
  }

  return stringified
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(
      /("(\\u[a-zA-Z0-9]{4}|\\[^u]|[^\\"])*"(\s*:)?|\b(true|false|null)\b|-?\d+(?:\.\d*)?(?:[eE][+\-]?\d+)?)/g,
      function (match) {
        let cls = "number";
        if (/^"/.test(match)) {
          if (/:$/.test(match)) {
            cls = "key";
          } else {
            cls = "string";
          }
        } else if (/true|false/.test(match)) {
          cls = "boolean";
        } else if (/null/.test(match)) {
          cls = "null";
        }
        return '<span class="' + cls + '">' + match + "</span>";
      },
    );
}

// Initial fetch
fetchLogs();
