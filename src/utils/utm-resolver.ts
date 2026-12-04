import {IUTMData} from "../event/interface/utm-data";

const UTM_CAMPAIGN_KEY: string = 'utm_campaign';
const UTM_CONTENT_KEY: string = 'utm_content';
const UTM_MEDIUM_KEY: string = 'utm_medium';
const UTM_SOURCE_KEY: string = 'utm_source';
const UTM_TERM_KEY: string = 'utm_term';

/**
 * The query string of a URL, without the `?`.
 *
 * Before 0.12.0 the whole href went to `new URLSearchParams(href)`, so the first
 * parameter's name became `https://site/page?utm_source` and its value was lost
 * — and `utm_source` is nearly always first. Taking everything after the first
 * `?` also covers hash routing (`/#/page?utm_source=x`). A bare query string
 * (`utm_source=x&…` or `?utm_source=x`) is accepted as is.
 */
function queryOf(url: string): string {
	const value: string = String(url || '');
	const q: number = value.indexOf('?');
	if (q === -1) return value.includes('://') || value.startsWith('/') ? '' : value;
	const hash: number = value.indexOf('#', q);
	return value.slice(q + 1, hash === -1 ? undefined : hash);
}

export function resolveUTMData(url: string): IUTMData {

	let searchParams: URLSearchParams;
	try {
		searchParams = new URLSearchParams(queryOf(url));
	} catch {
		searchParams = new URLSearchParams();
	}

	return {
		utmCampaign: searchParams.get(UTM_CAMPAIGN_KEY) || '',
		utmContent: searchParams.get(UTM_CONTENT_KEY) || '',
		utmMedium: searchParams.get(UTM_MEDIUM_KEY) || '',
		utmSource: searchParams.get(UTM_SOURCE_KEY) || '',
		utmTerm: searchParams.get(UTM_TERM_KEY) || ''
	}
}
