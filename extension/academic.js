"use strict";

// Filter and timetable grouping adapted from Comfortable-Gakujo (MIT).
const RakuAcademic = (() => {
  const filters = new WeakMap();
  const courseSelects = new WeakMap();
  const requestedTimetables = new WeakSet();
  const timetableKey = "raku-raku-timetable-order";
  const days = ["月", "火", "水", "木", "金", "土", "日"];

  function gradePeriod(row) {
    const reportPeriod = row.querySelector('td[data-label="成績報告時期"]')?.textContent;
    const match = reportPeriod?.normalize("NFKC").match(/(\d{4})年度\s*(前期|後期)/);
    return match ? match[1] + "-" + match[2] : "";
  }

  function defaultPeriod(timestamp) {
    const date = new Date(timestamp + 9 * 3600000);
    const year = date.getUTCFullYear();
    const month = date.getUTCMonth() + 1;
    if (month >= 2 && month <= 7) return (year - 1) + "-後期";
    return (month === 1 ? year - 1 : year) + "-前期";
  }

  function applyGradeFilter(doc, timestamp = Date.now()) {
    const table = doc.getElementById("02");
    if (!table?.tBodies) return;
    const rows = Array.from(table.querySelectorAll("tbody tr")).filter(row =>
      row.querySelector('td[data-label="成績報告時期"]')
    );
    const periods = [...new Set(rows.map(gradePeriod).filter(Boolean))].sort((a, b) =>
      a.slice(0, 4).localeCompare(b.slice(0, 4)) || Number(a.endsWith("後期")) - Number(b.endsWith("後期"))
    );
    let select = filters.get(table);
    if (!periods.length) {
      if (select) {
        select.parentElement.remove();
        filters.delete(table);
      }
      rows.forEach(row => row.classList.remove("raku-grade-hidden"));
      return;
    }
    if (!select || !select.isConnected) {
      const label = doc.createElement("label");
      label.className = "raku-grade-filter";
      label.append("年度・学期 ", select = doc.createElement("select"));
      select.addEventListener("change", () => applyGradeFilter(doc));
      table.before(label);
      filters.set(table, select);
    }
    const signature = periods.join(",");
    if (select.dataset.periods !== signature) {
      const selected = select.options.length ? select.value : defaultPeriod(timestamp);
      const years = [...new Set(periods.map(period => period.slice(0, 4)))];
      const choices = [["all", "すべて表示"],
        ...years.map(year => [year, year + "年度"]),
        ...periods.map(period => [period, period.replace("-", "年度 ")])
      ];
      select.replaceChildren(...choices.map(([value, text]) => new doc.defaultView.Option(text, value)));
      select.value = choices.some(([value]) => value === selected) ? selected : "all";
      select.dataset.periods = signature;
    }
    for (const row of rows) {
      const period = gradePeriod(row);
      const selected = select.value;
      row.classList.toggle("raku-grade-hidden",
        selected !== "all" && period !== selected && period.slice(0, 4) !== selected);
    }
  }

  function formatClassPeriod(period) {
    const normalized = period.normalize("NFKC");
    const numbers = normalized.match(/\d+/g)?.map(Number);
    if (!numbers?.length || numbers.some(number => number < 1 || number > 30)) {
      return period;
    }
    const periods = numbers.length === 2 && /[～〜~−-]/.test(normalized) && numbers[1] >= numbers[0]
      ? Array.from({ length: numbers[1] - numbers[0] + 1 }, (_, index) => numbers[0] + index)
      : numbers;
    return [...new Set(periods.map(number => Math.ceil(number / 2)))].join("・") + "コマ";
  }

  function captureTimetable(doc, view = doc.defaultView) {
    const header = doc.querySelector(".stady-sec02-header");
    const year = header?.querySelector(".year")?.textContent.match(/\d{4}/)?.[0];
    const semester = header?.querySelector(".c-half-btn .is-active")?.textContent.trim();
    if (!year || !["前期", "後期"].includes(semester)) return;

    const entries = new Map();
    for (const row of doc.querySelectorAll(".schedule-table tr")) {
      const period = row.querySelector("th")?.textContent.normalize("NFKC").replace(/\s+/g, "");
      const number = Number(period?.match(/\d+/)?.[0]);
      if (!Number.isInteger(number) || number < 1 || number > 30) continue;
      for (const cell of row.querySelectorAll('td[id^="week"]')) {
        const weekday = Number(cell.id.slice(4)) - 1;
        if (!Number.isInteger(weekday) || weekday < 0 || weekday >= days.length) continue;
        for (const item of cell.querySelectorAll("li[id]")) {
          if (!item.id.startsWith(year)) continue;
          const code = item.id.slice(4).replace(/_/g, "");
          if (!/^[a-z0-9-]{1,36}$/i.test(code)) continue;
          const meetings = entries.get(code) || [];
          if (!meetings.some(meeting => meeting[0] === weekday && meeting[1] === period)) {
            meetings.push([weekday, period, weekday * 100 + number]);
          }
          entries.set(code, meetings);
        }
      }
    }
    try {
      if (!entries.size) return;
      const storage = view.sessionStorage;
      const timetable = JSON.parse(storage.getItem(timetableKey) || "{}");
      // Keep only course codes and slots for the current academic year, within this tab.
      const semesters = timetable.year === year ? timetable.semesters : {};
      const value = JSON.stringify({
        year, semesters: { ...semesters, [semester]: [...entries] }
      });
      if (storage.getItem(timetableKey) !== value) storage.setItem(timetableKey, value);
    } catch {
      // Tab storage unavailable. Preserve the native course selector.
    }
  }

  function loadReferenceTimetable(doc, form) {
    const view = doc.defaultView;
    const frame = doc.createElement("iframe");
    frame.name = "raku-timetable-" + view.crypto.randomUUID();
    frame.hidden = true;
    frame.setAttribute("sandbox", "allow-same-origin");
    const action = form.getAttribute("action");
    const target = form.getAttribute("target");
    const timeout = view.setTimeout(() => frame.remove(), 12000);
    frame.addEventListener("load", () => {
      const page = frame.contentDocument;
      if (page?.URL === "about:blank") return;
      try {
        if (page?.title.trim() === "履修登録" &&
            new URL(page.URL).origin === doc.location.origin) {
          captureTimetable(page, view);
          if (doc.title.includes("授業参考情報")) applyReferenceOrder(doc);
        }
      } finally {
        view.clearTimeout(timeout);
        frame.remove();
      }
    });
    doc.body.append(frame);
    try {
      // The browser submits the native form to the timetable display endpoint.
      // Keep its field values out of extension code and restore the form immediately.
      form.setAttribute("action", "/lcu-web/SC_07002B00_01/initStudent");
      form.setAttribute("target", frame.name);
      view.HTMLFormElement.prototype.submit.call(form);
    } catch {
      view.clearTimeout(timeout);
      frame.remove();
    } finally {
      for (const [name, value] of [["action", action], ["target", target]]) {
        if (value === null) form.removeAttribute(name);
        else form.setAttribute(name, value);
      }
    }
  }

  function readSchedule(doc, year, semester) {
    try {
      const timetable = JSON.parse(doc.defaultView.sessionStorage.getItem(timetableKey) || "null");
      const entries = timetable?.year === year ? timetable.semesters?.[semester] : null;
      if (!Array.isArray(entries)) return new Map();
      return new Map(entries.filter(entry =>
        Array.isArray(entry) && typeof entry[0] === "string" && Array.isArray(entry[1]) &&
        entry[1].every(slot => Array.isArray(slot) && Number.isInteger(slot[0]) &&
          slot[0] >= 0 && slot[0] < days.length && typeof slot[1] === "string" && Number.isInteger(slot[2]))
      ));
    } catch {
      return new Map();
    }
  }

  function readOptions(select) {
    const options = Array.from(select.options);
    const children = Array.from(select.children);
    return {
      options, children,
      groups: children.filter(node => node.tagName === "OPTGROUP").map(group =>
        [group, Array.from(group.children)]
      ),
      labels: new Map(options.map(option => [option, option.textContent])),
      applied: null
    };
  }

  function applyReferenceOrder(doc) {
    const select = doc.getElementById("changeClassSubjectCmb");
    const year = doc.getElementById("changeStartYearCmb")?.value;
    const semester = doc.getElementById("changeStartSemesterCmb")?.selectedOptions[0]?.textContent.trim();
    if (!select?.options || !year || !semester) return;
    const schedule = readSchedule(doc, year, semester);
    const form = doc.querySelector('form#emptyForm[method="post" i]');
    if (!schedule.size && form && doc.location.origin === "https://gakujo.shizuoka.ac.jp" &&
        !requestedTimetables.has(form)) {
      requestedTimetables.add(form);
      loadReferenceTimetable(doc, form);
    }
    const current = Array.from(select.options);
    let original = courseSelects.get(select);
    if (!original || current.length !== original.options.length ||
        current.some(option => !original.labels.has(option))) {
      if (original) {
        for (const option of current) {
          if (original.labels.has(option)) option.textContent = original.labels.get(option);
        }
      }
      original = readOptions(select);
      courseSelects.set(select, original);
    }
    const selected = select.value;
    const signature = schedule.size ? JSON.stringify([...schedule]) : null;
    if (original.applied === signature) return;
    if (!schedule.size) {
      for (const [group, options] of original.groups) group.replaceChildren(...options);
      for (const option of original.options) option.textContent = original.labels.get(option);
      select.replaceChildren(...original.children);
    } else {
      const entries = original.options.map(option => {
        const code = option.value.replace(/_/g, "");
        const meetings = (schedule.get(code) || []).slice().sort((a, b) => a[2] - b[2]);
        const order = option.value ? meetings[0]?.[2] ?? Infinity : -1;
        return { option, meetings, order };
      }).sort((a, b) => a.order - b.order);
      const contents = doc.createDocumentFragment();
      const groups = new Map();
      for (const { option, meetings } of entries) {
        const label = original.labels.get(option);
        if (!option.value) {
          option.textContent = label;
          contents.append(option);
          continue;
        }
        const weekday = meetings[0]?.[0];
        const groupName = days[weekday] ? days[weekday] + "曜日" : "曜日・時限未確認";
        if (!groups.has(groupName)) {
          const group = doc.createElement("optgroup");
          group.label = groupName;
          groups.set(groupName, group);
          contents.append(group);
        }
        const slots = meetings.map(([day, period]) => days[day] + "曜 " + formatClassPeriod(period));
        option.textContent = slots.length ? slots.join("、") + "｜" + label : label;
        groups.get(groupName).append(option);
      }
      select.replaceChildren(contents);
    }
    original.applied = signature;
    if (Array.from(select.options).some(option => option.value === selected)) select.value = selected;
  }

  return { applyGradeFilter, applyReferenceOrder, captureTimetable, loadReferenceTimetable };
})();
