'use strict';

const $ = id => document.getElementById(id);
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const round = (value, places = 2) => {
  const factor = 10 ** places;
  return Math.round((Number(value) + Number.EPSILON) * factor) / factor;
};
const num = id => Math.max(0, Number($(id)?.value) || 0);
const esc = (value = '') => String(value).replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[character]);

const STORE = window.DEALFAZ_STORE;
if (!STORE) throw new Error('Lokaler Deal-Speicher konnte nicht geladen werden.');

const CONFIG = STORE.CONFIG;
const COUNTRIES = CONFIG.COUNTRIES;
const PLATFORMS = CONFIG.PLATFORMS;
const FIELDS = CONFIG.FIELDS;
const UI = CONFIG.UI;
const PRIMARY_METRICS = CONFIG.PRIMARY_METRICS;
const DEMO_DEAL = CONFIG.DEMO_DEAL;
const METRIC_LINKS = CONFIG.METRIC_LINKS;
const CALC = CONFIG.CALC;
let settings = STORE.getSettings();
let current = {};
let demoActive = false;
const originalText = new WeakMap();

function applyCountryLanguage() {
  document.documentElement?.setAttribute?.('lang', settings.country === 'CH' ? 'de-CH' : 'de');
  if (typeof document.createTreeWalker !== 'function' || typeof NodeFilter === 'undefined') return;
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();
  while (node) {
    if (!originalText.has(node)) originalText.set(node, node.nodeValue);
    const source = originalText.get(node);
    node.nodeValue = settings.country === 'CH' ? source.replaceAll('ß', 'ss') : source;
    node = walker.nextNode();
  }
}

function eur(value, countryId = settings.country) {
  try {
    const country = COUNTRIES.find(item => item.id === countryId) || COUNTRIES[0];
    return Number(value || 0).toLocaleString(country.locale, {
      style: 'currency',
      currency: country.currency
    });
  } catch (_) {
    return Number(value || 0).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
  }
}

function platformsForCountry(country = settings.country) {
  return PLATFORMS.filter(platform => platform.countries.includes(country));
}

function platformById(id) {
  return PLATFORMS.find(platform => platform.id === id) || PLATFORMS.find(platform => platform.id === 'custom');
}

function platformLabel(id, customPlatform = '') {
  if (id === 'custom' && customPlatform) return customPlatform;
  return platformById(id)?.label || 'Andere Plattform';
}

function qualityTier(value) {
  return clamp(Math.ceil(Number(value || 0) / 20), 1, 5);
}

function money(value, country = settings.country) {
  return `<span class="moneyValue">${eur(value, country)}</span>`;
}

function getRules() {
  return STORE.getRules();
}

function getWatch() {
  return STORE.getOpenDeals().map(STORE.toCalculator).filter(Boolean);
}

function getForecasts() {
  return getWatch();
}

function getOutcomes() {
  return STORE.getClosedDeals().map(STORE.toOutcome).filter(Boolean);
}

function populatePlatformSelect(select) {
  const available = platformsForCountry();
  select.innerHTML = available.map(platform =>
    `<option value="${esc(platform.id)}">${esc(platform.label)}</option>`
  ).join('');
}

function updatePlatformNote({ preserveShipping = false } = {}) {
  const profile = platformById($(UI.platform).value);
  const source = profile.sourceUrl
    ? ` <a href="${esc(profile.sourceUrl)}" target="_blank" rel="nofollow noopener noreferrer">Originalseite prüfen →</a>`
    : '';
  const shippingHint = preserveShipping ? ' Versand bleibt unverändert. Prüfe Gebühren und Versand für die neue Plattform.' : '';
  $('platformNote').innerHTML = `<strong>Keine automatische Kostenannahme:</strong> ${esc(profile.note)} ` +
    `<span class="feeDisclaimer">Quellenstand ${esc(profile.checkedAt)}.${source}</span>${shippingHint}`;
  const custom = profile.id === 'custom';
  $('customPlatformField').hidden = !custom;
  $('customPlatform').required = custom;
}

function applyPlatformProfile(id, { preserveShipping = false } = {}) {
  const available = platformsForCountry();
  const profile = available.find(platform => platform.id === id) || available[0] || platformById('custom');
  $(UI.platform).value = profile.id;
  $(UI.feePct).value = profile.feePercent === null ? '' : round(profile.feePercent * 100, 2);
  $(UI.feeFix).value = profile.feeFixed === null ? '' : profile.feeFixed;
  if (!preserveShipping) $(UI.shipping).value = profile.shippingDefault === null ? '' : profile.shippingDefault;
  updatePlatformNote({ preserveShipping });
}

function applyCountry(nextCountry, preferredPlatform) {
  const country = COUNTRIES.find(item => item.id === nextCountry) || COUNTRIES[0];
  const available = PLATFORMS.filter(platform => platform.countries.includes(country.id));
  const platform = available.find(item => item.id === preferredPlatform) || available[0];
  settings = STORE.setSettings({ country: country.id, defaultPlatformId: platform.id });
  $('country').value = country.id;
  populatePlatformSelect($('platform'));
  populatePlatformSelect($('defaultPlatform'));
  applyPlatformProfile(platform.id);
  renderSettings();
}

function setMoney(id, value) {
  $(id).textContent = eur(value);
}

window.dinavoVerdict = function dinavoVerdict(profit, roi, override = {}) {
  const box = $('resultCard');
  const verdict = $('verdict');
  if (!box || !verdict) return null;
  let state = 'bad';
  let text = 'Finger weg';
  if (profit >= 15 && roi >= 0.30) {
    state = 'good';
    text = 'Lohnt sich';
  } else if (profit > 0) {
    state = 'warn';
    text = 'Knapp';
  }
  if (typeof override.state === 'string') state = override.state;
  if (typeof override.text === 'string') text = override.text;
  box.dataset.state = state;
  verdict.textContent = text;
  return { state, text };
};

function setVerdict(text, type = '') {
  const verdict = $('verdict');
  const resultCard = $('resultCard');
  window.dinavoVerdict(current.profit || 0, (current.roi || 0) / 100, { state: type, text });
  verdict.className = `bigVerdict verdict${type ? ` verdict-${type}` : ''}`;
  resultCard.className = `result result-card simpleResult${type ? ` is-${type}` : ''}`;
}

