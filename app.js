import { identifyApp, findApps, collectReviews, resultMessage, reviewCount, filterReviews, toCsv, toJson } from './reviews.js';

const el = (id) => document.getElementById(id);
const countries = 'ar au at be br ca cl cn co cz dk eg fi fr de gr hk hu in id ie il it jp kr my mx nl nz no ph pl pt ro sa sg za es se ch tw th tr ae gb us vn'.split(' ');
const regionNames = new Intl.DisplayNames('en', { type: 'region' });
const countryName = (code) => regionNames.of(code.toUpperCase());
const country = el('country');
const input = el('app');
for (const code of countries.sort((a, b) => countryName(a).localeCompare(countryName(b), 'en'))) {
    country.add(new Option(countryName(code), code));
}
function selectCountry(code) {
    if (!/^[a-z]{2}$/.test(code ?? '')) return;
    if (![...country.options].some((option) => option.value === code)) country.add(new Option(countryName(code), code));
    country.value = code;
}
const params = new URLSearchParams(location.search);
selectCountry('us');
selectCountry(params.get('country')?.toLowerCase());
if (/^\d+$/.test(params.get('id') ?? '')) input.value = params.get('id');

for (let stars = 5; stars >= 1; stars--) el('rating').add(new Option(String(stars), String(stars)));
// The file has every column. The table shows only what helps you decide whether to download it.
const previewColumns = [
    ['Date', (row) => row.reviewedAt.slice(0, 10)], ['Stars', (row) => row.rating], ['Version', (row) => row.appVersion ?? ''],
    ['Title', (row) => row.title], ['Review', (row) => row.text],
];
for (const [name] of previewColumns) {
    const th = document.createElement('th');
    th.scope = 'col';
    th.textContent = name;
    el('headers').append(th);
}

let controller;
let rows = [];
let currentApp;
const status = (message) => { el('status').textContent = message; };
const filtered = () => filterReviews(rows, el('rating').value, el('keyword').value);

function renderPreview() {
    const matches = filtered();
    const preview = matches.slice(0, 50);
    el('matches').textContent = `${reviewCount(matches.length)} in the download` + (matches.length > preview.length ? `, first ${preview.length} shown here.` : '.');
    el('preview').replaceChildren();
    for (const row of preview) {
        const tr = el('preview').insertRow();
        for (const [, value] of previewColumns) tr.insertCell().textContent = value(row);
    }
}

function showResults(app, reviews) {
    currentApp = app;
    rows = reviews;
    const dates = rows.map((row) => row.reviewedAt.slice(0, 10)).sort();
    el('result-title').textContent = `${app.appName} (${countryName(app.country)})`;
    el('summary').textContent = reviewCount(rows.length) + (dates.length ? `, ${dates[0]} to ${dates.at(-1)}.` : '.');
    el('counts').textContent = [5, 4, 3, 2, 1].map((n) =>
        `${n} star${n === 1 ? '' : 's'}: ${rows.filter((row) => row.rating === n).length}`).join(', ');
    el('keyword').value = '';
    el('rating').value = '';
    renderPreview();
    el('older').hidden = rows.length < 500;
    el('results').hidden = false;
}

async function loadReviews(app, signal) {
    const result = await collectReviews(app, { signal, onProgress: ({ page, last, count }) =>
        status(`Page ${page} of ${last}, ${reviewCount(count)} so far`) });
    status(resultMessage(result, app.ratings));
    if (result.rows.length || result.answered) showResults(app, result.rows);
}

function listApps(apps) {
    for (const app of apps) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = `${app.appName} by ${app.developer}`;
        button.addEventListener('click', () => run((signal) => loadReviews(app, signal)));
        const li = document.createElement('li');
        li.append(button);
        el('choices').append(li);
    }
}

async function run(action) {
    if (controller) return;
    controller = new AbortController();
    for (const control of [input, country, el('submit')]) control.disabled = true;
    el('stop').hidden = false;
    el('choices').replaceChildren();
    el('results').hidden = true;
    try {
        await action(controller.signal);
    } catch (error) {
        status(controller.signal.aborted ? 'Stopped.' : error.message);
    } finally {
        controller = null;
        for (const control of [input, country, el('submit')]) control.disabled = false;
        el('stop').hidden = true;
    }
}

input.addEventListener('input', () => {
    el('choices').replaceChildren();
    try { selectCountry(identifyApp(input.value).country); } catch { /* Still typing. */ }
});
country.addEventListener('change', () => el('choices').replaceChildren());
el('search').addEventListener('submit', (event) => {
    event.preventDefault();
    run(async (signal) => {
        const query = identifyApp(input.value);
        status(`Looking in the App Store for ${countryName(country.value)}`);
        const apps = await findApps(query, country.value, { signal });
        signal.throwIfAborted();
        if (!apps.length) {
            status(query.term ? 'No matches. Try another name or country.' : `This app is not sold in ${countryName(country.value)}. Check the ID or choose another country.`);
        } else if (query.term) {
            status('Which one?');
            listApps(apps);
        } else {
            await loadReviews(apps[0], signal);
        }
    });
});
el('stop').addEventListener('click', () => controller?.abort());
el('rating').addEventListener('change', renderPreview);
el('keyword').addEventListener('input', renderPreview);

for (const format of ['csv', 'json']) {
    el(format).addEventListener('click', () => {
        const matches = filtered();
        const blob = format === 'csv' ? new Blob([toCsv(matches)], { type: 'text/csv;charset=utf-8' })
            : new Blob([toJson(matches)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `app-${currentApp.appId}-${currentApp.country}.${format}`;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
}
