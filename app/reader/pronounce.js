// @ts-check
/**
 * The button beside a headword that says it aloud (worker/routes/pronunciation.js).
 *
 * One sound at a time: a press while it plays stops it, a press on another
 * button stops the first. The sound starts within the press itself (a
 * browser plays nothing it was not asked for by the reader). When it cannot
 * play, the reason is asked of the server and shown on the button for a
 * few seconds; without a connection it says so at once. The address comes
 * from the platform (mediaUrl): on the web the API's own, in the app the
 * sound fetched with the app's header.
 *
 * In the app an English word is said by the device's own voice (the Web
 * Speech API, the system's voice for English: offline, at once, nothing
 * fetched); without such a voice, and for Myanmar, which no device has a
 * voice for, the recording as on the web. The recording in the app is
 * fetched first and played after, outside the press, which WebKit on a
 * Mac refuses — so a silent sound is started inside the press, which
 * unlocks the player for the real one.
 *
 * The icon's waves move on hover and for as long as the sound plays (app.css).
 */
import { mediaUrl, request } from '#platform/http.js';
import { h, icon } from '../core/dom.js';
import { ICONS } from '../core/icons.js';
import { t } from '../i18n/index.js';
import { used } from '../core/used.js';

/** @type {{ audio: HTMLAudioElement | null, button: HTMLElement } | null} */
let playing = null;

function stop() {
	if (!playing) return;
	if (playing.audio) playing.audio.pause();
	else if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
	playing.button.removeAttribute('data-state');
	playing = null;
}

/** A sound of no length: played inside a press, it unlocks the player for what comes after. */
const SILENCE = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA=';

const MODERN = ['samantha', 'ava', 'allison', 'susan', 'zoe', 'nicky', 'joelle', 'alex', 'tom', 'evan', 'nathan', 'aaron', 'daniel', 'oliver', 'serena', 'kate', 'stephanie', 'martha', 'arthur', 'moira', 'karen', 'matilda', 'lee', 'tessa', 'fiona', 'gordon', 'rishi', 'veena', 'isha', 'google', 'microsoft'];
const NOVELTY = ['albert', 'bad news', 'bahh', 'bells', 'boing', 'bubbles', 'cellos', 'deranged', 'fred', 'good news', 'hysterical', 'jester', 'junior', 'kathy', 'organ', 'ralph', 'rocko', 'superstar', 'trinoids', 'whisper', 'wobble', 'zarvox', 'eddy', 'flo', 'grandma', 'grandpa', 'reed', 'sandy', 'shelley', 'victoria', 'bruce', 'agnes', 'vicki', 'princess'];

/**
 * The device's voice for English, in the app: the system's own for the
 * device's English, else any English one, offline ones first; null on the
 * web or without one. WebKit lists its voices late: asked once early.
 * @returns {SpeechSynthesisVoice | null}
 */
function deviceVoice() {
	if (!document.documentElement.dataset.app || typeof speechSynthesis === 'undefined') return null;
	const voices = speechSynthesis.getVoices().filter((v) => v.lang.toLowerCase().startsWith('en'));
	if (!voices.length) return null;
	const mine = navigator.language.toLowerCase();
	// Apple's voices: the modern ones by name, the enhanced and premium copies
	// first; never the novelty voices of the nineties, which a Mac still lists
	// (and may call its default).
	const score = (/** @type {SpeechSynthesisVoice} */ v) => {
		const name = v.name.toLowerCase();
		if (NOVELTY.some((n) => name.startsWith(n))) return -100;
		return (
			(MODERN.some((n) => name.startsWith(n)) ? 8 : 0) +
			(/enhanced|premium|neural|natural/.test(name) ? 4 : 0) +
			(v.lang.toLowerCase() === mine ? 2 : 0) +
			(v.localService ? 1 : 0) +
			(v.default ? 1 : 0)
		);
	};
	return voices.sort((a, b) => score(b) - score(a))[0];
}
if (typeof speechSynthesis !== 'undefined') {
	speechSynthesis.getVoices();
	speechSynthesis.addEventListener?.('voiceschanged', () => speechSynthesis.getVoices());
}

/**
 * @param {string} word  The headword as the dictionary spells it.
 * @param {'en' | 'my'} lang
 */
export function pronounceButton(word, lang) {
	const label = t('Listen');
	const said = h('span', { class: 'visually-hidden', role: 'status' });
	const button = /** @type {HTMLButtonElement} */ (h('button', { type: 'button', class: 'pronounce', 'aria-label': label, title: label }, icon(ICONS.speaker, 22), said));
	const url = `/api/pronunciation?q=${encodeURIComponent(word)}&tl=${lang}`;
	/** @type {number | undefined} */
	let clear;

	/** @param {string} why */
	const failed = (why) => {
		button.dataset.state = 'failed';
		button.title = why;
		said.textContent = why;
		clearTimeout(clear);
		clear = window.setTimeout(() => {
			if (button.dataset.state === 'failed') button.removeAttribute('data-state');
			button.title = label;
			said.textContent = '';
		}, 5000);
	};

	/** Why the sound did not play: the server's own words when it has some. */
	const reason = async () => {
		try {
			const res = await request(url);
			if (!res.ok) {
				const body = await res.json().catch(() => null);
				if (body?.error?.message) return String(body.error.message);
			}
		} catch {
			return t('The pronunciation needs a connection.');
		}
		return t('The pronunciation could not be played.');
	};

	button.addEventListener('click', () => {
		const mine = playing?.button === button;
		stop();
		if (mine) return;
		used('say');
		clearTimeout(clear);
		button.title = label;
		said.textContent = '';
		const voice = lang === 'en' ? deviceVoice() : null;
		if (voice) {
			const said = new SpeechSynthesisUtterance(word);
			said.voice = voice;
			said.lang = voice.lang;
			said.rate = 0.95;
			const me = { audio: null, button };
			playing = me;
			button.dataset.state = 'loading';
			said.addEventListener('start', () => playing === me && (button.dataset.state = 'playing'));
			said.addEventListener('end', () => playing === me && stop());
			said.addEventListener('error', (e) => {
				if (playing !== me) return; // stopped by another press
				playing = null;
				if (e.error !== 'interrupted' && e.error !== 'canceled') failed(t('The pronunciation could not be played.'));
			});
			speechSynthesis.cancel();
			speechSynthesis.speak(said);
			return;
		}
		if (!navigator.onLine) return failed(t('The pronunciation needs a connection.'));
		const audio = new Audio();
		playing = { audio, button };
		button.dataset.state = 'loading';
		const mineStill = () => playing?.audio === audio;
		audio.addEventListener('playing', () => mineStill() && audio.src !== SILENCE && (button.dataset.state = 'playing'));
		audio.addEventListener('ended', () => mineStill() && audio.src !== SILENCE && stop());
		// Inside the press: the silent sound, which unlocks this player (WebKit).
		audio.src = SILENCE;
		audio.play().catch(() => {});
		mediaUrl(url)
			.then((src) => {
				if (!mineStill()) return;
				audio.src = src;
				return audio.play();
			})
			.catch(async (err) => {
				if (!mineStill()) return; // stopped by another press
				playing = null;
				// Refused by the browser itself (not by the network): its own reason is the one to show.
				failed(err instanceof DOMException && err.name === 'NotAllowedError' ? t('The pronunciation could not be played.') : await reason());
			});
	});
	return button;
}