function setupResponsiveEnhancements() {
  document.querySelectorAll('input[type=number]').forEach(input => {
    if (input.hasAttribute('inputmode')) return;
    const decimal = String(input.step || '').includes('.') || input.closest('.moneyField, .financeField, .moneyInput');
    input.setAttribute('inputmode', decimal ? 'decimal' : 'numeric');
  });

  const links = [...document.querySelectorAll('[data-tabbar] a[href^="#"]')];
  if (!links.length || !('IntersectionObserver' in window)) return;
  const targets = new Map();
  links.forEach(link => {
    const target = document.querySelector(link.getAttribute('href'));
    if (target) targets.set(target, link);
  });
  const observer = new IntersectionObserver(entries => {
    const visible = entries.filter(entry => entry.isIntersecting).sort((a, b) => b.intersectionRatio - a.intersectionRatio);
    if (!visible.length) return;
    links.forEach(link => link.removeAttribute('aria-current'));
    targets.get(visible[0].target)?.setAttribute('aria-current', 'page');
  }, { rootMargin: '-40% 0px -40% 0px', threshold: [0, 0.01, 0.5] });
  targets.forEach((_, target) => observer.observe(target));
}

function configureFieldsAndMetricLinks() {
  FIELDS.forEach(field => {
    const input = $(field.id);
    if (input) input.inputMode = field.inputmode;
  });
  const links = {
    profit: $('profitMetricLink'),
    roi: $('roiMetricLink'),
    maxBuy: $('maxBuyMetricLink'),
    sellRate: $('sellRateMetricLink')
  };
  Object.entries(links).forEach(([metric, link]) => {
    const definition = METRIC_LINKS[metric];
    if (!link || !definition) return;
    link.href = definition.url;
    link.ariaLabel = `${definition.label} einfach erklärt`;
  });
}

function fillDemoDeal() {
  demoActive = true;
  applyCountry(DEMO_DEAL.country, DEMO_DEAL.platformId);
  $(UI.product).value = DEMO_DEAL.name;
  $(UI.buy).value = DEMO_DEAL.buy;
  $(UI.sell).value = DEMO_DEAL.sell;
  applyPlatformProfile(DEMO_DEAL.platformId);
  $(UI.feePct).value = round(DEMO_DEAL.feePercent * 100, 2);
  $(UI.feeFix).value = DEMO_DEAL.feeFixed;
  $(UI.shipping).value = DEMO_DEAL.shipping;
  $(UI.extra).value = DEMO_DEAL.costsExtra;
  $('days').value = DEMO_DEAL.days;
  $('risk').value = DEMO_DEAL.risk;
}

function clearDemoBeforeInput(target) {
  if (!demoActive) return;
  demoActive = false;
  $('product').value = '';
  $('buy').value = '';
  $('sell').value = '';
  $('customPlatform').value = '';
  $('costsExtra').value = '';
  $('days').value = '';
  $('risk').value = '';
  applyPlatformProfile(settings.defaultPlatformId);
  if (target) target.value = '';
  calculate();
}

