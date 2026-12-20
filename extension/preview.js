"use strict";

// Supported attachment types based on Comfortable-Gakujo (MIT).
const RakuPreview = (() => {
  const TYPES = {
    pdf: "application/pdf", txt: "text/plain", png: "image/png", jpg: "image/jpeg",
    jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", bmp: "image/bmp", avif: "image/avif"
  };
  const maxBytes = 20 * 1024 * 1024;

  function findAttachment(link, origin) {
    let url;
    try {
      url = new URL(link.href);
    } catch {
      return null;
    }
    if (url.protocol !== "https:" || url.origin !== origin || url.username || url.password) {
      return null;
    }
    const extension = (link.download || link.textContent.trim()).match(/\.([a-z0-9]+)$/i) ||
      url.pathname.match(/\.([a-z0-9]+)$/i);
    const type = extension && Object.hasOwn(TYPES, extension[1].toLowerCase())
      ? TYPES[extension[1].toLowerCase()] : null;
    return type ? { url, type } : null;
  }

  async function readFile(view, attachment, signal) {
    const response = await view.fetch(attachment.url, {
      credentials: "same-origin", redirect: "error", cache: "no-store", signal
    });
    if (!response.ok || Number(response.headers.get("content-length")) > maxBytes || !response.body) {
      throw new Error("プレビューを読み込めません");
    }
    const receivedType = (response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    if (receivedType !== attachment.type &&
        !["application/octet-stream", "application/force-download"].includes(receivedType)) {
      throw new Error("プレビューに対応していない形式です");
    }
    const reader = response.body.getReader();
    let size = 0;
    const parts = [];
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > maxBytes) {
          await reader.cancel();
          throw new Error("ファイルが大きすぎます");
        }
        parts.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    const file = new Blob(parts, { type: attachment.type });
    if (attachment.type === "application/pdf" && await file.slice(0, 5).text() !== "%PDF-") {
      throw new Error("PDFの形式を確認できません");
    }
    return file;
  }

  function placePanel(link, toggle, panel) {
    const history = link.closest(".histry-my-block, .history-my-block");
    if (history) {
      history.append(panel);
      return;
    }
    let anchor = link.closest("table, ul, dl, .c-form-box, .c-contents-body") || toggle;
    // Some attachments sit in nested lists inside a narrow table cell.
    anchor = anchor.closest("table") || anchor;
    while (anchor.nextElementSibling?.classList.contains("raku-attachment-panel")) {
      anchor = anchor.nextElementSibling;
    }
    anchor.after(panel);
  }

  function addButtons(doc) {
    for (const link of doc.querySelectorAll("main.c-container a[href]")) {
      if (!findAttachment(link, doc.location.origin) ||
          link.nextElementSibling?.classList.contains("raku-attachment-preview")) continue;
      const view = doc.defaultView;
      const toggle = doc.createElement("button");
      toggle.type = "button";
      toggle.className = "raku-attachment-preview";
      toggle.textContent = "ファイルをプレビュー";
      toggle.setAttribute("aria-expanded", "false");
      link.after(toggle);

      let panel;
      let blobUrl;
      let request;
      function close() {
        request?.abort();
        if (blobUrl) view.URL.revokeObjectURL(blobUrl);
        blobUrl = undefined;
        panel?.remove();
        panel = undefined;
        toggle.textContent = "ファイルをプレビュー";
        toggle.setAttribute("aria-expanded", "false");
        view.removeEventListener("pagehide", close);
      }
      toggle.addEventListener("click", async () => {
        if (panel) {
          close();
          return;
        }
        const current = doc.createElement("div");
        panel = current;
        current.className = "raku-attachment-panel";
        const status = doc.createElement("p");
        status.setAttribute("role", "status");
        status.textContent = "読み込み中…";
        current.append(status);
        placePanel(link, toggle, current);
        current.scrollIntoView({ block: "nearest" });
        toggle.textContent = "プレビューを閉じる";
        toggle.setAttribute("aria-expanded", "true");
        view.addEventListener("pagehide", close, { once: true });
        request = new AbortController();
        try {
          const attachment = findAttachment(link, doc.location.origin);
          if (!attachment) throw new Error("添付リンクを確認できません");
          const file = await readFile(view, attachment, request.signal);
          if (panel !== current) return;
          if (attachment.type === "text/plain") {
            const pre = doc.createElement("pre");
            pre.textContent = await file.text();
            if (panel === current) current.replaceChildren(pre);
          } else {
            blobUrl = view.URL.createObjectURL(file);
            const isImage = attachment.type.startsWith("image/");
            const viewer = doc.createElement(isImage ? "img" : "iframe");
            if (isImage) viewer.alt = "添付画像のプレビュー";
            else viewer.title = "添付PDFのプレビュー";
            viewer.src = blobUrl;
            current.replaceChildren(viewer);
          }
        } catch {
          if (panel === current) {
            status.textContent = "プレビューを表示できません。添付ファイルは元のリンクから開けます。";
          }
        }
      });
    }
  }

  return { addButtons, findAttachment, placePanel, readFile };
})();
