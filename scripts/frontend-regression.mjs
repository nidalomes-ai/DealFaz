import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const legalPagePaths = [
  'impressum/index.html',
  'datenschutz/index.html',
  'nutzungsbedingungen/index.html'
];
const knowledgePagePaths = [
  'reselling-rechner/index.html',
  'maximaler-einkaufspreis/index.html',
  'roi-reselling/index.html',
  'sell-through/index.html'
];
const [html, app, analyticsSource, storeSource, css, headers, vercelConfig, firebaseConfig, netlifyConfig, renderConfig, knowledgePages, legalPages] = await Promise.all([
  readFile(new URL('index.html', root), 'utf8'),
  readFile(new URL('app.js', root), 'utf8'),
  readFile(new URL('analytics.js', root), 'utf8'),
  readFile(new URL('data-store.js', root), 'utf8'),
  readFile(new URL('style.css', root), 'utf8'),
  readFile(new URL('_headers', root), 'utf8'),
  readFile(new URL('vercel.json', root), 'utf8'),
  readFile(new URL('firebase.json', root), 'utf8'),
  readFile(new URL('netlify.toml', root), 'utf8'),
  readFile(new URL('render.yaml', root), 'utf8'),
  Promise.all(knowledgePagePaths.map(path => readFile(new URL(path, root), 'utf8'))),
  Promise.all(legalPagePaths.map(path => readFile(new URL(path, root), 'utf8')))
]);
const sitemap = await readFile(new URL('sitemap.xml', root), 'utf8');

const idMatches = [...html.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]);
assert.equal(new Set(idMatches).size, idMatches.length, 'HTML IDs must be unique');