function calculate() {
  const product = $('product').value.trim();
  const buy = num('buy');
  const sell = num('sell');
  const platformId = $('platform').value || 'custom';
  const customPlatform = platformId === 'custom' ? $('customPlatform').value.trim() : '';
  const feePercent = clamp(num('feePercent') / 100, 0, 1);
  const feeFixed = num('feeFixed');
  const feeAmount = round(sell * feePercent + feeFixed, 2);
  const shipping = num('shipping');
  const costsExtra = num('costsExtra');
  const costs = round(feeAmount + shipping + costsExtra, 2);
  const sold = num('sold');
  const active = num('active');
  const comps = num('comps');
  const certainty = clamp(num('certainty') || 3, 1, 5);
  const risk = clamp(num('risk') || 3, 1, 5);
  const target = num('target');
  const days = Math.max(1, num('days') || 30);
  const sample = sold + active;
  const sellThrough = sample ? sold / sample * 100 : 0;
  const profit = sell - buy - costs;
  const roiDefined = buy > 0;
  const roi = roiDefined ? profit / buy * 100 : 0;
  const margin = sell ? profit / sell * 100 : 0;
  const roi30 = roi * 30 / days;
  const quality = Math.round(clamp(
    clamp(sample / 30 * 45, 0, 45) + clamp(comps / 8 * 30, 0, 30) + certainty / 5 * 25,
    0,
    100
  ));
  const roiScore = roiDefined ? clamp(roi / 50 * 35, 0, 35) : (profit > 0 ? 35 : 0);
  let score = roiScore + clamp(sellThrough / 80 * 25, 0, 25) +
    (6 - risk) / 5 * 20 + clamp(margin / 30 * 20, 0, 20);
  const worst = sell * 0.85 - buy - costs * 1.15;
  const best = sell * 1.10 - buy - costs * 0.95;
  if (profit <= 0) score = Math.min(score, 35);
  if (worst < 0) score -= 10;
  score = Math.round(clamp(score, 0, 100));
  const maxBuy = Math.max(0, (sell - costs) / (1 + target / 100));
  const buyEntered = String($('buy').value).trim() !== '';
  const hasCoreValues = Boolean(product && buyEntered && sell > 0);
  const hasEvidence = sold + active + comps > 0;

  let verdict = '3 ANGABEN FEHLEN';
  let verdictType = '';
  if (hasCoreValues && profit <= 0) {
    verdict = 'EHER NICHT';
    verdictType = 'bad';
  } else if (hasCoreValues && hasEvidence && quality < 45) {
    verdict = 'NOCH PRÜFEN';
    verdictType = 'warn';
  } else if (hasCoreValues && hasEvidence && score >= 72) {
    verdict = 'SIEHT GUT AUS';
    verdictType = 'good';
  } else if (hasCoreValues && hasEvidence && score >= 45) {
    verdict = 'PREIS PRÜFEN';
    verdictType = 'warn';
  } else if (hasCoreValues && hasEvidence) {
    verdict = 'EHER NICHT';
    verdictType = 'bad';
  } else if (hasCoreValues && (buy === 0 || roi >= target)) {
    verdict = 'RECHNET SICH';
    verdictType = 'good';
  } else if (hasCoreValues) {
    verdict = 'PREIS PRÜFEN';
    verdictType = 'warn';
  }

  current = {
    product,
    buy,
    sell,
    country: settings.country,
    platformId,
    customPlatform,
    feePercent,
    feeFixed,
    feeAmount,
    shipping,
    costsExtra,
    costs,
    cost: costs,
    sold,
    active,
    comps,
    certainty,
    risk,
    target,
    days,
    sth: sellThrough,
    quality,
    profit,
    roi,
    margin,
    roi30,
    worst,
    best,
    score: hasEvidence ? score : null,
    hasCoreValues,
    hasEvidence,
    roiDefined,
    verdict,
    maxBuy,
    ts: Date.now(),
    isDemo: demoActive
  };

  $('cost').value = costs;
  setMoney('feeAmount', feeAmount);
  setMoney('shippingAmount', shipping);
  setMoney('extraAmount', costsExtra);
  setMoney('costAmount', costs);
  setMoney('resultCosts', costs);
  const primaryMetricWriters = {
    profit: () => setMoney('profit', profit),
    roi: () => { $('roi').textContent = roiDefined ? `${roi.toFixed(1)} %` : 'nicht definiert'; }
  };
  PRIMARY_METRICS.forEach(metric => primaryMetricWriters[metric]?.());
  setMoney('maxbuy', maxBuy);
  setMoney('worst', worst);
  setMoney('real', profit);
  setMoney('bestcase', best);
  setVerdict(verdict, verdictType);

  $('scoreCard').hidden = !hasEvidence;
  $('score').textContent = hasEvidence ? score : '–';
  $('sth').textContent = hasEvidence ? `${sellThrough.toFixed(0)} %` : '–';
  $('quality').textContent = hasEvidence ? `${quality}/100` : '–';
  $('margin').textContent = `${margin.toFixed(1)} %`;
  $('roi30').textContent = roiDefined ? `${roi30.toFixed(1)} %` : 'nicht definiert';
  $('resultFollowup').hidden = !hasCoreValues;

  const basis = $('basisStatus');
  if (!hasCoreValues) {
    basis.dataset.basis = 'empty';
    basis.innerHTML = '<span aria-hidden="true"></span><strong>Bereit für deinen Deal</strong>';
  } else if (!hasEvidence) {
    basis.dataset.basis = 'calculation';
    basis.innerHTML = '<span aria-hidden="true"></span><strong>Rechencheck</strong><em>Markt noch nicht belegt</em>';
  } else if (quality < 45) {
    basis.dataset.basis = 'limited';
    basis.innerHTML = '<span aria-hidden="true"></span><strong>Marktcheck</strong><em>Datenbasis noch klein</em>';
  } else {
    basis.dataset.basis = 'evidence';
    basis.innerHTML = '<span aria-hidden="true"></span><strong>Marktcheck</strong><em>mit deinen Vergleichsdaten</em>';
  }

  if (!hasCoreValues) {
    $('summary').textContent = 'Artikel, Einkaufspreis und Verkaufspreis eintragen.';
  } else if (profit >= 0) {
    $('summary').innerHTML = `${esc(product)} · Rechnerisch bleiben ${money(profit)} übrig.`;
  } else {
    $('summary').innerHTML = `${esc(product)} · Rechnerisch fehlen ${money(Math.abs(profit))}.`;
  }

  const verdictReason = $('verdictReason');
  if (!hasCoreValues) {
    verdictReason.textContent = 'Trage Artikel, Einkauf und Verkauf ein.';
  } else if (profit <= 0) {
    verdictReason.textContent = 'Nach Gebühren, Versand und weiteren Kosten bleibt kein Gewinn übrig.';
  } else if (hasEvidence && quality < 45) {
    verdictReason.textContent = 'Die Rechnung ist positiv, aber deine Vergleichsdaten reichen noch nicht für eine belastbare Einschätzung.';
  } else if (hasEvidence && score >= 72) {
    verdictReason.textContent = 'Gewinn und deine eingegebenen Vergleichsdaten ergeben einen starken Eingabe-Score.';
  } else if (hasEvidence && score >= 45) {
    verdictReason.textContent = 'Der Gewinn ist positiv, aber Risiko, Kapitaltempo oder Vergleichsdaten sprechen noch nicht klar dafür.';
  } else if (hasEvidence) {
    verdictReason.textContent = 'Der Gewinn ist positiv, doch deine übrigen Eingaben ergeben einen niedrigen Eingabe-Score.';
  } else if (buy === 0) {
    verdictReason.textContent = 'Ohne Einkaufspreis bleibt rechnerisch Gewinn; den Markt musst du noch prüfen.';
  } else if (roi >= target) {
    verdictReason.textContent = `Dein ROI von ${roi.toFixed(1)} % erreicht dein Ziel von ${target.toFixed(0)} %; der Markt ist noch nicht geprüft.`;
  } else {
    verdictReason.textContent = `Dein ROI von ${roi.toFixed(1)} % liegt unter deinem Ziel von ${target.toFixed(0)} %.`;
  }

  const gate = $('gate');
  if (!hasCoreValues) {
    gate.hidden = true;
  } else if (!hasEvidence) {
    gate.hidden = false;
    gate.textContent = 'Schnellcheck: nur gerechnet. Für mehr Sicherheit „Genauer prüfen“ öffnen.';
  } else if (quality < 45) {
    gate.hidden = false;
    gate.textContent = 'Noch zu wenig Vergleichsdaten für eine belastbare Einschätzung.';
  } else {
    gate.hidden = true;
  }

  const rules = getRules();
  const rulesMet = profit >= rules.minProfit && roi / 100 >= rules.minRoi &&
    risk <= rules.maxRisk && qualityTier(quality) >= rules.minDataQuality;
  $('ruleStatus').innerHTML = `Deine Kriterien: <strong class="${rulesMet ? 'status-ok' : 'status-bad'}">` +
    `${rulesMet ? 'ERFÜLLT' : 'NICHT ERFÜLLT'}</strong>`;

  renderCounter(hasCoreValues, hasEvidence);
  renderBattle();
  renderMarkets(product);
  dinavoShowFactor({ buy, sell, costs, days });
  applyCountryLanguage();
}

