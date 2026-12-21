"use strict";

const GakujoHome = (() => {
  const instances = new WeakMap();
  const hiddenClass = "raku-raku-home-hidden";
  const panelId = "raku-raku-home";
  const shortcutsId = "raku-raku-home-shortcuts";
  const homeTitle = "ホーム画面（学生・保護者）";
  const courseMenuLinks = ".c-main-menu > nav.c-gnav a.c-gnav-children-link[href][onclick]";
  const shortcutDestinations = {
    notice: {
      selector: "header.c-header .c-header-information .c-header-information-popup .c-header-information-title a[href][onclick]",
      label: "もっとみる"
    },
    submission: {
      selector: courseMenuLinks,
      label: "課題・アンケート提出"
    },
    materials: {
      selector: courseMenuLinks,
      label: "授業参考情報"
    }
  };

  function findHome(doc, address) {
    const url = new URL(address);
    if (url.origin !== "https://gakujo.shizuoka.ac.jp" ||
        !url.pathname.startsWith("/lcu-web/") ||
        doc.title.trim() !== homeTitle) {
      return null;
    }

    const containers = doc.querySelectorAll("main.c-container .index-container");
    return containers.length === 1 ? containers[0] : null;
  }

  function readUnreadCount(doc) {
    const badges = Array.from(
      doc.querySelectorAll("header.c-header .c-header-information .c-header-information-badge")
    ).filter(badge => !badge.closest("[hidden], [aria-hidden='true']"));
    if (badges.length !== 1) {
      return undefined;
    }

    const text = badges[0].textContent.normalize("NFKC").trim();
    const value = /^\d+$/.test(text) ? Number(text) : undefined;
    return Number.isSafeInteger(value) ? value : undefined;
  }

  function readUnsubmittedCount(container) {
    const main = container.closest("main.c-container");
    const banners = Array.from(
      main.querySelectorAll(".index-main-visual .index-main-visual-notice-box")
    ).filter(banner =>
      banner.querySelector(".title")?.textContent.trim() === "未提出課題" &&
      !banner.closest("[hidden], [aria-hidden='true'], .cg-index-notice-other-link")
    );
    if (banners.length !== 1) {
      return undefined;
    }

    const counts = banners[0].querySelectorAll(".count");
    if (counts.length !== 1) {
      return undefined;
    }
    const count = counts[0];
    // Comfortable-Gakujo can replace the native count with a red number.
    if (count.querySelector(":scope > .num")?.style.color === "red") {
      return undefined;
    }
    const text = count.textContent.normalize("NFKC").trim();
    const match = /^(\d+|\d{1,3}(?:,\d{3})+)\s*件$/.exec(text);
    const value = match ? Number(match[1].replaceAll(",", "")) : undefined;
    return Number.isSafeInteger(value) ? value : undefined;
  }

  function findElementsToHide(doc, container) {
    const dashboard = container.querySelector(":scope > section#dashboard");
    const main = container.closest("main.c-container");
    const visualParts = main.querySelectorAll(
      ".index-main-visual > .index-main-visual-bg, .index-main-visual .index-main-visual-bottom"
    );
    const legacyHeadings = new Set(["未提出課題", "スケジュール", "活動記録", "授業掲示板"]);
    const legacySections = new Set(Array.from(container.querySelectorAll("section h2"))
      .filter(heading => legacyHeadings.has(heading.textContent.trim()))
      .map(heading => heading.closest("section")));
    // Only hide identified sections and leave protected descendants visible.
    const protectedElements = "header, nav, .is-important, #notice, [role='alert']";
    const optionalSections = [dashboard, ...legacySections, ...visualParts].filter(section =>
      section &&
      !section.matches(protectedElements) &&
      !section.querySelector(protectedElements)
    );

    const menu = doc.querySelector(".c-main-menu > .c-main-menu-btn")?.parentElement;
    const headerControls = doc.querySelectorAll(
      "header.c-header .c-header-information, header.c-header .c-header-campuslink"
    );
    const important = container.querySelector(":scope > section > .c-contents > .is-important");
    const importantWrapper = important?.parentElement;
    // Hide the outer section only when it solely wraps this notice block.
    const importantSection = importantWrapper?.childElementCount === 1 &&
      importantWrapper.parentElement.childElementCount === 1
      ? importantWrapper.parentElement
      : important;

    return [menu, ...headerControls, importantSection, ...optionalSections].filter(Boolean);
  }

  function findShortcutLink(doc, { selector, label }) {
    const links = doc.querySelectorAll(selector);
    return Array.from(links).find(link =>
      link.getAttribute("aria-disabled") !== "true" &&
      link.textContent.replace(/\s+/g, "") === label
    );
  }

  function createPanel(doc) {
    const panel = doc.createElement("section");
    panel.id = panelId;
    panel.setAttribute("aria-label", "ホーム表示");

    const shortcuts = doc.createElement("div");
    shortcuts.id = shortcutsId;
    const heading = doc.createElement("h2");
    heading.className = "raku-raku-home-heading";
    heading.textContent = "ホーム";
    shortcuts.append(heading);
    const counters = [];
    const linkedButtons = [];
    const deadlineNote = doc.createElement("span");
    deadlineNote.id = "raku-raku-home-deadline";
    deadlineNote.hidden = true;
    const deadlineLabel = doc.createElement("span");
    deadlineLabel.textContent = "最も近い締切まで";
    const deadlineTime = doc.createElement("strong");
    deadlineNote.append(deadlineLabel, deadlineTime);
    let submissionButton;
    for (const [kind, label, countKey, countLabel] of [
      ["notice", "お知らせ", "unread", "未読"],
      ["submission", "課題・アンケート提出", "unsubmitted", "未提出"],
      ["materials", "授業参考情報"]
    ]) {
      const button = doc.createElement("button");
      button.type = "button";
      button.disabled = true;
      button.className = "raku-raku-home-card";
      const icon = doc.createElement("span");
      icon.className = `raku-raku-home-icon raku-raku-home-icon--${kind}`;
      icon.setAttribute("aria-hidden", "true");
      const labelElement = doc.createElement("span");
      labelElement.className = "raku-raku-home-card-label";
      labelElement.textContent = label;
      const details = doc.createElement("span");
      details.className = "raku-raku-home-card-details";
      details.append(labelElement);
      button.append(icon, details);
      if (kind === "submission") {
        submissionButton = button;
        details.append(deadlineNote);
      }
      const destination = shortcutDestinations[kind];
      if (destination) {
        linkedButtons.push({ button, destination });
        button.addEventListener("click", () => {
          const link = findShortcutLink(doc, destination);
          if (!link) {
            button.disabled = true;
            return;
          }
          if (link.protocol === "javascript:") {
            // Run the page's existing click handler without navigating to its placeholder URL.
            const click = new doc.defaultView.MouseEvent("click", { bubbles: true, cancelable: true, composed: true });
            click.preventDefault();
            link.dispatchEvent(click);
          } else {
            link.click();
          }
        });
      }
      if (countKey) {
        const badge = doc.createElement("span");
        badge.className = "raku-raku-home-count";
        badge.hidden = true;
        badge.setAttribute("aria-hidden", "true");
        button.append(badge);
        counters.push({ button, badge, label, countKey, countLabel });
      }
      shortcuts.append(button);
    }

    function updateLinks() {
      for (const { button, destination } of linkedButtons) {
        button.disabled = !findShortcutLink(doc, destination);
      }
    }

    function updateCounts(counts) {
      for (const { button, badge, label, countKey, countLabel } of counters) {
        const count = counts?.[countKey];
        const isKnown = Number.isSafeInteger(count) && count >= 0;
        badge.textContent = isKnown ? `${countLabel} ${count}件` : "";
        badge.hidden = !isKnown;
        if (isKnown) {
          button.setAttribute("aria-label", `${label}、${countLabel}${count}件`);
        } else {
          button.removeAttribute("aria-label");
        }
      }
    }

    function updateDeadline(remaining) {
      const available = Number.isFinite(remaining);
      const urgency = available ? RakuAssignments.deadlineUrgency(remaining) : "";
      deadlineNote.hidden = !available;
      submissionButton.dataset.deadlineUrgency = urgency;
      if (!available) {
        submissionButton.removeAttribute("aria-describedby");
        return;
      }
      const label = urgency === "warning" ? "締切間近" : "最も近い締切まで";
      if (deadlineLabel.textContent !== label) deadlineLabel.textContent = label;
      deadlineTime.textContent = RakuAssignments.countdownText(remaining);
      submissionButton.setAttribute("aria-describedby", deadlineNote.id);
    }

    const toggle = doc.createElement("button");
    toggle.type = "button";
    toggle.className = "raku-raku-home-toggle";
    toggle.setAttribute("aria-controls", shortcutsId);
    panel.append(shortcuts, toggle);
    return { panel, shortcuts, toggle, updateCounts, updateDeadline, updateLinks };
  }

  function mount(doc, address = doc.URL, counts) {
    let instance = instances.get(doc);
    try {
      const container = findHome(doc, address);
      if (!container) {
        instance?.restore();
        return false;
      }
      const resolvedCounts = {
        unread: counts?.unread ?? readUnreadCount(doc),
        unsubmitted: counts?.unsubmitted ?? readUnsubmittedCount(container)
      };
      if (instance?.container === container && instance.panel.parentNode === container) {
        instance.updateCounts(resolvedCounts);
        instance.refresh();
        return true;
      }

      const showImproved = instance?.isImproved ?? true;
      instance?.restore();
      if (doc.getElementById(panelId) || doc.getElementById(shortcutsId)) {
        return false;
      }
      const { panel, shortcuts, toggle, updateCounts, updateDeadline, updateLinks } = createPanel(doc);
      let hiddenElements = [];
      let deadlineTimer;

      function refreshDeadline() {
        doc.defaultView?.clearTimeout(deadlineTimer);
        const now = Date.now();
        let nearest = Infinity;
        if (instance.isImproved) {
          const deadlines = container.querySelectorAll(
            "section.index-submission #submission > .submissionList_item.is-yet .deadline"
          );
          for (const element of deadlines) {
            if (element.closest("[hidden], [aria-hidden='true']")) continue;
            const due = RakuAssignments.readDeadline(element.textContent);
            if (due > now && due < nearest) nearest = due;
          }
        }
        const remaining = nearest - now;
        updateDeadline(remaining);
        if (Number.isFinite(remaining)) {
          const nextSecond = ((remaining - 1) % 1000) + 1;
          deadlineTimer = doc.defaultView?.setTimeout(refreshDeadline, nextSecond);
        }
      }

      function refresh() {
        for (const element of hiddenElements) {
          element.classList.remove(hiddenClass);
        }
        hiddenElements = findElementsToHide(doc, container);
        for (const element of hiddenElements) {
          element.classList.toggle(hiddenClass, instance.isImproved);
        }
        panel.classList.toggle("raku-raku-home-improved", instance.isImproved);
        updateLinks();
        refreshDeadline();
        shortcuts.hidden = !instance.isImproved;
        toggle.textContent = instance.isImproved ? "その他の機能" : "改善版に戻る";
        toggle.setAttribute("aria-expanded", String(instance.isImproved));
      }

      function restore() {
        doc.defaultView?.clearTimeout(deadlineTimer);
        for (const element of hiddenElements) {
          element.classList.remove(hiddenClass);
        }
        panel.remove();
        instances.delete(doc);
      }

      instance = { container, panel, refresh, restore, updateCounts, isImproved: showImproved };
      instances.set(doc, instance);
      toggle.addEventListener("click", () => {
        try {
          instance.isImproved = !instance.isImproved;
          refresh();
        } catch {
          restore();
        }
      });
      updateCounts(resolvedCounts);
      container.prepend(panel);
      refresh();
      return true;
    } catch {
      instance?.restore();
      return false;
    }
  }

  return { mount };
})();
