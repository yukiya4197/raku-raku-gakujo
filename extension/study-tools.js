"use strict";

function startRakuStudyTools(doc) {
  const view = doc.defaultView;
  const listTitle = "課題・アンケートリスト";
  const detailTitle = "課題・アンケート詳細";
  let pending = null;
  let ticker = null;

  function render() {
    pending = null;
    const title = doc.title.trim();
    if (title === listTitle) {
      RakuAssignments.applyList(doc);
      const hasCountdowns = doc.querySelector("#dataTable01 .raku-task-countdown");
      if (hasCountdowns && ticker === null) ticker = view.setInterval(() => RakuAssignments.tick(doc), 1000);
      if (!hasCountdowns && ticker !== null) {
        view.clearInterval(ticker);
        ticker = null;
      }
    } else {
      if (ticker !== null) view.clearInterval(ticker);
      ticker = null;
      if (title === detailTitle) RakuAssignments.bindCancellation(doc);
      if (title === "成績情報" || title === "成績情報詳細") RakuAcademic.applyGradeFilter(doc);
      if (title === "履修登録") RakuAcademic.captureTimetable(doc);
      if (title.includes("授業参考情報")) RakuAcademic.applyReferenceOrder(doc);
    }
    RakuPreview.addButtons(doc);
  }

  function schedule() {
    if (pending === null) pending = view.requestAnimationFrame(render);
  }

  const observer = new view.MutationObserver(records => {
    if (records.some(record => {
      const target = record.target.parentElement;
      return !target?.closest(".raku-task-countdown, .raku-attachment-panel, .raku-grade-filter, #raku-raku-home") &&
        !record.target.closest?.(".raku-task-countdown, .raku-attachment-panel, .raku-grade-filter, #raku-raku-home");
    })) schedule();
  });
  observer.observe(doc.head, { childList: true, subtree: true, characterData: true });
  observer.observe(doc.body, { childList: true, subtree: true, characterData: true });
  doc.addEventListener("change", schedule);
  view.addEventListener("pageshow", schedule);
  render();
  return () => {
    observer.disconnect();
    doc.removeEventListener("change", schedule);
    view.removeEventListener("pageshow", schedule);
    if (pending !== null) view.cancelAnimationFrame(pending);
    if (ticker !== null) view.clearInterval(ticker);
  };
}

if (globalThis.chrome?.runtime?.id &&
    location.origin === "https://gakujo.shizuoka.ac.jp" && location.pathname.startsWith("/lcu-web/")) {
  startRakuStudyTools(document);
}