function renderCounter(hasCoreValues, hasEvidence) {
  if (!hasCoreValues) {
    $('counterList').innerHTML = '<div class="counter"><b>Noch nicht fertig</b><span>Fülle oben die drei Felder aus.</span></div>';
    return;
  }
  const warnings = [];
  if (current.profit <= 0) warnings.push(['Kein Gewinn', `Verkauf minus Einkauf und Kosten ergibt ${money(current.profit)}.`]);
  if (current.worst < 0) warnings.push(['Worst Case negativ', `Im vorsichtigen Szenario ${money(current.worst)}.`]);
  if (current.profit > 0 && current.roi < current.target) {
    warnings.push(['Ziel-ROI verfehlt', `ROI ${current.roi.toFixed(1)} % unter Ziel ${current.target.toFixed(0)} %.`]);
  }
  if (!hasEvidence) warnings.push(['Markt noch nicht geprüft', 'Vergleiche echte Preise, bevor du kaufst.']);
  if (hasEvidence && current.quality < 45) warnings.push(['Eingaben noch zu dünn', `Qualität deiner Angaben: ${current.quality}/100.`]);
  if (current.risk >= 4) warnings.push(['Risiko hoch', `Von dir angegeben: ${current.risk}/5.`]);
  if (hasEvidence && current.sold + current.active < 10) warnings.push(['Kleine Stichprobe', 'Weniger als 10 beobachtete Verkäufe und Angebote.']);
  if (!warnings.length) {
    warnings.push(['Keine starke Warnung aus deinen Eingaben', 'Zustand, Echtheit, Gebühren, Versand, Steuern und Plattformregeln trotzdem prüfen.']);
  }
  $('counterList').innerHTML = warnings.slice(0, 3).map(([title, text]) =>
    `<div class="counter"><b>${title}</b><span>${text}</span></div>`
  ).join('');
}

function renderBattle() {
  const hint = $('battleAHint');
  hint.hidden = current.hasCoreValues;
  if (!current.hasCoreValues) {
    $('battleA').textContent = '–';
    $('battleB').textContent = '–';
    $('battleWinner').className = 'winner neutral';
    $('battleWinner').textContent = 'Trage zuerst Deal A oben vollständig ein.';
    return;
  }
  const buy = num('bBuy');
  const sell = num('bSell');
  const costs = num('bCost');
  const risk = clamp(num('bRisk') || 3, 1, 5);
  const days = Math.max(1, num('bDays') || 30);
  const profit = sell - buy - costs;
  const roi = buy ? profit / buy * 100 : 0;
  const roi30 = roi * 30 / days;
  const nameA = current.product || 'Deal A';
  const nameB = $('bName').value || 'Deal B';

  $('battleA').innerHTML = `${esc(nameA)} · Gewinn ${money(current.profit)} · ROI ${current.roi.toFixed(1)} % · ROI/30T ${current.roi30.toFixed(1)} %`;
  $('battleB').innerHTML = `${esc(nameB)} · Gewinn ${money(profit)} · ROI ${roi.toFixed(1)} % · ROI/30T ${roi30.toFixed(1)} %`;

  const winner = $('battleWinner');
  const difference = current.roi30 - roi30;
  if (Math.abs(difference) > 5) {
    winner.className = 'winner';
    winner.textContent = `${difference > 0 ? nameA : nameB} liegt beim ROI pro 30 Tage vorn.`;
  } else if (Math.abs(current.profit - profit) > 10) {
    winner.className = 'winner';
    winner.textContent = `${current.profit > profit ? nameA : nameB} liegt bei ähnlichem Kapitaltempo beim Gewinn vorn.`;
  } else if (current.risk !== risk) {
    winner.className = 'winner';
    winner.textContent = `${current.risk < risk ? nameA : nameB} hat die niedrigere angegebene Risikostufe.`;
  } else {
    winner.className = 'winner neutral';
    winner.textContent = 'Nahe beieinander – echte Daten, Zustand und vollständige Kosten sollten entscheiden.';
  }
}

function renderMarkets(query) {
  const encoded = encodeURIComponent(query || '');
  const linksByCountry = {
    DE: [
      ['eBay verkauft', `https://www.ebay.de/sch/i.html?_nkw=${encoded}&LH_Sold=1&LH_Complete=1`],
      ['eBay aktiv', `https://www.ebay.de/sch/i.html?_nkw=${encoded}`],
      ['Kleinanzeigen', `https://www.kleinanzeigen.de/s-suchanfrage.html?keywords=${encoded}`],
      ['idealo', `https://www.idealo.de/preisvergleich/MainSearchProductCategory.html?q=${encoded}`],
      ['Google Shopping', `https://www.google.com/search?tbm=shop&q=${encoded}`],
      ['Amazon', `https://www.amazon.de/s?k=${encoded}`]
    ],
    AT: [
      ['willhaben', 'https://www.willhaben.at/iad/kaufen-und-verkaufen'],
      ['Shpock', 'https://www.shpock.com/de-at'],
      ['eBay Österreich', `https://www.ebay.at/sch/i.html?_nkw=${encoded}`],
      ['Google Shopping', `https://www.google.at/search?tbm=shop&q=${encoded}`]
    ],
    CH: [
      ['Ricardo', 'https://www.ricardo.ch/'],
      ['tutti', 'https://www.tutti.ch/de'],
      ['anibis', 'https://www.anibis.ch/de'],
      ['Google Shopping', `https://www.google.ch/search?tbm=shop&q=${encoded}`]
    ]
  };
  const links = linksByCountry[settings.country] || linksByCountry.DE;
  $('marketLinks').innerHTML = links.map(([label, href]) =>
    `<a class="market" rel="nofollow noopener noreferrer" target="_blank" href="${href}"><strong>${label}</strong><span>Originalquelle öffnen →</span></a>`
  ).join('');
}

function renderWatch() {
  const watch = getWatch();
  $('openDealCount').textContent = `${watch.length} offen`;
  $('watch').innerHTML = watch.length ? watch.map((deal, index) =>
    `<div class="watch"><div class="watchTop"><div><span class="openBadge">OFFEN</span> <strong>${esc(deal.product || 'Unbenannter Deal')}</strong><br>` +
    `<small>${money(deal.buy, deal.country)} → ${money(deal.sell, deal.country)} · ${esc(platformLabel(deal.platformId, deal.customPlatform))} · ${dealHasEvidence(deal) ? `Eingabe-Score ${deal.score}/100` : 'nur gerechnet'} · ${esc(deal.verdict || '')}</small>` +
    `</div><div class="actions"><button class="secondary" data-watch-action="load" data-index="${index}">Laden</button>` +
    `<button class="secondary" data-watch-action="remove" data-index="${index}">Entfernen</button></div></div></div>`
  ).join('') : '<p>Noch keine Deals gespeichert.</p>';
}

