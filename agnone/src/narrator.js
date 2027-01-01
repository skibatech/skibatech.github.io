// The tour's voice: the browser's own speech (speechSynthesis). No audio files and no other host.
// Text is spoken sentence by sentence from a queue: some browsers (iOS Safari, Chrome) cut a long
// utterance short. Pause stops the sentence being spoken and Resume says that sentence again, which
// works the same everywhere. Each say or cancel starts a new turn, so a late end event from an
// earlier turn never moves the queue on.

const RATE = 0.95;

export class Narrator {

	constructor() {

		const S = typeof window !== 'undefined' ? window.speechSynthesis : null;
		this.ok = !! S && typeof window.SpeechSynthesisUtterance === 'function';
		this.voice = null;
		this.queue = [];
		this.at = 0;
		this.turn = 0;
		this.paused = false;
		this.done = null;
		this.kind = '';
		this.spoke = false; // a sentence of this text really ended (not only errors)
		if ( ! this.ok ) return;
		// voices come late on some browsers (iOS Safari, Chrome): pick again when they arrive
		this.pick();
		S.addEventListener?.( 'voiceschanged', () => this.pick() );

	}

	pick() {

		let list = [];
		try {

			list = window.speechSynthesis.getVoices() || [];

		} catch ( e ) { /* none yet */ }

		const en = list.filter( ( v ) => /^en([-_]|$)/i.test( v.lang || '' ) );
		const us = en.filter( ( v ) => /^en[-_]US$/i.test( v.lang ) );
		// a voice on the device first: a network voice sends the text to the voice's vendor, so it is
		// used only when the device has no English voice of its own
		const local = ( l ) => l.find( ( v ) => v.localService );
		this.voice = local( us ) || local( en ) || us[ 0 ] || en[ 0 ] || null;

	}

	get speaking() {

		return this.at < this.queue.length;

	}

	// a rough speaking time for text, in seconds
	static estimate( text ) {

		const words = String( text || '' ).split( /\s+/ ).filter( Boolean ).length;
		return words / ( 2.5 * RATE ) + 0.5;

	}

	// what is still to be said, in seconds
	left() {

		return Narrator.estimate( this.queue.slice( this.at ).join( ' ' ) );

	}

	// sentences, each at most about 220 characters (a long one is split at commas, then at spaces)
	static split( text ) {

		const out = [];
		for ( const s of String( text || '' ).match( /[^.!?]+[.!?]*["')\]]*\s*/g ) || [] ) {

			let rest = s.trim();
			while ( rest.length > 220 ) {

				let cut = rest.lastIndexOf( ',', 220 );
				if ( cut < 60 ) cut = rest.lastIndexOf( ' ', 220 );
				if ( cut < 60 ) cut = 220;
				out.push( rest.slice( 0, cut + 1 ).trim() );
				rest = rest.slice( cut + 1 ).trim();

			}

			if ( rest ) out.push( rest );

		}

		return out;

	}

	// say text; done( spoke ) runs once when the last sentence ends (not when it is cancelled), with
	// spoke false when no sentence really ended (every one failed: no voice). With append, the text
	// goes after what is being said, and the earlier done is dropped.
	say( text, done = null, kind = '', append = false ) {

		if ( ! this.ok ) return false;
		const parts = Narrator.split( text );
		if ( ! parts.length ) return false;
		if ( append && this.speaking ) {

			this.queue.push( ...parts );
			this.done = done;
			this.kind = kind;
			return true;

		}

		this.stop();
		this.spoke = false;
		this.queue = parts;
		this.at = 0;
		this.done = done;
		this.kind = kind;
		this.paused = false;
		this.next();
		return true;

	}

	next() {

		const S = window.speechSynthesis;
		if ( this.paused ) return;
		if ( this.at >= this.queue.length ) {

			const done = this.done;
			this.done = null;
			this.kind = '';
			if ( done ) done( this.spoke );
			return;

		}

		const turn = this.turn;
		const u = new window.SpeechSynthesisUtterance( this.queue[ this.at ] );
		if ( this.voice ) {

			u.voice = this.voice;
			u.lang = this.voice.lang;

		} else u.lang = 'en-US';
		u.rate = RATE;
		const on = ( ended ) => {

			if ( turn !== this.turn || this.paused ) return;
			if ( ended ) this.spoke = true;
			this.at ++;
			this.next();

		};
		u.onend = () => on( true );
		// an error (no voice, not allowed yet) skips the sentence; the tour's cap still holds
		u.onerror = () => on( false );
		try {

			S.speak( u );

		} catch ( e ) {

			this.stop();

		}

	}

	pause() {

		if ( ! this.ok || ! this.speaking || this.paused ) return;
		this.paused = true;
		this.turn ++;
		window.speechSynthesis.cancel();

	}

	resume() {

		if ( ! this.ok || ! this.paused ) return;
		this.paused = false;
		this.turn ++;
		this.next();

	}

	// stop and forget: nothing said, no done
	stop() {

		this.turn ++;
		this.queue = [];
		this.at = 0;
		this.done = null;
		this.kind = '';
		this.paused = false;
		if ( this.ok ) try {

			window.speechSynthesis.cancel();

		} catch ( e ) { /* nothing to cancel */ }

	}

	// iOS speaks only after speech has started inside a tap: call this from the tap itself
	unlock() {

		if ( ! this.ok || this.unlocked ) return;
		this.unlocked = true;
		try {

			const u = new window.SpeechSynthesisUtterance( ' ' );
			u.volume = 0;
			window.speechSynthesis.speak( u );

		} catch ( e ) { /* not allowed here */ }

	}

}
