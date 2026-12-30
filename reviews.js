const origin = 'https://itunes.apple.com';
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const maxPages = 10;
const pageSize = 50;
export const columns = [
    'reviewId', 'appId', 'appName', 'country', 'rating', 'title', 'text',
    'appVersion', 'reviewedAt', 'voteSum', 'voteCount',
];

export function identifyApp(input) {
    const value = input.trim();
    if (!value) throw new Error('Enter an app name, App Store link or numeric ID.');
    if (/^\d+$/.test(value)) return { appId: value };
    if (/^(?:https?:\/\/|apps\.apple\.com\/)/i.test(value)) {
        const link = value.includes('://') ? value : 'https://' + value;
        const url = URL.canParse(link) ? new URL(link) : null;
        const match = /^\/(?:(?<country>[a-z]{2})\/)?app\/(?:[^/]+\/)?id(?<id>\d+)\/?$/i.exec(url?.pathname ?? '');
        if (url?.hostname !== 'apps.apple.com' || !match) throw new Error('That link does not point to an app. It should look like apps.apple.com/us/app/name/id123.');
        return { appId: match.groups.id, country: match.groups.country?.toLowerCase() };
    }
    return { term: value };
}

class RequestFailure extends Error {}

async function readApple(makeUrl, parse, { fetchImpl = fetch, sleep = pause, signal } = {}) {
    for (let attempt = 0; ; attempt++) {
        if (attempt) await sleep(300);
        signal?.throwIfAborted();
        const deadline = AbortSignal.timeout(12000);
        const requestSignal = signal ? AbortSignal.any([signal, deadline]) : deadline;
        try {
            const response = await fetchImpl(makeUrl(attempt), { signal: requestSignal, credentials: 'omit', cache: 'no-store' });
            if (!response.ok) {
                const message = `Apple returned HTTP ${response.status}.`;
                if (response.status !== 429 && response.status < 500) throw new RequestFailure(message);
                throw new Error(message);
            }
            const value = parse(await response.json());
            if (value !== null || attempt === 4) return value;
        } catch (error) {
            signal?.throwIfAborted();
            if (error instanceof RequestFailure) throw error;
            if (attempt === 4) throw new RequestFailure('Could not read the response from Apple. Please try again.');
        }
    }
}

export function findApps(input, country, options) {
    const url = new URL(input.term ? '/search' : '/lookup', origin);
    url.search = new URLSearchParams(input.term
        ? { term: input.term, entity: 'software', limit: '8', country }
        : { id: input.appId, country, entity: 'software' });
    return readApple(() => url, ({ results }) => results
        .filter((app) => input.term || String(app.trackId) === input.appId)
        .map((app) => ({ appId: String(app.trackId), appName: app.trackName, developer: app.artistName, country, ratings: app.userRatingCount })), options);
}

function parsePage({ feed }, { appId, appName, country }) {
    if (!feed) throw new Error('Missing feed.');
    const link = [].concat(feed.link ?? []).find((item) => item?.attributes?.rel === 'last');
    const match = /\/page=(\d+)\//.exec(link?.attributes.href ?? '');
    const entries = [].concat(feed.entry ?? []).filter((entry) => entry?.['im:rating']);
    if (!entries.length && !match) return null;
    const rows = entries.map((entry) => {
        const rating = Number(entry['im:rating'].label);
        const date = Date.parse(entry.updated?.label);
        if (!entry.id?.label || !Number.isInteger(rating) || rating < 1 || rating > 5 || !Number.isFinite(date)) {
            throw new Error('Invalid review.');
        }
        return {
            reviewId: String(entry.id.label), appId, appName, country, rating,
            title: entry.title?.label ?? '', text: entry.content?.label ?? '',
            appVersion: entry['im:version']?.label ?? null, reviewedAt: new Date(date).toISOString(),
            voteSum: Number(entry['im:voteSum']?.label ?? 0), voteCount: Number(entry['im:voteCount']?.label ?? 0),
        };
    });
    return { rows, lastPage: match ? Number(match[1]) : null };
}