function dealHasEvidence(deal) {
  return Number(deal?.sold || 0) + Number(deal?.active || 0) + Number(deal?.comps || 0) > 0;
}

window.removeWatch = index => {
  const deal = getWatch()[index];
  if (deal && STORE.removeDeal(deal.id)) renderStoredData();
};

window.loadWatch = index => {
  const deal = getWatch()[index];
  if (!deal) return;
  $('product').value = deal.product || '';
  $('buy').value = deal.buy;
  $('sell').value = deal.sell;
  applyCountry(deal.country || 'DE', deal.platformId);
  $('platform').value = deal.platformId;
  $('customPlatform').value = deal.customPlatform || '';
  $('feePercent').value = round(deal.feePercent * 100, 2);
  $('feeFixed').value = deal.feeFixed;
  $('shipping').value = deal.shipping;
  $('costsExtra').value = deal.costsExtra;
  ['sold', 'active', 'comps', 'certainty', 'risk', 'target', 'days'].forEach(key => {
    if (deal[key] !== undefined && $(key)) $(key).value = deal[key];
  });
  updatePlatformNote();
  calculate();
  location.hash = '#check';
};

function renderForecasts() {
  const forecasts = getForecasts();
  $('forecastList').innerHTML = forecasts.length
    ? '<h3 class="historyHeading">Vorgemerkte Erwartungen</h3>' + forecasts.map((forecast, index) =>
      `<div class="forecastCard"><span class="openBadge">OFFEN</span> <strong>${esc(forecast.product || 'Unbenannter Deal')}</strong><br>` +
      `<small>${esc(platformLabel(forecast.platformId, forecast.customPlatform))} · Verkauf ${money(forecast.sell, forecast.country)} · Gewinn ${money(forecast.profit, forecast.country)} · ` +
      `${Number(forecast.days || 0)} Tage · ${dealHasEvidence(forecast) ? `Eingabe-Score ${forecast.score}/100` : 'nur gerechnet'}</small><div class="actions">` +
      `<button class="secondary" data-forecast-action="choose" data-index="${index}">Ergebnis erfassen</button>` +
      `<button class="secondary" data-forecast-action="remove" data-index="${index}">Entfernen</button></div></div>`
    ).join('')
    : '<p>Du hast noch keine Erwartung vorgemerkt.</p>';
}

window.removeForecast = index => {
  const forecast = getForecasts()[index];
  if (forecast && STORE.removeDeal(forecast.id)) renderStoredData();
};

window.chooseForecast = index => {
  const forecast = getForecasts()[index];
  if (!forecast) return;
  $('selectedForecast').value = forecast.id;
  $('actualSold').value = 'true';
  $('actualSell').value = forecast.sell;
  $('actualCost').value = forecast.cost;
  $('actualDays').value = forecast.days;
  $('actualMinutes').value = '';
  $('actualNote').value = '';
  syncActualSaleState();
  $('outcomeHint').textContent = `Ausgewählt: ${forecast.product || 'Deal'} · Erwartung vom ${new Date(forecast.savedAt).toLocaleDateString('de-DE')}`;
  location.hash = '#realitaet';
};

function renderOutcomes() {
  const outcomes = getOutcomes();
  $('outcomeList').innerHTML = outcomes.length
    ? '<h3 class="historyHeading">Deine Ergebnis-Historie</h3>' + outcomes.map(outcome => {
      const profitDifference = outcome.actualProfit - outcome.expectedProfit;
      const daysDifference = outcome.actualDays - outcome.expectedDays;
      const differenceClass = profitDifference >= 0 ? 'deltaPos' : 'deltaNeg';
      const actualLabel = outcome.sold
        ? `Tatsächlich: ${money(outcome.actualProfit, outcome.country)} Gewinn`
        : `Nicht verkauft: ${money(outcome.actualProfit, outcome.country)} Ergebnis`;
      const time = outcome.actualMinutes > 0
        ? `<br>Aufwand: ${outcome.actualMinutes} Min. · Stundenlohn ${money(outcome.actualHourlyRate, outcome.country)}`
        : '';
      return `<div class="historyCard"><div class="historyTop"><div><strong>${esc(outcome.product || 'Deal')}</strong><br>` +
        `<small>Erwartung: ${money(outcome.expectedProfit, outcome.country)} Gewinn · ${outcome.expectedDays} Tage<br>${actualLabel} · ${outcome.actualDays} Tage${time}` +
        `${outcome.note ? `<br>Notiz: ${esc(outcome.note)}` : ''}</small></div><div>` +
        `<strong class="${differenceClass} moneyValue">Gewinn Δ ${profitDifference >= 0 ? '+' : ''}${eur(profitDifference, outcome.country)}</strong><br>` +
        `<small>Tage Δ ${daysDifference >= 0 ? '+' : ''}${daysDifference}</small></div></div></div>`;
    }).join('')
    : '<p>Noch keine tatsächlichen Ergebnisse gespeichert.</p>';
}

function renderFactors() {
  const box = $('factorPanel');
  const factors = STORE.getFactors();
  const missing = Math.max(0, CALC.minSampleForFactors - factors.sampleSize);
  if (factors.sampleSize < CALC.minSampleForFactors) {
    box.innerHTML = `<strong>Persönlicher Korrekturfaktor</strong><p>Noch ${missing} verkaufte ` +
      `${missing === 1 ? 'Abschluss' : 'Abschlüsse'}, dann wird deine persönliche Auswertung sichtbar.</p>`;
    return;
  }
  const costSign = factors.costsDelta > 0 ? '+' : '';
  box.innerHTML = `<strong>Persönlicher Korrekturfaktor · ${factors.sampleSize} Verkäufe</strong><div class="factorGrid">` +
    `<div><span>Verkaufspreis</span><b>${Math.round(factors.priceFactor * 100)} %</b></div>` +
    `<div><span>Verkaufsdauer</span><b>${factors.daysFactor.toLocaleString('de-DE', { maximumFractionDigits: 2 })}×</b></div>` +
    `<div><span>Kosten-Abweichung</span><b class="moneyValue">${costSign}${eur(factors.costsDelta)}</b></div>` +
    `<div><span>Nicht verkauft</span><b>${Math.round(factors.unsoldRate * 100)} %</b></div>` +
    `<div><span>Stundenlohn</span><b class="moneyValue">${eur(factors.hourlyRate)}</b></div></div>`;
}

