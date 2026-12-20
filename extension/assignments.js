"use strict";

// Deadline parsing and countdown adapted from Comfortable-Gakujo (MIT).
const RakuAssignments = (() => {
  const day = 24 * 60 * 60 * 1000;
  const japanOffset = 9 * 60 * 60 * 1000;
  const returnKey = "raku-raku-return-to-task";
  const knownLengths = new WeakSet();
  const prepared = new WeakMap();
  const returning = new WeakSet();

  function findDeadline(text) {
    const dates = [...text.normalize("NFKC").matchAll(
      /(\d{4})[年/.-](\d{1,2})[月/.-](\d{1,2})日?(?:\s*[(（][^）)]*[）)])?\s*(\d{1,2}):(\d{2})(?::(\d{2}))?/dg
    )];
    return dates.at(-1);
  }

  function deadlineTime(match) {
    if (!match) return NaN;
    const [, year, month, date, hour, minute, second = "0"] = match;
    const parts = [year, month, date, hour, minute, second].map(Number);
    const [y, m, d, h, min, s] = parts;
    const local = new Date(Date.UTC(y, m - 1, d, h, min, s));
    return local.getUTCFullYear() === y && local.getUTCMonth() === m - 1 &&
      local.getUTCDate() === d && local.getUTCHours() === h &&
      local.getUTCMinutes() === min && local.getUTCSeconds() === s
      ? local.getTime() - japanOffset : NaN;
  }

  function readDeadline(text) {
    return deadlineTime(findDeadline(text));
  }

  function deadlineUrgency(remaining) {
    if (remaining < day) return "warning";
    return remaining < 3 * day ? "soon" : "";
  }

  function highlightDeadline(doc, cell, countdown, match, deadline) {
    const morning = Number.isFinite(deadline) && new Date(deadline + japanOffset).getUTCHours() < 12;
    cell.classList.toggle("raku-deadline-period", morning);
    const start = morning ? match.indices[4][0] : -1;
    const end = morning ? match.indices[5][1] : -1;
    const walker = doc.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
    let offset = 0;
    const parts = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (countdown?.contains(node)) continue;
      const normalized = node.data.normalize("NFKC");
      const from = Math.max(0, start - offset);
      const to = Math.min(normalized.length, end - offset);
      const marked = node.parentElement.matches(".raku-task-morning");
      if (from < to || marked) parts.push({ node, from, to, normalized, marked });
      offset += normalized.length;
    }
    for (const { node, from, to, normalized, marked } of parts) {
      if (marked && from === 0 && to === normalized.length) continue;
      const wrapper = node.parentElement;
      if (wrapper.matches(".raku-task-morning")) wrapper.replaceWith(...wrapper.childNodes);
      if (from >= to) continue;
      // Map offsets back to the original text, which can contain full-width characters.
      const originalOffset = index => {
        let length = 0;
        while (node.data.slice(0, length).normalize("NFKC").length < index) length++;
        return length;
      };
      const range = doc.createRange();
      range.setStart(node, originalOffset(from));
      range.setEnd(node, originalOffset(to));
      const highlight = doc.createElement("span");
      highlight.className = "raku-task-morning";
      range.surroundContents(highlight);
    }
  }

  function countdownText(remaining) {
    if (remaining <= 0) {
      return "締切済み";
    }
    const seconds = Math.ceil(remaining / 1000);
    const days = Math.floor(seconds / 86400);
    const hours = Math.floor(seconds / 3600) % 24;
    const minutes = Math.floor(seconds / 60) % 60;
    return `残り${days ? ` ${days}日` : ""} ${hours}時間 ${minutes}分 ${seconds % 60}秒`;
  }

  function rowsOf(doc) {
    return Array.from(doc.querySelectorAll("#dataTable01 tbody tr"));
  }

  function applyList(doc) {
    const length = doc.querySelector('select[name="dataTable01_length"]');
    if (length && !knownLengths.has(length)) {
      knownLengths.add(length);
      if (length.value !== "-1" && Array.from(length.options).some(option => option.value === "-1")) {
        length.value = "-1";
        length.dispatchEvent(new doc.defaultView.Event("change", { bubbles: true }));
      }
    }

    const rows = rowsOf(doc);
    const deadlines = new Map();
    for (const row of rows) {
      const submitted = row.querySelector('td[data-label*="提出状況"]')?.textContent.trim();
      row.classList.toggle("raku-task-submitted", /^提出済/.test(submitted || ""));
      const cell = row.querySelector('td[data-label*="提出期間"]');
      if (!cell) {
        continue;
      }

      let countdown = cell.querySelector(".raku-task-countdown");
      const text = Array.from(cell.childNodes)
        .filter(node => node !== countdown)
        .map(node => node.textContent).join("");
      const match = findDeadline(text);
      const deadline = deadlineTime(match);
      highlightDeadline(doc, cell, countdown, match, deadline);
      if (!Number.isFinite(deadline)) {
        countdown?.remove();
        continue;
      }
      deadlines.set(row, deadline);
      if (!countdown) {
        countdown = doc.createElement("span");
        countdown.className = "raku-task-countdown";
        cell.append(countdown);
      }
      countdown.dataset.deadline = String(deadline);
    }
    // Move the original rows, retaining the site's actions and table sections.
    for (const body of new Set(rows.map(row => row.parentElement))) {
      const current = rows.filter(row => row.parentElement === body);
      const ordered = current.slice().sort((a, b) =>
        (deadlines.get(a) ?? Infinity) - (deadlines.get(b) ?? Infinity)
      );
      if (ordered.some((row, index) => row !== current[index])) {
        body.append(...ordered);
      }
    }
    tick(doc);
    void returnAfterCancellation(doc, rows);
  }

  function tick(doc, now = Date.now()) {
    for (const node of doc.querySelectorAll("#dataTable01 .raku-task-countdown")) {
      const remaining = Number(node.dataset.deadline) - now;
      const text = countdownText(remaining);
      if (node.textContent !== text) {
        node.textContent = text;
      }
      const urgency = deadlineUrgency(remaining);
      node.classList.toggle("raku-deadline-warning", urgency === "warning");
      node.classList.toggle("raku-deadline-soon", urgency === "soon");
      node.classList.toggle("raku-deadline-underline", remaining > 0 && remaining < day);
    }
  }

  async function fingerprint(view, salt, subject, title) {
    const identity = [salt, subject, title].map(value =>
      value.normalize("NFKC").trim().replace(/\s+/g, " "));
    const bytes = await view.crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(identity)));
    return Array.from(new Uint8Array(bytes), value => value.toString(16).padStart(2, "0")).join("");
  }

  function bindCancellation(doc) {
    const control = Array.from(doc.querySelectorAll(".c-btn-submit02")).find(button =>
      /^提出(?:を)?(?:取り消す|取り消し|取消し|取消)$/
        .test((button.textContent.trim() || button.value || "").replace(/\s+/g, ""))
    );
    const subjectBlock = doc.querySelector(".submission_subject");
    const subject = subjectBlock?.querySelector("dd")?.textContent.trim() ||
      subjectBlock?.childNodes[3]?.textContent.trim();
    const title = doc.querySelector(".c-heading")?.textContent.trim();
    if (!control || !subject || !title || prepared.has(control) || !doc.defaultView.crypto.subtle) {
      return;
    }

    const view = doc.defaultView;
    const salt = view.crypto.randomUUID();
    prepared.set(control, null);
    void fingerprint(view, salt, subject, title).then(hash => prepared.set(control, { salt, hash })).catch(() => {});
    control.addEventListener("click", event => {
      if (!event.isTrusted) {
        return;
      }
      try {
        const marker = prepared.get(control);
        if (marker) {
          view.sessionStorage.setItem(returnKey, JSON.stringify({
            ...marker, expires: Date.now() + 60_000
          }));
        }
      } catch {
        // Without temporary storage the original cancellation flow remains usable.
      }
    }, true);
  }

  async function returnAfterCancellation(doc, rows) {
    if (returning.has(doc)) {
      return;
    }
    returning.add(doc);
    try {
      const view = doc.defaultView;
      const stored = view.sessionStorage.getItem(returnKey);
      if (!stored) {
        return;
      }
      const marker = JSON.parse(stored);
      if (marker.expires <= Date.now() || !/^[a-f0-9]{64}$/.test(marker.hash) ||
          !/^[a-f0-9-]{36}$/.test(marker.salt)) {
        view.sessionStorage.removeItem(returnKey);
        return;
      }
      const matches = [];
      for (const row of rows) {
        const status = row.querySelector('td[data-label*="提出状況"]')?.textContent.trim();
        const subject = row.querySelector('td[data-label^="講義名"]')?.innerText.split("\n")[0].trim();
        const title = row.querySelector('td[data-label="タイトル"]')?.textContent.trim();
        if (status === "未提出" && subject && title &&
            await fingerprint(view, marker.salt, subject, title) === marker.hash) {
          matches.push(row);
        }
      }
      const row = matches[0];
      const detail = row?.cells[0];
      if (matches.length === 1 && detail?.isConnected && doc.title === "課題・アンケートリスト" &&
          view.sessionStorage.getItem(returnKey) === stored) {
        view.sessionStorage.removeItem(returnKey);
        detail.click();
      }
    } catch {
      // An unavailable or ambiguous task leaves the list visible.
    } finally {
      returning.delete(doc);
    }
  }

  return { applyList, bindCancellation, countdownText, deadlineUrgency, readDeadline, tick };
})();
