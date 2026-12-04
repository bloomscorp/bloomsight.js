/**
 * B2 transport.
 *
 * Differences from B1's `src/transmission/transmission.ts`, all deliberate:
 *
 *   • `keepalive: true` — a beacon fired from a click that navigates away is no
 *     longer cancelled when the page unloads, which is where B1 loses events.
 *   • the server's own `message` and `code` are surfaced instead of being
 *     flattened into a generic string, so `ORIGIN_REJECTED` reads as
 *     `ORIGIN_REJECTED` rather than "resource validation error".
 *   • a non-JSON response (an nginx error page, a captive portal) is reported
 *     as such instead of throwing an unhandled parse error.
 */
import {isBrowser} from '../utils/browser-api';
import {IBloomsightError, reportError as report} from './error';

export interface IB2Response<T = unknown> {
	success: boolean;
	message?: string;
	code?: string;
	data?: T;
}

export interface IB2Result<T = unknown> {
	ok: boolean;
	status: number;
	body: IB2Response<T> | null;
	error?: IBloomsightError;
}

const NETWORK_FAILURE: string = 'NETWORK_FAILURE';
const BAD_RESPONSE: string = 'BAD_RESPONSE';

async function readBody<T>(response: Response): Promise<IB2Response<T> | null> {
	try {
		return await response.json() as IB2Response<T>;
	} catch {
		return null;
	}
}

export interface IB2RequestContext {
	eventToken?: string;
	/** False when the caller reports failures itself — the queue, which retries
	 *  first and only reports what it finally gives up on. Default true. */
	report?: boolean;
}

/** Shared by the ingest POSTs and the property pre-flight. Never throws. */
async function request<T>(
	url: string,
	init: RequestInit,
	context: IB2RequestContext
): Promise<IB2Result<T>> {

	if (!isBrowser() || typeof fetch !== 'function') {
		return {ok: false, status: 0, body: null};
	}

	const reportError = (error: IBloomsightError): void => {
		if (context.report !== false) report(error);
	};

	let response: Response;

	try {
		response = await fetch(url, init);
	} catch (cause) {
		const error: IBloomsightError = {
			code: NETWORK_FAILURE,
			message: `could not reach ${url} (${(cause as Error)?.message || 'network error'})`,
			eventToken: context.eventToken,
		};
		reportError(error);
		return {ok: false, status: 0, body: null, error};
	}

	const body: IB2Response<T> | null = await readBody<T>(response);

	if (!body) {
		const error: IBloomsightError = {
			code: BAD_RESPONSE,
			message: `${url} did not return JSON (HTTP ${response.status})`,
			status: response.status,
			eventToken: context.eventToken,
		};
		reportError(error);
		return {ok: false, status: response.status, body: null, error};
	}

	if (!response.ok || !body.success) {
		const error: IBloomsightError = {
			code: body.code || `HTTP_${response.status}`,
			message: body.message || `request to ${url} failed`,
			status: response.status,
			eventToken: context.eventToken,
		};
		reportError(error);
		return {ok: false, status: response.status, body, error};
	}

	return {ok: true, status: response.status, body};
}

export function postJson<T>(
	url: string,
	payload: unknown,
	headers: Record<string, string>,
	context: IB2RequestContext = {}
): Promise<IB2Result<T>> {
	return postJsonText<T>(url, JSON.stringify(payload), headers, context, true);
}

/**
 * POST an already-serialised JSON body. `keepalive` lets it survive page
 * unload, but browsers cap keepalive bodies at 64 KB (in total, across
 * in-flight requests), so the queue passes false for anything larger.
 */
export function postJsonText<T>(
	url: string,
	body: string,
	headers: Record<string, string>,
	context: IB2RequestContext = {},
	keepalive: boolean = true
): Promise<IB2Result<T>> {
	return request<T>(url, {method: 'POST', headers, body, keepalive}, context);
}

/**
 * Hand a body to the browser to deliver after the page is gone. A string body
 * goes as `text/plain;charset=UTF-8` — a CORS-simple request with no
 * preflight, which blooms.ai's ingest parses as JSON. No response is ever seen;
 * false means the browser refused it (too large, or its beacon queue is full).
 */
export function sendBeaconText(url: string, body: string): boolean {
	if (!isBrowser()) return false;
	try {
		const nav: Navigator | undefined = window.navigator;
		if (!nav || typeof nav.sendBeacon !== 'function') return false;
		return nav.sendBeacon(url, body) === true;
	} catch {
		return false;
	}
}

export function getJson<T>(
	url: string,
	headers: Record<string, string>,
	context: IB2RequestContext = {}
): Promise<IB2Result<T>> {
	return request<T>(url, {method: 'GET', headers}, context);
}