function dinavoShowFactor(estimate) {
  const panel = $('personalEstimate');
  if (!panel || !window.dinavoFactors) return;
  if (!estimate || !(estimate.sell > 0) || !(estimate.buy > 0)) {
    panel.hidden = true;
    return;
  }

  const result = window.dinavoFactors.apply(estimate);
  panel.hidden = false;
  if (!result.ready) {
    panel.dataset.ready = '0';
    panel.innerHTML = `Noch <b>${result.missing}</b> eingetragene ` +
      `${result.missing === 1 ? 'Ergebnis' : 'Ergebnisse'}, dann rechnet DINAVO mit deinen eigenen ` +
      'Erfahrungswerten statt mit reinen Schätzungen.';
    return;
  }

  panel.dataset.ready = '1';
  let html = `Nach deinen letzten <b>${result.sampleSize}</b> Verkäufen realistisch: ` +
    `<b class="moneyValue">${eur(result.profit)}</b> Gewinn in <b>${result.days}</b> Tagen.`;
  if (result.unsoldRate > 0) {
    html += `<br>Nicht verkauft wurden bisher <b>${Math.round(result.unsoldRate * 100)} %</b> deiner Artikel.`;
  }
  if (result.hourlyRate) {
    html += `<br>Dein Schnitt pro Stunde Arbeit: <b class="moneyValue">${eur(result.hourlyRate)}</b>.`;
  }
  panel.innerHTML = html;
}
window.dinavoShowFactor = dinavoShowFactor;

function renderSettings() {
  settings = STORE.getSettings();
  $('country').value = settings.country;
  populatePlatformSelect($('defaultPlatform'));
  $('defaultPlatform').value = settings.defaultPlatformId;
  $('currencyDisplay').textContent = settings.currency === 'CHF' ? 'CHF · Schweizer Franken' : 'EUR · Euro';
  document.querySelectorAll('[data-currency-symbol]').forEach(element => {
    element.textContent = settings.currency === 'CHF' ? 'CHF' : '€';
  });
  $('profitYtdYear').textContent = settings.profitYtdYear;
  setMoney('profitYtd', settings.profitYtd);
  applyCountryLanguage();
}

function renderDataSafety() {
  const box = $('dataSafetyNotice');
  const status = STORE.getBackupStatus();
  const hasDeals = STORE.getDeals().length > 0;
  const baseline = Math.max(status.lastBackupSaveCount, status.dismissedAtSaveCount);
  const firstReminder = hasDeals && status.saveCount > 0 && !status.firstSaveExplained;
  const recurringReminder = hasDeals && status.saveCount - baseline >= 5;
  box.hidden = !(firstReminder || recurringReminder);
  if (box.hidden) return;
  $('dataSafetyTitle').textContent = firstReminder
    ? 'Wichtig: Deine Deals liegen nur in diesem Browser'
    : 'Zeit für ein neues Backup';
  $('dataSafetyText').textContent = firstReminder
    ? 'Browserdaten können gelöscht werden und wandern nicht automatisch auf ein anderes Gerät. Ein JSON-Backup schützt deine gemerkten Deals.'
    : `Seit der letzten Erinnerung wurden ${status.saveCount - baseline} weitere Deals gespeichert. Lade eine aktuelle Sicherung herunter.`;
}

function renderStoredData() {
  renderWatch();
  renderForecasts();
  renderOutcomes();
  renderFactors();
  renderSettings();
  renderDataSafety();
}

function syncActualSaleState() {
  const sold = $('actualSold').value === 'true';
  $('actualSell').disabled = !sold;
  $('actualSellField').firstChild.nodeValue = sold ? 'Verkaufspreis' : 'Verkaufspreis – entfällt';
  if (!sold) $('actualSell').value = '0';
}

function canSaveDeal() {
  if (demoActive || current.isDemo) {
    $('summary').textContent = 'Das ist nur ein Beispiel. Ändere zuerst eine Eingabe, bevor du den Deal speicherst.';
    return false;
  }
  if (current.hasCoreValues) return true;
  $('summary').textContent = 'Bitte zuerst Artikel, Einkaufspreis und Verkaufspreis vollständig eintragen.';
  return false;
}

function download(name, content, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 500);
}

function downloadBackup() {
  download('dinavo-backup.json', JSON.stringify(STORE.exportData(), null, 2), 'application/json');
  const status = STORE.recordBackupCreated();
  $('backupStatus').textContent = `Backup erstellt: ${new Date(status.lastBackupAt).toLocaleString('de-DE')}.`;
  renderDataSafety();
}

function saveCurrentDeal(messageTarget = 'actionStatus') {
  if (!canSaveDeal()) return null;
  const deal = STORE.addEstimate(current);
  STORE.recordDealSaved();
  renderStoredData();
  $(messageTarget).textContent = messageTarget === 'outcomeHint'
    ? `Erwartung lokal vorgemerkt: ${deal.name || 'Deal'}`
    : 'Deal ist lokal gespeichert und als offenes Ergebnis vorgemerkt.';
  return deal;
}

const safeText = value => {
  const text = String(value ?? '');
  return /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
};
const csv = value => `"${safeText(value).replaceAll('"', '""')}"`;

populatePlatformSelect($('platform'));
populatePlatformSelect($('defaultPlatform'));
configureFieldsAndMetricLinks();
$('defaultPlatform').value = settings.defaultPlatformId;
applyPlatformProfile(settings.defaultPlatformId);
$(UI.example).addEventListener('click', () => {
  fillDemoDeal();
  calculate();
  $(UI.product).focus();
});

