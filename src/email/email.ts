import {resolveBrowser, resolveDevice, resolveOS} from "../platform/platform";
import {resolveCity, resolveCountry, resolveIPAddress, resolveRegion} from "../location/location";
import {isDevelopmentMode} from "../configuration/configuration";
import {transferEmail} from "../transmission/email-transmission";
import {ITransmissionResponse} from "../transmission/interface/transmission-response";
import {isBrowser, resolveSegmentUrl} from "../utils/browser-api";
import {EmailEngineType} from "./enums/emailEngineTypeEnum";
import {isEmailOnBloomsAi} from "./email-config";
import {transferEmailB2} from "../b2/email";

export function sendEmail(
	engineType: EmailEngineType,
	engineId: string,
	templateId: string,
	templateOwnerId: string,
	emailMetaData: FormData,
	onSuccess: () => void,
	onError: () => void
): void {

	// Nothing is sent from a server render; before 0.12.0 this crashed there,
	// in `resolveDevice()`.
	if (!isBrowser()) return;

	let payload: FormData = new FormData();

	payload.append('engineId', engineId);
	payload.append('userId', templateOwnerId);
	payload.append('templateId', templateId);

	payload.append(`senderInfo[deviceType]`, resolveDevice());
	payload.append(`senderInfo[osName]`, resolveOS());
	payload.append(`senderInfo[browserName]`, resolveBrowser());
	payload.append(`senderInfo[ipAddress]`, resolveIPAddress());
	payload.append(`senderInfo[countryCode]`, resolveCountry());
	payload.append(`senderInfo[region]`, resolveRegion());
	payload.append(`senderInfo[city]`, resolveCity());
	payload.append(`senderInfo[url]`, resolveSegmentUrl());

	emailMetaData.forEach((item: FormDataEntryValue, key: string) => {
		payload.append(`metadata[${key}]`, item);
	});

	if (isDevelopmentMode()) {
		console.log('email data: ', payload);
	}

	// Chosen at call time: `configureEmail()` may run after this module loads.
	if (isEmailOnBloomsAi()) {
		transferEmailB2(payload, onSuccess, onError);
		return;
	}

	transferEmail(
		payload,
		engineType,
		(): void => {
		},
		(response: ITransmissionResponse): void => {
		},
		(response: ITransmissionResponse): void => {
			if (isDevelopmentMode()) console.log(`email sent successfully`);
			onSuccess();
		},
		(error: string): void => {
			if (isDevelopmentMode()) console.log(`email sending error: ${error}`);
			onError();
		},
		(): void => {
		}
	);
}
