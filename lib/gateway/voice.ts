import { escapeXml, twiml } from "./twilio";

// What Twilio is told to do on a call. Each step ends the call unless another follows it.

const VOICE = 'voice="Polly.Amy-Neural" language="en-GB"';

export const say = (text: string) => `<Say ${VOICE}>${escapeXml(text)}</Say>`;
export const voice = (...steps: string[]) => twiml(`${steps.join("")}<Hangup/>`);
export const engaged = () => twiml(`<Reject reason="busy"/>`);

/** Rings the office, showing Gateway's own number, so a diverted office phone can't send the call round in circles. `action` says what's next; Twilio skips it if the caller hangs up first, so `statusUrl` hears either way. */
export const dialOffice = (number: string, line: string, action: string, statusUrl: string) =>
  `<Dial answerOnBridge="true" timeout="25" callerId="${escapeXml(line)}" action="${escapeXml(action)}" method="POST"><Number statusCallback="${escapeXml(statusUrl)}" statusCallbackEvent="completed" statusCallbackMethod="POST">${escapeXml(number)}</Number></Dial>`;

/** Puts the caller through to the voice, over the internet. */
export const talkOn = (sip: string, opts: { seconds: number; action: string; statusUrl: string }) =>
  `<Dial answerOnBridge="true" timeout="15" timeLimit="${opts.seconds}" action="${escapeXml(opts.action)}" method="POST"><Sip statusCallback="${escapeXml(opts.statusUrl)}" statusCallbackEvent="completed" statusCallbackMethod="POST">${escapeXml(sip)}</Sip></Dial>`;

/** Asks for a message in the caller's own words. With no words, carries on to what follows. */
export const askForMessage = (prompt: string, action: string) =>
  `<Gather input="speech" language="en-GB" speechTimeout="3" timeout="8" actionOnEmptyResult="true" action="${escapeXml(action)}" method="POST">${say(prompt)}</Gather>`;