const configuredFieldIds = new Set(['product', ...FIELDS.map(field => field.id)]);
document.querySelectorAll('#check input').forEach(input => {
  input.addEventListener('input', event => {
    if (demoActive && configuredFieldIds.has(input.id)) {
      const firstValue = event.target.value;
      clearDemoBeforeInput();
      event.target.value = firstValue;
    }
    calculate();
  });
  if (configuredFieldIds.has(input.id)) {
    input.addEventListener('beforeinput', event => clearDemoBeforeInput(event.target));
  }
});
document.querySelectorAll('#battle input').forEach(input => input.addEventListener('input', calculate));
$('watch').addEventListener('click', event => {
  const button = event.target.closest?.('[data-watch-action]');
  if (!button) return;
  const index = Number(button.dataset.index);
  if (button.dataset.watchAction === 'load') window.loadWatch(index);
  if (button.dataset.watchAction === 'remove') window.removeWatch(index);
});
$('forecastList').addEventListener('click', event => {
  const button = event.target.closest?.('[data-forecast-action]');
  if (!button) return;
  const index = Number(button.dataset.index);
  if (button.dataset.forecastAction === 'choose') window.chooseForecast(index);
  if (button.dataset.forecastAction === 'remove') window.removeForecast(index);
});
$('platform').addEventListener('change', () => {
  applyPlatformProfile($('platform').value, { preserveShipping: true });
  calculate();
});
$('country').addEventListener('change', () => {
  applyCountry($('country').value);
  calculate();
  $('settingsStatus').textContent = 'Markt, Währung und Plattformliste wurden gemeinsam umgestellt.';
});
$('actualSold').addEventListener('change', syncActualSaleState);

$('saveRules').onclick = () => {
  STORE.setRules({
    minProfit: num('ruleProfit'),
    minRoi: num('ruleRoi') / 100,
    maxRisk: clamp(num('ruleRisk'), 1, 5),
    minDataQuality: clamp(num('ruleQuality'), 1, 5)
  });
  calculate();
};

$('saveSettings').onclick = () => {
  settings = STORE.setSettings({
    defaultPlatformId: $('defaultPlatform').value
  });
  renderSettings();
  calculate();
  $('settingsStatus').textContent = 'Einstellungen wurden nur auf diesem Gerät gespeichert.';
};

$('save').onclick = () => saveCurrentDeal();
$('saveForResult').onclick = () => saveCurrentDeal();
$('openOutcomes').addEventListener('click', () => {
  $('realitaet').open = true;
});

$('copy').onclick = async () => {
  if (!current.hasCoreValues) {
    $('actionStatus').textContent = 'Bitte zuerst die drei Angaben ausfüllen.';
    return;
  }
  const scoreText = current.hasEvidence ? `Eingabe-Score ${current.score}/100 · ` : 'Nur Rechencheck · ';
  const roiText = current.roiDefined ? `${current.roi.toFixed(1)}%` : 'nicht definiert (0 € Einkauf)';
  const text = `DINAVO ${current.product || 'Deal'}: ${scoreText}${current.verdict} · Gewinn ${eur(current.profit)} · ROI ${roiText}`;
  try {
    await navigator.clipboard.writeText(text);
    $('actionStatus').textContent = 'Ergebnis wurde kopiert.';
  } catch (_) {
    $('actionStatus').textContent = 'Kopieren ist in diesem Browser nicht verfügbar.';
  }
};

$('share').onclick = async () => {
  const params = new URLSearchParams({
    product: current.product,
    country: current.country,
    buy: current.buy,
    sell: current.sell,
    platformId: current.platformId,
    customPlatform: current.customPlatform,
    feePercent: current.feePercent,
    feeFixed: current.feeFixed,
    shipping: current.shipping,
    costsExtra: current.costsExtra,
    sold: current.sold,
    active: current.active,
    comps: current.comps,
    certainty: current.certainty,
    risk: current.risk,
    target: current.target,
    days: current.days
  });
  const url = `${location.origin}${location.pathname}#deal=${encodeURIComponent(params.toString())}`;
  const scoreText = current.hasEvidence ? `Eingabe-Score ${current.score}/100 · ` : 'Nur Rechencheck · ';
  const text = `DINAVO ${current.product || 'Deal'}: ${scoreText}${current.verdict}`;
  if (navigator.share) {
    try {
      await navigator.share({ title: 'DINAVO DealCheck', text, url });
      $('actionStatus').textContent = 'Deal wurde geteilt.';
    } catch (_) {}
  } else {
    try {
      await navigator.clipboard.writeText(url);
      $('actionStatus').textContent = 'Deal-Link wurde kopiert.';
    } catch (_) {
      $('actionStatus').textContent = 'Teilen ist in diesem Browser nicht verfügbar.';
    }
  }
};

$('shareBeta').onclick = async () => {
  const url = `${location.origin}${location.pathname}`;
  const text = 'Lohnt sich der Deal? Prüfe Einkauf, Verkauf, Gebühren, Gewinn und ROI kostenlos mit DINAVO – ohne Anmeldung.';
  const status = $('shareBetaStatus');
  status.textContent = '';
  if (navigator.share) {
    try {
      await navigator.share({ title: 'DINAVO – Deal einfach prüfen', text, url });
      status.textContent = 'Danke fürs Teilen.';
    } catch (_) {}
  } else {
    try {
      await navigator.clipboard.writeText(`${text} ${url}`);
      status.textContent = 'Link und Text wurden kopiert.';
    } catch (_) {
      status.textContent = 'Teilen ist in diesem Browser nicht verfügbar.';
    }
  }
};

$('exportJson').onclick = downloadBackup;
$('backupNow').onclick = downloadBackup;
$('backupLater').onclick = () => {
  STORE.acknowledgeBackupReminder();
  $('backupStatus').textContent = 'Backup-Erinnerung verschoben. Nach fünf weiteren gespeicherten Deals erscheint sie erneut.';
  renderDataSafety();
};

$('exportCsv').onclick = () => {
  const rows = [
    ['Produkt', 'Plattform', 'Einkauf', 'Verkauf', 'Gebühr', 'Versand', 'Weitere Kosten', 'Gesamtkosten', 'Eingabe-Score', 'Signal', 'ROI', 'Qualität der Angaben'],
    ...getWatch().map(deal => [
      deal.product, platformLabel(deal.platformId, deal.customPlatform), deal.buy, deal.sell, deal.feeAmount, deal.shipping,
      deal.costsExtra, deal.costs, dealHasEvidence(deal) ? deal.score : '', deal.verdict,
      deal.buy > 0 ? Number(deal.roi || 0).toFixed(1) : '', deal.quality
    ])
  ];
  download('dinavo-watchlist.csv', `\ufeff${rows.map(row => row.map(csv).join(';')).join('\n')}`, 'text/csv;charset=utf-8');
};

