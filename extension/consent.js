"use strict";

// The native proceed button is identified in Comfortable-Gakujo (MIT).
function findGakujoConsent(doc, address = doc.URL) {
  const url = new URL(address);
  if (url.origin !== "https://idp.shizuoka.ac.jp" || doc.querySelector('input[type="password"]')) {
    return null;
  }
  const consentHeadings = [doc.title, ...Array.from(
    doc.querySelectorAll("h1, h2, legend"), node => node.textContent.trim()
  )];
  if (!consentHeadings.some(text => /(?:情報|属性)(?:の)?送信.*(?:同意|確認)|同意.*(?:情報|属性)/.test(text))) {
    return null;
  }
  const campusService = /^(?:静岡大学\s*)?(?:学務情報システム|LiveCampus\s*U)(?:\s*[（(]LiveCampus\s*U[）)])?$/i;
  const serviceNodes = doc.querySelectorAll("h1, h2, legend, strong, [data-service-name], .service-name, #serviceName");
  const explicitService = Array.from(serviceNodes).some(node => campusService.test(
    (node.getAttribute("data-service-name") || node.textContent).trim()
  ));
  if (!explicitService) return null;
  const buttons = Array.from(doc.querySelectorAll(
    'form button[name="_eventId_proceed"], form input[type="submit"][name="_eventId_proceed"]'
  ))
    .filter(button => !button.matches(":disabled") && !button.closest("[hidden], [aria-hidden='true']") &&
      (!doc.defaultView || button.getClientRects().length > 0) &&
      /^(?:同意(?:する|して進む)?|承諾する)$/.test(
        (button.tagName === "INPUT" ? button.value : button.textContent).trim().replace(/\s+/g, "")
      ));
  return buttons.length === 1 ? buttons[0] : null;
}

if (globalThis.chrome?.runtime?.id && window.top === window) {
  findGakujoConsent(document)?.click();
}
