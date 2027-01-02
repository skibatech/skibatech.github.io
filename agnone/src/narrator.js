// The tour's voice: a recorded clip for each stop when the site has them (audio/<id>.mp3, from this
// site only), else the browser's own speech (speechSynthesis). No other host is ever asked.
// Text is spoken sentence by sentence from a queue: some browsers (iOS Safari, Chrome) cut a long
// utterance short. Pause stops the sentence being spoken and Resume says that sentence again, which
// works the same everywhere. Each say or cancel starts a new turn, so a late end event from an
// earlier turn never moves the queue on.

const RATE = 0.95;

// Speech-only spellings: an English voice reads Italian names as English ("AG-nohn"). Each name on
// the card is given to the voice as the sounds below, in plain syllables. Stress is not marked,
// since a capital syllable is spelled out letter by letter by some voices. This changes only the
// text handed to speechSynthesis, never anything on screen. Agnone is three syllables, gn as in
// lasagna, stress on the second: ahn-YOH-neh. The forms follow section 8 of the genealogy desk's
// stop cards note (January 1, 2027), Martisciano by the rule only.
// said not at all: the dialect name for the coppersmiths has no source for its sounds, and the
// sentence reads the same without it
const SAY_DROP = [ /\br' callarar de Agneun,\s*/gi ];
const SAY_AS = {
	'agnone': 'Ahn-yoh-neh',
	"sant'emidio": 'Sahnt Eh-mee-dyoh',
	'emidio': 'Eh-mee-dyoh',
	'san': 'Sahn',
	'santa': 'Sahn-tah',
	'maria': 'Mah-ree-ah',
	'marco': 'Mar-koh',
	'evangelista': 'Eh-vahn-jeh-lee-stah',
	'giacomo': 'Jah-koh-moh',
	'cristanziano': 'Krees-tahn-tsyah-noh',
	'margherita': 'Mar-geh-ree-tah',
	'marinelli': 'Mah-ree-nel-lee',
	'martisciano': 'Mar-tee-shah-noh',
	'palazzo': 'Pah-laht-tsoh',
	'del': 'dehl',
	'governatore': 'Goh-vehr-nah-toh-reh',
	'corso': 'Kor-soh',
	'vittorio': 'Veet-tor-yoh',
	'emanuele ii': 'Eh-mah-noo-eh-leh Seh-kohn-doh',
	'emanuele': 'Eh-mah-noo-eh-leh',
	'porta': 'Por-tah',
	'maggiore': 'Mahd-joh-reh',
	'puglia': 'Pool-yah',
	'piazza': 'Pyaht-tsah',
	'plebiscito': 'Pleh-bee-shee-toh',
	'tomolo': 'Toh-moh-loh',
	'largo': 'Lar-goh',
	'sabelli': 'Sah-bel-lee',
	'pietro': 'Pyeh-troh',
	'micca': 'Meek-kah',
	'molise': 'Moh-lee-zeh',
	'verrino': 'Vehr-ree-noh',
	'carrara': 'Kar-rah-rah',
	'ascoli': 'Ahs-koh-lee',
};
// longest first, so "Sant'Emidio" and "Emanuele II" win over their parts; a name is a whole word
// (no lookbehind: older iPhones lack it)
const SAY_RE = new RegExp( '(^|[^\\w\'])(' + Object.keys( SAY_AS ).sort( ( a, b ) => b.length - a.length )
	.map( ( k ) => k.replace( /[.*+?^${}()|[\]\\]/g, '\\$&' ) ).join( '|' ) + ')(?!\\w)', 'gi' );

// the clips: one file per stop, in the audio folder beside the page; an id is letters, digits and dashes
const CLIPS = 'audio/';
const CLIP_ID = /^[a-z0-9-]{1,40}$/;

export class Narrator {

	constructor() {

		const S = typeof window !== 'undefined' ? window.speechSynthesis : null;
		this.ok = !! S && typeof window.SpeechSynthesisUtterance === 'function';
		this.voice = null;
		this.queue = []; // sentences for the voice, or one { clip, text } for a recorded clip
		this.at = 0;
		this.turn = 0;
		this.paused = false;
		this.done = null;
		this.kind = '';
		this.spoke = false; // a sentence or clip of this text really ended (not only errors)
		this.onlength = null; // ( seconds left ) when a clip's length is known
		this.clips = false;
		this.audio = null;
		if ( ! this.ok ) return;
		// voices come late on some browsers (iOS Safari, Chrome): pick again when they arrive
		this.pick();
		S.addEventListener?.( 'voiceschanged', () => this.pick() );
		// clips only when the site has them: one question for the welcome's file, no other
		if ( typeof window.Audio === 'function' && typeof fetch === 'function' ) {

			this.audio = new window.Audio();
			this.audio.preload = 'none';
			fetch( CLIPS + 'welcome.mp3', { method: 'HEAD', cache: 'no-store' } )
				.then( ( r ) => {

					this.clips = r.ok;

				} )
				.catch( () => { /* no clips: the voice */ } );

		}

	}

	// the clip for a stop id ('welcome' for the welcome), or '' when there are none
	clipFor( id ) {

		return this.clips && CLIP_ID.test( String( id || '' ) ) ? CLIPS + id + '.mp3' : '';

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

	// what is still to be said, in seconds: a clip playing counts its real time left once known
	left() {

		let t = 0;
		this.queue.slice( this.at ).forEach( ( q, i ) => {

			if ( typeof q === 'string' ) t += Narrator.estimate( q );
			else if ( i === 0 && this.audio && isFinite( this.audio.duration ) ) t += Math.max( 0, this.audio.duration - this.audio.currentTime );
			else t += Narrator.estimate( q.text );

		} );
		return t;

	}

	// the text for the voice: each Italian name as its sounds (SAY_AS), the case of its first letter
	// kept, and the words in SAY_DROP left out
	static sayAs( text ) {

		let t = String( text || '' );
		for ( const re of SAY_DROP ) t = t.replace( re, '' );
		return t.replace( SAY_RE, ( m, pre, name ) => {

			const out = SAY_AS[ name.toLowerCase() ];
			const up = name[ 0 ] !== name[ 0 ].toLowerCase();
			return pre + ( up ? out[ 0 ].toUpperCase() : out[ 0 ].toLowerCase() ) + out.slice( 1 );

		} );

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

	// say text, or play clip (from clipFor) with text as the voice's fallback; done( spoke ) runs once
	// when the last sentence or the clip ends (not when it is cancelled), with spoke false when
	// nothing really ended (every sentence failed: no voice). With append, this goes after what is
	// being said, and the earlier done is dropped.
	say( text, done = null, kind = '', append = false, clip = '' ) {

		if ( ! this.ok ) return false;
		const parts = clip && this.audio ? [ { clip, text } ] : Narrator.split( Narrator.sayAs( text ) );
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

		if ( this.paused ) return;
		if ( this.at >= this.queue.length ) {

			const done = this.done;
			this.done = null;
			this.kind = '';
			if ( done ) done( this.spoke );
			return;

		}

		const q = this.queue[ this.at ];
		if ( typeof q === 'string' ) this.speak( q );
		else this.play( q, true );

	}

	speak( text ) {

		const S = window.speechSynthesis, turn = this.turn;
		const u = new window.SpeechSynthesisUtterance( text );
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

			// as a sentence that failed: the next one is tried, and done( false ) comes at the end
			on( false );

		}

	}

	// play the clip q; fresh: from its start (else go on from where Pause left it). If the clip
	// cannot play (missing, blocked, broken), its text goes to the voice instead, from the start.
	play( q, fresh ) {

		const a = this.audio, turn = this.turn;
		this.unlocking = false;
		a.muted = false;
		const mine = () => turn === this.turn && ! this.paused && this.queue[ this.at ] === q;
		const fail = () => {

			if ( ! mine() ) return;
			this.quiet();
			this.queue.splice( this.at, 1, ...Narrator.split( Narrator.sayAs( q.text ) ) );
			this.next();

		};
		a.onended = () => {

			if ( ! mine() ) return;
			this.spoke = true;
			this.at ++;
			this.next();

		};
		a.onerror = fail;
		a.onloadedmetadata = () => {

			if ( mine() && isFinite( a.duration ) && this.onlength ) this.onlength( this.left() );

		};
		if ( fresh ) {

			a.src = q.clip;
			try {

				a.currentTime = 0;

			} catch ( e ) { /* not loaded yet */ }

		}

		let p;
		try {

			p = a.play();

		} catch ( e ) {

			fail();
			return;

		}

		if ( p && p.catch ) p.catch( ( e ) => {

			// a pause or a new clip interrupts play() with AbortError: that is not a failure
			if ( e && e.name === 'AbortError' ) return;
			fail();

		} );

	}

	// the clip player silent and forgetting its file
	quiet() {

		const a = this.audio;
		if ( ! a ) return;
		a.onended = a.onerror = a.onloadedmetadata = null;
		try {

			a.pause();
			if ( a.getAttribute( 'src' ) ) {

				a.removeAttribute( 'src' );
				a.load();

			}

		} catch ( e ) { /* nothing playing */ }

	}

	pause() {

		if ( ! this.ok || ! this.speaking || this.paused ) return;
		this.paused = true;
		this.turn ++;
		if ( typeof this.queue[ this.at ] === 'string' ) window.speechSynthesis.cancel();
		else try {

			this.audio.pause();

		} catch ( e ) { /* not playing */ }

	}

	resume() {

		if ( ! this.ok || ! this.paused ) return;
		this.paused = false;
		this.turn ++;
		const q = this.queue[ this.at ];
		if ( q && typeof q !== 'string' ) this.play( q, ! this.audio.getAttribute( 'src' ) );
		else this.next();

	}

	// stop and forget: nothing said, no done
	stop() {

		this.turn ++;
		this.queue = [];
		this.at = 0;
		this.done = null;
		this.kind = '';
		this.paused = false;
		this.quiet();
		if ( this.ok ) try {

			window.speechSynthesis.cancel();

		} catch ( e ) { /* nothing to cancel */ }

	}

	// iOS speaks and plays only after it has started inside a tap: call this from the tap itself
	unlock() {

		if ( ! this.ok ) return;
		if ( ! this.unlocked ) {

			this.unlocked = true;
			try {

				const u = new window.SpeechSynthesisUtterance( ' ' );
				u.volume = 0;
				window.speechSynthesis.speak( u );

			} catch ( e ) { /* not allowed here */ }

		}

		// the clip player too, muted, once: a clip played inside this tap (the welcome) makes it
		// unmuted at once and keeps playing
		if ( this.audio && this.clips && ! this.audioUnlocked && ! this.speaking ) {

			this.audioUnlocked = true;
			const a = this.audio;
			this.unlocking = true;
			a.muted = true;
			a.src = this.clipFor( 'welcome' );
			try {

				const p = a.play();
				const end = () => {

					if ( ! this.unlocking ) return;
					this.unlocking = false;
					a.muted = false;
					if ( ! this.speaking ) this.quiet();

				};
				if ( p && p.then ) p.then( end, end );
				else end();

			} catch ( e ) {

				this.unlocking = false;
				a.muted = false;

			}

		}

	}

}

// for the narration check: every name that must never reach the voice as written, or the page as sounds
Narrator.SAY_AS = Object.freeze( SAY_AS );