$('importJson').onclick = () => $('importFile').click();
$('importFile').onchange = async event => {
  const file = event.target.files?.[0];
  if (!file) return;
  try {
    const payload = JSON.parse(await file.text());
    const result = STORE.importData(payload);
    if (result.valid === false) throw new Error('Kein DINAVO-Backup');
    renderStoredData();
    calculate();
    $('backupStatus').textContent = `Backup geprüft und geladen: ${result.imported} neue Deals.`;
  } catch (_) {
    alert('Backup konnte nicht gelesen werden.');
  } finally {
    event.target.value = '';
  }
};

$('clearWatch').onclick = () => {
  if (!confirm('Alle offenen, lokal gespeicherten Deals wirklich löschen?')) return;
  STORE.getOpenDeals().forEach(deal => STORE.removeDeal(deal.id));
  renderStoredData();
};

$('saveForecast').onclick = () => saveCurrentDeal('outcomeHint');

$('saveOutcome').onclick = () => {
  const id = $('selectedForecast').value;
  const forecast = getForecasts().find(item => item.id === id);
  if (!forecast) {
    $('outcomeHint').textContent = 'Bitte zuerst eine vorgemerkte Erwartung auswählen.';
    return;
  }
  const sold = $('actualSold').value === 'true';
  const actualDays = num('actualDays');
  const actualMinutes = num('actualMinutes');
  if (actualDays < 1) {
    $('outcomeHint').textContent = 'Bitte tatsächliche Verkaufstage eintragen.';
    return;
  }
  if (actualMinutes < 1) {
    $('outcomeHint').textContent = 'Bitte deinen Arbeitsaufwand in Minuten eintragen.';
    return;
  }
  const saved = STORE.closeDeal(id, {
    closedAt: new Date().toISOString(),
    sold,
    sell: sold ? num('actualSell') : 0,
    costs: num('actualCost'),
    days: actualDays,
    minutes: actualMinutes,
    note: $('actualNote').value.trim()
  });
  if (!saved) {
    $('outcomeHint').textContent = 'Das Ergebnis konnte nicht gespeichert werden.';
    return;
  }
  window.dinavoFactors.recalc();
  $('selectedForecast').value = '';
  renderStoredData();
  calculate();
  $('outcomeHint').textContent = 'Tatsächliches Ergebnis wurde nur lokal gespeichert.';
};

$('exportOutcomes').onclick = () => {
  const rows = [
    ['Produkt', 'Plattform', 'Verkauft', 'Erwarteter Verkauf', 'Tatsächlicher Verkauf', 'Erwarteter Gewinn', 'Tatsächlicher Gewinn', 'Erwartete Tage', 'Tatsächliche Tage', 'Minuten', 'Stundenlohn', 'Notiz'],
    ...getOutcomes().map(outcome => [
      outcome.product, platformLabel(outcome.platformId, outcome.customPlatform), outcome.sold ? 'Ja' : 'Nein', outcome.expectedSell,
      outcome.actualSell, outcome.expectedProfit, outcome.actualProfit, outcome.expectedDays, outcome.actualDays,
      outcome.actualMinutes, Number(outcome.actualHourlyRate || 0).toFixed(2), outcome.note
    ])
  ];
  download('dinavo-ergebnisse.csv', `\ufeff${rows.map(row => row.map(csv).join(';')).join('\n')}`, 'text/csv;charset=utf-8');
};

$('clearAllData').onclick = () => {
  if (!confirm('Wirklich alle lokal gespeicherten Deals, Ergebnisse, Faktoren, Regeln und Einstellungen löschen?')) return;
  STORE.clearAllData();
  settings = STORE.getSettings();
  const rules = getRules();
  $('ruleProfit').value = rules.minProfit;
  $('ruleRoi').value = Math.round(rules.minRoi * 100);
  $('ruleRisk').value = rules.maxRisk;
  $('ruleQuality').value = rules.minDataQuality;
  $('defaultPlatform').value = settings.defaultPlatformId;
  applyPlatformProfile(settings.defaultPlatformId);
  renderStoredData();
  calculate();
  $('privacyDeleteStatus').textContent = 'Alle DINAVO-Daten wurden auf diesem Gerät gelöscht.';
};

let shared = new URLSearchParams();
if (location.hash.startsWith('#deal=')) {
  try { shared = new URLSearchParams(decodeURIComponent(location.hash.slice(6))); } catch (_) {}
}
const incoming = shared;
const sharedFields = [
  'product', 'country', 'buy', 'sell', 'platformId', 'platform', 'customPlatform', 'feePercent', 'feeFixed', 'shipping',
  'costsExtra', 'cost', 'sold', 'active', 'comps', 'certainty', 'risk', 'target', 'days'
];
const hasSharedDeal = sharedFields.some(key => incoming.has(key));

if (hasSharedDeal) {
  if (incoming.has('country')) applyCountry(incoming.get('country'));
  const incomingPlatform = incoming.get('platformId') || incoming.get('platform') || (incoming.has('cost') ? 'custom' : settings.defaultPlatformId);
  applyPlatformProfile(incomingPlatform);
  ['product', 'buy', 'sell', 'customPlatform', 'feePercent', 'feeFixed', 'shipping', 'costsExtra', 'sold', 'active', 'comps', 'certainty', 'risk', 'target', 'days'].forEach(key => {
    if (incoming.has(key) && $(key)) $(key).value = incoming.get(key);
  });
  if (incoming.has('feePercent')) {
    const sharedRate = Math.max(0, Number(incoming.get('feePercent')) || 0);
    $('feePercent').value = sharedRate <= 1 ? round(sharedRate * 100, 2) : sharedRate;
  }
  if (!incoming.has('costsExtra') && incoming.has('cost')) $('costsExtra').value = incoming.get('cost');
} else {
  $('product').value = '';
  $('buy').value = '';
  $('sell').value = '';
}

const rules = getRules();
$('ruleProfit').value = rules.minProfit;
$('ruleRoi').value = Math.round(rules.minRoi * 100);
$('ruleRisk').value = rules.maxRisk;
$('ruleQuality').value = rules.minDataQuality;
syncActualSaleState();
setupResponsiveEnhancements();
renderStoredData();
calculate();
