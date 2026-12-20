"use strict";

function startGakujoContent(doc, getAddress = () => doc.URL) {
  const view = doc.defaultView;
  const panelSelector = "#raku-raku-home";
  const homeParts = "main.c-container, .index-container, .index-main-visual, .c-main-menu, .c-header-information, .c-header-campuslink";
  let pendingFrame = null;

  function scheduleUpdate() {
    if (pendingFrame !== null) {
      return;
    }
    pendingFrame = view.requestAnimationFrame(() => {
      pendingFrame = null;
      GakujoHome.mount(doc, getAddress());
    });
  }

  function affectsHome(record) {
    const target = record.target.nodeType === Node.ELEMENT_NODE
      ? record.target : record.target.parentElement;
    if (target?.closest(panelSelector)) {
      return false;
    }

    if (target?.closest("title, .index-main-visual, .index-submission, .c-header-information, .c-main-menu")) {
      return true;
    }
    if (record.type !== "childList") {
      return false;
    }

    const added = [...record.addedNodes].filter(node =>
      node.nodeType === Node.ELEMENT_NODE && !node.matches(panelSelector)
    );
    const removed = [...record.removedNodes].filter(node => node.nodeType === Node.ELEMENT_NODE);
    return [...added, ...removed].some(node =>
      node.matches(`title, ${homeParts}`) || node.querySelector(homeParts)
    ) || removed.some(node => node.matches(panelSelector)) ||
      Boolean((added.length || removed.length) && target?.closest(".index-container"));
  }

  const observer = new view.MutationObserver(records => {
    if (records.some(affectsHome)) {
      scheduleUpdate();
    }
  });
  observer.observe(doc.head, { childList: true, subtree: true, characterData: true });
  observer.observe(doc.body, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: ["hidden", "aria-hidden", "href", "onclick", "aria-disabled"]
  });
  view.addEventListener("popstate", scheduleUpdate);
  view.addEventListener("pageshow", scheduleUpdate);
  GakujoHome.mount(doc, getAddress());

  return () => {
    observer.disconnect();
    view.removeEventListener("popstate", scheduleUpdate);
    view.removeEventListener("pageshow", scheduleUpdate);
    if (pendingFrame !== null) {
      view.cancelAnimationFrame(pendingFrame);
    }
  };
}

if (globalThis.chrome?.runtime?.id) {
  startGakujoContent(document);
}