const appIds = [...app.matchAll(/\$\('([^']+)'\)/g)].map(match => match[1]);
const missingIds = [...new Set(appIds)].filter(id => !idMatches.includes(id));
assert.deepEqual(missingIds, [], `Every app.js element reference must exist: ${missingIds.join(', ')}`);
assert.doesNotMatch(html, /simple-ui\.js/, 'The old competing calculator must not run beside app.js');
assert.match(html, /id="exampleDeal"[^>]*>Beispiel-Deal einsetzen<\/button>/, 'The calculator must expose a working example action');
assert.match(
  html,
  /<details class="dnv-more">[\s\S]*?<summary>Genauer rechnen <span>optional<\/span><\/summary>[\s\S]*?id="sold"[\s\S]*?id="active"[\s\S]*?id="comps"[\s\S]*?id="certainty"[\s\S]*?id="risk"[\s\S]*?id="target"[\s\S]*?id="days"[\s\S]*?<\/details>/,
  'The optional market and target fields must remain in the second detail level'
);
assert.doesNotMatch(html, /eu\.i\.posthog\.com|posthog\.capture/, 'Analytics must never run directly from HTML');
assert.match(html, /<script src="\/analytics\.js" defer><\/script>/, 'The local pageview counter must be loaded');
assert.doesNotMatch(html, /analytics(?:Consent|Settings|Accept|Reject)|Besucherzählung erlauben/, 'No analytics prompt may remain');
assert.match(analyticsSource, /fetch\(COUNT_ENDPOINT/, 'The client must use only the same-origin count endpoint');
assert.match(analyticsSource, /credentials: 'omit'/, 'The count request must omit credentials');
assert.match(analyticsSource, /referrerPolicy: 'no-referrer'/, 'The count request must omit the referrer');
assert.doesNotMatch(analyticsSource, /posthog|localStorage|sessionStorage|document\.|cookieStore|window\.|location\.(?:hash|search|href)/i, 'The client must not read or persist visitor data or contact analytics vendors');
assert.doesNotMatch(analyticsSource, /HIER_TOKEN_EINSETZEN/, 'A misleading active placeholder must not ship');
assert.doesNotMatch(app, /onclick="/, 'Generated controls must comply with the script-src CSP');
assert.doesNotMatch(html + app, /\sstyle="/i, 'Inline styles must not weaken the style-src CSP');
assert.match(css, /\.moneyInput input,[^}]*\.moneyValue\{color:var\(--green\)!important/, 'Money styling must be green');
assert.match(css, /--bg:\s*#09111f/, 'The DINAVO dark background token must stay enabled');
assert.match(css, /--surface:\s*#101c30/, 'The DINAVO surface token must stay enabled');
assert.match(css, /--accent:\s*#4da3ff/, 'DINAVO must use the single blue accent token');
assert.match(html, /<div class="app" data-app>[\s\S]*class="panel easyCheck form"[^>]*data-form[\s\S]*id="resultCard"[^>]*data-result/, 'Calculator and result must share the responsive app layout');
assert.match(html, /<nav class="tabbar" data-tabbar[\s\S]*>Prüfen<[\s\S]*>Meine Deals<[\s\S]*>Mehr</, 'Mobile navigation must expose the three primary destinations');
assert.match(html, /<footer class="siteFooter" data-legal>[\s\S]*href="\/impressum\/"[\s\S]*href="\/datenschutz\/"[\s\S]*href="\/nutzungsbedingungen\/"/, 'The homepage must expose only the compact legal footer');
assert.doesNotMatch(html, /id="(?:imprint|privacy|terms|liability)"|class="legalPage"/, 'Full legal documents must not remain embedded on the homepage');
assert.match(html, /DINAVO ist eine Rechenhilfe und ersetzt keine Kauf-, Rechts-, Steuer- oder Finanzberatung/, 'The homepage disclaimer must stay visible');
for (const [index, page] of knowledgePages.entries()) {
  const route = `/${knowledgePagePaths[index].replace(/index\.html$/, '')}`;
  assert.match(page, /<meta name="robots" content="index,follow">/, `${route} must stay publicly indexable`);
  assert.match(page, /<h1>[^<]+(?:<br>)?[^<]*<\/h1>/, `${route} must expose a visible primary heading`);
  assert.match(html, new RegExp(`href="${route.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`), `${route} must remain visible in homepage navigation`);
  assert.match(sitemap, new RegExp(`<loc>https://dealfaz\\.dealfaz-social\\.workers\\.dev${route.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}</loc>`), `${route} must remain in the public sitemap`);
}
const publicMarkup = [html, ...knowledgePages, ...legalPages].join('\n');
const visiblePublicText = publicMarkup
  .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
  .replace(/<[^>]+>/g, ' ');
assert.doesNotMatch(visiblePublicText, /dealfaz/i, 'The retired DealFaz name must not remain in visible website text');
assert.doesNotMatch(publicMarkup, /<(?:s|del)(?:\s|>)/i, 'Public content must not contain struck-through posts or text');
assert.doesNotMatch(css, /text-decoration(?:-line)?\s*:\s*line-through/i, 'Public styling must not strike through posts or text');
for (const [index, page] of legalPages.entries()) {
  const route = `/${legalPagePaths[index].replace(/index\.html$/, '')}`;
  assert.match(page, new RegExp(`<link rel="canonical" href="https://dealfaz\\.dealfaz-social\\.workers\\.dev${route}"`), `${route} must have its production canonical`);
  assert.match(page, /<h1>[^<]+<\/h1>/, `${route} must have one clear page heading`);
  assert.match(page, /href="\/impressum\/"/, `${route} must link to the imprint`);
  assert.match(page, /href="\/datenschutz\/"/, `${route} must link to privacy information`);
  assert.match(page, /href="\/nutzungsbedingungen\/"/, `${route} must link to the terms`);
  assert.doesNotMatch(page, /<script\b/i, `${route} must stay static and tracking-free`);
}
const privacy = legalPages[1];
assert.match(privacy, /Cloudflare, Inc\./, 'Privacy information must identify the hosting recipient');
assert.match(privacy, /cloudflare-customer-dpa/, 'Privacy information must link to Cloudflare transfer safeguards');
assert.match(privacy, /Fragment hinter dem Zeichen „#“/, 'Privacy information must explain private fragment-based sharing');
assert.match(privacy, /systemeigene Teilen-Funktion/, 'Privacy information must explain the device share sheet');
assert.match(privacy, /Artikelbezeichnung als Suchbegriff/, 'Privacy information must disclose outbound marketplace searches');
assert.match(privacy, /JSON-Backups und CSV-Dateien/, 'Privacy information must explain local import and export');
assert.match(privacy, /Google \(Gmail\)/, 'Privacy information must identify the email provider');
assert.match(privacy, /mail@datenschutzzentrum\.de/, 'Privacy information must identify the competent supervisory authority');
assert.match(privacy, /§ 25 Abs\. 2 Nr\. 2 TDDDG/, 'The local privacy choice must be explained as a requested setting');
assert.match(privacy, /Stand: 13\. September 2026/, 'Privacy information must expose its revision date');
assert.match(privacy, /revidierten Schweizer Datenschutzgesetzes \(DSG\)/, 'Privacy information must cover the Swiss market');
assert.match(privacy, /Abständen von fünf weiteren gespeicherten Deals/, 'Privacy information must explain recurring local backup reminders');
assert.match(privacy, /<h2 id="reichweitenmessung">4\. Einfache Seitenaufrufzählung ohne Einwilligungsabfrage<\/h2>/);
assert.match(privacy, /Art\. 6 Abs\. 1 lit\. f DSGVO/);
assert.match(privacy, /weder Cookies noch der lokale Website-Speicher/);
assert.match(privacy, /weder die IP-Adresse noch Browserangaben des Besuchers/);
assert.doesNotMatch(privacy, /Art\. 6 Abs\. 1 lit\. a DSGVO|Analytics-Auswahl|ausdrücklich zustimmst/);
assert.doesNotMatch(app, /new URLSearchParams\(location\.search\)/, 'Deal values must never be restored from request query parameters');
assert.match(html, /id="profit"[^>]*data-amount/, 'Profit must be the stable-width primary amount');
assert.match(html, /id="verdictReason"[^>]*data-verdict-reason/, 'The verdict must include a plain-language reason');
assert.match(html, /id="resultCosts"[^>]*class="[^"]*moneyValue/, 'Total costs must be visible beside profit and ROI');
assert.match(html, /data-secondary>[\s\S]*?<div id="personalEstimate" data-factor hidden role="status"><\/div>/, 'The personal correction factor must sit directly below profit and ROI');
assert.doesNotMatch(html, /id="factorPanel"[^>]*data-factor/, 'The history factor summary must not capture the primary factor selector');
assert.match(app, /function dinavoShowFactor\(estimate\)/, 'The factor result renderer must exist');
assert.match(app, /dinavoShowFactor\(\{ buy, sell, costs, days \}\)/, 'The calculator must update the factor result');
assert.match(app, /window\.dinavoFactors\.recalc\(\)/, 'Saving an actual result must recalculate factors');
assert.match(storeSource, /global\.dinavoFactors = Object\.freeze/, 'The factor API must be available globally');
assert.match(app, /window\.dinavoVerdict = function dinavoVerdict/, 'The responsive verdict helper must exist in the CSP-safe external script');
assert.match(app, /\$\(UI\.example\)\.addEventListener\('click',[\s\S]*?fillDemoDeal\(\);[\s\S]*?calculate\(\);/, 'The example action must fill the configured fields and recalculate');
assert.match(app, /new IntersectionObserver\(entries =>/, 'The mobile tab bar must track the visible section');
assert.doesNotMatch(app, /\)\.observe;/, 'No unused IntersectionObserver may be created');
const heroMetrics = html.match(/<div class="heroNumbers"[^>]*>([\s\S]*?)<\/div>\s*<div id="personalEstimate"/)?.[1] || '';
assert.match(heroMetrics, /id="profit"/, 'Profit must be a primary metric');
assert.match(heroMetrics, /id="roi"/, 'ROI must be a primary metric');
assert.doesNotMatch(heroMetrics, /id="score"/, 'Score must stay inside the expanded details');
for (const page of [html, ...knowledgePages]) {
  const withoutStyledAmounts = page.replace(/<[^>]+class="[^"]*moneyValue[^"]*"[^>]*>\s*[-+]?\d[\d.,]*\s*€\s*<\/[^>]+>/g, '');
  assert.doesNotMatch(withoutStyledAmounts, /[-+]?\d[\d.,]*\s*€/, 'Every visible euro amount must use the green money class');
}

const structuredData = html.match(/<script type="application\/ld\+json">([^<]+)<\/script>/)?.[1];
assert.ok(structuredData, 'Structured application data must exist');
const structuredDataHash = createHash('sha256').update(structuredData).digest('base64');
assert.match(headers, new RegExp(`script-src[^;]*'sha256-${structuredDataHash.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}'`), 'Cloudflare CSP must allow only the exact structured-data block');
assert.match(vercelConfig, new RegExp(`script-src[^;]*'sha256-${structuredDataHash.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}'`), 'Vercel fallback CSP must match the structured-data hash');
for (const [name, config] of [
  ['Cloudflare', headers],
  ['Vercel', vercelConfig],
  ['Firebase', firebaseConfig],
  ['Netlify', netlifyConfig],
  ['Render', renderConfig]
]) {
  assert.doesNotMatch(config, /unsafe-inline/, `${name} CSP must not allow inline styles`);
  assert.match(config, new RegExp(`script-src[^;]*'sha256-${structuredDataHash.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}'`), `${name} CSP must allow only the exact structured-data block`);
  assert.doesNotMatch(config, /posthog/i, `${name} CSP must not expose PostHog to browsers`);
  assert.match(config, /connect-src 'self';/, `${name} CSP must allow only same-origin browser connections`);
  assert.match(config, /Cache-Control[\s\S]{0,120}public, max-age=0, must-revalidate, no-transform/, `${name} must block automatic HTML transformation`);
}
assert.match(headers, /Cache-Control: public, max-age=0, must-revalidate, no-transform/, 'Cloudflare responses must block automatic HTML injection');
const parsedFirebaseConfig = JSON.parse(firebaseConfig);
assert.equal(parsedFirebaseConfig.hosting.public, 'firebase-retirement', 'Firebase must publish only the retirement surface');
assert.deepEqual(parsedFirebaseConfig.hosting.redirects, [{
  source: '**',
  destination: 'https://dealfaz.dealfaz-social.workers.dev/',
  type: 301
}], 'Firebase must permanently redirect every legacy route to DINAVO');
assert.match(css, /@media\(max-width:680px\)\{[^}]*main\{/, 'A narrow-screen layout must exist');
assert.match(css, /\.advancedGrid,\.heroNumbers,[^}]*\{grid-template-columns:1fr\}/, 'Calculator grids must collapse on mobile');
assert.match(css, /@media\(max-width:680px\)\{\.costSummary\{grid-template-columns:1fr 1fr\}/, 'Cost summary must remain compact on mobile');
assert.match(css, /\[data-form\]\{order:1\}[\s\S]*\[data-result\]\{order:2\}/, 'The mobile flow must show the form before its result');
assert.match(css, /button:not\(\.secondary\):not\(\.danger\),\.btn,a\.btn\{[\s\S]*?color:#06101d/, 'Primary blue actions must use high-contrast dark text');
assert.match(html, /id="basisStatus"[^>]*data-basis="empty"/, 'The result must disclose whether it is only calculated or supported by evidence');
assert.match(html, /id="actionStatus"[^>]*role="status"/, 'Save, copy and share actions must provide visible feedback');

const labelledIds = new Set([...html.matchAll(/<label\b[^>]*\bfor="([^"]+)"/g)].map(match => match[1]));
const visibleControls = [...html.matchAll(/<(input|select|textarea)\b([^>]*)>/g)]
  .filter(([, , attributes]) => !/\btype="hidden"/.test(attributes) && !/\bhidden\b/.test(attributes))
  .map(([, , attributes]) => attributes.match(/\bid="([^"]+)"/)?.[1])
  .filter(Boolean);
const unlabelledControls = visibleControls.filter(id => !labelledIds.has(id));
assert.deepEqual(unlabelledControls, [], `Every visible input must have a label: ${unlabelledControls.join(', ')}`);

for (const requiredId of [
  'platform', 'feePercent', 'feeFixed', 'feeAmount', 'shipping', 'costsExtra', 'costAmount',
  'country', 'customPlatform', 'actualMinutes', 'defaultPlatform', 'currencyDisplay', 'profitYtd', 'profitYtdYear',
  'saveForResult', 'openOutcomes', 'resultFollowup', 'dataSafetyNotice', 'backupNow', 'backupLater', 'openDealCount',
  'profitMetricLink', 'roiMetricLink', 'maxBuyMetricLink', 'sellRateMetricLink', 'verdictReason', 'resultCosts',
  'battleAHint'
]) {
  assert.ok(idMatches.includes(requiredId), `Required extended data field #${requiredId} must exist`);
}

const localValues = new Map();
globalThis.localStorage = {
  getItem(key) {
    return localValues.has(key) ? localValues.get(key) : null;
  },
  setItem(key, value) {
    localValues.set(key, String(value));
  },
  removeItem(key) {
    localValues.delete(key);
  }
};

await import('../data-store.js');
const store = globalThis.DEALFAZ_STORE;
assert.deepEqual(store.UI, {
  product: 'product', buy: 'buy', sell: 'sell', platform: 'platform',
  feePct: 'feePercent', feeFix: 'feeFixed', shipping: 'shipping',
  extra: 'costsExtra', mount: 'resultCard', example: 'exampleDeal'
}, 'The configured UI IDs must match the existing DINAVO form');
for (const id of Object.values(store.UI)) {
  assert.ok(idMatches.includes(id), `Configured UI target #${id} must exist`);
}
for (const field of store.FIELDS) {
  const input = [...html.matchAll(/<input\b[^>]*>/g)].map(match => match[0]).find(tag => tag.includes(`id="${field.id}"`));
  assert.ok(input, `Configured field #${field.id} must exist`);
  assert.match(input, new RegExp(`inputmode="${field.inputmode}"`), `#${field.id} must request the configured mobile keyboard`);
}

class FakeElement {
  constructor(id, tagName, attributes = '') {
    this.id = id;
    this.tagName = tagName.toUpperCase();
    this.value = attributes.match(/\bvalue="([^"]*)"/)?.[1] || '';
    this.className = attributes.match(/\bclass="([^"]*)"/)?.[1] || '';
    this.dataset = {};
    const legal = attributes.match(/\bdata-legal="([^"]*)"/)?.[1];
    if (legal) this.dataset.legal = legal;
    this.hidden = false;
    this.disabled = false;
    this.innerHTML = '';
    this.textContent = '';
    this.firstChild = { nodeValue: '' };
    this.listeners = new Map();
    this.classes = new Set(this.className.split(/\s+/).filter(Boolean));
    this.classList = {
      toggle: (name, force) => {
        if (force) this.classes.add(name);
        else this.classes.delete(name);
        this.className = [...this.classes].join(' ');
      }
    };
  }

  addEventListener(type, listener) {
    const listeners = this.listeners.get(type) || [];
    listeners.push(listener);
    this.listeners.set(type, listeners);
  }

  focus() {}

  async dispatch(type) {
    for (const listener of this.listeners.get(type) || []) await listener({ target: this });
  }

  click() {}
}

const elements = new Map();
for (const match of html.matchAll(/<([a-z][\w-]*)([^>]*\bid="([^"]+)"[^>]*)>/gi)) {
  elements.set(match[3], new FakeElement(match[3], match[1], match[2]));
}
elements.get('actualSold').value = 'true';
elements.get('country').value = 'DE';

const checkInputIds = [
  'product', 'buy', 'sell', 'cost', 'feePercent', 'feeFixed', 'shipping', 'costsExtra',
  'sold', 'active', 'comps', 'certainty', 'risk', 'target', 'days'
];
const battleInputIds = ['bName', 'bBuy', 'bSell', 'bCost', 'bRisk', 'bDays'];

globalThis.document = {
  getElementById(id) {
    return elements.get(id) || null;
  },
  querySelectorAll(selector) {
    if (selector === '#check input') return checkInputIds.map(id => elements.get(id));
    if (selector === '#battle input') return battleInputIds.map(id => elements.get(id));
    if (selector === '.legalPage') return [...elements.values()].filter(element => element.classes.has('legalPage'));
    if (selector === '[data-legal]') return [...elements.values()].filter(element => element.dataset.legal);
    return [];
  },
  createElement(tagName) {
    return new FakeElement('', tagName);
  }
};

globalThis.location = {
  origin: 'http://127.0.0.1:4173',
  pathname: '/',
  search: '',
  hash: ''
};
let clipboardText = '';
Object.defineProperty(globalThis, 'navigator', {
  configurable: true,
  value: { clipboard: { async writeText(value) { clipboardText = value; } } }
});
globalThis.confirm = () => true;
globalThis.alert = () => {};
globalThis.window = {
  DEALFAZ_STORE: store,
  dinavoFactors: globalThis.dinavoFactors,
  addEventListener() {}
};

await import(`../app.js?frontend-regression=${Date.now()}`);

assert.equal(elements.get('product').value, '', 'A new visitor must start with an empty real deal');
assert.equal(elements.get('buy').value, '');
assert.equal(elements.get('sell').value, '');
assert.equal(elements.get('platform').value, 'ebay_privat');
assert.equal(elements.get('battleAHint').hidden, false, 'Deal A must explain where its values come from while empty');
assert.equal(elements.get('battleWinner').textContent, 'Trage zuerst Deal A oben vollständig ein.');
assert.equal(elements.get('feePercent').value, '', 'Platform selection must not inject a stale fee default');
assert.equal(Number(elements.get('cost').value), 0);
assert.equal(elements.get('profitMetricLink').href, '/reselling-rechner/');
assert.equal(elements.get('roiMetricLink').href, '/roi-reselling/');
elements.get('country').value = 'CH';
await elements.get('country').dispatch('change');
assert.equal(store.getSettings().country, 'CH');
assert.equal(store.getSettings().currency, 'CHF');
assert.match(elements.get('platform').innerHTML, /Ricardo/);
assert.match(elements.get('platform').innerHTML, /tutti/);
assert.equal(elements.get('currencyDisplay').textContent, 'CHF · Schweizer Franken');
elements.get('country').value = 'DE';
await elements.get('country').dispatch('change');

elements.get('save').onclick();
assert.equal(store.getDeals().length, 0, 'An incomplete deal must never be stored');

await elements.get('exampleDeal').dispatch('click');
assert.equal(elements.get('product').value, store.DEMO_DEAL.name, 'The example button must fill the configured product field');
assert.equal(Number(elements.get('buy').value), store.DEMO_DEAL.buy, 'The example button must fill the configured buy field');
assert.equal(Number(elements.get('sell').value), store.DEMO_DEAL.sell, 'The example button must fill the configured sell field');
assert.equal(elements.get('platform').value, store.DEMO_DEAL.platformId, 'The example button must fill the configured platform field');
assert.equal(elements.get('profit').textContent, '25,76 €', 'The example button must recalculate the visible result');
assert.equal(elements.get('resultCosts').textContent, '19,24 €', 'The result must show all calculated costs');
assert.match(elements.get('verdictReason').textContent, /Vergleichsdaten|ROI/, 'The result must explain its verdict');
assert.equal(elements.get('battleAHint').hidden, true, 'The Deal A hint must disappear once the source deal is complete');
assert.match(elements.get('resultCard').className, /\bis-(good|warn|bad)\b/, 'The result card must expose a visible state class');
assert.equal(elements.get('resultCard').dataset.state, 'good');
await elements.get('product').dispatch('beforeinput');

elements.get('product').value = 'Kostenloser Schrank';
elements.get('buy').value = '0';
elements.get('sell').value = '100';
await elements.get('sell').dispatch('input');
assert.equal(elements.get('verdict').textContent, 'RECHNET SICH', 'A free acquisition must be a valid completed deal');
assert.equal(elements.get('profit').textContent, '100,00 €');
assert.equal(elements.get('roi').textContent, 'nicht definiert', 'ROI must not pretend to be 0% when the purchase price is zero');
assert.equal(elements.get('scoreCard').hidden, true, 'Score must stay hidden without market evidence');
assert.equal(elements.get('basisStatus').dataset.basis, 'calculation');
await elements.get('copy').onclick();
assert.match(clipboardText, /Nur Rechencheck/);
assert.doesNotMatch(clipboardText, /Score|\/100/, 'Copied checks without evidence must not expose a score');
elements.get('save').onclick();
assert.match(elements.get('watch').innerHTML, /nur gerechnet/);
assert.doesNotMatch(elements.get('watch').innerHTML, /Score \d+\/100/, 'Stored checks without evidence must not expose a score');
assert.equal(elements.get('dataSafetyNotice').hidden, false, 'The first saved deal must explain local-only storage');
elements.get('backupLater').onclick();
assert.equal(elements.get('dataSafetyNotice').hidden, true, 'The first reminder can be postponed without losing data');
store.clearAllData();

elements.get('product').value = 'Versand-Test';
elements.get('buy').value = '60';
elements.get('sell').value = '90';
elements.get('target').value = '40';
elements.get('shipping').value = '12';
elements.get('platform').value = 'kleinanzeigen_privat';
await elements.get('platform').dispatch('change');
assert.equal(elements.get('shipping').value, '12', 'Platform switches must keep entered shipping');
assert.equal(elements.get('profit').textContent, '18,00 €');
assert.equal(elements.get('roi').textContent, '30.0 %');
assert.equal(elements.get('verdict').textContent, 'PREIS PRÜFEN');
assert.match(elements.get('platformNote').innerHTML, /Versand bleibt unverändert/);
elements.get('feePercent').value = '11';
elements.get('feeFixed').value = '2';
elements.get('shipping').value = '0';
elements.get('platform').value = 'ebay_privat';
await elements.get('platform').dispatch('change');
assert.equal(elements.get('feePercent').value, '');
assert.equal(elements.get('feeFixed').value, '');
assert.equal(elements.get('shipping').value, '0', 'An explicit zero is a valid shipping input');
elements.get('shipping').value = '12';
elements.get('country').value = 'AT';
await elements.get('country').dispatch('change');
assert.equal(elements.get('shipping').value, '', 'A market/currency change resets shipping');
elements.get('country').value = 'DE';
await elements.get('country').dispatch('change');

elements.get('product').value = 'Testschuh';
elements.get('buy').value = '50';
elements.get('sell').value = '100';
elements.get('platform').value = 'ebay_gewerblich';
await elements.get('platform').dispatch('change');
assert.equal(elements.get('feePercent').value, '');
assert.equal(elements.get('feeFixed').value, '');
assert.equal(elements.get('shipping').value, '');
elements.get('feePercent').value = '12';
elements.get('feeFixed').value = '0.45';
elements.get('shipping').value = '4.99';

elements.get('costsExtra').value = '3';
await elements.get('costsExtra').dispatch('input');
assert.equal(Number(elements.get('cost').value), 20.44);
assert.equal(elements.get('feeAmount').textContent, '12,45 €');
assert.equal(elements.get('costAmount').textContent, '20,44 €');
assert.equal(elements.get('profit').textContent, '29,56 €');

elements.get('save').onclick();
let [saved] = store.getOpenDeals();
assert.equal(saved.estimate.platformId, 'ebay_gewerblich');
assert.equal(saved.estimate.feeAmount, 12.45);
assert.equal(saved.estimate.costs, 20.44);

await globalThis.window.chooseForecast(0);
elements.get('actualSell').value = '78';
elements.get('actualCost').value = '21.10';
elements.get('actualDays').value = '34';
elements.get('actualMinutes').value = '45';
elements.get('saveOutcome').onclick();

const [closed] = store.getClosedDeals();
assert.equal(closed.actual.minutes, 45);
assert.equal(closed.actual.sell, 78);
assert.equal(closed.actual.costs, 21.10);
assert.equal(store.getSettings().profitYtd, 6.9);
assert.match(elements.get('outcomeList').innerHTML, /Stundenlohn/);
assert.match(elements.get('outcomeList').innerHTML, /moneyValue/);

const helperVerdict = globalThis.window.dinavoVerdict(10, 0.1);
assert.deepEqual(helperVerdict, { state: 'warn', text: 'Knapp' });
assert.equal(elements.get('resultCard').dataset.state, 'warn');
assert.equal(elements.get('verdict').textContent, 'Knapp');

assert.doesNotMatch(legalPages[0], /__DINAVO_PROJECT_EMAIL__|\[Projekt-Adresse eintragen\]/i, 'The imprint must contain the confirmed project email, never a placeholder');
assert.match(legalPages[0], /dinavo\.social@gmail\.com/i, 'The imprint must contain the confirmed DINAVO project email');
assert.match(legalPages[0], /href="mailto:[^"\s]+@[^"\s]+\.[^"\s]+"/, 'The imprint must contain a clickable project email');

console.log('frontend regression: ok');