export async function collectReviews(app, { fetchImpl, sleep = pause, signal, onProgress = () => {} } = {}) {
    const rows = [];
    const blankPages = [];
    const failedPages = [];
    const seen = new Set();
    let answered = false;
    let last = maxPages;
    const token = crypto.randomUUID();
    try {
        for (let page = 1; page <= last; page++) {
            if (page > 1) await sleep(300);
            signal?.throwIfAborted();
            onProgress({ page, last, count: rows.length });
            const url = (attempt) => `${origin}/${app.country}/rss/customerreviews/page=${page}/id=${encodeURIComponent(app.appId)}/sortBy=mostRecent/json?r=${token}-${page}-${attempt}`;
            let result;
            try {
                result = await readApple(url, (json) => parsePage(json, app), { fetchImpl, sleep, signal });
            } catch (error) {
                if (!(error instanceof RequestFailure)) throw error;
                failedPages.push(page);
                continue;
            }
            if (!result) {
                blankPages.push(page);
                // An app with no reviews in a country gets the same blank feed as a feed that is down, so
                // resultMessage goes by the rating count instead. Two blank pages at the start is enough to stop asking.
                if (!answered && blankPages.length === 2) break;
                continue;
            }
            answered = true;
            if (result.lastPage !== null) last = Math.min(maxPages, result.lastPage);
            for (const row of result.rows.slice(0, pageSize)) {
                if (seen.has(row.reviewId)) continue;
                seen.add(row.reviewId);
                rows.push(row);
            }
        }
    } catch (error) {
        if (!signal?.aborted) throw error;
    }
    return { rows, blankPages, failedPages, answered, stopped: Boolean(signal?.aborted) };
}

export const reviewCount = (n) => `${n} review${n === 1 ? '' : 's'}`;

export function resultMessage({ rows, blankPages, failedPages, answered, stopped }, ratings) {
    const messages = [];
    if (stopped) messages.push(`Stopped. Kept ${reviewCount(rows.length)}.`);
    else if (!answered && blankPages.length) {
        if (ratings === 0) return 'Nobody has rated this app in this country yet, so there are no reviews to download. Try another country.';
        if (ratings > 0) return "Apple's review feed is sending empty pages right now. This app does have ratings here, so please try again later.";
        return "Apple sent back an empty feed. Either nobody has written a review in this country, or the feed is having a bad moment. Try another country, or this one again in a few minutes.";
    } else if (!answered) messages.push("Apple's feed isn't answering right now. Please try again in a few minutes.");
    else if (!rows.length && !blankPages.length && !failedPages.length) messages.push('No reviews in this country.');
    else messages.push(`Got ${reviewCount(rows.length)}.`);
    if (blankPages.length) messages.push(`Pages ${blankPages.join(', ')} came back blank, up to ${blankPages.length * pageSize} reviews missing.`);
    if (failedPages.length) messages.push(`Could not load pages ${failedPages.join(', ')}. Up to ${failedPages.length * pageSize} reviews missing.`);
    return messages.join(' ');
}

export function filterReviews(rows, rating, keyword) {
    const term = keyword.trim().toLowerCase();
    return rows.filter((row) => (!rating || row.rating === Number(rating))
        && (row.title.toLowerCase().includes(term) || row.text.toLowerCase().includes(term)));
}

export function toCsv(rows) {
    function field(value) {
        let text = String(value ?? '');
        if (typeof value === 'string' && /^[=+@\-\t\r]/.test(text)) text = "'" + text;
        return /[",\r\n]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
    }
    const records = rows.map((row) => columns.map((column) => field(row[column])).join(','));
    return '\uFEFF' + [columns.join(','), ...records].join('\r\n') + '\r\n';
}

export const toJson = (rows) => JSON.stringify(rows, columns, 2);
